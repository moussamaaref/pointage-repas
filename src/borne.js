'use strict';
// API de l'écran de pointage (tablette + lecteur de badge USB / QR, ou écran associé à une pointeuse).
const express = require('express');
const { db, param, tousParams } = require('./db');
const moteur = require('./moteur');
const sec = require('./securite');
const T = require('./temps');
const { abonner } = require('./evenements');
const { exigerPointeuse, pointeuseDeCle } = require('./auth');

const r = express.Router();

r.get('/api/borne/info', exigerPointeuse, (req, res) => {
  const ctx = moteur.contexteService(new Date());
  db.prepare('UPDATE pointeuses SET derniere_connexion = ? WHERE id = ?').run(T.horodatage(new Date()), req.pointeuse.id);
  res.json({
    pointeuse: { id: req.pointeuse.id, nom: req.pointeuse.nom, actif: req.pointeuse.actif },
    restaurant: param('nom_restaurant'),
    duree_affichage: Number(param('duree_affichage_borne')) || 4,
    maintenant: Date.now(),
    date_service: ctx.dateService,
    service: ctx.service ? { id: ctx.service.id, nom: ctx.service.nom, nom_ar: ctx.service.nom_ar, heure_debut: ctx.service.heure_debut, heure_fin: ctx.service.heure_fin } : null,
    ferie: ctx.ferie, ouvert: ctx.ouvert,
  });
});

r.post('/api/borne/pointer', exigerPointeuse, express.json(), (req, res) => {
  try {
    const out = moteur.pointer({ valeur: req.body.valeur, type: req.body.type, pointeuse_id: req.pointeuse.id, uuid: req.body.uuid });
    res.json(out);
  } catch (e) { console.error(e); res.status(500).json({ erreur: e.message }); }
});

/**
 * Données pour le contrôle local en mode hors ligne : identifiants (sous forme d'empreinte HMAC, jamais en clair),
 * droits, validité, services, jours fériés et repas déjà servis. Aucune photo n'est transmise.
 */
r.get('/api/borne/cache', exigerPointeuse, (req, res) => {
  const p = tousParams();
  const ctx = moteur.contexteService(new Date());
  const clients = db.prepare(`SELECT c.id, c.nom, c.prenom, c.actif, c.date_debut, c.date_fin, c.categorie,
      (SELECT group_concat(service_id) FROM client_droits d WHERE d.client_id = c.id) AS droits FROM clients c`).all()
    .map((c) => ({ ...c, droits: c.droits ? String(c.droits).split(',').map(Number) : [] }));
  const identifiants = db.prepare("SELECT valeur_hash AS h, client_id AS c FROM identifiants WHERE type <> 'qr'").all();
  const servis = db.prepare(`SELECT client_id || '|' || service_id || '|' || date_service AS k FROM pointages
      WHERE statut = 'accepte' AND date_service >= ?`).all(T.ajouterJours(ctx.dateService, -1)).map((x) => x.k);
  res.json({
    genere_le: Date.now(),
    cle_index: sec.cleIndexHex(),
    heure_fin_journee: p.heure_fin_journee,
    jours_ouverture: JSON.parse(p.jours_ouverture),
    services: db.prepare('SELECT id, code, nom, nom_ar, heure_debut, heure_fin, actif, ordre FROM services WHERE actif = 1 ORDER BY ordre, id').all(),
    feries: db.prepare('SELECT date, libelle FROM jours_feries WHERE date >= ?').all(T.ajouterJours(ctx.dateService, -1)),
    clients, identifiants, servis,
  });
});

/** Synchronisation des pointages effectués hors ligne : rejoués dans l'ordre avec leur heure d'origine. */
r.post('/api/borne/sync', exigerPointeuse, express.json({ limit: '5mb' }), (req, res) => {
  const items = Array.isArray(req.body.pointages) ? req.body.pointages : [];
  const resultats = [];
  for (const it of items.sort((a, b) => (a.at || 0) - (b.at || 0))) {
    try {
      const out = moteur.pointer({ valeur: it.valeur, pointeuse_id: req.pointeuse.id, at: it.at, uuid: it.uuid, hors_ligne: true });
      const conflit = it.decision_locale === 'accepte' && out.statut !== 'accepte' && !out.deja_traite;
      if (conflit) {
        db.prepare("UPDATE pointages SET motif = motif || ' (conflit : accepté hors ligne)' WHERE id = ?").run(out.id);
      }
      resultats.push({ uuid: it.uuid, statut: out.statut, motif: out.motif, conflit });
    } catch (e) { resultats.push({ uuid: it.uuid, erreur: e.message }); }
  }
  res.json({ resultats });
});

/** Flux temps réel des pointages de CETTE pointeuse (pour l'écran placé à côté d'une pointeuse ZKTeco/Hikvision…). */
r.get('/api/borne/evenements', (req, res) => {
  const p = pointeuseDeCle(req.query.cle);
  if (!p) return res.status(401).end();
  abonner(req, res, (type, d) => type === 'pointage' && d.pointeuse && d.pointeuse.id === p.id);
});

module.exports = r;
