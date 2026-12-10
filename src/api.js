'use strict';
const express = require('express');
const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');
const { db, param, setParam, tousParams, transaction, audit, PARAMS_DEFAUT } = require('./db');
const sec = require('./securite');
const T = require('./temps');
const moteur = require('./moteur');
const rapports = require('./rapports');
const sauvegarde = require('./sauvegarde');
const synchro = require('./synchro');
const config = require('./config');
const { abonner } = require('./evenements');
const auth = require('./auth');

const r = express.Router();
const admin = auth.exiger('admin');
const connecte = auth.exiger();

// Enveloppe : erreurs -> JSON
const h = (fn) => async (req, res) => {
  try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); }
  catch (e) {
    if (!/UNIQUE|CHECK|obligatoire|introuvable|habilité|Seul|Choisissez|Aucun|inconnu|invalide|existe/i.test(e.message)) console.error(e);
    const msg = /UNIQUE constraint failed: ([\w.]+)/.exec(e.message);
    res.status(e.status || (msg ? 409 : 500)).json({ erreur: msg ? `Valeur déjà utilisée (${msg[1]})` : e.message });
  }
};
const err = (status, message) => Object.assign(new Error(message), { status });
const vide = (v) => (v == null || String(v).trim() === '' ? null : String(v).trim());
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'true' || v === 'on' ? 1 : 0);

// ======================= Authentification =======================
r.post('/api/connexion', express.json(), auth.connexion);
r.post('/api/deconnexion', auth.deconnexion);
r.get('/api/moi', connecte, h((req) => req.utilisateur));
r.post('/api/moi/mot-de-passe', connecte, h((req) => {
  const { ancien, nouveau } = req.body;
  const u = db.prepare('SELECT * FROM utilisateurs WHERE id = ?').get(req.utilisateur.id);
  if (!sec.verifierMotDePasse(ancien, u.mot_de_passe)) throw err(400, 'Ancien mot de passe incorrect');
  if (!nouveau || String(nouveau).length < 6) throw err(400, 'Le nouveau mot de passe doit contenir au moins 6 caractères');
  db.prepare('UPDATE utilisateurs SET mot_de_passe = ?, doit_changer_mdp = 0 WHERE id = ?').run(sec.hacherMotDePasse(nouveau), u.id);
  audit(req.utilisateur, 'CHANGEMENT_MOT_DE_PASSE', 'utilisateur', u.id);
  return { ok: true };
}));
r.put('/api/moi/langue', connecte, h((req) => {
  const l = req.body.langue === 'ar' ? 'ar' : 'fr';
  db.prepare('UPDATE utilisateurs SET langue = ? WHERE id = ?').run(l, req.utilisateur.id);
  return { langue: l };
}));

// ======================= Contexte =======================
function contexteCourant() {
  const ctx = moteur.contexteService(new Date());
  return {
    maintenant: T.horodatage(new Date()),
    date_service: ctx.dateService,
    service: ctx.service ? { id: ctx.service.id, nom: ctx.service.nom, nom_ar: ctx.service.nom_ar, heure_debut: ctx.service.heure_debut, heure_fin: ctx.service.heure_fin } : null,
    ferie: ctx.ferie, ouvert: ctx.ouvert,
  };
}
r.get('/api/contexte', connecte, h((req) => {
  const p = tousParams();
  let categories = []; try { categories = JSON.parse(p.categories); } catch { /* */ }
  return {
    ...contexteCourant(),
    restaurant: p.nom_restaurant, devise: p.devise, categories,
    services: db.prepare('SELECT * FROM services ORDER BY ordre, id').all(),
    entreprises: db.prepare('SELECT id, nom, actif FROM entreprises ORDER BY nom').all(),
    pointeuses: db.prepare('SELECT id, nom FROM pointeuses ORDER BY nom').all(),
    adresses: Object.values(require('os').networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address),
    port: req.socket.localPort,
  };
}));

// ======================= Clients =======================
const CHAMPS_CLIENT = ['matricule', 'nom', 'prenom', 'telephone', 'categorie', 'entreprise_id', 'date_debut', 'date_fin', 'actif'];

r.get('/api/clients', connecte, h((req) => {
  const w = ['1=1']; const p = {};
  if (req.query.q) { w.push("(c.nom LIKE @q OR c.prenom LIKE @q OR (c.nom || ' ' || c.prenom) LIKE @q OR (c.prenom || ' ' || c.nom) LIKE @q OR c.telephone LIKE @q OR c.matricule LIKE @q OR CAST(c.id AS TEXT) = @qe)"); p.q = `%${req.query.q}%`; p.qe = req.query.q; }
  if (req.query.categorie) { w.push('c.categorie = @categorie'); p.categorie = req.query.categorie; }
  if (req.query.entreprise_id) { w.push('c.entreprise_id = @ent'); p.ent = Number(req.query.entreprise_id); }
  if (req.query.actif === '1' || req.query.actif === '0') { w.push('c.actif = @actif'); p.actif = Number(req.query.actif); }
  const auj = T.dateLocale(new Date());
  if (req.query.expire === '1') { w.push('c.date_fin IS NOT NULL AND c.date_fin < @auj'); p.auj = auj; }
  const limite = Math.min(Number(req.query.limite) || 200, 2000);
  const decalage = Math.max(0, Math.floor(Number(req.query.decalage) || 0));
  const total = db.prepare(`SELECT COUNT(*) n FROM clients c WHERE ${w.join(' AND ')}`).get(p).n;
  const lignes = db.prepare(`
    SELECT c.id, c.matricule, c.nom, c.prenom, c.telephone, c.categorie, c.entreprise_id, e.nom AS entreprise,
           c.date_debut, c.date_fin, c.actif, (c.photo IS NOT NULL) AS a_photo,
           (SELECT group_concat(service_id) FROM client_droits d WHERE d.client_id = c.id) AS droits,
           (SELECT group_concat(type) FROM identifiants i WHERE i.client_id = c.id) AS identifiants
    FROM clients c LEFT JOIN entreprises e ON e.id = c.entreprise_id
    WHERE ${w.join(' AND ')} ORDER BY c.nom, c.prenom LIMIT ${limite} OFFSET ${decalage}`).all(p);
  return { total, lignes: lignes.map((l) => ({ ...l, droits: l.droits ? String(l.droits).split(',').map(Number) : [] })) };
}));

function lireClient(id) {
  const c = db.prepare('SELECT c.*, e.nom AS entreprise FROM clients c LEFT JOIN entreprises e ON e.id = c.entreprise_id WHERE c.id = ?').get(Number(id));
  if (!c) throw err(404, 'Client introuvable');
  c.photo = moteur.photoDataUrl(c.photo);
  c.droits = db.prepare('SELECT service_id FROM client_droits WHERE client_id = ?').all(c.id).map((x) => x.service_id);
  c.identifiants = db.prepare('SELECT id, type, apercu, cree_le FROM identifiants WHERE client_id = ? ORDER BY id').all(c.id);
  c.derniers_pointages = db.prepare(`SELECT p.id, p.heure, p.date_service, p.statut, p.motif, p.manuel, s.nom AS service, po.nom AS pointeuse
    FROM pointages p LEFT JOIN services s ON s.id = p.service_id LEFT JOIN pointeuses po ON po.id = p.pointeuse_id
    WHERE p.client_id = ? ORDER BY p.id DESC LIMIT 20`).all(c.id);
  return c;
}
r.get('/api/clients/:id(\\d+)', connecte, h((req) => lireClient(req.params.id)));

function photoDepuisDataUrl(v) {
  if (!v) return null;
  const m = /^data:image\/[a-z]+;base64,(.+)$/i.exec(v);
  if (!m) throw err(400, 'Photo invalide');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > 2 * 1024 * 1024) throw err(400, 'Photo trop volumineuse');
  return sec.chiffrer(buf);
}

function enregistrerClient(id, b, u) {
  if (!vide(b.nom)) throw err(400, 'Le nom est obligatoire');
  const v = {
    matricule: vide(b.matricule), nom: vide(b.nom), prenom: vide(b.prenom) || '', telephone: vide(b.telephone),
    categorie: vide(b.categorie), entreprise_id: b.entreprise_id ? Number(b.entreprise_id) : null,
    date_debut: vide(b.date_debut), date_fin: vide(b.date_fin), actif: b.actif === undefined ? 1 : bool(b.actif),
  };
  if (v.date_debut && v.date_fin && v.date_fin < v.date_debut) throw err(400, 'La date de fin précède la date de début');
  return transaction(() => {
    let avant = null;
    if (id) {
      avant = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
      if (!avant) throw err(404, 'Client introuvable');
      db.prepare(`UPDATE clients SET ${CHAMPS_CLIENT.map((c) => `${c} = @${c}`).join(', ')}, modifie_le = datetime('now','localtime') WHERE id = @id`).run({ ...v, id });
    } else {
      id = Number(db.prepare(`INSERT INTO clients(${CHAMPS_CLIENT.join(',')}) VALUES (${CHAMPS_CLIENT.map((c) => '@' + c).join(',')})`).run(v).lastInsertRowid);
    }
    if (b.photo !== undefined) db.prepare('UPDATE clients SET photo = ? WHERE id = ?').run(photoDepuisDataUrl(b.photo), id);
    if (Array.isArray(b.droits)) {
      db.prepare('DELETE FROM client_droits WHERE client_id = ?').run(id);
      const ins = db.prepare('INSERT OR IGNORE INTO client_droits(client_id, service_id) VALUES (?, ?)');
      for (const s of b.droits) ins.run(id, Number(s));
    }
    const diff = {};
    for (const c of CHAMPS_CLIENT) if (!avant || String(avant[c] ?? '') !== String(v[c] ?? '')) diff[c] = avant ? [avant[c], v[c]] : v[c];
    if (b.photo !== undefined) diff.photo = b.photo ? 'modifiée' : 'supprimée';
    if (Array.isArray(b.droits)) diff.droits = b.droits.map(Number);
    audit(u, avant ? 'MODIFICATION_CLIENT' : 'CREATION_CLIENT', 'client', id, diff);
    if (avant && avant.actif && !v.actif) audit(u, 'DESACTIVATION_CLIENT', 'client', id);
    return id;
  });
}
r.post('/api/clients', admin, express.json({ limit: '10mb' }), h((req) => lireClient(enregistrerClient(null, req.body, req.utilisateur))));
r.put('/api/clients/:id(\\d+)', admin, express.json({ limit: '10mb' }), h((req) => lireClient(enregistrerClient(Number(req.params.id), req.body, req.utilisateur))));

// --- Identifiants (badge, empreinte, visage, QR dynamique) ---
r.post('/api/clients/:id(\\d+)/identifiants', admin, express.json({ limit: '2mb' }), h((req) => {
  const cid = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM clients WHERE id = ?').get(cid)) throw err(404, 'Client introuvable');
  const type = req.body.type;
  if (!['badge', 'empreinte', 'visage', 'qr'].includes(type)) throw err(400, "Type d'identifiant invalide");
  let valeur, apercu, retour = {};
  if (type === 'qr') {
    valeur = sec.jeton(20); // secret du QR dynamique
    apercu = 'QR dynamique';
  } else {
    valeur = sec.normaliserValeur(req.body.valeur);
    if (!valeur) throw err(400, 'La valeur est obligatoire (numéro de badge ou ID utilisateur de la pointeuse)');
    if (sec.analyserQrDynamique(valeur)) throw err(400, 'Valeur réservée');
    apercu = sec.masquer(valeur);
  }
  const hash = type === 'qr' ? sec.hacherIdentifiant('QR:' + valeur) : sec.hacherIdentifiant(valeur);
  if (db.prepare('SELECT 1 FROM identifiants WHERE valeur_hash = ?').get(hash)) throw err(409, 'Cet identifiant est déjà attribué à un client');
  // Valeur / gabarit biométrique stocké chiffré (loi 18-07)
  const gabarit = req.body.gabarit ? String(req.body.gabarit) : null;
  const id = Number(db.prepare('INSERT INTO identifiants(client_id, type, valeur_hash, valeur_chiffree, apercu) VALUES (?,?,?,?,?)')
    .run(cid, type, hash, sec.chiffrer(gabarit ? JSON.stringify({ valeur, gabarit }) : valeur), apercu).lastInsertRowid);
  if (type === 'qr') retour = { lien_qr: `/qr.html#${id}.${valeur}` };
  audit(req.utilisateur, 'AJOUT_IDENTIFIANT', 'client', cid, { type, apercu });
  return { id, type, apercu, ...retour };
}));
r.get('/api/identifiants/:id(\\d+)/qr', admin, h((req) => {
  const i = db.prepare("SELECT * FROM identifiants WHERE id = ? AND type = 'qr'").get(Number(req.params.id));
  if (!i) throw err(404, 'QR introuvable');
  audit(req.utilisateur, 'CONSULTATION_QR', 'client', i.client_id);
  return { lien_qr: `/qr.html#${i.id}.${sec.dechiffrerTexte(i.valeur_chiffree)}` };
}));
r.delete('/api/identifiants/:id(\\d+)', admin, h((req) => {
  const i = db.prepare('SELECT * FROM identifiants WHERE id = ?').get(Number(req.params.id));
  if (!i) throw err(404, 'Identifiant introuvable');
  db.prepare('DELETE FROM identifiants WHERE id = ?').run(i.id);
  audit(req.utilisateur, 'SUPPRESSION_IDENTIFIANT', 'client', i.client_id, { type: i.type, apercu: i.apercu });
  return { ok: true };
}));

// --- Import Excel ---
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
function valCellule(v) {
  if (v == null) return null;
  if (v instanceof Date) return T.dateLocale(new Date(v.getTime() + v.getTimezoneOffset() * 60000));
  if (typeof v === 'object') { if (v.text) return String(v.text); if (v.result != null) return String(v.result); if (v.richText) return v.richText.map((x) => x.text).join(''); }
  return String(v).trim();
}
function dateImport(v) {
  if (!v) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  throw new Error(`date invalide « ${v} » (format JJ/MM/AAAA)`);
}
const oui = (v) => /^(1|oui|o|yes|y|x|vrai|true|نعم)$/i.test(String(v || '').trim());

r.get('/api/clients/modele-import', admin, h(async (req, res) => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Clients');
  const sv = db.prepare('SELECT * FROM services WHERE actif = 1 ORDER BY ordre, id').all();
  ws.addRow(['Nom', 'Prénom', 'Téléphone', 'Matricule', 'Catégorie', 'Entreprise', 'Badge', 'Date début', 'Date fin', 'Actif', ...sv.map((s) => `Droit ${s.nom}`)]).font = { bold: true };
  ws.addRow(['BENALI', 'Karim', '0550000000', 'E001', 'Employé', 'Sonatrach', '0012345678', '01/01/2027', '31/12/2027', 'oui', ...sv.map(() => 'oui')]);
  ws.columns.forEach((c) => { c.width = 16; });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="modele_import_clients.xlsx"');
  res.end(Buffer.from(await wb.xlsx.writeBuffer()));
}));

r.post('/api/clients/import', admin, express.json({ limit: '30mb' }), h(async (req) => {
  const b64 = String(req.body.fichier || '').replace(/^data:.*?;base64,/, '');
  if (!b64) throw err(400, 'Fichier manquant');
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(Buffer.from(b64, 'base64')); } catch { throw err(400, 'Fichier Excel (.xlsx) illisible'); }
  const ws = wb.worksheets[0];
  if (!ws) throw err(400, 'Feuille vide');
  const entetes = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { entetes[i] = norm(valCellule(c.value)); });
  const sv = db.prepare('SELECT * FROM services ORDER BY ordre, id').all();
  const colService = {};
  entetes.forEach((e, i) => { for (const s of sv) if (e === 'droit_' + norm(s.nom) || e === 'droit_' + norm(s.code)) colService[i] = s.id; });
  const idx = (...noms) => entetes.findIndex((e) => noms.includes(e));
  const col = { nom: idx('nom'), prenom: idx('prenom'), telephone: idx('telephone', 'tel'), matricule: idx('matricule'), categorie: idx('categorie'),
    entreprise: idx('entreprise', 'societe'), badge: idx('badge', 'carte', 'rfid'), date_debut: idx('date_debut', 'debut'), date_fin: idx('date_fin', 'fin'), actif: idx('actif') };
  if (col.nom < 0) throw err(400, 'Colonne « Nom » introuvable sur la première ligne');
  const rapport = { crees: 0, modifies: 0, erreurs: [] };
  const entreprise = (nom) => {
    if (!nom) return null;
    const e = db.prepare('SELECT id FROM entreprises WHERE nom = ? COLLATE NOCASE').get(nom);
    if (e) return e.id;
    const id = Number(db.prepare('INSERT INTO entreprises(nom) VALUES (?)').run(nom).lastInsertRowid);
    audit(req.utilisateur, 'CREATION_ENTREPRISE', 'entreprise', id, { nom, via: 'import' });
    return id;
  };
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const g = (k) => (col[k] >= 0 ? valCellule(row.getCell(col[k]).value) : null);
    if (!g('nom')) return;
    try {
      transaction(() => {
        const badge = g('badge') ? sec.normaliserValeur(g('badge')) : null;
        let existant = null;
        if (g('matricule')) existant = db.prepare('SELECT id FROM clients WHERE matricule = ?').get(g('matricule'));
        if (!existant && badge) {
          const i = db.prepare('SELECT client_id FROM identifiants WHERE valeur_hash = ?').get(sec.hacherIdentifiant(badge));
          if (i) existant = { id: i.client_id };
        }
        const droits = Object.keys(colService).length
          ? Object.entries(colService).filter(([i]) => oui(valCellule(row.getCell(Number(i)).value))).map(([, s]) => s)
          : sv.filter((s) => s.actif).map((s) => s.id);
        const v = { nom: g('nom'), prenom: g('prenom'), telephone: g('telephone'), matricule: g('matricule'), categorie: g('categorie'),
          entreprise_id: entreprise(g('entreprise')), date_debut: dateImport(g('date_debut')), date_fin: dateImport(g('date_fin')),
          actif: col.actif >= 0 && g('actif') != null ? oui(g('actif')) : 1, droits };
        const id = enregistrerClientSansTx(existant ? existant.id : null, v);
        if (badge && !db.prepare('SELECT 1 FROM identifiants WHERE valeur_hash = ?').get(sec.hacherIdentifiant(badge))) {
          db.prepare("INSERT INTO identifiants(client_id, type, valeur_hash, valeur_chiffree, apercu) VALUES (?, 'badge', ?, ?, ?)")
            .run(id, sec.hacherIdentifiant(badge), sec.chiffrer(badge), sec.masquer(badge));
        }
        existant ? rapport.modifies++ : rapport.crees++;
      });
    } catch (e) { rapport.erreurs.push(`Ligne ${n} : ${e.message}`); }
  });
  audit(req.utilisateur, 'IMPORT_CLIENTS', 'client', null, { crees: rapport.crees, modifies: rapport.modifies, erreurs: rapport.erreurs.length });
  return rapport;
}));
function enregistrerClientSansTx(id, v) {
  if (v.date_debut && v.date_fin && v.date_fin < v.date_debut) throw new Error('date de fin avant date de début');
  const vals = {};
  for (const c of CHAMPS_CLIENT) vals[c] = v[c] == null || v[c] === '' ? (c === 'prenom' ? '' : null) : v[c];
  vals.actif = v.actif ? 1 : 0;
  if (id) db.prepare(`UPDATE clients SET ${CHAMPS_CLIENT.map((c) => `${c} = @${c}`).join(', ')}, modifie_le = datetime('now','localtime') WHERE id = @id`).run({ ...vals, id });
  else id = Number(db.prepare(`INSERT INTO clients(${CHAMPS_CLIENT.join(',')}) VALUES (${CHAMPS_CLIENT.map((c) => '@' + c).join(',')})`).run(vals).lastInsertRowid);
  db.prepare('DELETE FROM client_droits WHERE client_id = ?').run(id);
  for (const s of v.droits) db.prepare('INSERT OR IGNORE INTO client_droits VALUES (?, ?)').run(id, s);
  return id;
}

// ======================= Entreprises =======================
r.get('/api/entreprises', connecte, h(() => db.prepare(`SELECT e.*, (SELECT COUNT(*) FROM clients c WHERE c.entreprise_id = e.id) AS nb_clients
  FROM entreprises e ORDER BY e.nom`).all()));
function majEntreprise(id, b, u) {
  if (!vide(b.nom)) throw err(400, 'Le nom est obligatoire');
  const v = { nom: vide(b.nom), contact: vide(b.contact), telephone: vide(b.telephone), email: vide(b.email), adresse: vide(b.adresse), actif: b.actif === undefined ? 1 : bool(b.actif) };
  if (id) db.prepare('UPDATE entreprises SET nom=@nom, contact=@contact, telephone=@telephone, email=@email, adresse=@adresse, actif=@actif WHERE id=@id').run({ ...v, id });
  else id = Number(db.prepare('INSERT INTO entreprises(nom, contact, telephone, email, adresse, actif) VALUES (@nom,@contact,@telephone,@email,@adresse,@actif)').run(v).lastInsertRowid);
  audit(u, b.id ? 'MODIFICATION_ENTREPRISE' : 'CREATION_ENTREPRISE', 'entreprise', id, v);
  return db.prepare('SELECT * FROM entreprises WHERE id = ?').get(id);
}
r.post('/api/entreprises', admin, express.json(), h((req) => majEntreprise(null, req.body, req.utilisateur)));
r.put('/api/entreprises/:id(\\d+)', admin, express.json(), h((req) => majEntreprise(Number(req.params.id), { ...req.body, id: req.params.id }, req.utilisateur)));

// ======================= Services =======================
const hhmm = (v) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim()); if (!m || +m[1] > 23 || +m[2] > 59) throw err(400, 'Heure invalide (HH:MM)'); return `${m[1].padStart(2, '0')}:${m[2]}`; };
r.get('/api/services', connecte, h(() => db.prepare('SELECT * FROM services ORDER BY ordre, id').all()));
function majService(id, b, u) {
  if (!vide(b.nom)) throw err(400, 'Le nom est obligatoire');
  const v = { code: (vide(b.code) || norm(b.nom)).toUpperCase(), nom: vide(b.nom), nom_ar: vide(b.nom_ar), heure_debut: hhmm(b.heure_debut), heure_fin: hhmm(b.heure_fin),
    tarif: Number(b.tarif) || 0, ordre: Number(b.ordre) || 0, actif: b.actif === undefined ? 1 : bool(b.actif) };
  if (v.heure_debut === v.heure_fin) throw err(400, 'Plage horaire vide');
  const avant = id ? db.prepare('SELECT * FROM services WHERE id = ?').get(id) : null;
  if (id) db.prepare('UPDATE services SET code=@code, nom=@nom, nom_ar=@nom_ar, heure_debut=@heure_debut, heure_fin=@heure_fin, tarif=@tarif, ordre=@ordre, actif=@actif WHERE id=@id').run({ ...v, id });
  else {
    id = Number(db.prepare('INSERT INTO services(code, nom, nom_ar, heure_debut, heure_fin, tarif, ordre, actif) VALUES (@code,@nom,@nom_ar,@heure_debut,@heure_fin,@tarif,@ordre,@actif)').run(v).lastInsertRowid);
    if (b.attribuer_a_tous) db.prepare('INSERT OR IGNORE INTO client_droits(client_id, service_id) SELECT id, ? FROM clients').run(id);
  }
  audit(u, avant ? 'MODIFICATION_SERVICE' : 'CREATION_SERVICE', 'service', id, { avant, apres: v });
  return db.prepare('SELECT * FROM services WHERE id = ?').get(id);
}
r.post('/api/services', admin, express.json(), h((req) => majService(null, req.body, req.utilisateur)));
r.put('/api/services/:id(\\d+)', admin, express.json(), h((req) => majService(Number(req.params.id), req.body, req.utilisateur)));

// ======================= Jours fériés =======================
r.get('/api/jours-feries', connecte, h(() => db.prepare('SELECT * FROM jours_feries ORDER BY date DESC').all()));
r.post('/api/jours-feries', admin, express.json(), h((req) => {
  const d = vide(req.body.date); if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw err(400, 'Date invalide');
  const id = Number(db.prepare('INSERT INTO jours_feries(date, libelle) VALUES (?, ?)').run(d, vide(req.body.libelle)).lastInsertRowid);
  audit(req.utilisateur, 'AJOUT_JOUR_FERIE', 'jour_ferie', id, req.body);
  return { id };
}));
r.delete('/api/jours-feries/:id(\\d+)', admin, h((req) => {
  const j = db.prepare('SELECT * FROM jours_feries WHERE id = ?').get(Number(req.params.id));
  db.prepare('DELETE FROM jours_feries WHERE id = ?').run(Number(req.params.id));
  audit(req.utilisateur, 'SUPPRESSION_JOUR_FERIE', 'jour_ferie', Number(req.params.id), j);
  return { ok: true };
}));

// ======================= Paramètres =======================
r.get('/api/parametres', admin, h(() => tousParams()));
r.put('/api/parametres', admin, express.json(), h((req) => {
  const avant = tousParams(); const diff = {};
  for (const k of Object.keys(PARAMS_DEFAUT)) {
    if (req.body[k] === undefined) continue;
    let v = req.body[k];
    if (k === 'heure_fin_journee' || k === 'sauvegarde_heure') v = hhmm(v);
    if (k === 'jours_ouverture' || k === 'categories') v = JSON.stringify(Array.isArray(v) ? v : JSON.parse(v));
    if (k === 'sync_url' && v && !/^https?:\/\//i.test(v)) throw err(400, 'URL de synchronisation invalide');
    if (String(avant[k]) !== String(v)) diff[k] = k === 'sync_jeton' ? '***' : [avant[k], v];
    setParam(k, v);
  }
  audit(req.utilisateur, 'MODIFICATION_PARAMETRES', 'parametres', null, diff);
  return tousParams();
}));

// ======================= Pointeuses =======================
r.get('/api/pointeuses', admin, h(() => db.prepare('SELECT * FROM pointeuses ORDER BY nom').all()));
function majPointeuse(id, b, u) {
  if (!vide(b.nom)) throw err(400, 'Le nom est obligatoire');
  const v = { nom: vide(b.nom), emplacement: vide(b.emplacement), type: vide(b.type) || 'tablette', adresse_ip: vide(b.adresse_ip), numero_serie: vide(b.numero_serie), actif: b.actif === undefined ? 1 : bool(b.actif) };
  if (id) db.prepare('UPDATE pointeuses SET nom=@nom, emplacement=@emplacement, type=@type, adresse_ip=@adresse_ip, numero_serie=@numero_serie, actif=@actif WHERE id=@id').run({ ...v, id });
  else id = Number(db.prepare('INSERT INTO pointeuses(nom, emplacement, type, adresse_ip, numero_serie, actif, cle_api) VALUES (@nom,@emplacement,@type,@adresse_ip,@numero_serie,@actif,@cle)').run({ ...v, cle: sec.jeton(12) }).lastInsertRowid);
  audit(u, b.id ? 'MODIFICATION_POINTEUSE' : 'CREATION_POINTEUSE', 'pointeuse', id, v);
  return db.prepare('SELECT * FROM pointeuses WHERE id = ?').get(id);
}
r.post('/api/pointeuses', admin, express.json(), h((req) => majPointeuse(null, req.body, req.utilisateur)));
r.put('/api/pointeuses/:id(\\d+)', admin, express.json(), h((req) => majPointeuse(Number(req.params.id), { ...req.body, id: req.params.id }, req.utilisateur)));
r.post('/api/pointeuses/:id(\\d+)/nouvelle-cle', admin, h((req) => {
  db.prepare('UPDATE pointeuses SET cle_api = ? WHERE id = ?').run(sec.jeton(12), Number(req.params.id));
  audit(req.utilisateur, 'NOUVELLE_CLE_POINTEUSE', 'pointeuse', Number(req.params.id));
  return db.prepare('SELECT * FROM pointeuses WHERE id = ?').get(Number(req.params.id));
}));

// ======================= Utilisateurs =======================
r.get('/api/utilisateurs', admin, h(() => db.prepare('SELECT id, login, nom, role, pointage_manuel, langue, actif, derniere_connexion, cree_le FROM utilisateurs ORDER BY login').all()));
function majUtilisateur(id, b, u) {
  if (!vide(b.login) || !vide(b.nom)) throw err(400, 'Identifiant et nom obligatoires');
  if (!['admin', 'agent'].includes(b.role)) throw err(400, 'Rôle invalide');
  const v = { login: vide(b.login), nom: vide(b.nom), role: b.role, pointage_manuel: bool(b.pointage_manuel), actif: b.actif === undefined ? 1 : bool(b.actif), langue: b.langue === 'ar' ? 'ar' : 'fr' };
  if (id === u.id && (!v.actif || v.role !== 'admin')) throw err(400, 'Vous ne pouvez pas retirer vos propres droits administrateur');
  if (id) {
    db.prepare('UPDATE utilisateurs SET login=@login, nom=@nom, role=@role, pointage_manuel=@pointage_manuel, actif=@actif, langue=@langue WHERE id=@id').run({ ...v, id });
    if (!v.actif) db.prepare('DELETE FROM sessions WHERE utilisateur_id = ?').run(id);
  } else {
    if (!b.mot_de_passe || String(b.mot_de_passe).length < 6) throw err(400, 'Mot de passe : 6 caractères minimum');
    id = Number(db.prepare('INSERT INTO utilisateurs(login, nom, role, pointage_manuel, actif, langue, mot_de_passe, doit_changer_mdp) VALUES (@login,@nom,@role,@pointage_manuel,@actif,@langue,@mdp,1)')
      .run({ ...v, mdp: sec.hacherMotDePasse(b.mot_de_passe) }).lastInsertRowid);
  }
  if (b.mot_de_passe && b.id) {
    if (String(b.mot_de_passe).length < 6) throw err(400, 'Mot de passe : 6 caractères minimum');
    db.prepare('UPDATE utilisateurs SET mot_de_passe = ?, doit_changer_mdp = 1 WHERE id = ?').run(sec.hacherMotDePasse(b.mot_de_passe), id);
  }
  audit(u, b.id ? 'MODIFICATION_UTILISATEUR' : 'CREATION_UTILISATEUR', 'utilisateur', id, { ...v, mot_de_passe: b.mot_de_passe ? 'réinitialisé' : undefined });
  return { id };
}
r.post('/api/utilisateurs', admin, express.json(), h((req) => majUtilisateur(null, req.body, req.utilisateur)));
r.put('/api/utilisateurs/:id(\\d+)', admin, express.json(), h((req) => majUtilisateur(Number(req.params.id), { ...req.body, id: req.params.id }, req.utilisateur)));

// ======================= Journal d'audit =======================
r.get('/api/audit', admin, h((req) => {
  const w = ['substr(date,1,10) BETWEEN @du AND @au']; const auj = T.dateLocale(new Date());
  const p = { du: req.query.du || T.ajouterJours(auj, -7), au: req.query.au || auj };
  if (req.query.q) { w.push('(action LIKE @q OR utilisateur_login LIKE @q OR details LIKE @q OR entite LIKE @q)'); p.q = `%${req.query.q}%`; }
  return db.prepare(`SELECT * FROM journal_audit WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT 1000`).all(p);
}));

// ======================= Pointages =======================
r.get('/api/pointages', connecte, h((req) => {
  const auj = T.dateLocale(new Date());
  const w = ['COALESCE(p.date_service, substr(p.heure,1,10)) BETWEEN @du AND @au'];
  const p = { du: req.query.du || auj, au: req.query.au || req.query.du || auj };
  if (req.query.service_id) { w.push('p.service_id = @sid'); p.sid = Number(req.query.service_id); }
  if (req.query.statut) { w.push('p.statut = @st'); p.st = req.query.statut; }
  if (req.query.pointeuse_id) { w.push('p.pointeuse_id = @po'); p.po = Number(req.query.pointeuse_id); }
  if (req.query.client_id) { w.push('p.client_id = @cid'); p.cid = Number(req.query.client_id); }
  if (req.query.manuel === '1') w.push('p.manuel = 1');
  if (req.query.q) { w.push("(c.nom || ' ' || c.prenom LIKE @q OR c.prenom || ' ' || c.nom LIKE @q OR p.motif LIKE @q)"); p.q = `%${req.query.q}%`; }
  return db.prepare(`
    SELECT p.*, c.nom, c.prenom, c.categorie, s.nom AS service, s.nom_ar AS service_ar, po.nom AS pointeuse,
           ua.login AS agent, ux.login AS annule_par_login
    FROM pointages p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN services s ON s.id = p.service_id
    LEFT JOIN pointeuses po ON po.id = p.pointeuse_id LEFT JOIN utilisateurs ua ON ua.id = p.agent_id
    LEFT JOIN utilisateurs ux ON ux.id = p.annule_par
    WHERE ${w.join(' AND ')} ORDER BY p.heure DESC, p.id DESC LIMIT ${Math.min(Number(req.query.limite) || 1000, 5000)}`).all(p);
}));
r.post('/api/pointages/manuel', connecte, express.json(), h((req) => moteur.pointerManuel({
  client_id: req.body.client_id, service_id: req.body.service_id, motif: req.body.motif, pointeuse_id: req.body.pointeuse_id,
  at: req.utilisateur.role === 'admin' ? req.body.at : undefined, // seule l'administration peut saisir un pointage a posteriori
  agent: req.utilisateur,
})));
r.post('/api/pointages/:id(\\d+)/annuler', admin, express.json(), h((req) => moteur.annuler(req.params.id, req.body.motif, req.utilisateur)));

// ======================= Supervision temps réel =======================
r.get('/api/supervision', connecte, h(() => {
  const ctx = contexteCourant();
  const sv = db.prepare('SELECT * FROM services WHERE actif = 1 ORDER BY ordre, id').all();
  const comptes = db.prepare(`SELECT service_id, statut, COUNT(*) n FROM pointages WHERE date_service = ? GROUP BY service_id, statut`).all(ctx.date_service);
  const n = (sid, stt) => (comptes.find((c) => c.service_id === sid && c.statut === stt) || { n: 0 }).n;
  const auj = ctx.date_service;
  const attendus = db.prepare(`SELECT d.service_id, COUNT(*) n FROM client_droits d JOIN clients c ON c.id = d.client_id
     WHERE c.actif = 1 AND (c.date_debut IS NULL OR c.date_debut <= ?) AND (c.date_fin IS NULL OR c.date_fin >= ?) GROUP BY d.service_id`).all(auj, auj);
  const services = sv.map((s) => ({ id: s.id, nom: s.nom, nom_ar: s.nom_ar, heure_debut: s.heure_debut, heure_fin: s.heure_fin,
    servis: n(s.id, 'accepte'), refus: n(s.id, 'refuse'), annules: n(s.id, 'annule'),
    ayants_droit: (attendus.find((a) => a.service_id === s.id) || { n: 0 }).n }));
  const derniers = db.prepare(`SELECT * FROM pointages WHERE heure >= ? ORDER BY id DESC LIMIT 40`).all(T.ajouterJours(T.dateLocale(new Date()), -1))
    .map((p) => moteur.construireResultat(p));
  const alertes = db.prepare(`SELECT * FROM pointages WHERE date_service = ? AND code_motif = 'DEJA_SERVI' ORDER BY id DESC LIMIT 20`).all(ctx.date_service)
    .map((p) => moteur.construireResultat(p));
  const pointeuses = db.prepare('SELECT id, nom, type, emplacement, actif, derniere_connexion FROM pointeuses ORDER BY nom').all();
  return { ...ctx, services, derniers, alertes, pointeuses, synchro: synchro.etat() };
}));
r.get('/api/evenements', connecte, (req, res) => abonner(req, res));

// ======================= Rapports =======================
r.get('/api/rapports/:type', admin, h(async (req, res) => {
  const lang = req.query.lang === 'ar' ? 'ar' : 'fr';
  const rap = rapports.generer(req.params.type, req.query, lang);
  const fmt = req.query.format || 'json';
  const nom = `${req.params.type}_${(req.query.mois || req.query.du || T.dateLocale(new Date()))}`.replace(/[^\w-]/g, '_');
  if (fmt === 'json') return rap;
  audit(req.utilisateur, 'EXPORT_RAPPORT', 'rapport', null, { type: req.params.type, format: fmt, filtres: req.query });
  if (fmt === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nom}.xlsx"`);
    return res.end(await rapports.versExcel(rap));
  }
  if (fmt === 'pdf') {
    try {
      const pdf = await rapports.versPdf(rap);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${nom}.pdf"`);
      return res.end(pdf);
    } catch (e) {
      // Repli : page imprimable (Imprimer > Enregistrer en PDF)
      res.type('html'); return res.send(rapports.versHtml(rap, true));
    }
  }
  res.type('html'); return res.send(rapports.versHtml(rap, fmt === 'imprimer'));
}));

// ======================= Sauvegardes & synchronisation =======================
r.get('/api/sauvegardes', admin, h(() => ({ liste: sauvegarde.listeSauvegardes(), derniere: param('derniere_sauvegarde'), dossier: config.BACKUP_DIR })));
r.post('/api/sauvegardes', admin, h((req) => sauvegarde.sauvegarder(req.utilisateur, 'manuelle')));
r.get('/api/sauvegardes/:fichier', admin, (req, res) => {
  const f = path.basename(req.params.fichier);
  const p = path.join(config.BACKUP_DIR, f);
  if (!/^pointage-.*\.db$/.test(f) || !fs.existsSync(p)) return res.status(404).json({ erreur: 'Introuvable' });
  audit(req.utilisateur, 'TELECHARGEMENT_SAUVEGARDE', 'base', null, { fichier: f });
  res.download(p);
});
r.get('/api/synchro', admin, h(() => synchro.etat()));
r.post('/api/synchro', admin, h(() => synchro.synchroniser()));

module.exports = r;
