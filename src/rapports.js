'use strict';
// Rapports (section 4.5) : repas servis par jour / service / client / catégorie / entreprise,
// historique des refus, relevés mensuels client et entreprise. Exports Excel et PDF.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const ExcelJS = require('exceljs');
const { db, param } = require('./db');
const config = require('./config');
const T = require('./temps');

const L = {
  fr: {
    jour: 'Repas servis par jour', service: 'Repas servis par service', client: 'Repas servis par client',
    categorie: 'Repas servis par catégorie', entreprise: 'Repas servis par entreprise', refus: 'Historique des refus',
    releve_client: 'Relevé mensuel client', releve_entreprise: 'Relevé mensuel entreprise',
    date: 'Date', total: 'Total', montant: 'Montant', client_: 'Client', categorie_: 'Catégorie', entreprise_: 'Entreprise',
    service_: 'Service', heure: 'Heure', pointeuse: 'Pointeuse', motif: 'Motif', repas: 'Repas', tarif: 'Tarif',
    periode: 'Période', du: 'du', au: 'au', edite: 'Édité le', detail: 'Détail des repas', resume: 'Récapitulatif',
    manuel: 'Manuel', oui: 'Oui', non: '', sans: '(sans)', telephone: 'Téléphone', identifiant: 'Identifiant',
  },
  ar: {
    jour: 'الوجبات المقدمة حسب اليوم', service: 'الوجبات المقدمة حسب الخدمة', client: 'الوجبات المقدمة حسب الزبون',
    categorie: 'الوجبات المقدمة حسب الفئة', entreprise: 'الوجبات المقدمة حسب المؤسسة', refus: 'سجل الرفض',
    releve_client: 'الكشف الشهري للزبون', releve_entreprise: 'الكشف الشهري للمؤسسة',
    date: 'التاريخ', total: 'المجموع', montant: 'المبلغ', client_: 'الزبون', categorie_: 'الفئة', entreprise_: 'المؤسسة',
    service_: 'الخدمة', heure: 'الساعة', pointeuse: 'جهاز التسجيل', motif: 'السبب', repas: 'الوجبات', tarif: 'السعر',
    periode: 'الفترة', du: 'من', au: 'إلى', edite: 'حُرّر في', detail: 'تفاصيل الوجبات', resume: 'ملخص',
    manuel: 'يدوي', oui: 'نعم', non: '', sans: '(بدون)', telephone: 'الهاتف', identifiant: 'المعرف',
  },
};

const nomService = (s, lang) => (lang === 'ar' && s.nom_ar ? s.nom_ar : s.nom);
const services = () => db.prepare('SELECT * FROM services ORDER BY ordre, id').all();

function bornes(q) {
  if (q.mois) {
    const [y, m] = q.mois.split('-').map(Number);
    const fin = new Date(y, m, 0).getDate();
    return { du: `${q.mois}-01`, au: `${q.mois}-${String(fin).padStart(2, '0')}` };
  }
  const auj = T.dateLocale(new Date());
  return { du: q.du || auj, au: q.au || q.du || auj };
}

function filtres(q, alias = 'p') {
  const w = [`${alias}.date_service BETWEEN @du AND @au`];
  const p = bornes(q);
  if (q.service_id) { w.push(`${alias}.service_id = @service_id`); p.service_id = Number(q.service_id); }
  if (q.entreprise_id) { w.push('c.entreprise_id = @entreprise_id'); p.entreprise_id = Number(q.entreprise_id); }
  if (q.categorie) { w.push('c.categorie = @categorie'); p.categorie = q.categorie; }
  if (q.client_id) { w.push(`${alias}.client_id = @client_id`); p.client_id = Number(q.client_id); }
  return { where: w.join(' AND '), params: p };
}

/** Tableau croisé : regroupement × service (comptage des pointages acceptés). */
function croise(q, lang, cleGroupe, exprGroupe, libelleGroupe, extraCols = []) {
  const sv = services();
  const { where, params } = filtres(q);
  const rows = db.prepare(`
    SELECT ${exprGroupe} AS groupe, ${extraCols.map((c) => `${c.expr} AS ${c.cle}`).concat(['']).join(', ')}
           p.service_id, COUNT(*) AS n
    FROM pointages p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN entreprises e ON e.id = c.entreprise_id
    WHERE p.statut = 'accepte' AND ${where}
    GROUP BY groupe, p.service_id ORDER BY groupe`).all(params);
  const map = new Map();
  for (const r of rows) {
    const k = r.groupe == null ? '' : r.groupe;
    if (!map.has(k)) {
      const l = { [cleGroupe]: k === '' ? L[lang].sans : k, total: 0, montant: 0 };
      for (const c of extraCols) l[c.cle] = r[c.cle];
      for (const s of sv) l['s' + s.id] = 0;
      map.set(k, l);
    }
    const l = map.get(k);
    l['s' + r.service_id] = r.n; l.total += r.n;
    const s = sv.find((x) => x.id === r.service_id);
    l.montant += r.n * (s ? s.tarif : 0);
  }
  const lignes = [...map.values()];
  const colonnes = [{ cle: cleGroupe, libelle: libelleGroupe }, ...extraCols.map((c) => ({ cle: c.cle, libelle: c.libelle })),
    ...sv.map((s) => ({ cle: 's' + s.id, libelle: nomService(s, lang), type: 'nombre' })),
    { cle: 'total', libelle: L[lang].total, type: 'nombre' }];
  const avecMontant = sv.some((s) => s.tarif > 0);
  if (avecMontant) colonnes.push({ cle: 'montant', libelle: `${L[lang].montant} (${param('devise')})`, type: 'monnaie' });
  const total = { [cleGroupe]: L[lang].total };
  for (const c of colonnes) if (c.type) total[c.cle] = lignes.reduce((a, l) => a + (l[c.cle] || 0), 0);
  return { colonnes, lignes, total };
}

function detailRepas(q, lang, avecClient) {
  const { where, params } = filtres(q);
  const lignes = db.prepare(`
    SELECT p.date_service AS date, substr(p.heure, 12, 5) AS heure, s.nom AS service, s.nom_ar AS service_ar,
           c.nom || ' ' || c.prenom AS client, po.nom AS pointeuse, p.manuel
    FROM pointages p JOIN clients c ON c.id = p.client_id LEFT JOIN services s ON s.id = p.service_id
    LEFT JOIN pointeuses po ON po.id = p.pointeuse_id
    WHERE p.statut = 'accepte' AND ${where} ORDER BY p.date_service, p.heure`).all(params)
    .map((r) => ({ ...r, service: lang === 'ar' && r.service_ar ? r.service_ar : r.service, manuel: r.manuel ? L[lang].oui : '' }));
  const colonnes = [{ cle: 'date', libelle: L[lang].date }, { cle: 'heure', libelle: L[lang].heure }];
  if (avecClient) colonnes.push({ cle: 'client', libelle: L[lang].client_ });
  colonnes.push({ cle: 'service', libelle: L[lang].service_ }, { cle: 'pointeuse', libelle: L[lang].pointeuse }, { cle: 'manuel', libelle: L[lang].manuel });
  return { titre: L[lang].detail, colonnes, lignes };
}

function generer(type, q, lang = 'fr') {
  const l = L[lang] || L.fr; lang = L[lang] ? lang : 'fr';
  const b = bornes(q);
  const rapport = { type, titre: l[type] || type, restaurant: param('nom_restaurant'), periode: `${l.du} ${b.du} ${l.au} ${b.au}`, lang, sections: [] };
  switch (type) {
    case 'jour': rapport.sections.push(croise(q, lang, 'groupe', 'p.date_service', l.date)); break;
    case 'service': {
      const sv = services(); const { where, params } = filtres(q);
      const rows = db.prepare(`SELECT p.service_id, COUNT(*) n FROM pointages p LEFT JOIN clients c ON c.id = p.client_id
        WHERE p.statut = 'accepte' AND ${where} GROUP BY p.service_id`).all(params);
      const lignes = sv.map((s) => { const n = (rows.find((r) => r.service_id === s.id) || { n: 0 }).n; return { service: nomService(s, lang), repas: n, tarif: s.tarif, montant: n * s.tarif }; });
      rapport.sections.push({ colonnes: [{ cle: 'service', libelle: l.service_ }, { cle: 'repas', libelle: l.repas, type: 'nombre' }, { cle: 'tarif', libelle: l.tarif, type: 'monnaie' }, { cle: 'montant', libelle: l.montant, type: 'monnaie' }],
        lignes, total: { service: l.total, repas: lignes.reduce((a, x) => a + x.repas, 0), montant: lignes.reduce((a, x) => a + x.montant, 0) } });
      break;
    }
    case 'client': rapport.sections.push(croise(q, lang, 'groupe', "c.nom || ' ' || c.prenom || ' #' || c.id", l.client_,
      [{ cle: 'categorie', expr: 'c.categorie', libelle: l.categorie_ }, { cle: 'entreprise', expr: 'e.nom', libelle: l.entreprise_ }])); break;
    case 'categorie': rapport.sections.push(croise(q, lang, 'groupe', 'c.categorie', l.categorie_)); break;
    case 'entreprise': rapport.sections.push(croise(q, lang, 'groupe', 'e.nom', l.entreprise_)); break;
    case 'refus': {
      const { where, params } = filtres(q);
      const lignes = db.prepare(`
        SELECT p.heure, COALESCE(c.nom || ' ' || c.prenom, '—') AS client, COALESCE(s.nom, '—') AS service, s.nom_ar AS service_ar,
               COALESCE(po.nom, '—') AS pointeuse, p.motif, p.identifiant_apercu AS identifiant
        FROM pointages p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN services s ON s.id = p.service_id
        LEFT JOIN pointeuses po ON po.id = p.pointeuse_id
        WHERE p.statut = 'refuse' AND ${where.replace('p.date_service BETWEEN @du AND @au', "substr(p.heure,1,10) BETWEEN @du AND @au")}
        ORDER BY p.heure DESC`).all(params).map((r) => ({ ...r, service: lang === 'ar' && r.service_ar ? r.service_ar : r.service }));
      rapport.sections.push({ colonnes: [{ cle: 'heure', libelle: l.date }, { cle: 'client', libelle: l.client_ }, { cle: 'identifiant', libelle: l.identifiant },
        { cle: 'service', libelle: l.service_ }, { cle: 'pointeuse', libelle: l.pointeuse }, { cle: 'motif', libelle: l.motif }], lignes, total: { heure: `${l.total} : ${lignes.length}` } });
      break;
    }
    case 'releve_client': {
      const c = db.prepare('SELECT c.*, e.nom entreprise FROM clients c LEFT JOIN entreprises e ON e.id = c.entreprise_id WHERE c.id = ?').get(Number(q.client_id));
      if (!c) throw Object.assign(new Error('Choisissez un client'), { status: 400 });
      rapport.sous_titre = `${c.nom} ${c.prenom}${c.entreprise ? ' — ' + c.entreprise : ''}${c.categorie ? ' — ' + c.categorie : ''}`;
      rapport.sections.push({ titre: l.resume, ...croise(q, lang, 'groupe', "c.nom || ' ' || c.prenom", l.client_) });
      rapport.sections.push(detailRepas(q, lang, false));
      break;
    }
    case 'releve_entreprise': {
      const e = db.prepare('SELECT * FROM entreprises WHERE id = ?').get(Number(q.entreprise_id));
      if (!e) throw Object.assign(new Error('Choisissez une entreprise'), { status: 400 });
      rapport.sous_titre = `${e.nom}${e.contact ? ' — ' + e.contact : ''}`;
      rapport.sections.push({ titre: l.resume, ...croise(q, lang, 'groupe', "c.nom || ' ' || c.prenom || ' #' || c.id", l.client_, [{ cle: 'categorie', expr: 'c.categorie', libelle: l.categorie_ }]) });
      rapport.sections.push(detailRepas(q, lang, true));
      break;
    }
    default: throw Object.assign(new Error('Type de rapport inconnu'), { status: 400 });
  }
  rapport.edite = `${l.edite} ${T.horodatage(new Date()).slice(0, 16)}`;
  return rapport;
}

// ---------------- Exports ----------------
const fmt = (v, type) => (v == null ? '' : type === 'monnaie' ? Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(v));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function versExcel(r) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Logiciel de pointage repas';
  const ws = wb.addWorksheet((r.titre || 'Rapport').slice(0, 31).replace(/[\\/?*[\]:]/g, ' '), { views: [{ rightToLeft: r.lang === 'ar' }] });
  ws.addRow([r.restaurant]).font = { bold: true, size: 14 };
  ws.addRow([r.titre]).font = { bold: true, size: 12 };
  if (r.sous_titre) ws.addRow([r.sous_titre]);
  ws.addRow([r.periode]);
  ws.addRow([r.edite]);
  for (const s of r.sections) {
    ws.addRow([]);
    if (s.titre) ws.addRow([s.titre]).font = { bold: true };
    const h = ws.addRow(s.colonnes.map((c) => c.libelle));
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } }; });
    for (const l of s.lignes) ws.addRow(s.colonnes.map((c) => (c.type ? Number(l[c.cle] || 0) : l[c.cle] == null ? '' : l[c.cle])));
    if (s.total) { const t = ws.addRow(s.colonnes.map((c) => (s.total[c.cle] == null ? '' : s.total[c.cle]))); t.font = { bold: true }; }
  }
  ws.columns.forEach((col, i) => { col.width = i === 0 ? 30 : 18; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function versHtml(r, impressionAuto = false) {
  const rtl = r.lang === 'ar';
  const sections = r.sections.map((s) => `
    ${s.titre ? `<h3>${esc(s.titre)}</h3>` : ''}
    <table><thead><tr>${s.colonnes.map((c) => `<th>${esc(c.libelle)}</th>`).join('')}</tr></thead>
    <tbody>${s.lignes.map((l) => `<tr>${s.colonnes.map((c) => `<td class="${c.type ? 'n' : ''}">${esc(fmt(l[c.cle], c.type))}</td>`).join('')}</tr>`).join('')}</tbody>
    ${s.total ? `<tfoot><tr>${s.colonnes.map((c) => `<td class="${c.type ? 'n' : ''}">${esc(fmt(s.total[c.cle], c.type))}</td>`).join('')}</tr></tfoot>` : ''}
    </table>`).join('');
  return `<!doctype html><html lang="${r.lang}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(r.titre)}</title>
<style>
 @page { size: A4; margin: 14mm; }
 body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #1b1f24; font-size: 11px; }
 header { border-bottom: 2px solid #1f4e79; margin-bottom: 10px; padding-bottom: 6px; }
 h1 { font-size: 18px; margin: 0; color: #1f4e79 } h2 { font-size: 14px; margin: 4px 0 } h3 { font-size: 12px; margin: 14px 0 4px }
 .meta { color: #555 } table { width: 100%; border-collapse: collapse; margin-top: 6px; }
 th { background: #1f4e79; color: #fff; text-align: start; padding: 5px; } td { padding: 4px 5px; border-bottom: 1px solid #ddd; }
 tfoot td { font-weight: bold; border-top: 2px solid #1f4e79; } td.n { text-align: end; font-variant-numeric: tabular-nums; }
 tr { page-break-inside: avoid; }
</style></head><body>
<header><h1>${esc(r.restaurant)}</h1><h2>${esc(r.titre)}</h2>
${r.sous_titre ? `<div><b>${esc(r.sous_titre)}</b></div>` : ''}<div class="meta">${esc(r.periode)} · ${esc(r.edite)}</div></header>
${sections}
${impressionAuto ? '<script>window.onload=()=>window.print()</script>' : ''}
</body></html>`;
}

function cheminEdge() {
  // macOS : navigateurs Chromium dans /Applications ou ~/Applications
  const mac = (nom, exe) => ['/Applications', path.join(require('os').homedir(), 'Applications')].map((d) => path.join(d, `${nom}.app/Contents/MacOS/${exe}`));
  const c = [
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe'),
    ...(process.platform === 'darwin' ? [...mac('Google Chrome', 'Google Chrome'), ...mac('Microsoft Edge', 'Microsoft Edge'),
      ...mac('Brave Browser', 'Brave Browser'), ...mac('Chromium', 'Chromium')] : []),
    ...(process.platform === 'linux' ? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'] : []),
  ].filter(Boolean);
  return c.find((p) => fs.existsSync(p)) || null;
}

/** PDF via le moteur d'impression d'Edge/Chrome (rendu correct de l'arabe, droite à gauche). */
function lancerImpression(edge, html, pdf) {
  return new Promise((resolve) => {
    execFile(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-pdf-header-footer',
      `--user-data-dir=${path.join(config.TMP_DIR, 'edge-profil')}`, `--print-to-pdf=${pdf}`, require('url').pathToFileURL(html).href],
    { timeout: 60000, windowsHide: true }, async () => {
      for (let i = 0; i < 20 && !fs.existsSync(pdf); i++) await new Promise((ok) => setTimeout(ok, 100));
      resolve(fs.existsSync(pdf));
    });
  });
}

async function versPdf(r) {
  const edge = cheminEdge();
  if (!edge) throw new Error(process.platform === 'darwin' ? 'Google Chrome ou Microsoft Edge est nécessaire pour générer le PDF (utilisez « Imprimer » puis « Enregistrer au format PDF »)' : 'Microsoft Edge introuvable pour générer le PDF');
  const id = Date.now() + '-' + Math.random().toString(36).slice(2);
  const html = path.join(config.TMP_DIR, `r-${id}.html`);
  const pdf = path.join(config.TMP_DIR, `r-${id}.pdf`);
  fs.writeFileSync(html, versHtml(r), 'utf8');
  try {
    // Le premier lancement (création du profil Edge) peut échouer : on réessaie.
    for (let essai = 0; essai < 3; essai++) {
      if (await lancerImpression(edge, html, pdf)) {
        await new Promise((ok) => setTimeout(ok, 150));
        return fs.readFileSync(pdf);
      }
    }
    throw new Error('Échec de la génération PDF');
  } finally { fs.rm(html, () => {}); fs.rm(pdf, () => {}); }
}

module.exports = { generer, versExcel, versPdf, versHtml };
