'use strict';
// Intégration des pointeuses du marché (section 6). La décision accepté / refusé est toujours
// prise par le logiciel (moteur.js), jamais par l'appareil.
//  - Mode « push » HTTP générique (toute pointeuse ou script capable d'appeler une URL)
//  - ZKTeco : protocole ADMS / iclock (push)
//  - Hikvision : notifications d'événements ISAPI (HTTP listening)
//  - Suprema BioStar 2 : webhook d'événements
// Le résultat est diffusé en temps réel à l'écran de borne associé à la pointeuse.
const express = require('express');
const { db, audit } = require('./db');
const moteur = require('./moteur');
const sec = require('./securite');
const T = require('./temps');
const { pointeuseDeCle } = require('./auth');

const router = express.Router();
const texte = express.text({ type: () => true, limit: '5mb' });

function resultatCourt(r) {
  return { accepte: r.accepte, statut: r.statut, code: r.code, motif: r.motif, heure: r.heure, date_service: r.date_service,
    service: r.service && r.service.nom, client: r.client ? `${r.client.nom} ${r.client.prenom}`.trim() : null };
}

// ---------- Push HTTP générique ----------
// POST /api/device/push  {cle, valeur, type?, horodatage?, uuid?}   ou   GET /api/device/push?cle=..&valeur=..
function pushGenerique(req, res) {
  const src = { ...req.query, ...(typeof req.body === 'object' ? req.body : {}) };
  const p = pointeuseDeCle(src.cle || req.headers['x-pointeuse-cle']);
  if (!p) return res.status(401).json({ erreur: 'Clé de pointeuse invalide' });
  const valeur = src.valeur || src.badge || src.card || src.user_id;
  if (!valeur) return res.status(400).json({ erreur: 'valeur manquante' });
  if (req.ip) db.prepare('UPDATE pointeuses SET adresse_ip = ? WHERE id = ?').run(req.ip.replace('::ffff:', ''), p.id);
  const r = moteur.pointer({ valeur, type: src.type, pointeuse_id: p.id, at: src.horodatage, uuid: src.uuid });
  res.json(resultatCourt(r));
}
router.get('/api/device/push', pushGenerique);
router.post('/api/device/push', express.json(), express.urlencoded({ extended: false }), pushGenerique);

// ---------- ZKTeco ADMS / iclock ----------
function pointeuseZk(req) {
  const sn = String(req.query.SN || '').trim();
  if (!sn) return null;
  let p = db.prepare('SELECT * FROM pointeuses WHERE numero_serie = ?').get(sn);
  if (!p) {
    // Nouvel appareil : enregistré inactif, l'administrateur doit l'activer.
    db.prepare(`INSERT INTO pointeuses(nom, type, numero_serie, cle_api, actif, adresse_ip) VALUES (?, 'zkteco', ?, ?, 0, ?)`)
      .run(`ZKTeco ${sn}`, sn, sec.jeton(12), (req.ip || '').replace('::ffff:', ''));
    p = db.prepare('SELECT * FROM pointeuses WHERE numero_serie = ?').get(sn);
    audit(null, 'POINTEUSE_DETECTEE', 'pointeuse', p.id, { numero_serie: sn });
  }
  db.prepare('UPDATE pointeuses SET derniere_connexion = ?, adresse_ip = ? WHERE id = ?')
    .run(T.horodatage(new Date()), (req.ip || '').replace('::ffff:', ''), p.id);
  return p;
}

router.get('/iclock/cdata', (req, res) => {
  const p = pointeuseZk(req);
  res.type('text/plain');
  if (!p) return res.send('OK');
  res.send([`GET OPTION FROM: ${p.numero_serie}`, 'ATTLOGStamp=None', 'OPERLOGStamp=9999', 'ATTPHOTOStamp=None',
    'ErrorDelay=30', 'Delay=5', 'TransTimes=00:00;14:05', 'TransInterval=1', 'TransFlag=TransData AttLog',
    'TimeZone=1', 'Realtime=1', 'Encrypt=None'].join('\n'));
});

const VERIF_ZK = { 0: 'badge', 1: 'empreinte', 2: 'badge', 4: 'badge', 15: 'visage' };
router.post('/iclock/cdata', texte, (req, res) => {
  const p = pointeuseZk(req);
  res.type('text/plain');
  if (!p || String(req.query.table || '').toUpperCase() !== 'ATTLOG') return res.send('OK');
  let n = 0;
  for (const ligne of String(req.body || '').split(/\r?\n/)) {
    const c = ligne.split('\t');
    if (c.length < 2 || !c[0].trim()) continue;
    const pin = c[0].trim();
    // uuid déterministe : un relevé renvoyé par l'appareil n'est jamais compté deux fois
    const uuid = `zk-${p.numero_serie}-${pin}-${c[1].trim()}`;
    if (p.actif) moteur.pointer({ valeur: pin, type: VERIF_ZK[Number(c[3])] || 'empreinte', pointeuse_id: p.id, at: c[1].trim(), uuid });
    n++;
  }
  res.send(`OK: ${n}`);
});
router.get('/iclock/getrequest', (req, res) => { pointeuseZk(req); res.type('text/plain').send('OK'); });
router.post('/iclock/devicecmd', texte, (req, res) => res.type('text/plain').send('OK'));

// ---------- Hikvision (ISAPI, notification HTTP d'événements de contrôle d'accès) ----------
function extraireJson(corps) {
  const s = String(corps || '');
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i < 0 || j < i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch { return null; }
}
router.post('/api/device/hikvision', texte, (req, res) => {
  const p = pointeuseDeCle(req.query.cle);
  if (!p) return res.status(401).send('cle');
  const ev = extraireJson(req.body);
  const ace = ev && ev.AccessControllerEvent;
  const valeur = ace && (ace.employeeNoString || ace.employeeNo || ace.cardNo);
  if (valeur) {
    const type = ace.currentVerifyMode && /face/i.test(ace.currentVerifyMode) ? 'visage' : ace.cardNo && !ace.employeeNoString ? 'badge' : 'empreinte';
    const uuid = ace.serialNo != null ? `hik-${p.id}-${ace.serialNo}` : undefined;
    moteur.pointer({ valeur: String(valeur), type, pointeuse_id: p.id, at: ev.dateTime ? new Date(ev.dateTime) : undefined, uuid });
  } else {
    db.prepare('UPDATE pointeuses SET derniere_connexion = ? WHERE id = ?').run(T.horodatage(new Date()), p.id);
  }
  res.status(200).send('OK');
});

// ---------- Suprema BioStar 2 (webhook) ----------
router.post('/api/device/suprema', express.json({ limit: '2mb' }), (req, res) => {
  const p = pointeuseDeCle(req.query.cle);
  if (!p) return res.status(401).json({ erreur: 'cle' });
  const evs = Array.isArray(req.body) ? req.body : [req.body];
  const out = [];
  for (const ev of evs) {
    const u = ev && (ev.user_id && (ev.user_id.user_id || ev.user_id) || ev.card_id || ev.userId);
    if (!u || typeof u === 'object') continue;
    const r = moteur.pointer({ valeur: String(u), type: 'empreinte', pointeuse_id: p.id, at: ev.datetime ? new Date(ev.datetime) : undefined, uuid: ev.id ? `sup-${p.id}-${ev.id}` : undefined });
    out.push(resultatCourt(r));
  }
  res.json({ ok: true, resultats: out });
});

module.exports = router;
