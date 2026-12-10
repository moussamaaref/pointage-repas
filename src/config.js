'use strict';
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.POINTAGE_DATA || path.join(ROOT, 'data'));

const config = {
  ROOT,
  DATA_DIR,
  DB_FILE: path.join(DATA_DIR, 'pointage.db'),
  KEY_FILE: path.join(DATA_DIR, 'cle_chiffrement.key'),
  BACKUP_DIR: path.join(DATA_DIR, 'sauvegardes'),
  CERT_DIR: path.join(DATA_DIR, 'certs'),
  TMP_DIR: path.join(DATA_DIR, 'tmp'),
  PUBLIC_DIR: path.join(ROOT, 'public'),
  HTTP_PORT: parseInt(process.env.POINTAGE_PORT || '8080', 10),
  HTTPS_PORT: parseInt(process.env.POINTAGE_HTTPS_PORT || '8443', 10),
  SESSION_HOURS: 12,
};

for (const d of [config.DATA_DIR, config.BACKUP_DIR, config.CERT_DIR, config.TMP_DIR]) {
  fs.mkdirSync(d, { recursive: true });
}

module.exports = config;
