'use strict';
// Chiffrement des données personnelles (photos, empreintes, identifiants) — loi 18-07
// et hachage des mots de passe.
const crypto = require('crypto');
const fs = require('fs');
const config = require('./config');

function chargerCle() {
  if (!fs.existsSync(config.KEY_FILE)) {
    fs.writeFileSync(config.KEY_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return Buffer.from(fs.readFileSync(config.KEY_FILE, 'utf8').trim(), 'hex');
}
const CLE = chargerCle();
// Sous-clés dérivées : une pour le chiffrement, une pour l'index de recherche des identifiants.
const CLE_CHIFFREMENT = crypto.createHmac('sha256', CLE).update('chiffrement').digest();
const CLE_INDEX = crypto.createHmac('sha256', CLE).update('index-identifiants').digest();

/** Chiffre un Buffer ou une chaîne (AES-256-GCM). Retourne un Buffer iv|tag|données. */
function chiffrer(donnees) {
  if (donnees == null) return null;
  const buf = Buffer.isBuffer(donnees) ? donnees : Buffer.from(String(donnees), 'utf8');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', CLE_CHIFFREMENT, iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

function dechiffrer(blob) {
  if (!blob) return null;
  const b = Buffer.from(blob);
  const d = crypto.createDecipheriv('aes-256-gcm', CLE_CHIFFREMENT, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}
const dechiffrerTexte = (blob) => { const b = dechiffrer(blob); return b ? b.toString('utf8') : null; };

/** Normalise la valeur lue par un lecteur (badge, ID empreinte…). */
function normaliserValeur(v) {
  return String(v == null ? '' : v).trim().toUpperCase();
}

/** Empreinte de recherche (HMAC) : permet de retrouver un identifiant sans le stocker en clair. */
function hacherIdentifiant(valeur) {
  return crypto.createHmac('sha256', CLE_INDEX).update(normaliserValeur(valeur)).digest('hex');
}
/** Clé d'index transmise aux bornes pour le mode hors ligne (calcul du même HMAC côté navigateur). */
const cleIndexHex = () => CLE_INDEX.toString('hex');

function masquer(valeur) {
  const v = normaliserValeur(valeur);
  if (v.length <= 4) return '•'.repeat(Math.max(0, v.length - 1)) + v.slice(-1);
  return '•'.repeat(v.length - 4) + v.slice(-4);
}

function hacherMotDePasse(mdp) {
  const sel = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(mdp), sel, 64);
  return `scrypt$${sel.toString('hex')}$${h.toString('hex')}`;
}
function verifierMotDePasse(mdp, stocke) {
  try {
    const [, selHex, hHex] = String(stocke).split('$');
    const h = crypto.scryptSync(String(mdp), Buffer.from(selHex, 'hex'), 64);
    return crypto.timingSafeEqual(h, Buffer.from(hHex, 'hex'));
  } catch { return false; }
}

const jeton = (n = 32) => crypto.randomBytes(n).toString('hex');

// ---- QR code dynamique : RP1.<id identifiant>.<compteur>.<signature> ----
const QR_PERIODE = 30; // secondes
function signatureQr(secretHex, id, compteur) {
  return crypto.createHmac('sha256', Buffer.from(secretHex, 'hex')).update(`${id}.${compteur}`).digest('hex').slice(0, 16);
}
function analyserQrDynamique(texte) {
  const m = /^RP1\.(\d+)\.(\d+)\.([0-9a-f]{16})$/i.exec(String(texte).trim());
  if (!m) return null;
  return { id: Number(m[1]), compteur: Number(m[2]), sig: m[3].toLowerCase() };
}
function verifierQrDynamique(qr, secretHex, maintenant = Date.now()) {
  const actuel = Math.floor(maintenant / 1000 / QR_PERIODE);
  if (Math.abs(actuel - qr.compteur) > 2) return false; // validité ~1 min 30 maximum
  const attendu = signatureQr(secretHex, qr.id, qr.compteur);
  return crypto.timingSafeEqual(Buffer.from(attendu), Buffer.from(qr.sig));
}

module.exports = {
  chiffrer, dechiffrer, dechiffrerTexte, hacherIdentifiant, normaliserValeur, masquer, cleIndexHex,
  hacherMotDePasse, verifierMotDePasse, jeton, analyserQrDynamique, verifierQrDynamique, QR_PERIODE,
};
