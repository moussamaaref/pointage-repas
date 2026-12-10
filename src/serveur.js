'use strict';
const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const config = require('./config');
require('./db');
const sauvegarde = require('./sauvegarde');
const synchro = require('./synchro');

function creerApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });
  app.use(require('./connecteurs')); // en premier : formats propres aux pointeuses (texte, multipart)
  app.use('/api', express.json({ limit: '30mb' }));
  app.use(require('./borne'));
  app.use(require('./api'));
  app.use('/vendor/qrcode.js', (req, res) => res.sendFile(path.join(config.ROOT, 'node_modules/qrcode-generator/dist/qrcode.js')));
  app.use('/vendor/jsQR.js', (req, res) => res.sendFile(path.join(config.ROOT, 'node_modules/jsqr/dist/jsQR.js')));
  app.use(express.static(config.PUBLIC_DIR, { extensions: ['html'], setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
  app.use('/api', (req, res) => res.status(404).json({ erreur: 'Route inconnue' }));
  return app;
}

function adressesLocales() {
  const out = [];
  for (const l of Object.values(os.networkInterfaces())) for (const a of l || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

function demarrer({ port = config.HTTP_PORT, httpsPort = config.HTTPS_PORT, taches = true } = {}) {
  const app = creerApp();
  const serveurs = [];
  return new Promise((resolve, reject) => {
    const s = http.createServer(app);
    s.keepAliveTimeout = 65000;
    s.on('error', reject);
    s.listen(port, '0.0.0.0', () => {
      serveurs.push(s);
      const reel = s.address().port;
      // HTTPS : certificat PEM (cert.pem + cle.pem) ou PFX (cert.pfx + mot de passe dans pfx.txt, créé par l'installation)
      const cert = path.join(config.CERT_DIR, 'cert.pem'), cle = path.join(config.CERT_DIR, 'cle.pem');
      const pfx = path.join(config.CERT_DIR, 'cert.pfx'), pfxMdp = path.join(config.CERT_DIR, 'pfx.txt');
      let tls = null;
      if (fs.existsSync(cert) && fs.existsSync(cle)) tls = { cert: fs.readFileSync(cert), key: fs.readFileSync(cle) };
      else if (fs.existsSync(pfx)) tls = { pfx: fs.readFileSync(pfx), passphrase: fs.existsSync(pfxMdp) ? fs.readFileSync(pfxMdp, 'utf8').trim() : '' };
      if (httpsPort && tls) {
        try {
          const hs = https.createServer(tls, app);
          hs.listen(httpsPort, '0.0.0.0', () => console.log(`HTTPS : https://localhost:${httpsPort}`));
          hs.on('error', (e) => console.error('HTTPS indisponible :', e.message));
          serveurs.push(hs);
        } catch (e) { console.error('Certificat HTTPS invalide :', e.message); }
      }
      if (taches) { sauvegarde.demarrerPlanificateur(); synchro.demarrer(); }
      console.log(`Logiciel de pointage repas démarré : http://localhost:${reel}`);
      for (const ip of adressesLocales()) console.log(`  Réseau local : http://${ip}:${reel}  (bornes : http://${ip}:${reel}/borne)`);
      resolve({ app, port: reel, serveurs, fermer: () => Promise.all(serveurs.map((x) => new Promise((ok) => { x.closeAllConnections?.(); x.close(ok); }))) });
    });
  });
}

if (require.main === module) {
  demarrer().catch((e) => {
    if (e.code === 'EADDRINUSE') { console.log(`Le logiciel est déjà démarré sur le port ${config.HTTP_PORT}.`); process.exit(0); }
    console.error(e); process.exit(1);
  });
  process.on('uncaughtException', (e) => console.error('Erreur :', e));
}

module.exports = { demarrer, creerApp };
