// Écran de pointage (borne) : lecteur de badge USB / lecteur QR (mode clavier), caméra QR,
// affichage vert / rouge avec nom et photo, signal sonore, mode hors ligne avec synchronisation.
'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const dateLocale = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const horodatage = (d) => `${dateLocale(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const minutes = (h) => { const m = /^(\d{1,2}):(\d{2})/.exec(h || ''); return m ? +m[1] * 60 + +m[2] : null; };
const ajouterJours = (ds, n) => { const [y, m, j] = ds.split('-').map(Number); return dateLocale(new Date(y, m - 1, j + n, 12)); };
const jourSemaine = (ds) => { const [y, m, j] = ds.split('-').map(Number); return new Date(y, m - 1, j, 12).getDay(); };
function uuid() {
  const b = new Uint8Array(16); crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const AVATAR = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#2b3d4a"/><circle cx="20" cy="15" r="7" fill="#7d8f9c"/><path d="M6 38c2-9 8-13 14-13s12 4 14 13z" fill="#7d8f9c"/></svg>');

// ---------- Configuration de la borne (clé de la pointeuse) ----------
const paramHash = new URLSearchParams(location.hash.slice(1));
if (paramHash.get('cle')) { localStorage.setItem('borne_cle', paramHash.get('cle')); history.replaceState(null, '', location.pathname); }
const CLE = localStorage.getItem('borne_cle');
const K = (n) => `borne_${n}_${CLE}`;

const S = {
  info: null, enLigne: true, cache: JSON.parse(localStorage.getItem(K('cache')) || 'null'),
  file: JSON.parse(localStorage.getItem(K('file')) || '[]'), mesUuids: new Set(), minuterie: null, dernier: { v: null, t: 0 }, duree: 4,
};
const sauverFile = () => { localStorage.setItem(K('file'), JSON.stringify(S.file)); majFile(); };

function configurer(message) {
  $('#scene').innerHTML = `<form class="config" id="f-config">
    <label for="c-cle"><span>Clé de la pointeuse / <bdi lang="ar">مفتاح الجهاز</bdi></span></label>
    <input id="c-cle" required autocomplete="off" aria-describedby="c-aide">
    <div class="aide" id="c-aide" ${message ? 'role="alert"' : ''}>${message ? message : 'Administration &gt; Pointeuses &gt; Raccordement / <bdi lang="ar">الإدارة &gt; أجهزة التسجيل &gt; الربط</bdi>'}</div>
    <button>OK</button></form>`;
  $('#c-cle').focus();
  $('#f-config').onsubmit = (e) => { e.preventDefault(); localStorage.setItem('borne_cle', $('#c-cle').value.trim()); location.reload(); };
}

async function appel(methode, url, corps, delai = 2500) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), delai);
  try {
    const r = await fetch(url, { method: methode, signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'X-Pointeuse-Cle': CLE }, body: corps ? JSON.stringify(corps) : undefined });
    if (r.status === 401) { const e = new Error('cle'); e.cle = true; throw e; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(tm); }
}

function majEtat() {
  const e = $('#etat');
  e.className = 'etat' + (S.enLigne ? '' : ' off');
  e.innerHTML = `<span class="point" aria-hidden="true"></span>${S.enLigne ? 'En ligne / <bdi lang="ar">متصل</bdi>' : 'Hors ligne / <bdi lang="ar">دون اتصال</bdi>'}`;
}
function majFile() { $('#file').textContent = S.file.length ? `${S.file.length} pointage(s) à synchroniser / في انتظار المزامنة` : ''; }

// ---------- Écran d'attente ----------
function attente() {
  document.body.className = '';
  const i = S.info;
  const svc = i && i.service ? `${icone('utensils', 48)}${esc(i.service.nom)} — <bdi lang="ar">${esc(i.service.nom_ar || '')}</bdi>` : i && i.ferie ? `${icone('calendar', 48)}Jour férié — <bdi lang="ar">يوم عطلة</bdi>` : i && !i.ouvert ? `${icone('ban', 48)}Fermé — <bdi lang="ar">مغلق</bdi>` : `${icone('clock', 48)}Hors service — <bdi lang="ar">خارج أوقات الخدمة</bdi>`;
  $('#scene').innerHTML = `<div class="attente"><div class="heure" id="h"></div><div class="service">${svc}</div>
    <div class="consigne">${icone('scan-line', 56)}<div><span>Présentez votre badge</span><span lang="ar" dir="rtl">قدّم شارتك</span></div></div></div>`;
  horloge();
}
function horloge() { const h = $('#h'); if (h) { const d = new Date(); h.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`; } }
setInterval(horloge, 1000);

// ---------- Affichage du résultat ----------
let audio;
function bip(ok) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const notes = ok ? [[880, 0, 0.12], [1320, 0.14, 0.18]] : [[200, 0, 0.7]];
    for (const [f, debut, duree] of notes) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = ok ? 'sine' : 'square'; o.frequency.value = f; g.gain.value = ok ? 0.3 : 0.15;
      o.connect(g); g.connect(audio.destination); o.start(audio.currentTime + debut); o.stop(audio.currentTime + debut + duree);
    }
  } catch { /* */ }
}
function afficher(r) {
  clearTimeout(S.minuterie);
  const ok = r.statut === 'accepte';
  document.body.className = ok ? 'ok' : 'ko';
  bip(ok);
  const c = r.client;
  const motifAr = window.MOTIFS.ar[r.code] || '';
  $('#scene').innerHTML = `<div class="resultat"><img alt="" src="${c && c.photo ? c.photo : AVATAR}">
    <div><div class="verdict">${icone(ok ? 'circle-check' : 'circle-x', 112)}<span>${ok ? 'ACCEPTÉ' : 'REFUSÉ'}</span></div><div class="verdict-ar" lang="ar" dir="rtl">${ok ? 'مقبول' : 'مرفوض'}</div>
      <div class="client">${c ? esc(`${c.nom} ${c.prenom}`) : ''}</div>
      <div class="motif">${esc(r.motif || '')}${motifAr ? `<br><span lang="ar" dir="rtl">${esc(motifAr)}</span>` : ''}</div>
      <div class="detail">${r.heure ? esc(r.heure.slice(11, 16)) : ''}${r.service ? ' — ' +  `${esc(r.service.nom)} / <bdi lang="ar" dir="rtl">${esc(r.service.nom_ar || '')}</bdi>` : ''}${r.hors_ligne ? ' — hors ligne / <bdi lang="ar" dir="rtl">دون اتصال</bdi>' : ''}</div></div></div>`;
  // Annonce vocale dédiée (l'horloge de l'écran d'attente n'est plus annoncée chaque minute)
  $('#annonce').textContent = `${ok ? 'Accepté' : 'Refusé'}. ${c ? `${c.nom} ${c.prenom}. ` : ''}${r.motif || ''}`;
  S.minuterie = setTimeout(attente, (S.duree || 4) * 1000);
}

/** Message non bloquant (la borne continue de lire les badges). */
function message(texte) {
  const m = $('#message');
  m.innerHTML = `${icone('triangle-alert', 28)}<span></span><button type="button" aria-label="Fermer / إغلاق">${icone('x', 24)}</button>`;
  m.querySelector('span').textContent = texte;
  m.querySelector('button').onclick = () => m.classList.add('cache');
  m.classList.remove('cache');
  clearTimeout(message.t); message.t = setTimeout(() => m.classList.add('cache'), 15000);
}

// ---------- Contrôle local (mode hors ligne) : mêmes règles que le serveur ----------
function decisionLocale(valeur, at) {
  const ca = S.cache;
  const base = { statut: 'refuse', heure: horodatage(at), hors_ligne: true };
  if (!ca) return { ...base, code: 'INCONNU', motif: 'Données hors ligne indisponibles' };
  if (/^RP1\./i.test(valeur)) return { ...base, code: 'QR_INVALIDE', motif: 'QR code indisponible hors ligne' };
  const hash = SHA.hmacHex(ca.cle_index, String(valeur).trim().toUpperCase());
  const ident = ca.identifiants.find((i) => i.h === hash);
  if (!ident) return { ...base, code: 'INCONNU', motif: 'Identifiant inconnu' };
  const cl = ca.clients.find((x) => x.id === ident.c);
  if (!cl) return { ...base, code: 'INCONNU', motif: 'Identifiant inconnu' };
  const client = { nom: cl.nom, prenom: cl.prenom };
  const fin = minutes(ca.heure_fin_journee) || 0;
  let date = dateLocale(at); let sec = at.getHours() * 3600 + at.getMinutes() * 60 + at.getSeconds();
  if (sec < fin * 60) { date = ajouterJours(date, -1); sec += 86400; }
  let service = null;
  for (const s of ca.services) {
    let d = minutes(s.heure_debut), f = minutes(s.heure_fin);
    if (d < fin) { d += 1440; f += 1440; } else if (f <= d) f += 1440;
    if (sec >= d * 60 && sec <= f * 60 + 59) { service = s; break; }
  }
  const r = { ...base, client, service, date_service: date };
  if (!cl.actif) return { ...r, code: 'DESACTIVE', motif: 'Client désactivé' };
  if (cl.date_debut && date < cl.date_debut) return { ...r, code: 'NON_COMMENCE', motif: 'Abonnement pas encore commencé' };
  if (cl.date_fin && date > cl.date_fin) return { ...r, code: 'EXPIRE', motif: 'Abonnement expiré' };
  if (ca.feries.some((f) => f.date === date)) return { ...r, code: 'FERIE', motif: 'Jour férié : pas de service' };
  if (!ca.jours_ouverture.includes(jourSemaine(date))) return { ...r, code: 'FERME', motif: 'Restaurant fermé ce jour' };
  if (!service) return { ...r, code: 'HORS_SERVICE', motif: 'Hors horaire de service' };
  if (!cl.droits.includes(service.id)) return { ...r, code: 'SANS_DROIT', motif: 'Pas de droit à ce service' };
  const cleRepas = `${cl.id}|${service.id}|${date}`;
  const servisLocaux = S.file.filter((x) => x.decision_locale === 'accepte').map((x) => x.cle_repas);
  if (ca.servis.includes(cleRepas) || servisLocaux.includes(cleRepas)) return { ...r, code: 'DEJA_SERVI', motif: 'Déjà servi' };
  return { ...r, statut: 'accepte', code: 'OK', motif: 'Bon appétit', cle_repas: cleRepas };
}

// ---------- Pointage ----------
async function pointer(valeur) {
  valeur = String(valeur || '').trim();
  if (!valeur) return;
  const now = Date.now();
  if (S.dernier.v === valeur && now - S.dernier.t < 2500) return; // double lecture du même badge
  S.dernier = { v: valeur, t: now };
  const id = uuid(); const at = new Date();
  S.mesUuids.add(id);
  if (S.enLigne) {
    try {
      const r = await appel('POST', '/api/borne/pointer', { valeur, uuid: id }, 1500);
      afficher(r);
      return;
    } catch (e) {
      if (e.cle) return configurer('Clé invalide / <bdi lang="ar">مفتاح غير صالح</bdi>');
      S.enLigne = false; majEtat();
    }
  }
  // Hors ligne : décision locale puis mise en file pour synchronisation (même uuid => jamais compté deux fois)
  const d = decisionLocale(valeur, at);
  S.file.push({ uuid: id, valeur, at: horodatage(at), decision_locale: d.statut, cle_repas: d.cle_repas || null });
  sauverFile();
  afficher(d);
}

async function synchroniser() {
  if (!S.file.length) return;
  try {
    const lot = S.file.slice(0, 200);
    const r = await appel('POST', '/api/borne/sync', { pointages: lot.map(({ uuid: u, valeur, at, decision_locale }) => ({ uuid: u, valeur, at, decision_locale })) }, 15000);
    const faits = new Set(r.resultats.filter((x) => !x.erreur).map((x) => x.uuid));
    S.file = S.file.filter((x) => !faits.has(x.uuid));
    sauverFile();
    S.enLigne = true; majEtat();
    if (S.file.length) synchroniser(); else rafraichirCache();
  } catch { S.enLigne = false; majEtat(); }
}

async function rafraichirInfo() {
  try {
    S.info = await appel('GET', '/api/borne/info');
    S.duree = S.info.duree_affichage;
    $('#restaurant').textContent = S.info.restaurant; $('#pointeuse').textContent = S.info.pointeuse.nom;
    document.title = `${S.info.restaurant} — ${S.info.pointeuse.nom}`;
    if (!S.enLigne) { S.enLigne = true; majEtat(); }
    if (!document.body.className) attente();
    if (S.file.length) synchroniser();
  } catch (e) {
    if (e.cle) return configurer('Clé invalide / <bdi lang="ar">مفتاح غير صالح</bdi>');
    S.enLigne = false; majEtat();
    if (!S.info && S.cache) { if (!document.body.className) attente(); }
  }
}
async function rafraichirCache() {
  try {
    S.cache = await appel('GET', '/api/borne/cache', null, 15000);
    localStorage.setItem(K('cache'), JSON.stringify(S.cache));
  } catch { /* on garde le dernier cache */ }
}

// ---------- Saisie : lecteur de badge USB / lecteur QR en mode clavier ----------
let tampon = '', dernierCar = 0;
document.addEventListener('keydown', (e) => {
  if (e.target && e.target.id === 'c-cle') return;
  if (e.key === 'Enter') { const v = tampon; tampon = ''; e.preventDefault(); pointer(v); return; }
  if (e.key.length === 1) {
    if (Date.now() - dernierCar > 1500) tampon = '';
    tampon += e.key; dernierCar = Date.now();
  }
});

// ---------- Caméra QR (QR dynamique sur téléphone) ----------
let flux = null;
$('#b-camera').onclick = async () => {
  const v = $('#camera');
  if (flux) { flux.getTracks().forEach((x) => x.stop()); flux = null; v.classList.add('cache'); return; }
  try {
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
    v.srcObject = flux; await v.play(); v.classList.remove('cache');
    const cv = document.createElement('canvas'); const ctx = cv.getContext('2d', { willReadFrequently: true });
    const boucle = () => {
      if (!flux) return;
      if (v.readyState === v.HAVE_ENOUGH_DATA) {
        cv.width = v.videoWidth; cv.height = v.videoHeight; ctx.drawImage(v, 0, 0);
        const code = jsQR(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
        if (code && code.data) pointer(code.data);
      }
      setTimeout(boucle, 250);
    };
    boucle();
  } catch (e) { message('Caméra indisponible (HTTPS requis sur le réseau) / الكاميرا غير متاحة — ' + e.message); }
};
$('#b-plein').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

// ---------- Flux temps réel : résultats des pointeuses physiques (ZKTeco, Hikvision…) ----------
function ecouter() {
  const es = new EventSource('/api/borne/evenements?cle=' + encodeURIComponent(CLE));
  es.addEventListener('pointage', (ev) => { const d = JSON.parse(ev.data); if (!S.mesUuids.has(d.uuid)) afficher(d); });
}

// ---------- Démarrage ----------
$('#logo').innerHTML = icone('utensils', 22);
$('#b-camera').innerHTML = `${icone('qr-code', 20)}<span>QR caméra / <bdi lang="ar">كاميرا QR</bdi></span>`;
$('#b-plein').innerHTML = `${icone('maximize', 20)}<span>Plein écran / <bdi lang="ar">ملء الشاشة</bdi></span>`;
if (!CLE) configurer();
else {
  majEtat(); majFile(); attente();
  rafraichirInfo().then(rafraichirCache);
  ecouter();
  setInterval(rafraichirInfo, 5000);
  setInterval(rafraichirCache, 120000);
  setInterval(synchroniser, 10000);
}
