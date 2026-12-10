'use strict';
// Tests de recette automatiques (section 10 du cahier des charges).
// Lance un serveur sur une base temporaire et vérifie chaque critère.
// Usage : node scripts/recette.js
const fs = require('fs');
const os = require('os');
const path = require('path');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'recette-pointage-'));
process.env.POINTAGE_DATA = dossier;

const { demarrer } = require('../src/serveur');
const { db } = require('../src/db');

let base, cookie = '', ok = 0, ko = 0;
const verifier = (cond, libelle, detail = '') => {
  if (cond) { ok++; console.log(`  \x1b[32m✔\x1b[0m ${libelle}`); }
  else { ko++; console.log(`  \x1b[31m✘ ${libelle}\x1b[0m ${detail}`); }
};
async function api(methode, url, corps, entetes = {}) {
  const r = await fetch(base + url, { method: methode, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...entetes }, body: corps ? JSON.stringify(corps) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc && sc.startsWith('sid=')) cookie = sc.split(';')[0];
  const t = r.headers.get('content-type') || '';
  return { status: r.status, corps: t.includes('json') ? await r.json() : await r.text() };
}
const D1 = '2027-03-02', D2 = '2027-03-03'; // mardi, mercredi
const pousser = (cle, valeur, horodatage, extra = {}) => api('POST', '/api/device/push', { cle, valeur, horodatage, ...extra });

(async () => {
  const srv = await demarrer({ port: 0, httpsPort: 0, taches: false });
  base = `http://127.0.0.1:${srv.port}`;
  console.log(`Base de test : ${dossier}\n`);

  await api('POST', '/api/connexion', { login: 'admin', mot_de_passe: 'admin' });
  const ctx = (await api('GET', '/api/contexte')).corps;
  const dej = ctx.services.find((s) => s.code === 'DEJEUNER'), din = ctx.services.find((s) => s.code === 'DINER');
  const ent = (await api('POST', '/api/entreprises', { nom: 'Entreprise Test' })).corps;
  const mk = async (nom, droits, badge, extra = {}) => {
    const c = (await api('POST', '/api/clients', { nom, prenom: 'Test', categorie: 'Employé', entreprise_id: ent.id, droits, ...extra })).corps;
    await api('POST', `/api/clients/${c.id}/identifiants`, { type: 'badge', valeur: badge });
    return c;
  };
  const A = await mk('ALPHA', [dej.id, din.id], 'B-0001');
  const B = await mk('BETA', [dej.id], 'B-0002');
  const C = await mk('GAMMA', [dej.id, din.id], 'B-0003', { date_fin: '2027-01-31' });
  const P1 = (await api('GET', '/api/pointeuses')).corps[0];
  const P2 = (await api('POST', '/api/pointeuses', { nom: 'File 2', type: 'generique' })).corps;

  console.log('Critères de recette');
  let r = await pousser(P1.cle_api, 'B-0001', `${D1} 12:00:00`);
  verifier(r.corps.accepte, 'Premier déjeuner accepté');
  r = await pousser(P1.cle_api, 'B-0001', `${D1} 12:10:00`);
  verifier(!r.corps.accepte && r.corps.code === 'DEJA_SERVI' && /Déjà servi/.test(r.corps.motif), 'Second déjeuner refusé avec le motif « déjà servi »', JSON.stringify(r.corps));
  r = await pousser(P1.cle_api, 'B-0001', `${D1} 19:00:00`);
  verifier(r.corps.accepte, 'Même client accepté au dîner du même jour');
  r = await pousser(P1.cle_api, 'B-0001', `${D2} 12:30:00`);
  verifier(r.corps.accepte, 'Même client accepté au déjeuner du lendemain');

  const [s1, s2] = await Promise.all([pousser(P1.cle_api, 'B-0003', `${D1} 12:00:00`), pousser(P2.cle_api, 'B-0003', `${D1} 12:00:00`)]);
  // GAMMA est expiré ; on teste la simultanéité sur BETA
  const res = await Promise.all([pousser(P1.cle_api, 'B-0002', `${D1} 13:00:00`), pousser(P2.cle_api, 'B-0002', `${D1} 13:00:00`),
    pousser(P1.cle_api, 'B-0002', `${D1} 13:00:01`), pousser(P2.cle_api, 'B-0002', `${D1} 13:00:01`)]);
  const nbAcc = res.filter((x) => x.corps.accepte).length;
  const enBase = db.prepare("SELECT COUNT(*) n FROM pointages WHERE client_id = ? AND service_id = ? AND date_service = ? AND statut = 'accepte'").get(B.id, dej.id, D1).n;
  verifier(nbAcc === 1 && enBase === 1, 'Pointages simultanés sur deux pointeuses : un seul repas', `acceptés=${nbAcc}, en base=${enBase}`);

  r = await pousser(P1.cle_api, 'B-0002', `${D1} 19:30:00`);
  verifier(!r.corps.accepte && r.corps.code === 'SANS_DROIT', 'Client « déjeuner seul » refusé au dîner', r.corps.motif);
  r = await pousser(P1.cle_api, 'B-0001', `${D1} 16:30:00`);
  verifier(!r.corps.accepte && r.corps.code === 'HORS_SERVICE', 'Pointage hors horaire refusé', r.corps.motif);
  verifier(!s1.corps.accepte && s1.corps.code === 'EXPIRE' && !s2.corps.accepte, 'Client à l\'abonnement expiré refusé (RG5)');
  r = await pousser(P1.cle_api, 'INCONNU-999', `${D1} 12:00:00`);
  verifier(!r.corps.accepte && r.corps.code === 'INCONNU', 'Badge inconnu refusé et tracé (RG8)');

  // Coupure de 30 minutes : la borne enregistre en local puis synchronise
  const offline = [];
  for (let i = 0; i < 30; i++) {
    const badge = i % 3 === 0 ? 'B-0001' : 'B-0002';
    offline.push({ uuid: `off-${i}`, valeur: badge, at: `${D2} 13:${String(i).padStart(2, '0')}:00`, decision_locale: i < 2 ? 'accepte' : 'refuse' });
  }
  r = await api('POST', '/api/borne/sync', { pointages: offline }, { 'X-Pointeuse-Cle': P1.cle_api });
  const r2 = await api('POST', '/api/borne/sync', { pointages: offline }, { 'X-Pointeuse-Cle': P1.cle_api }); // renvoi (idempotence)
  const doublons = db.prepare("SELECT COUNT(*) n FROM (SELECT client_id, service_id, date_service FROM pointages WHERE statut='accepte' GROUP BY 1,2,3 HAVING COUNT(*) > 1)").get().n;
  const synchro = db.prepare("SELECT COUNT(*) n FROM pointages WHERE uuid LIKE 'off-%'").get().n;
  verifier(doublons === 0 && synchro === 30 && r2.corps.resultats.length === 30, 'Après coupure de 30 min : aucun double repas, tous les pointages synchronisés', `doublons=${doublons}, synchronisés=${synchro}`);

  const rap = (await api('GET', `/api/rapports/releve_entreprise?mois=2027-03&entreprise_id=${ent.id}`)).corps;
  const totalRapport = rap.sections[0].total.total;
  const totalBase = db.prepare("SELECT COUNT(*) n FROM pointages p JOIN clients c ON c.id = p.client_id WHERE c.entreprise_id = ? AND p.statut = 'accepte' AND p.date_service LIKE '2027-03-%'").get(ent.id).n;
  verifier(totalRapport === totalBase && totalBase > 0, 'Rapport mensuel entreprise = pointages acceptés', `rapport=${totalRapport}, base=${totalBase}`);

  let max = 0;
  for (let i = 0; i < 100; i++) {
    const t = performance.now();
    await pousser(P1.cle_api, i % 2 ? 'B-0001' : 'B-0002', `${D2} 20:00:00`);
    max = Math.max(max, performance.now() - t);
  }
  verifier(max < 2000, `100 pointages consécutifs < 2 s (pire temps : ${max.toFixed(1)} ms)`);

  console.log('\nRègles de gestion complémentaires');
  let dup = false;
  try { db.prepare("INSERT INTO pointages(client_id, service_id, date_service, heure, statut) VALUES (?,?,?,?, 'accepte')").run(A.id, dej.id, D1, `${D1} 12:00:00`); }
  catch (e) { dup = /UNIQUE/.test(e.message); }
  verifier(dup, 'RG1 : contrainte d\'unicité au niveau de la base de données');

  await api('PUT', `/api/services/${din.id}`, { ...din, heure_fin: '00:30' });
  r = await pousser(P1.cle_api, 'B-0001', `${D2} 00:15:00`); // appartient au dîner du 2 mars, déjà servi
  verifier(!r.corps.accepte && r.corps.code === 'DEJA_SERVI' && r.corps.date_service === D1, 'RG3 : dîner après minuit rattaché à la veille', JSON.stringify([r.corps.code, r.corps.date_service]));
  await api('PUT', `/api/services/${din.id}`, { ...din });

  await api('POST', '/api/jours-feries', { date: '2027-03-10', libelle: 'Test' });
  r = await pousser(P1.cle_api, 'B-0001', '2027-03-10 12:00:00');
  verifier(!r.corps.accepte && r.corps.code === 'FERIE', 'Jour férié : pointage impossible');

  const premier = db.prepare("SELECT id FROM pointages WHERE client_id = ? AND service_id = ? AND date_service = ? AND statut = 'accepte'").get(A.id, dej.id, D1);
  r = await api('POST', '/api/pointages/manuel', { client_id: A.id, service_id: dej.id, motif: 'Badge oublié', at: `${D1} 12:40:00` });
  verifier(r.corps.statut === 'refuse' && r.corps.code === 'DEJA_SERVI', 'RG6 : le pointage manuel ne permet jamais un second repas');
  r = await api('POST', '/api/pointages/manuel', { client_id: A.id, service_id: dej.id, motif: '' });
  verifier(r.status === 400, 'RG6 : motif obligatoire pour un pointage manuel');

  await api('POST', '/api/utilisateurs', { login: 'agent1', nom: 'Agent', role: 'agent', mot_de_passe: 'agent123' });
  const cookieAdmin = cookie;
  await api('POST', '/api/connexion', { login: 'agent1', mot_de_passe: 'agent123' });
  r = await api('POST', `/api/pointages/${premier.id}/annuler`, { motif: 'test' });
  verifier(r.status === 403, 'RG7 : un agent ne peut pas annuler un pointage');
  r = await api('POST', '/api/pointages/manuel', { client_id: B.id, motif: 'test' });
  verifier(r.status === 403, 'RG6 : un agent non habilité ne peut pas forcer un pointage');
  cookie = cookieAdmin;
  r = await api('POST', `/api/pointages/${premier.id}/annuler`, { motif: 'Erreur de saisie' });
  const journal = db.prepare("SELECT COUNT(*) n FROM journal_audit WHERE action = 'ANNULATION_POINTAGE' AND entite_id = ?").get(premier.id).n;
  verifier(r.corps.statut === 'annule' && journal === 1, 'RG7 : annulation par l\'administrateur, visible dans le journal d\'audit');

  r = await api('GET', `/api/rapports/jour?du=${D1}&au=${D2}&format=xlsx`);
  verifier(r.status === 200, 'Export Excel');
  const refus = db.prepare("SELECT COUNT(*) n FROM pointages WHERE statut = 'refuse'").get().n;
  verifier(refus > 5, `RG8 : refus enregistrés (${refus})`);

  console.log(`\nRésultat : ${ok} réussis, ${ko} échoués`);
  await srv.fermer();
  db.close();
  try { fs.rmSync(dossier, { recursive: true, force: true }); } catch { /* */ }
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
