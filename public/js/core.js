// Noyau de l'interface : API, traduction, thème, fenêtres, panneau de détail, navigation.
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const E = { moi: null, lang: localStorage.getItem('langue') || 'fr', ctx: null, page: null, sse: null, ecouteurs: new Set(), direct: false };
const t = (k) => (I18N[E.lang] && I18N[E.lang][k] != null ? I18N[E.lang][k] : I18N.fr[k] != null ? I18N.fr[k] : k);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGES = {};

// ---------- Langue et thème ----------
function appliquerLangue() {
  document.documentElement.lang = E.lang;
  document.documentElement.dir = E.lang === 'ar' ? 'rtl' : 'ltr';
  localStorage.setItem('langue', E.lang);
}
function themeActuel() { return localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); }
function appliquerTheme(th = themeActuel()) {
  document.documentElement.dataset.theme = th;
  localStorage.setItem('theme', th);
}
appliquerLangue();
appliquerTheme();

const nomService = (s) => (s ? (E.lang === 'ar' && s.nom_ar ? s.nom_ar : s.nom) : '—');
const motifTraduit = (p) => {
  if (!p) return '';
  if (E.lang === 'ar' && p.code && MOTIFS.ar[p.code]) return MOTIFS.ar[p.code] + (p.code === 'DEJA_SERVI' && p.motif && /\d\d:\d\d/.test(p.motif) ? ' ' + p.motif.match(/\d\d:\d\d/)[0] : '');
  return p.motif || '';
};
const dateFr = (d) => (d ? d.split('-').reverse().join('/') : '');
const heureCourte = (h) => (h ? h.slice(11, 16) : '');
const aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const moisCourant = () => aujourdhui().slice(0, 7);
const estAdmin = () => E.moi && E.moi.role === 'admin';
const peutForcer = () => E.moi && (E.moi.role === 'admin' || E.moi.pointage_manuel);
const initiales = (nom) => String(nom || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0] || '').join('').toUpperCase();

async function api(methode, url, corps) {
  const r = await fetch(url, {
    method: methode, credentials: 'same-origin',
    headers: corps !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: corps !== undefined ? JSON.stringify(corps) : undefined,
  });
  if (r.status === 401 && !url.includes('/api/connexion')) { afficherConnexion(); throw new Error(t('connexion')); }
  const type = r.headers.get('content-type') || '';
  const data = type.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error((data && data.erreur) || `${t('erreur')} ${r.status}`);
  return data;
}

/** Notification. Confirmation : disparition auto (3,2 s). Erreur : reste affichée jusqu'à fermeture (WCAG). */
function toast(msg, erreur = false) {
  const d = document.createElement('div');
  d.className = 'toast' + (erreur ? ' erreur' : '');
  d.setAttribute('role', erreur ? 'alert' : 'status');
  d.innerHTML = `${icone(erreur ? 'circle-x' : 'circle-check', 18)}<span></span>${erreur ? `<button type="button" class="fermer-toast" aria-label="${esc(t('fermer'))}">${icone('x', 16)}</button>` : ''}`;
  d.querySelector('span').textContent = msg;
  if (erreur) {
    d.querySelector('.fermer-toast').onclick = () => d.remove();
    const anciens = $$('#toasts .toast.erreur'); if (anciens.length >= 3) anciens[0].remove(); // pas d'empilement infini
  }
  $('#toasts').appendChild(d);
  if (!erreur) setTimeout(() => d.remove(), 3200);
}

/** Erreur sous un champ (aria-invalid + aria-describedby), effacée dès que l'utilisateur corrige. */
function champInvalide(input, message) {
  if (!input) return invalide();
  const bloc = input.closest('.champ-bloc') || input.parentElement;
  let e = bloc.querySelector(':scope > .erreur-champ');
  if (!e) { e = document.createElement('span'); e.className = 'erreur-champ'; e.id = 'err-' + Math.random().toString(36).slice(2, 8); bloc.appendChild(e); }
  e.innerHTML = `${icone('triangle-alert', 14)}<span>${esc(message)}</span>`;
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), e.id].filter(Boolean).join(' '));
  const effacer = () => {
    if (input.value.trim() === '') return;
    input.removeAttribute('aria-invalid'); e.innerHTML = '';
    input.removeEventListener('input', effacer);
  };
  input.addEventListener('input', effacer);
  input.focus();
  return invalide();
}
/** Erreur déjà affichée sous le champ : interrompt l'action sans message en bas de fenêtre. */
const invalide = () => Object.assign(new Error(''), { silencieux: true });
const echec = (e) => toast(e.message || String(e), true);

/** Bouton en cours de traitement : désactivé + indicateur (retour visuel < 100 ms). */
async function occupe(btn, fn) {
  if (btn.getAttribute('aria-busy') === 'true') return;
  const html = btn.innerHTML;
  btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
  btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${html}`;
  try { return await fn(); }
  finally { btn.removeAttribute('aria-busy'); btn.disabled = false; btn.innerHTML = html; }
}

/** Fenêtre modale ou panneau latéral (tiroir). boutons : [{texte, classe, icone, action(f) -> false pour garder ouvert}] */
function fenetre({ titre, corps, boutons = [], taille = '', apres, oblige = false, tiroir = false, garde = true }) {
  const precedent = document.activeElement;
  let modifie = false;
  const voile = document.createElement('div');
  voile.className = 'voile' + (tiroir ? ' tiroir-voile' : '');
  if (oblige) voile.dataset.oblige = '1';
  const id = 'f' + Math.random().toString(36).slice(2, 8);
  voile.innerHTML = `<div class="${tiroir ? 'tiroir' : 'fenetre ' + taille}" role="dialog" aria-modal="true" aria-labelledby="${id}">
    <header><h2 id="${id}">${esc(titre)}</h2><button type="button" class="btn btn-fantome btn-icone" data-fermer aria-label="${esc(t('fermer'))}">${icone('x')}</button></header>
    <div class="corps">${corps}</div>
    ${boutons.length ? '<footer></footer>' : ''}</div>`;
  const f = {
    el: voile,
    fermer: () => { if (!voile.isConnected) return; voile.remove(); f.onFermer && f.onFermer(); if (precedent && precedent.focus && precedent.isConnected) precedent.focus(); },
    /** Fermeture demandée par l'utilisateur (Échap, clic hors fenêtre, ×, Annuler) : confirmation si saisie non enregistrée. */
    demanderFermeture: async () => {
      if (garde && modifie && !(await confirmer(t('abandonnerTexte'), t('abandonnerTitre'), true, t('abandonner')))) return;
      f.fermer();
    },
    marquerEnregistre: () => { modifie = false; },
    erreur: (m) => { let e = $('.erreur-form', voile); if (!e) { e = document.createElement('div'); e.className = 'erreur-form'; e.setAttribute('role', 'alert'); $('.corps', voile).appendChild(e); } e.innerHTML = m ? `${icone('triangle-alert', 16)}<span>${esc(m)}</span>` : ''; },
  };
  for (const b of boutons) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn ' + (b.classe || '');
    btn.innerHTML = (b.icone ? icone(b.icone, 16) : '') + `<span>${esc(b.texte)}</span>`;
    btn.onclick = () => {
      if (!b.action) return f.demanderFermeture();
      occupe(btn, async () => {
        try { f.erreur(''); const r = await b.action(f); if (r !== false) f.fermer(); else modifie = false; }
        catch (e) { if (!e.silencieux) f.erreur(e.message); }
      });
    };
    $('footer', voile).appendChild(btn);
  }
  $('[data-fermer]', voile).onclick = () => f.demanderFermeture();
  if (oblige) $('[data-fermer]', voile).remove();
  // Saisie non enregistrée : tout changement dans le corps (hors champs de recherche)
  const surSaisie = (e) => { if (e.target.closest('.corps') && !e.target.matches('[data-sans-garde], [role=combobox], [type=search]')) modifie = true; };
  voile.addEventListener('input', surSaisie);
  voile.addEventListener('change', surSaisie);
  voile.addEventListener('mousedown', (e) => { if (e.target === voile && !oblige) f.demanderFermeture(); });
  voile.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !oblige && !e.defaultPrevented) { e.stopPropagation(); f.demanderFermeture(); }
    if (e.key === 'Tab') { // piège du focus dans la fenêtre
      const el = $$('button:not([disabled]), [href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', voile).filter((x) => x.offsetParent);
      if (!el.length) return;
      if (e.shiftKey && document.activeElement === el[0]) { e.preventDefault(); el[el.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === el[el.length - 1]) { e.preventDefault(); el[0].focus(); }
    }
  });
  document.body.appendChild(voile);
  equiperMdp(voile);
  const premier = $('.corps input:not([type=hidden]):not([disabled]):not([type=file]), .corps select, .corps textarea', voile) || $('[data-fermer]', voile);
  if (premier) premier.focus();
  if (apres) apres(f);
  return f;
}
function confirmer(message, titre = t('confirmer'), danger = false, libelle = t('confirmer')) {
  return new Promise((ok) => {
    let rep = false;
    const f = fenetre({ titre, taille: 'etroite', garde: false, corps: `<p>${esc(message)}</p>`,
      boutons: [{ texte: t('annuler'), classe: 'btn-fantome' }, { texte: libelle, classe: danger ? 'btn-danger-plein' : 'btn-primaire', action: () => { rep = true; } }] });
    f.onFermer = () => ok(rep);
  });
}
/** Lit les champs [name] d'un conteneur. */
function lireForm(el) {
  const o = {};
  for (const i of $$('[name]', el)) {
    if (i.type === 'checkbox') { if (i.dataset.liste) { (o[i.name] = o[i.name] || []); if (i.checked) o[i.name].push(i.value); } else o[i.name] = i.checked; }
    else o[i.name] = i.value;
  }
  return o;
}
let compteurChamp = 0;
/** Champ étiqueté (label associé par for/id). */
const champ = (libelle, html, classe = '', aide = '') => {
  let id = 'c' + (++compteurChamp);
  let avecId = html;
  const m = /<(input|select|textarea)\b[^>]*>/.exec(html);
  if (m) {
    const existant = /\sid="([^"]+)"/.exec(m[0]);
    if (existant) id = existant[1];
    else avecId = html.replace(m[0], m[0].replace(/^<(input|select|textarea)/, `<$1 id="${id}"`));
  }
  const requis = m && /\srequired\b/.test(m[0]) ? `<span class="obligatoire" aria-hidden="true">*</span>` : '';
  return `<div class="champ-bloc ${classe}"><label class="champ" for="${id}"><span>${esc(libelle)}${requis}</span></label>${avecId}${aide ? `<span class="aide">${esc(aide)}</span>` : ''}</div>`;
};
const inp = (name, val = '', attrs = '') => `<input name="${name}" value="${esc(val == null ? '' : val)}" ${attrs}>`;
const sel = (name, options, val, attrs = '') => `<select name="${name}" ${attrs}>${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val == null ? '' : val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const ICONE_STATUT = { accepte: 'circle-check', refuse: 'circle-x', annule: 'rotate-ccw' };
const pastille = (statut) => `<span class="pastille p-${statut}">${icone(ICONE_STATUT[statut] || 'info', 12)}<span class="txt">${t(statut)}</span></span>`;
const badge = (classe, texte, ic) => `<span class="pastille ${classe}">${ic ? icone(ic, 12) : ''}${esc(texte)}</span>`;
const vide = (cols, texte = t('aucun')) => `<tr><td colspan="${cols}"><div class="vide-etat">${icone('search', 28)}<span>${esc(texte)}</span></div></td></tr>`;
const squelette = (cols, lignes = 6) => Array.from({ length: lignes }, () => `<tr class="squelette">${'<td><span></span></td>'.repeat(cols)}</tr>`).join('');
const btn = (texte, { classe = '', ic, attrs = '' } = {}) => `<button type="button" class="btn ${classe}" ${attrs}>${ic ? icone(ic, 16) : ''}<span>${esc(texte)}</span></button>`;

/** Bouton afficher / masquer sur chaque champ mot de passe d'un conteneur. */
function equiperMdp(racine) {
  $$('input[type=password]:not([data-equipe])', racine).forEach((i) => {
    i.dataset.equipe = '1';
    const z = document.createElement('div'); z.className = 'champ-mdp';
    i.replaceWith(z); z.appendChild(i);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-fantome btn-icone';
    const maj = () => { const vu = i.type === 'text'; b.innerHTML = icone(vu ? 'eye-off' : 'eye', 16); b.setAttribute('aria-label', t(vu ? 'masquerMdp' : 'afficherMdp')); b.setAttribute('aria-pressed', String(vu)); };
    b.onclick = () => { i.type = i.type === 'password' ? 'text' : 'password'; maj(); i.focus(); };
    maj(); z.appendChild(b);
  });
}

/** Flèche de période orientée selon le sens de lecture, lue « au » / « إلى » par les lecteurs d'écran. */
const fleche = () => `<span aria-hidden="true">${E.lang === 'ar' ? '←' : '→'}</span><span class="sr-only">${t('au_fleche')}</span>`;

/**
 * Recherche de client accessible (motif ARIA combobox + listbox) :
 * flèches haut/bas, Entrée pour choisir, Échap pour fermer. onChoix(client) après sélection.
 */
function rechercheClient(input, liste, onChoix) {
  const id = liste.id || (liste.id = 'l' + Math.random().toString(36).slice(2, 8));
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', id); input.setAttribute('aria-expanded', 'false'); input.autocomplete = 'off';
  let lignes = [], actif = -1, minuterie, requete = 0;
  const fermer = () => { liste.innerHTML = ''; lignes = []; actif = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const surligner = (i) => {
    actif = i;
    $$('li[role=option]', liste).forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    const li = $$('li[role=option]', liste)[i];
    if (li) { input.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  const choisir = (i) => { const cl = lignes[i]; if (!cl) return; input.value = `${cl.nom} ${cl.prenom}`; fermer(); onChoix(cl); };
  input.addEventListener('input', () => {
    onChoix(null); clearTimeout(minuterie);
    minuterie = setTimeout(async () => {
      const q = input.value.trim(); if (q.length < 2) return fermer();
      const n = ++requete;
      let r; try { r = await api('GET', `/api/clients?q=${encodeURIComponent(q)}&limite=8`); } catch (e) { return echec(e); }
      if (n !== requete) return; // réponse périmée
      lignes = r.lignes;
      liste.innerHTML = lignes.length ? `<ul class="liste-choix" role="listbox" aria-label="${esc(t('client'))}">${lignes.map((cl, i) => `<li role="option" id="${id}-${i}" aria-selected="false" data-i="${i}">
          <span class="avatar-initiales" aria-hidden="true">${esc(initiales(cl.nom + ' ' + cl.prenom))}</span>
          <span><b>${esc(cl.nom)} ${esc(cl.prenom)}</b> <span class="muet">${esc([cl.matricule, cl.categorie, cl.entreprise].filter(Boolean).join(' · '))}</span></span>
          ${cl.actif ? '' : badge('p-refuse', t('desactive'), 'ban')}</li>`).join('')}</ul>`
        : `<div class="vide-etat" role="status">${icone('search', 24)}<span>${esc(t('aucun'))}</span></div>`;
      input.setAttribute('aria-expanded', String(lignes.length > 0)); actif = -1;
      $$('li[role=option]', liste).forEach((li) => { li.onmousedown = (e) => e.preventDefault(); li.onclick = () => choisir(Number(li.dataset.i)); });
    }, 250);
  });
  input.addEventListener('keydown', (e) => {
    if (!lignes.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); surligner((actif + 1) % lignes.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); surligner((actif - 1 + lignes.length) % lignes.length); }
    else if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); choisir(actif); }
    else if (e.key === 'Escape') { e.preventDefault(); fermer(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (!liste.contains(document.activeElement)) fermer(); }, 150));
}

function telecharger(url) { const a = document.createElement('a'); a.href = url; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); }

/** Redimensionne une image en JPEG carré (photo d'identité). */
function redimensionner(source, taille = 320) {
  const c = document.createElement('canvas'); c.width = taille; c.height = taille;
  const w = source.videoWidth || source.naturalWidth || source.width, h = source.videoHeight || source.naturalHeight || source.height;
  const cote = Math.min(w, h);
  c.getContext('2d').drawImage(source, (w - cote) / 2, (h - cote) / 2, cote, cote, 0, 0, taille, taille);
  return c.toDataURL('image/jpeg', 0.85);
}
function lireFichier(file, enDataUrl = true) {
  return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; enDataUrl ? r.readAsDataURL(file) : r.readAsArrayBuffer(file); });
}

// ---------- Son (alertes) ----------
let audio;
function bip(ok) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const notes = ok ? [[880, 0, 0.12], [1320, 0.14, 0.14]] : [[220, 0, 0.5]];
    for (const [f, debut, duree] of notes) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = ok ? 'sine' : 'square'; o.frequency.value = f; g.gain.value = ok ? 0.25 : 0.12;
      o.connect(g); g.connect(audio.destination); o.start(audio.currentTime + debut); o.stop(audio.currentTime + debut + duree);
    }
  } catch { /* pas de son */ }
}

// ---------- Connexion ----------
function afficherConnexion(message) {
  fermerFlux();
  E.moi = null;
  $('#racine').innerHTML = `<main class="page-connexion" id="contenu">
    <section class="connexion-visuel" aria-hidden="true">
      <div class="marque-xl"><span>${icone('utensils', 22)}</span>${t('app')}</div>
      <div><h2>${t('connexionTitre')}</h2><p>${t('connexionTexte')}</p></div>
      <div></div>
    </section>
    <section class="connexion-form">
      <form class="carte-connexion" id="f-cnx" novalidate>
        <button type="button" class="btn btn-fantome btn-petit langue" id="b-langue">${icone('languages', 16)}<span lang="${E.lang === 'fr' ? 'ar' : 'fr'}">${t('langue')}</span></button>
        <div><h1>${t('connexion')}</h1><p class="muet">${t('bienvenue')}</p></div>
        ${champ(t('login'), '<input name="login" autocomplete="username" required>')}
        ${champ(t('mdp'), '<input name="mot_de_passe" type="password" autocomplete="current-password" required>')}
        <div class="erreur-form" id="cnx-err" role="alert">${message ? esc(message) : ''}</div>
        <button class="btn btn-primaire" type="submit">${icone('log-in', 18)}<span>${t('seConnecter')}</span></button>
      </form>
    </section></main>`;
  $('#b-langue').onclick = () => { E.lang = E.lang === 'fr' ? 'ar' : 'fr'; appliquerLangue(); afficherConnexion(); };
  equiperMdp($('#f-cnx'));
  $('[name=login]').focus();
  // Le marquage d'erreur disparaît dès que l'utilisateur corrige
  $$('#f-cnx input').forEach((i) => { i.oninput = () => { $$('#f-cnx input').forEach((x) => x.removeAttribute('aria-invalid')); $('#cnx-err').innerHTML = ''; }; });
  $('#f-cnx').onsubmit = (e) => {
    e.preventDefault();
    const b = $('#f-cnx button[type=submit]');
    const vide = $$('#f-cnx input').find((i) => !i.value.trim());
    if (vide) { champInvalide(vide, t('champObligatoire')); return; }
    occupe(b, async () => {
      try {
        E.moi = await api('POST', '/api/connexion', lireForm(e.target));
        E.lang = E.moi.langue || E.lang; appliquerLangue();
        demarrerApp();
      } catch (err) {
        $('#cnx-err').innerHTML = `${icone('triangle-alert', 16)}<span>${esc(err.message)}</span>`;
        $$('#f-cnx input').forEach((i) => i.setAttribute('aria-invalid', 'true'));
      }
    });
  };
}

function changerMotDePasse(oblige = false) {
  fenetre({
    titre: t('changerMdp'), taille: 'etroite', oblige,
    corps: `${oblige ? `<p style="margin-bottom:16px">${t('mdpObligatoire')}</p>` : ''}<div class="form">
      ${champ(t('ancienMdp'), '<input type="password" name="ancien" autocomplete="current-password">', 'large')}
      ${champ(t('nouveauMdp'), '<input type="password" name="nouveau" autocomplete="new-password" minlength="6" required>', 'large', t('mdpMin'))}
      ${champ(t('confirmerMdp'), '<input type="password" name="confirmation" autocomplete="new-password">', 'large')}</div>`,
    boutons: [...(oblige ? [] : [{ texte: t('annuler'), classe: 'btn-fantome' }]), { texte: t('enregistrer'), classe: 'btn-primaire', icone: 'save', action: async (f) => {
      const v = lireForm(f.el);
      if (v.nouveau.length < 6) throw champInvalide($('[name=nouveau]', f.el), t('mdpMin'));
      if (v.nouveau !== v.confirmation) throw champInvalide($('[name=confirmation]', f.el), t('mdpDiff'));
      await api('POST', '/api/moi/mot-de-passe', v); E.moi.doit_changer_mdp = 0; toast(t('enregistre'));
    } }],
  });
}

// ---------- Flux temps réel ----------
function ouvrirFlux() {
  if (E.sse && E.sse.readyState !== 2) return; // déjà ouvert (changement de langue : pas de reconnexion)
  fermerFlux();
  E.direct = true; // optimiste jusqu'à la première erreur
  E.sse = new EventSource('/api/evenements');
  E.sse.onopen = () => majDirect(true);
  E.sse.onerror = () => majDirect(false);
  for (const type of ['pointage', 'alerte', 'annulation']) {
    E.sse.addEventListener(type, (ev) => { const d = JSON.parse(ev.data); for (const f of E.ecouteurs) f(type, d); });
  }
}
function fermerFlux() { if (E.sse) { E.sse.close(); E.sse = null; } }
function majDirect(ok) {
  E.direct = ok;
  const el = $('#etat-direct'); if (!el) return;
  el.className = 'etat-direct' + (ok ? '' : ' hors');
  el.innerHTML = `<span class="point" aria-hidden="true"></span>${ok ? t('direct') : t('connexionPerdue')}`;
}

// ---------- Structure et navigation ----------
const MENU = [
  ['gExploitation'],
  ['supervision', 'layout-dashboard', null], ['pointages', 'list-checks', null],
  ['gGestion'],
  ['clients', 'users', null], ['entreprises', 'building-2', 'admin'], ['rapports', 'chart-column', 'admin'],
  ['gAdministration', 'admin'],
  ['services', 'clock', 'admin'], ['pointeuses', 'scan-line', 'admin'], ['utilisateurs', 'user-cog', 'admin'],
  ['parametres', 'settings', 'admin'], ['audit', 'scroll-text', 'admin'],
];

async function demarrerApp() {
  try { E.ctx = await api('GET', '/api/contexte'); } catch { return; }
  const liens = MENU.filter((m) => (m.length === 1 || m.length === 2 && m[1] === 'admin') ? (m[1] !== 'admin' || estAdmin()) : (!m[2] || estAdmin()))
    .map((m) => (m.length <= 2 ? `<div class="groupe-nav">${t(m[0])}</div>` : `<a class="nav" href="#/${m[0]}" data-page="${m[0]}">${icone(m[1], 18)}<span>${t(m[0])}</span></a>`)).join('');
  const sombre = document.documentElement.dataset.theme === 'dark';
  $('#racine').innerHTML = `<a class="lien-evitement" href="#contenu">${t('evitement')}</a>
  <div class="app" id="app">
    <nav class="barre" aria-label="${esc(t('menu'))}">
      <div class="marque"><span class="logo">${icone('utensils', 20)}</span><div><b>${t('app')}</b><small>${esc(E.ctx.restaurant)}</small></div></div>
      ${liens}
      <div class="groupe-nav"></div>
      <a class="nav" href="/borne.html" target="_blank" rel="noopener">${icone('monitor', 18)}<span>${t('ecranPointage')}</span></a>
      <div class="bas">
        <div class="profil"><span class="avatar-initiales" aria-hidden="true">${esc(initiales(E.moi.nom))}</span>
          <div><b>${esc(E.moi.nom)}</b><small>${E.moi.role === 'admin' ? t('profilAdmin') : t('profilAgent')}</small></div></div>
        <div class="outils-profil">
          <button type="button" class="btn btn-petit" id="b-langue">${icone('languages', 16)}<span lang="${E.lang === 'fr' ? 'ar' : 'fr'}">${t('langue')}</span></button>
          <button type="button" class="btn btn-petit btn-icone" id="b-theme" aria-label="${esc(sombre ? t('themeClair') : t('themeSombre'))}" title="${esc(sombre ? t('themeClair') : t('themeSombre'))}">${icone(sombre ? 'sun' : 'moon', 16)}</button>
          <button type="button" class="btn btn-petit btn-icone" id="b-mdp" aria-label="${esc(t('changerMdp'))}" title="${esc(t('changerMdp'))}">${icone('key-round', 16)}</button>
          <button type="button" class="btn btn-petit btn-icone" id="b-sortie" aria-label="${esc(t('deconnexion'))}" title="${esc(t('deconnexion'))}">${icone('log-out', 16)}</button>
        </div>
      </div>
    </nav>
    <div class="principal">
      <header class="entete">
        <button type="button" class="btn btn-fantome btn-icone btn-menu" id="b-menu" aria-label="${esc(t('menu'))}" aria-expanded="false">${icone('menu')}</button>
        <div class="contexte" id="svc-courant"></div>
        <span class="etat-direct" id="etat-direct" role="status"></span>
        <div class="horloge" id="horloge" aria-label="${esc(t('heure'))}"></div>
      </header>
      <main class="contenu" id="contenu" tabindex="-1"></main>
    </div></div>`;
  $('#b-langue').onclick = async () => {
    E.lang = E.lang === 'fr' ? 'ar' : 'fr'; appliquerLangue();
    try { await api('PUT', '/api/moi/langue', { langue: E.lang }); } catch { /* */ }
    demarrerApp();
  };
  // Thème : bascule en CSS uniquement (page, filtres et panneaux ouverts conservés)
  $('#b-theme').onclick = () => {
    const sombreMaintenant = document.documentElement.dataset.theme !== 'dark';
    appliquerTheme(sombreMaintenant ? 'dark' : 'light');
    const b = $('#b-theme'), lib = sombreMaintenant ? t('themeClair') : t('themeSombre');
    b.innerHTML = icone(sombreMaintenant ? 'sun' : 'moon', 16); b.setAttribute('aria-label', lib); b.title = lib;
  };
  $('#b-mdp').onclick = () => changerMotDePasse();
  $('#b-sortie').onclick = async () => { await api('POST', '/api/deconnexion'); afficherConnexion(); };
  // Menu tiroir (tablette / mobile) : focus déplacé dans le menu, Échap pour fermer, focus rendu au bouton
  const menu = (ouvrir, rendreFocus = false) => {
    $('#app').classList.toggle('menu-ouvert', ouvrir); $('#b-menu').setAttribute('aria-expanded', String(ouvrir));
    if (ouvrir) { const a = $('.barre a.nav.actif') || $('.barre a.nav'); if (a) setTimeout(() => a.focus(), 20); }
    else if (rendreFocus) $('#b-menu').focus();
  };
  $('#b-menu').onclick = () => menu(!$('#app').classList.contains('menu-ouvert'));
  $('.barre').addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#app').classList.contains('menu-ouvert')) menu(false, true); });
  $('.principal').addEventListener('click', (e) => { if ($('#app').classList.contains('menu-ouvert') && !e.target.closest('#b-menu')) menu(false); });
  $$('.barre a.nav').forEach((a) => a.addEventListener('click', () => menu(false)));
  ouvrirFlux();
  majDirect(E.direct);
  majEntete();
  naviguer();
  if (E.moi.doit_changer_mdp) changerMotDePasse(true);
}

function majEntete() {
  const c = E.ctx; if (!c || !$('#svc-courant')) return;
  const journee = `<span class="detail-journee">${t('journee')} <b class="chiffre">${dateFr(c.date_service)}</b></span>`;
  $('#svc-courant').innerHTML = c.ferie ? `${badge('p-alerte', t('ferie'), 'calendar')} ${esc(c.ferie)}`
    : !c.ouvert ? badge('p-alerte', t('ferme'), 'ban')
      : c.service ? `${badge('p-info', t('serviceEnCours'), 'utensils')} <b>${esc(nomService(c.service))}</b> <span class="chiffre">${c.service.heure_debut}–${c.service.heure_fin}</span> ${journee}`
        : `${badge('p-neutre', t('aucunService'), 'clock')} ${journee}`;
}
setInterval(() => { const h = $('#horloge'); if (h) h.textContent = new Date().toLocaleTimeString('fr-FR'); }, 1000);
setInterval(async () => { if (E.moi) { try { E.ctx = await api('GET', '/api/contexte'); majEntete(); } catch { /* */ } } }, 30000);

function naviguer(e) {
  if (!E.moi) return;
  const [nom, ...args] = (location.hash.replace(/^#\/?/, '') || 'supervision').split('/');
  const autorise = MENU.find((m) => m.length === 3 && m[0] === nom && (!m[2] || estAdmin()));
  const page = PAGES[nom] && autorise ? nom : 'supervision';
  E.ecouteurs.clear();
  $$('.voile:not([data-oblige])').forEach((v) => v.remove());
  $$('.barre a[data-page]').forEach((a) => { const on = a.dataset.page === page; a.classList.toggle('actif', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const c = $('#contenu');
  c.innerHTML = `<div class="table-wrap"><table><tbody>${squelette(5, 5)}</tbody></table></div>`;
  E.page = page;
  document.title = `${t(page)} — ${t('app')}`;
  // Changement de page : le lecteur d'écran repart du contenu principal (sauf fenêtre obligatoire ouverte)
  if (e && e.type === 'hashchange' && !$('.voile[data-oblige]')) c.focus({ preventScroll: true });
  Promise.resolve(PAGES[page](c, args)).catch(echec);
}
window.addEventListener('hashchange', naviguer);

window.addEventListener('DOMContentLoaded', async () => {
  try {
    E.moi = await api('GET', '/api/moi');
    E.lang = E.moi.langue || E.lang; appliquerLangue();
    demarrerApp();
  } catch { /* afficherConnexion déjà appelé */ }
});
