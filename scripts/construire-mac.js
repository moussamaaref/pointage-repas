'use strict';
// =====================================================================
//  Construit l'application macOS installable (Apple Silicon + Intel) :
//    dist/Pointage-repas-macOS-<version>.zip
//      Pointage repas/
//        Pointage repas.app            (serveur + fenêtre du logiciel)
//        Écran de pointage.app         (borne plein écran)
//        Arrêter Pointage repas.app    (arrêt du serveur)
//        LISEZ-MOI.txt
//
//  Fonctionne depuis Windows, macOS ou Linux :  node scripts/construire-mac.js
//  Le moteur Node.js pour macOS est téléchargé depuis nodejs.org (vérifié par SHA-256)
//  et gardé dans build-cache/. Pour travailler hors ligne, déposez-y les fichiers
//  node-vXX-darwin-arm64.tar.gz, node-vXX-darwin-x64.tar.gz et SHASUMS256.txt.
// =====================================================================
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const archiver = require('archiver');

const ROOT = path.resolve(__dirname, '..');
const CACHE = path.join(ROOT, 'build-cache');
const DIST = path.join(ROOT, 'dist');
const MAC = path.join(ROOT, 'mac');
const pkg = require(path.join(ROOT, 'package.json'));
// Node 22 LTS : compatible macOS 11 Big Sur et plus récents (Node 24 exige macOS 13.5)
const NODE_VERSION = process.env.NODE_MAC_VERSION || 'v22.24.0';
const BUNDLE_ID = 'com.pointagerepas.app';
const MACOS_MIN = '11.0';

const log = (m) => console.log(m);
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(DIST, { recursive: true });

// ---------- Téléchargement avec reprise ----------
async function telecharger(nom) {
  const dest = path.join(CACHE, nom);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return dest;
  const url = `https://nodejs.org/dist/${NODE_VERSION}/${nom}`;
  for (let essai = 1; essai <= 5; essai++) {
    try {
      log(`  téléchargement ${url} (essai ${essai})`);
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      fs.writeFileSync(dest + '.part', Buffer.from(await r.arrayBuffer()));
      fs.renameSync(dest + '.part', dest);
      return dest;
    } catch (e) { log(`    échec : ${e.cause ? e.cause.code || e.cause.message : e.message}`); await new Promise((ok) => setTimeout(ok, 3000)); }
  }
  throw new Error(`Téléchargement impossible : ${url}\nTéléchargez-le manuellement dans ${CACHE}`);
}

// ---------- Extraction de bin/node depuis l'archive .tar.gz officielle ----------
function extraireNode(tgz) {
  const tar = zlib.gunzipSync(fs.readFileSync(tgz));
  let pos = 0, nomLong = null;
  while (pos + 512 <= tar.length) {
    const h = tar.subarray(pos, pos + 512);
    if (h.every((b) => b === 0)) break;
    const champ = (d, l) => h.subarray(d, d + l).toString('utf8').replace(/\0.*$/s, '');
    let nom = champ(0, 100); const prefixe = champ(345, 155);
    if (prefixe) nom = prefixe + '/' + nom;
    const taille = parseInt(champ(124, 12).trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    const data = tar.subarray(pos + 512, pos + 512 + taille);
    pos += 512 + Math.ceil(taille / 512) * 512;
    if (type === 'L') { nomLong = data.toString('utf8').replace(/\0.*$/s, ''); continue; }
    if (type === 'x') { const m = /\d+ path=([^\n]+)\n/.exec(data.toString('utf8')); if (m) nomLong = m[1]; continue; }
    if (nomLong) { nom = nomLong; nomLong = null; }
    if ((type === '0' || type === '\0') && /^[^/]+\/bin\/node$/.test(nom)) return Buffer.from(data);
  }
  throw new Error('bin/node introuvable dans ' + tgz);
}

// ---------- Icône .icns (PNG rendus par Chrome / Edge en mode headless) ----------
function navigateur() {
  const c = process.platform === 'win32'
    ? [process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe', process.env['ProgramFiles(x86)'] + '/Microsoft/Edge/Application/msedge.exe', process.env.ProgramFiles + '/Microsoft/Edge/Application/msedge.exe']
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return c.find((p) => p && fs.existsSync(p));
}
function construireIcns() {
  const nav = navigateur();
  if (!nav) { log('  (pas de Chrome/Edge : icône par défaut)'); return null; }
  const svg = fs.readFileSync(path.join(ROOT, 'public/img/icone.svg'), 'utf8');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'icone-'));
  const png = {};
  for (const t of [16, 32, 64, 128, 256, 512, 1024]) {
    // grille Apple : motif sur ~80 % de la surface, marge transparente autour
    const marge = Math.round(t * 0.1);
    const html = path.join(tmp, `i${t}.html`), out = path.join(tmp, `i${t}.png`);
    fs.writeFileSync(html, `<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">
      <div style="width:${t}px;height:${t}px;padding:${marge}px;box-sizing:border-box">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div></body></html>`);
    try {
      execFileSync(nav, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${path.join(tmp, 'profil-' + t)}`, // un profil par rendu (un profil réutilisé bloque Chrome)
        '--default-background-color=00000000', `--window-size=${t},${t}`, `--screenshot=${out}`, require('url').pathToFileURL(html).href], { stdio: 'ignore', timeout: 60000 });
    } catch { /* le fichier est vérifié ci-dessous */ }
    for (let i = 0; i < 30 && !fs.existsSync(out); i++) execFileSync(process.execPath, ['-e', 'setTimeout(()=>{},100)']);
    if (!fs.existsSync(out)) { log('  (rendu de l\'icône impossible : icône par défaut)'); return null; }
    png[t] = fs.readFileSync(out);
  }
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* nettoyage du dossier temporaire : sans gravité */ }
  // Types ICNS acceptant des données PNG (macOS 10.7+)
  const entrees = [['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024],
    ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512]].map(([type, t]) => {
    const tete = Buffer.alloc(8); tete.write(type, 0, 'ascii'); tete.writeUInt32BE(8 + png[t].length, 4);
    return Buffer.concat([tete, png[t]]);
  });
  const corps = Buffer.concat(entrees);
  const tete = Buffer.alloc(8); tete.write('icns', 0, 'ascii'); tete.writeUInt32BE(8 + corps.length, 4);
  return Buffer.concat([tete, corps]);
}

// ---------- Lanceur natif universel (Mach-O arm64 + x86_64) compilé avec Zig ----------
// Sans lui, l'exécutable du .app serait un script : macOS sur Apple Silicon peut alors réclamer Rosetta.
function trouverZig() {
  const exe = process.platform === 'win32' ? 'zig.exe' : 'zig';
  if (process.env.ZIG && fs.existsSync(process.env.ZIG)) return process.env.ZIG;
  for (const d of fs.existsSync(CACHE) ? fs.readdirSync(CACHE) : []) {
    const c = path.join(CACHE, d, exe);
    if (d.startsWith('zig-') && fs.existsSync(c)) return c;
  }
  try { execFileSync(exe, ['version'], { stdio: 'ignore' }); return exe; } catch { return null; }
}
function construireLanceur() {
  const zig = trouverZig();
  if (!zig) { log('  (Zig introuvable : exécutable script, Rosetta pourra être demandé sur Apple Silicon)'); return null; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lanceur-'));
  const tranches = [];
  for (const cible of ['x86_64', 'aarch64']) {
    const out = path.join(tmp, cible);
    execFileSync(zig, ['cc', '-target', `${cible}-macos.${MACOS_MIN}`, '-Os', '-o', out, path.join(MAC, 'lanceur.c')], { stdio: 'inherit' });
    const b = fs.readFileSync(out);
    if (b.readUInt32LE(0) !== 0xfeedfacf) throw new Error('Mach-O 64 bits attendu pour ' + cible);
    tranches.push({ b, cpu: b.readInt32LE(4), sous: b.readInt32LE(8) });
  }
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* nettoyage du dossier temporaire : sans gravité */ }
  // En-tête « fat » (gros-boutiste) + tranches alignées sur 16 Ko
  const ALIGN = 14, pas = 1 << ALIGN;
  const tete = Buffer.alloc(8 + 20 * tranches.length);
  tete.writeUInt32BE(0xcafebabe, 0); tete.writeUInt32BE(tranches.length, 4);
  let pos = pas; const morceaux = [];
  tranches.forEach((t, i) => {
    const o = 8 + 20 * i;
    tete.writeInt32BE(t.cpu, o); tete.writeInt32BE(t.sous, o + 4); tete.writeUInt32BE(pos, o + 8); tete.writeUInt32BE(t.b.length, o + 12); tete.writeUInt32BE(ALIGN, o + 16);
    morceaux.push({ pos, b: t.b }); pos = Math.ceil((pos + t.b.length) / pas) * pas;
  });
  const der = morceaux[morceaux.length - 1];
  const fat = Buffer.alloc(der.pos + der.b.length);
  tete.copy(fat, 0); for (const m of morceaux) m.b.copy(fat, m.pos);
  return fat;
}

// ---------- Info.plist ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const infoPlist = ({ nom, id, exe }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>${esc(nom)}</string>
  <key>CFBundleDisplayName</key><string>${esc(nom)}</string>
  <key>CFBundleIdentifier</key><string>${id}</string>
  <key>CFBundleExecutable</key><string>${exe}</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${pkg.version}</string>
  <key>CFBundleVersion</key><string>${pkg.version}</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleDevelopmentRegion</key><string>fr</string>
  <key>CFBundleLocalizations</key><array><string>fr</string><string>ar</string></array>
  <key>LSArchitecturePriority</key><array><string>arm64</string><string>x86_64</string></array>
  <key>LSMinimumSystemVersion</key><string>${MACOS_MIN}</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.business</string>
  <key>NSHumanReadableCopyright</key><string>Pointage repas</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppleEventsUsageDescription</key><string>Affichage des messages du logiciel de pointage.</string>
  <key>NSLocalNetworkUsageDescription</key><string>Les tablettes et pointeuses du restaurant se connectent à ce Mac par le réseau local.</string>
</dict>
</plist>
`;

// ---------- Fichiers de l'application (sans données, sans éléments Windows) ----------
function fichiersApp() {
  const out = [];
  const parcourir = (rel) => {
    const abs = path.join(ROOT, rel);
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const r = path.posix.join(rel.split(path.sep).join('/'), e.name);
      if (e.isDirectory()) { if (e.name === '.bin' || e.name === '.cache') continue; parcourir(r); }
      else if (e.isFile()) out.push(r);
    }
  };
  for (const d of ['src', 'public', 'node_modules', 'docs']) if (fs.existsSync(path.join(ROOT, d))) parcourir(d);
  out.push('package.json', 'scripts/demo.js', 'scripts/recette.js');
  if (fs.existsSync(path.join(ROOT, 'README.md'))) out.push('README.md');
  return out;
}

(async () => {
  log(`Construction de l'application macOS — Pointage repas ${pkg.version} (Node.js ${NODE_VERSION})`);
  log('1/4 Moteur Node.js pour macOS');
  const sommes = fs.readFileSync(await telecharger('SHASUMS256.txt'), 'utf8');
  const moteurs = {};
  for (const arch of ['arm64', 'x64']) {
    const nom = `node-${NODE_VERSION}-darwin-${arch}.tar.gz`;
    const f = await telecharger(nom);
    const attendu = (new RegExp(`^([0-9a-f]{64})\\s+${nom.replace(/\./g, '\\.')}$`, 'm').exec(sommes) || [])[1];
    const reel = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    if (!attendu || attendu !== reel) throw new Error(`Somme SHA-256 invalide pour ${nom} : supprimez-le de build-cache/ et relancez`);
    moteurs[arch] = extraireNode(f);
    log(`  ${arch} : ${(moteurs[arch].length / 1048576).toFixed(0)} Mo, SHA-256 vérifié`);
  }

  log('2/4 Icône');
  const icns = construireIcns();
  if (icns) log(`  AppIcon.icns : ${(icns.length / 1024).toFixed(0)} Ko`);

  log('   Lanceur natif');
  const lanceur = construireLanceur();
  if (lanceur) log(`  universel arm64 + x86_64 : ${(lanceur.length / 1024).toFixed(0)} Ko`);

  log('3/4 Fichiers de l\'application');
  const fichiers = fichiersApp();
  log(`  ${fichiers.length} fichiers`);

  log('4/4 Archive');
  const sortie = path.join(DIST, `Pointage-repas-macOS-${pkg.version}.zip`);
  const flux = fs.createWriteStream(sortie);
  const zip = archiver('zip', { zlib: { level: 9 } });
  const fin = new Promise((ok, ko) => { flux.on('close', ok); zip.on('error', ko); });
  zip.pipe(flux);
  const BASE = 'Pointage repas';
  const lf = (s) => s.replace(/\r\n/g, '\n');
  const dossier = (p) => zip.append('', { name: p + '/', mode: 0o755 });
  const ajouterApp = (nomApp, id, exe, script, avecMoteur) => {
    const c = `${BASE}/${nomApp}.app/Contents`;
    for (const d of [`${BASE}/${nomApp}.app`, c, `${c}/MacOS`, `${c}/Resources`]) dossier(d);
    zip.append(infoPlist({ nom: nomApp, id, exe }), { name: `${c}/Info.plist`, mode: 0o644 });
    zip.append('APPL????', { name: `${c}/PkgInfo`, mode: 0o644 });
    if (lanceur) {
      zip.append(lanceur, { name: `${c}/MacOS/${exe}`, mode: 0o755 });
      zip.append(lf(script), { name: `${c}/Resources/lanceur.sh`, mode: 0o755 });
    } else zip.append(lf(script), { name: `${c}/MacOS/${exe}`, mode: 0o755 });
    if (icns) zip.append(icns, { name: `${c}/Resources/AppIcon.icns`, mode: 0o644 });
    if (!avecMoteur) return;
    for (const arch of ['arm64', 'x64']) zip.append(moteurs[arch], { name: `${c}/Resources/node/${arch}/node`, mode: 0o755 });
    for (const f of fichiers) zip.file(path.join(ROOT, f), { name: `${c}/Resources/app/${f}`, mode: 0o644 });
  };
  dossier(BASE);
  ajouterApp('Pointage repas', BUNDLE_ID, 'pointage-repas', fs.readFileSync(path.join(MAC, 'pointage-repas.sh'), 'utf8'), true);
  const secondaire = fs.readFileSync(path.join(MAC, 'lanceur-secondaire.sh'), 'utf8');
  ajouterApp('Écran de pointage', BUNDLE_ID + '.borne', 'ecran-pointage', secondaire.replace(/__MODE__/g, 'borne'), false);
  ajouterApp('Arrêter Pointage repas', BUNDLE_ID + '.arret', 'arreter', secondaire.replace(/__MODE__/g, 'arreter'), false);
  zip.append(fs.readFileSync(path.join(MAC, 'LISEZ-MOI.txt'), 'utf8').replace(/\r?\n/g, '\n'), { name: `${BASE}/LISEZ-MOI.txt`, mode: 0o644 });
  await zip.finalize();
  await fin;
  log(`\nTerminé : ${sortie} (${(fs.statSync(sortie).size / 1048576).toFixed(0)} Mo)`);
})().catch((e) => { console.error('\nERREUR : ' + e.message); process.exit(1); });
