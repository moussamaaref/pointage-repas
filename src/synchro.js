'use strict';
// Synchronisation vers le cloud (section 9) : le poste local reste la référence et fonctionne
// sans internet ; dès que la connexion revient, les pointages non encore envoyés sont transmis.
const { db, param } = require('./db');
const T = require('./temps');

let etat = { derniere_tentative: null, dernier_succes: null, en_attente: 0, erreur: null };

async function synchroniser() {
  const url = param('sync_url');
  etat.en_attente = db.prepare('SELECT COUNT(*) n FROM pointages WHERE synchro_cloud = 0').get().n;
  if (!url) { etat.erreur = null; return etat; }
  etat.derniere_tentative = T.horodatage(new Date());
  try {
    for (;;) {
      const lot = db.prepare(`
        SELECT p.id, p.uuid, p.client_id, c.nom, c.prenom, c.categorie, e.nom AS entreprise, p.service_id, s.code AS service,
               p.date_service, p.heure, p.pointeuse_id, po.nom AS pointeuse, p.statut, p.code_motif, p.motif, p.manuel,
               p.agent_id, p.hors_ligne, p.annule_le, p.motif_annulation
        FROM pointages p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN entreprises e ON e.id = c.entreprise_id
        LEFT JOIN services s ON s.id = p.service_id LEFT JOIN pointeuses po ON po.id = p.pointeuse_id
        WHERE p.synchro_cloud = 0 ORDER BY p.id LIMIT 500`).all();
      if (!lot.length) break;
      const rep = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${param('sync_jeton') || ''}` },
        body: JSON.stringify({ restaurant: param('nom_restaurant'), pointages: lot }),
        signal: AbortSignal.timeout(15000),
      });
      if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
      const ids = lot.map((r) => r.id);
      db.prepare(`UPDATE pointages SET synchro_cloud = 1 WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
    }
    etat.dernier_succes = T.horodatage(new Date());
    etat.erreur = null;
  } catch (e) {
    etat.erreur = e.message; // pas d'internet : on réessaiera, rien n'est perdu
  }
  etat.en_attente = db.prepare('SELECT COUNT(*) n FROM pointages WHERE synchro_cloud = 0').get().n;
  return etat;
}

function demarrer() {
  let enCours = false;
  return setInterval(async () => {
    if (enCours) return; enCours = true;
    try { await synchroniser(); } finally { enCours = false; }
  }, 60000);
}

module.exports = { synchroniser, demarrer, etat: () => etat };
