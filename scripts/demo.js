'use strict';
// Ajoute des données de démonstration (entreprises, clients avec badges, pointages du jour).
// Usage : node scripts/demo.js   (à n'utiliser que sur une base de test)
const { db, audit } = require('../src/db');
const sec = require('../src/securite');
const moteur = require('../src/moteur');
const T = require('../src/temps');

const ents = ['Sonelgaz Agence Centre', 'Université - Résidence A', 'Clinique El Amel'];
const entIds = ents.map((nom) => {
  const e = db.prepare('SELECT id FROM entreprises WHERE nom = ?').get(nom);
  return e ? e.id : Number(db.prepare('INSERT INTO entreprises(nom, contact, telephone) VALUES (?,?,?)').run(nom, 'Service RH', '021 00 00 00').lastInsertRowid);
});
const services = db.prepare('SELECT * FROM services ORDER BY ordre').all();
const noms = [['BENALI', 'Karim'], ['HADJ', 'Amina'], ['BOUZID', 'Yacine'], ['MEZIANE', 'Sara'], ['KACI', 'Mohamed'], ['SAIDI', 'Nadia'],
  ['TOUATI', 'Riad'], ['CHERIF', 'Lina'], ['BRAHIMI', 'Walid'], ['AMRANI', 'Imane'], ['ZERROUKI', 'Samir'], ['LARBI', 'Meriem']];
const cats = ['Employé', 'Étudiant', 'Abonné'];
noms.forEach(([nom, prenom], i) => {
  const badge = `DEMO${String(i + 1).padStart(4, '0')}`;
  if (db.prepare('SELECT 1 FROM identifiants WHERE valeur_hash = ?').get(sec.hacherIdentifiant(badge))) return;
  const id = Number(db.prepare('INSERT INTO clients(nom, prenom, telephone, categorie, entreprise_id, date_debut, date_fin) VALUES (?,?,?,?,?,?,?)')
    .run(nom, prenom, `05${String(50000000 + i * 1234567).slice(0, 8)}`, cats[i % 3], entIds[i % 3], '2026-01-01', i === 11 ? '2026-06-30' : '2027-12-31').lastInsertRowid);
  for (const s of services) if (!(i % 5 === 4 && s.code === 'DINER')) db.prepare('INSERT INTO client_droits VALUES (?,?)').run(id, s.id);
  db.prepare("INSERT INTO identifiants(client_id, type, valeur_hash, valeur_chiffree, apercu) VALUES (?, 'badge', ?, ?, ?)")
    .run(id, sec.hacherIdentifiant(badge), sec.chiffrer(badge), sec.masquer(badge));
});
const p = db.prepare('SELECT id FROM pointeuses ORDER BY id LIMIT 1').get();
const auj = T.dateLocale(new Date());
for (let i = 1; i <= 9; i++) moteur.pointer({ valeur: `DEMO${String(i).padStart(4, '0')}`, pointeuse_id: p.id, at: `${auj} 12:${String(i * 4).padStart(2, '0')}:00` });
moteur.pointer({ valeur: 'DEMO0002', pointeuse_id: p.id, at: `${auj} 12:50:00` });
moteur.pointer({ valeur: 'DEMO0012', pointeuse_id: p.id, at: `${auj} 12:51:00` });
moteur.pointer({ valeur: 'INCONNU1', pointeuse_id: p.id, at: `${auj} 12:52:00` });
audit(null, 'DONNEES_DEMO', null, null);
console.log('Données de démonstration ajoutées. Badges : DEMO0001 à DEMO0012');
