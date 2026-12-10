'use strict';
// Moteur de pointage : applique les règles de gestion RG1 à RG8 (section 5 du cahier des charges).
// Ordre des contrôles (le premier échec arrête le traitement et donne le motif) :
//   1. Identification du client (identifiant connu)
//   2. Validité du client : actif, abonnement en cours (RG5)
//   3. Service en cours déterminé par l'heure, journée de service, jours d'ouverture / fériés (RG2, RG3)
//   4. Droits du client sur ce service (RG4)
//   5. Unicité : un seul repas par client, service et journée — contrainte UNIQUE en base (RG1)
// Tous les pointages, acceptés ou refusés, sont enregistrés (RG8).
const crypto = require('crypto');
const { db, param, audit } = require('./db');
const sec = require('./securite');
const T = require('./temps');
const { diffuser } = require('./evenements');

const MOTIFS = {
  INCONNU: 'Identifiant inconnu',
  QR_INVALIDE: 'QR code expiré ou invalide',
  DESACTIVE: 'Client désactivé',
  NON_COMMENCE: "Abonnement pas encore commencé",
  EXPIRE: 'Abonnement expiré',
  FERIE: 'Jour férié : pas de service',
  FERME: 'Restaurant fermé ce jour',
  HORS_SERVICE: 'Hors horaire de service',
  SANS_DROIT: "Pas de droit à ce service",
  DEJA_SERVI: 'Déjà servi',
  POINTEUSE_INACTIVE: 'Pointeuse non autorisée',
  OK: 'Bon appétit',
};

const st = {
  identParHash: db.prepare('SELECT * FROM identifiants WHERE valeur_hash = ?'),
  identParId: db.prepare("SELECT * FROM identifiants WHERE id = ? AND type = 'qr'"),
  client: db.prepare(`SELECT c.id, c.nom, c.prenom, c.telephone, c.categorie, c.entreprise_id, c.date_debut, c.date_fin,
                             c.actif, c.photo, e.nom AS entreprise
                      FROM clients c LEFT JOIN entreprises e ON e.id = c.entreprise_id WHERE c.id = ?`),
  services: db.prepare('SELECT * FROM services WHERE actif = 1 ORDER BY ordre, id'),
  service: db.prepare('SELECT * FROM services WHERE id = ?'),
  ferie: db.prepare('SELECT libelle FROM jours_feries WHERE date = ?'),
  droit: db.prepare('SELECT 1 FROM client_droits WHERE client_id = ? AND service_id = ?'),
  dejaServi: db.prepare(`SELECT id, heure, pointeuse_id FROM pointages
                         WHERE client_id = ? AND service_id = ? AND date_service = ? AND statut = 'accepte'`),
  parUuid: db.prepare('SELECT * FROM pointages WHERE uuid = ?'),
  pointeuse: db.prepare('SELECT * FROM pointeuses WHERE id = ?'),
  majConnexion: db.prepare('UPDATE pointeuses SET derniere_connexion = ? WHERE id = ?'),
  inserer: db.prepare(`INSERT INTO pointages(uuid, client_id, service_id, date_service, heure, pointeuse_id, statut,
                        code_motif, motif, manuel, agent_id, identifiant_type, identifiant_apercu, hors_ligne)
                       VALUES (@uuid, @client_id, @service_id, @date_service, @heure, @pointeuse_id, @statut,
                        @code_motif, @motif, @manuel, @agent_id, @identifiant_type, @identifiant_apercu, @hors_ligne)`),
};

/**
 * RG2 + RG3 : déduit la journée de service et le service en cours à partir de l'heure.
 * Un pointage avant « heure de fin de journée » est rattaché à la veille (dîner qui déborde après minuit).
 */
function contexteService(at) {
  const finJournee = T.minutes(param('heure_fin_journee')) || 0;
  let dateService = T.dateLocale(at);
  let secondes = at.getHours() * 3600 + at.getMinutes() * 60 + at.getSeconds();
  if (secondes < finJournee * 60) { dateService = T.ajouterJours(dateService, -1); secondes += 86400; }

  const ferie = st.ferie.get(dateService);
  let joursOuverts = [0, 1, 2, 3, 4, 5, 6];
  try { joursOuverts = JSON.parse(param('jours_ouverture')); } catch { /* défaut */ }
  const ouvert = joursOuverts.includes(T.jourSemaine(dateService));

  let service = null;
  for (const s of st.services.all()) {
    let d = T.minutes(s.heure_debut), f = T.minutes(s.heure_fin);
    if (d == null || f == null) continue;
    if (d < finJournee) { d += 1440; f += 1440; }   // service qui commence après minuit
    else if (f <= d) f += 1440;                       // service qui déborde après minuit
    if (secondes >= d * 60 && secondes <= f * 60 + 59) { service = s; break; }
  }
  return { dateService, service, ferie: ferie ? (ferie.libelle || 'Jour férié') : null, ouvert };
}

/** Identifie le client à partir de la valeur lue (badge, ID empreinte/visage, QR dynamique). */
function identifier(valeur, maintenant) {
  const qr = sec.analyserQrDynamique(valeur);
  if (qr) {
    const ident = st.identParId.get(qr.id);
    if (!ident) return { erreur: 'QR_INVALIDE' };
    const secret = sec.dechiffrerTexte(ident.valeur_chiffree);
    if (!secret || !sec.verifierQrDynamique(qr, secret, maintenant.getTime())) return { erreur: 'QR_INVALIDE', ident };
    return { ident };
  }
  const ident = st.identParHash.get(sec.hacherIdentifiant(valeur));
  if (!ident) return { erreur: 'INCONNU' };
  return { ident };
}

function photoDataUrl(blob) {
  if (!blob) return null;
  try { return 'data:image/jpeg;base64,' + sec.dechiffrer(blob).toString('base64'); } catch { return null; }
}

function construireResultat(row, extra = {}) {
  const client = row.client_id ? st.client.get(row.client_id) : null;
  const service = row.service_id ? st.service.get(row.service_id) : null;
  const pointeuse = row.pointeuse_id ? st.pointeuse.get(row.pointeuse_id) : null;
  return {
    id: row.id,
    uuid: row.uuid,
    statut: row.statut,
    accepte: row.statut === 'accepte',
    code: row.code_motif,
    motif: row.motif,
    heure: row.heure,
    date_service: row.date_service,
    manuel: !!row.manuel,
    hors_ligne: !!row.hors_ligne,
    identifiant_type: row.identifiant_type,
    service: service ? { id: service.id, code: service.code, nom: service.nom, nom_ar: service.nom_ar } : null,
    pointeuse: pointeuse ? { id: pointeuse.id, nom: pointeuse.nom } : null,
    client: client ? {
      id: client.id, nom: client.nom, prenom: client.prenom, categorie: client.categorie,
      entreprise: client.entreprise, photo: photoDataUrl(client.photo),
    } : null,
    ...extra,
  };
}

function enregistrer(p) {
  const info = st.inserer.run(p);
  return { ...p, id: Number(info.lastInsertRowid) };
}

function estViolationUnicite(e) {
  return /UNIQUE constraint failed/i.test(String(e && e.message)) || (e && e.errcode === 2067);
}

/**
 * Traite un pointage présenté à une pointeuse.
 * @param {object} o { valeur, pointeuse_id, at?, uuid?, hors_ligne?, type? }
 */
function pointer(o) {
  const t0 = process.hrtime.bigint();
  const at = T.versDate(o.at);
  const uuid = o.uuid || crypto.randomUUID();

  // Idempotence : un même pointage (même uuid) synchronisé deux fois n'est traité qu'une fois.
  const existant = st.parUuid.get(uuid);
  if (existant) return construireResultat(existant, { deja_traite: true });

  const pointeuse = o.pointeuse_id ? st.pointeuse.get(o.pointeuse_id) : null;
  if (pointeuse) st.majConnexion.run(T.horodatage(new Date()), pointeuse.id);

  const base = {
    uuid, client_id: null, service_id: null, date_service: null, heure: T.horodatage(at),
    pointeuse_id: pointeuse ? pointeuse.id : null, statut: 'refuse', code_motif: null, motif: null,
    manuel: 0, agent_id: null, identifiant_type: o.type || null,
    identifiant_apercu: sec.masquer(o.valeur), hors_ligne: o.hors_ligne ? 1 : 0,
  };
  const refuser = (code, client, motif) => finaliser(enregistrer({ ...base, code_motif: code, motif: motif || MOTIFS[code] }), t0);

  if (pointeuse && !pointeuse.actif) return refuser('POINTEUSE_INACTIVE');

  // Contrôle 1 — identification
  const idf = identifier(o.valeur, at);
  if (idf.ident) { base.client_id = idf.ident.client_id; base.identifiant_type = idf.ident.type; }
  if (idf.erreur) return refuser(idf.erreur);
  const client = st.client.get(idf.ident.client_id);
  if (!client) return refuser('INCONNU');

  // Journée et service (calculés avant la validité pour connaître la date de service)
  const ctx = contexteService(at);
  base.date_service = ctx.dateService;
  if (ctx.service) base.service_id = ctx.service.id;

  // Contrôle 2 — validité (RG5)
  if (!client.actif) return refuser('DESACTIVE');
  if (client.date_debut && ctx.dateService < client.date_debut) return refuser('NON_COMMENCE');
  if (client.date_fin && ctx.dateService > client.date_fin) return refuser('EXPIRE');

  // Contrôle 3 — service déterminé par l'heure, jour d'ouverture, jour férié (RG2, RG3)
  if (ctx.ferie) return refuser('FERIE', client, `${MOTIFS.FERIE} (${ctx.ferie})`);
  if (!ctx.ouvert) return refuser('FERME');
  if (!ctx.service) return refuser('HORS_SERVICE');

  // Contrôle 4 — droits du client (RG4)
  if (!st.droit.get(client.id, ctx.service.id)) return refuser('SANS_DROIT', client, `Pas de droit au ${ctx.service.nom.toLowerCase()}`);

  // Contrôle 5 — unicité (RG1) garantie par l'index UNIQUE de la base
  return accepterOuDejaServi(base, client.id, ctx.service.id, ctx.dateService, MOTIFS.OK, t0);
}

function accepterOuDejaServi(base, clientId, serviceId, dateService, motifOk, t0) {
  try {
    const row = enregistrer({ ...base, statut: 'accepte', code_motif: 'OK', motif: motifOk });
    return finaliser(row, t0);
  } catch (e) {
    if (!estViolationUnicite(e)) throw e;
    if (st.parUuid.get(base.uuid)) return construireResultat(st.parUuid.get(base.uuid), { deja_traite: true });
    const premier = st.dejaServi.get(clientId, serviceId, dateService);
    const hh = premier ? premier.heure.slice(11, 16) : '';
    const row = enregistrer({ ...base, statut: 'refuse', code_motif: 'DEJA_SERVI', motif: `${MOTIFS.DEJA_SERVI}${hh ? ' à ' + hh : ''}` });
    return finaliser(row, t0, { deja_servi_a: hh });
  }
}

function finaliser(row, t0, extra = {}) {
  const res = construireResultat(row, extra);
  res.duree_ms = Number(process.hrtime.bigint() - t0) / 1e6;
  diffuser('pointage', res);
  // Alerte de tentative de double passage (section 4.4)
  if (res.code === 'DEJA_SERVI') diffuser('alerte', res);
  return res;
}

/**
 * RG6 — Pointage manuel par un agent habilité (client sans badge), motif obligatoire.
 * Il force les contrôles d'horaire, de droits et de validité, mais respecte toujours RG1.
 */
function pointerManuel({ client_id, service_id, motif, agent, pointeuse_id, at }) {
  const t0 = process.hrtime.bigint();
  if (!agent || !(agent.role === 'admin' || agent.pointage_manuel)) throw Object.assign(new Error('Agent non habilité au pointage manuel'), { status: 403 });
  if (!motif || !String(motif).trim()) throw Object.assign(new Error('Le motif est obligatoire'), { status: 400 });
  const client = st.client.get(Number(client_id));
  if (!client) throw Object.assign(new Error('Client introuvable'), { status: 404 });
  const d = T.versDate(at);
  const ctx = contexteService(d);
  const service = service_id ? st.service.get(Number(service_id)) : ctx.service;
  if (!service) throw Object.assign(new Error('Aucun service en cours : choisissez un service'), { status: 400 });

  const base = {
    uuid: crypto.randomUUID(), client_id: client.id, service_id: service.id, date_service: ctx.dateService,
    heure: T.horodatage(d), pointeuse_id: pointeuse_id || null, statut: 'refuse', code_motif: null, motif: null,
    manuel: 1, agent_id: agent.id, identifiant_type: 'manuel', identifiant_apercu: null, hors_ligne: 0,
  };
  const res = accepterOuDejaServi(base, client.id, service.id, ctx.dateService, `Manuel : ${String(motif).trim()}`, t0);
  audit(agent, 'POINTAGE_MANUEL', 'pointage', res.id, { client_id: client.id, service: service.nom, motif, statut: res.statut });
  return res;
}

/** RG7 — Annulation d'un pointage erroné par l'administrateur, avec motif, tracée dans le journal d'audit. */
function annuler(id, motif, admin) {
  if (!admin || admin.role !== 'admin') throw Object.assign(new Error("Seul l'administrateur peut annuler un pointage"), { status: 403 });
  if (!motif || !String(motif).trim()) throw Object.assign(new Error('Le motif est obligatoire'), { status: 400 });
  const p = db.prepare('SELECT * FROM pointages WHERE id = ?').get(Number(id));
  if (!p) throw Object.assign(new Error('Pointage introuvable'), { status: 404 });
  if (p.statut !== 'accepte') throw Object.assign(new Error('Seul un pointage accepté peut être annulé'), { status: 400 });
  db.prepare(`UPDATE pointages SET statut = 'annule', annule_par = ?, annule_le = ?, motif_annulation = ?, synchro_cloud = 0 WHERE id = ?`)
    .run(admin.id, T.horodatage(new Date()), String(motif).trim(), p.id);
  audit(admin, 'ANNULATION_POINTAGE', 'pointage', p.id, { motif, client_id: p.client_id, service_id: p.service_id, date_service: p.date_service, heure: p.heure });
  const res = construireResultat(db.prepare('SELECT * FROM pointages WHERE id = ?').get(p.id));
  diffuser('annulation', res);
  return res;
}

module.exports = { pointer, pointerManuel, annuler, contexteService, construireResultat, photoDataUrl, MOTIFS };
