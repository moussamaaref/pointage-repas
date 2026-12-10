'use strict';
const { db, audit } = require('./db');
const sec = require('./securite');
const config = require('./config');
const T = require('./temps');

function lireCookie(req, nom) {
  const h = req.headers.cookie || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === nom) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function utilisateurDeSession(req) {
  const j = lireCookie(req, 'sid') || req.headers['x-session'];
  if (!j) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE jeton = ?').get(j);
  if (!s || s.expire_le < Date.now()) return null;
  const u = db.prepare('SELECT id, login, nom, role, pointage_manuel, langue, actif, doit_changer_mdp FROM utilisateurs WHERE id = ?').get(s.utilisateur_id);
  if (!u || !u.actif) return null;
  // prolongation glissante
  db.prepare('UPDATE sessions SET expire_le = ? WHERE jeton = ?').run(Date.now() + config.SESSION_HOURS * 3600e3, j);
  return { ...u, jeton: j };
}

const echecs = new Map(); // anti force brute simple : login -> {n, jusqua}

function connexion(req, res) {
  const { login, mot_de_passe } = req.body || {};
  const cle = String(login || '').toLowerCase();
  const e = echecs.get(cle);
  if (e && e.jusqua > Date.now()) return res.status(429).json({ erreur: 'Trop de tentatives. Réessayez dans une minute.' });
  const u = db.prepare('SELECT * FROM utilisateurs WHERE login = ?').get(String(login || ''));
  if (!u || !u.actif || !sec.verifierMotDePasse(mot_de_passe, u.mot_de_passe)) {
    const n = (e ? e.n : 0) + 1;
    echecs.set(cle, { n, jusqua: n >= 5 ? Date.now() + 60e3 : 0 });
    audit(null, 'CONNEXION_ECHEC', 'utilisateur', u ? u.id : null, { login });
    return res.status(401).json({ erreur: 'Identifiant ou mot de passe incorrect' });
  }
  echecs.delete(cle);
  const jeton = sec.jeton();
  db.prepare('INSERT INTO sessions(jeton, utilisateur_id, expire_le) VALUES (?,?,?)').run(jeton, u.id, Date.now() + config.SESSION_HOURS * 3600e3);
  db.prepare('DELETE FROM sessions WHERE expire_le < ?').run(Date.now());
  db.prepare('UPDATE utilisateurs SET derniere_connexion = ? WHERE id = ?').run(T.horodatage(new Date()), u.id);
  audit(u, 'CONNEXION', 'utilisateur', u.id);
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${jeton}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${config.SESSION_HOURS * 3600}${secure}`);
  res.json({ id: u.id, login: u.login, nom: u.nom, role: u.role, pointage_manuel: u.pointage_manuel, langue: u.langue, doit_changer_mdp: u.doit_changer_mdp });
}

function deconnexion(req, res) {
  const u = utilisateurDeSession(req);
  if (u) { db.prepare('DELETE FROM sessions WHERE jeton = ?').run(u.jeton); audit(u, 'DECONNEXION', 'utilisateur', u.id); }
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
}

function exiger(...roles) {
  return (req, res, next) => {
    const u = utilisateurDeSession(req);
    if (!u) return res.status(401).json({ erreur: 'Session expirée, veuillez vous reconnecter' });
    if (roles.length && !roles.includes(u.role)) return res.status(403).json({ erreur: 'Accès réservé à l\'administrateur' });
    req.utilisateur = u;
    next();
  };
}

/** Authentification d'une pointeuse / borne par sa clé API. */
function pointeuseDeCle(cle) {
  if (!cle) return null;
  return db.prepare('SELECT * FROM pointeuses WHERE cle_api = ?').get(String(cle)) || null;
}
function exigerPointeuse(req, res, next) {
  const cle = req.headers['x-pointeuse-cle'] || req.query.cle || (req.body && req.body.cle);
  const p = pointeuseDeCle(cle);
  if (!p) return res.status(401).json({ erreur: 'Clé de pointeuse invalide' });
  req.pointeuse = p;
  next();
}

module.exports = { connexion, deconnexion, exiger, utilisateurDeSession, exigerPointeuse, pointeuseDeCle };
