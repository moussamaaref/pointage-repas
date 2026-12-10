'use strict';
// Sauvegarde automatique quotidienne de la base, conservation 30 jours (section 4.6 / 7).
const fs = require('fs');
const path = require('path');
const { db, param, audit } = require('./db');
const config = require('./config');
const T = require('./temps');

function listeSauvegardes() {
  return fs.readdirSync(config.BACKUP_DIR)
    .filter((f) => /^pointage-.*\.db$/.test(f))
    .map((f) => { const s = fs.statSync(path.join(config.BACKUP_DIR, f)); return { fichier: f, taille: s.size, date: T.horodatage(s.mtime) }; })
    .sort((a, b) => b.fichier.localeCompare(a.fichier));
}

function sauvegarder(utilisateur = null, motif = 'auto') {
  const d = new Date();
  const nom = `pointage-${T.dateLocale(d)}_${T.heureLocale(d).replace(/:/g, '')}.db`;
  const dest = path.join(config.BACKUP_DIR, nom);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  // Copie de la clé de chiffrement à côté (indispensable pour relire photos/identifiants)
  const cleCopie = path.join(config.BACKUP_DIR, 'cle_chiffrement.key');
  if (!fs.existsSync(cleCopie)) fs.copyFileSync(config.KEY_FILE, cleCopie);

  // Copie secondaire (dossier synchronisé cloud : OneDrive, Google Drive, NAS…)
  const copie = param('sauvegarde_dossier_copie');
  let copieOk = null;
  if (copie) {
    try { fs.mkdirSync(copie, { recursive: true }); fs.copyFileSync(dest, path.join(copie, nom)); copieOk = true; }
    catch (e) { copieOk = false; console.error('Copie de sauvegarde impossible :', e.message); }
  }
  purger();
  db.prepare("INSERT INTO parametres(cle, valeur) VALUES('derniere_sauvegarde', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur").run(T.horodatage(d));
  audit(utilisateur, 'SAUVEGARDE', 'base', null, { fichier: nom, motif, copie_secondaire: copieOk });
  return { fichier: nom, copie_secondaire: copieOk };
}

function purger() {
  const jours = Number(param('sauvegarde_retention_jours')) || 30;
  const limite = Date.now() - jours * 86400e3;
  for (const f of fs.readdirSync(config.BACKUP_DIR)) {
    if (!/^pointage-.*\.db$/.test(f)) continue;
    const p = path.join(config.BACKUP_DIR, f);
    if (fs.statSync(p).mtimeMs < limite) fs.rmSync(p);
  }
  const copie = param('sauvegarde_dossier_copie');
  if (copie && fs.existsSync(copie)) {
    for (const f of fs.readdirSync(copie)) {
      if (!/^pointage-.*\.db$/.test(f)) continue;
      const p = path.join(copie, f);
      try { if (fs.statSync(p).mtimeMs < limite) fs.rmSync(p); } catch { /* ignore */ }
    }
  }
}

/** Planificateur : une sauvegarde par jour à l'heure paramétrée (ou au démarrage si celle du jour manque). */
function demarrerPlanificateur() {
  const verifier = () => {
    try {
      const auj = T.dateLocale(new Date());
      const derniere = param('derniere_sauvegarde') || '';
      const heure = param('sauvegarde_heure') || '23:45';
      const maintenant = T.heureLocale(new Date()).slice(0, 5);
      const faiteAujourdhui = derniere.startsWith(auj);
      const hier = T.ajouterJours(auj, -1);
      if (!faiteAujourdhui && (maintenant >= heure || !derniere.startsWith(hier))) sauvegarder(null, 'auto');
    } catch (e) { console.error('Sauvegarde automatique échouée :', e.message); }
  };
  setTimeout(verifier, 10000);
  return setInterval(verifier, 60000);
}

module.exports = { sauvegarder, listeSauvegardes, demarrerPlanificateur };
