'use strict';
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');
const sec = require('./securite');

const db = new DatabaseSync(config.DB_FILE);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
`);

db.exec(`
CREATE TABLE IF NOT EXISTS entreprises (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL UNIQUE,
  contact TEXT, telephone TEXT, email TEXT, adresse TEXT,
  actif INTEGER NOT NULL DEFAULT 1,
  cree_le TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  matricule TEXT,
  nom TEXT NOT NULL,
  prenom TEXT NOT NULL DEFAULT '',
  telephone TEXT,
  photo BLOB,                          -- chiffrée (AES-256-GCM)
  categorie TEXT,
  entreprise_id INTEGER REFERENCES entreprises(id),
  date_debut TEXT,                     -- début d'abonnement (YYYY-MM-DD)
  date_fin TEXT,                       -- fin d'abonnement
  actif INTEGER NOT NULL DEFAULT 1,
  cree_le TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  modifie_le TEXT
);
CREATE INDEX IF NOT EXISTS ix_clients_nom ON clients(nom, prenom);
CREATE INDEX IF NOT EXISTS ix_clients_ent ON clients(entreprise_id);

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  nom TEXT NOT NULL,
  nom_ar TEXT,
  heure_debut TEXT NOT NULL,           -- HH:MM
  heure_fin TEXT NOT NULL,             -- HH:MM (peut être après minuit)
  tarif REAL NOT NULL DEFAULT 0,       -- prix unitaire pour la facturation (optionnel)
  ordre INTEGER NOT NULL DEFAULT 0,
  actif INTEGER NOT NULL DEFAULT 1
);

-- Droits du client par service (droit_dejeuner / droit_diner, extensible à tout nouveau service)
CREATE TABLE IF NOT EXISTS client_droits (
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  PRIMARY KEY (client_id, service_id)
);

CREATE TABLE IF NOT EXISTS identifiants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('badge','empreinte','visage','qr')),
  valeur_hash TEXT NOT NULL UNIQUE,    -- HMAC de la valeur (recherche)
  valeur_chiffree BLOB,                -- valeur / gabarit chiffré
  apercu TEXT,                         -- valeur masquée pour l'affichage
  cree_le TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_ident_client ON identifiants(client_id);

CREATE TABLE IF NOT EXISTS pointeuses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  emplacement TEXT,
  type TEXT NOT NULL DEFAULT 'tablette',  -- tablette, zkteco, hikvision, suprema, generique
  adresse_ip TEXT,
  numero_serie TEXT UNIQUE,
  cle_api TEXT NOT NULL UNIQUE,
  actif INTEGER NOT NULL DEFAULT 1,
  derniere_connexion TEXT
);

CREATE TABLE IF NOT EXISTS utilisateurs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nom TEXT NOT NULL,
  mot_de_passe TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','agent')),
  pointage_manuel INTEGER NOT NULL DEFAULT 0,  -- agent habilité à forcer un pointage (RG6)
  langue TEXT NOT NULL DEFAULT 'fr',
  actif INTEGER NOT NULL DEFAULT 1,
  doit_changer_mdp INTEGER NOT NULL DEFAULT 0,
  derniere_connexion TEXT,
  cree_le TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  jeton TEXT PRIMARY KEY,
  utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
  expire_le INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pointages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT UNIQUE,                    -- idempotence (synchronisation hors ligne)
  client_id INTEGER REFERENCES clients(id),
  service_id INTEGER REFERENCES services(id),
  date_service TEXT,                   -- journée de service (RG3)
  heure TEXT NOT NULL,                 -- horodatage local YYYY-MM-DD HH:MM:SS
  pointeuse_id INTEGER REFERENCES pointeuses(id),
  statut TEXT NOT NULL CHECK (statut IN ('accepte','refuse','annule')),
  code_motif TEXT,
  motif TEXT,
  manuel INTEGER NOT NULL DEFAULT 0,
  agent_id INTEGER REFERENCES utilisateurs(id),
  identifiant_type TEXT,
  identifiant_apercu TEXT,
  hors_ligne INTEGER NOT NULL DEFAULT 0,
  annule_par INTEGER REFERENCES utilisateurs(id),
  annule_le TEXT,
  motif_annulation TEXT,
  synchro_cloud INTEGER NOT NULL DEFAULT 0
);
-- Contrainte clé (RG1) : un seul pointage ACCEPTÉ par client, service et journée de service.
CREATE UNIQUE INDEX IF NOT EXISTS un_repas_par_service
  ON pointages (client_id, service_id, date_service)
  WHERE statut = 'accepte';
CREATE INDEX IF NOT EXISTS ix_pointages_date ON pointages(date_service, service_id, statut);
CREATE INDEX IF NOT EXISTS ix_pointages_heure ON pointages(heure);
CREATE INDEX IF NOT EXISTS ix_pointages_client ON pointages(client_id, date_service);
CREATE INDEX IF NOT EXISTS ix_pointages_sync ON pointages(synchro_cloud);

CREATE TABLE IF NOT EXISTS jours_feries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  libelle TEXT
);

CREATE TABLE IF NOT EXISTS journal_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  utilisateur_id INTEGER,
  utilisateur_login TEXT,
  action TEXT NOT NULL,
  entite TEXT,
  entite_id INTEGER,
  details TEXT
);
CREATE INDEX IF NOT EXISTS ix_audit_date ON journal_audit(date);

CREATE TABLE IF NOT EXISTS parametres (
  cle TEXT PRIMARY KEY,
  valeur TEXT
);
`);

// ---------- Paramètres ----------
const PARAMS_DEFAUT = {
  nom_restaurant: 'Restaurant',
  heure_fin_journee: '03:00',          // RG3 : un pointage avant cette heure appartient à la veille
  jours_ouverture: '[0,1,2,3,4,5,6]',   // 0 = dimanche … 6 = samedi
  categories: '["Abonné","Employé","Étudiant","Visiteur"]',
  duree_affichage_borne: '4',           // secondes
  sauvegarde_heure: '23:45',
  sauvegarde_retention_jours: '30',
  sauvegarde_dossier_copie: '',         // ex. dossier OneDrive/Google Drive (synchro cloud)
  sync_url: '',                         // URL de synchronisation cloud (HTTPS)
  sync_jeton: '',
  devise: 'DA',
};

function param(cle) {
  const r = db.prepare('SELECT valeur FROM parametres WHERE cle = ?').get(cle);
  return r ? r.valeur : PARAMS_DEFAUT[cle];
}
function setParam(cle, valeur) {
  db.prepare('INSERT INTO parametres(cle, valeur) VALUES(?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur')
    .run(cle, valeur == null ? '' : String(valeur));
}
function tousParams() {
  const res = { ...PARAMS_DEFAUT };
  for (const r of db.prepare('SELECT cle, valeur FROM parametres').all()) res[r.cle] = r.valeur;
  return res;
}

// ---------- Données initiales ----------
function initialiser() {
  const n = db.prepare('SELECT COUNT(*) n FROM utilisateurs').get().n;
  if (n === 0) {
    db.prepare(`INSERT INTO utilisateurs(login, nom, mot_de_passe, role, pointage_manuel, doit_changer_mdp)
                VALUES ('admin', 'Administrateur', ?, 'admin', 1, 1)`).run(sec.hacherMotDePasse('admin'));
  }
  if (db.prepare('SELECT COUNT(*) n FROM services').get().n === 0) {
    const ins = db.prepare('INSERT INTO services(code, nom, nom_ar, heure_debut, heure_fin, ordre) VALUES (?,?,?,?,?,?)');
    ins.run('DEJEUNER', 'Déjeuner', 'الغداء', '11:30', '15:00', 1);
    ins.run('DINER', 'Dîner', 'العشاء', '18:30', '22:00', 2);
  }
  if (db.prepare('SELECT COUNT(*) n FROM pointeuses').get().n === 0) {
    db.prepare(`INSERT INTO pointeuses(nom, emplacement, type, cle_api) VALUES ('Poste principal', 'Entrée', 'tablette', ?)`)
      .run(sec.jeton(12));
  }
}
initialiser();

/** Exécute fn dans une transaction. */
function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* ignore */ } throw e; }
}

function audit(utilisateur, action, entite, entiteId, details) {
  db.prepare(`INSERT INTO journal_audit(utilisateur_id, utilisateur_login, action, entite, entite_id, details)
              VALUES (?,?,?,?,?,?)`).run(
    utilisateur ? utilisateur.id : null,
    utilisateur ? utilisateur.login : 'système',
    action, entite || null, entiteId == null ? null : Number(entiteId),
    details == null ? null : (typeof details === 'string' ? details : JSON.stringify(details)));
}

module.exports = { db, param, setParam, tousParams, transaction, audit, PARAMS_DEFAUT };
