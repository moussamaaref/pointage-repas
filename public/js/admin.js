// Pages d'administration : rapports, services, pointeuses, utilisateurs, paramètres, journal d'audit.
'use strict';

// ======================= Rapports =======================
const TYPES_RAPPORT = [['jour', 'parJour'], ['service', 'parService'], ['client', 'parClient'], ['categorie', 'parCategorie'],
  ['entreprise', 'parEntreprise'], ['refus', 'histoRefus'], ['releve_client', 'releveClient'], ['releve_entreprise', 'releveEntreprise']];

PAGES.rapports = async (c, args) => {
  const [typeInit, idInit] = args;
  const debutMois = moisCourant() + '-01';
  c.innerHTML = `${enTete(t('rapports'))}
    <form class="filtres" id="fr" novalidate>
      ${champ(t('typeRapport'), sel('type', TYPES_RAPPORT.map(([v, k]) => [v, t(k)]), typeInit || 'jour', 'id="r-type"'))}
      <span class="periode">${champ(t('du'), `<input type="date" name="du" value="${debutMois}">`)}</span>
      <span class="periode">${champ(t('au'), `<input type="date" name="au" value="${aujourdhui()}">`)}</span>
      <span class="mois">${champ(t('mois'), `<input type="month" name="mois" value="${moisCourant()}">`)}</span>
      <span class="f-service">${champ(t('service'), sel('service_id', [['', t('tous')], ...E.ctx.services.map((s) => [s.id, nomService(s)])], ''))}</span>
      <span class="f-cat">${champ(t('categorie'), sel('categorie', [['', t('toutes')], ...E.ctx.categories.map((x) => [x, x])], ''))}</span>
      <span class="f-ent">${champ(t('entreprise'), sel('entreprise_id', [['', t('toutes')], ...E.ctx.entreprises.map((x) => [x.id, x.nom])], typeInit === 'releve_entreprise' ? idInit : ''))}</span>
      <span class="f-client">${champ(t('client'), `<input id="r-client-q" required><input type="hidden" name="client_id">`)}</span>
      ${champ(t('langueRapport'), sel('lang', [['fr', 'Français'], ['ar', 'العربية']], E.lang))}
      <button type="submit" class="btn btn-primaire">${icone('eye', 16)}<span>${t('afficher')}</span></button>
      <button type="button" class="btn" id="b-xlsx">${icone('file-spreadsheet', 16)}<span>${t('exportExcel')}</span></button>
      <button type="button" class="btn" id="b-pdf">${icone('file-text', 16)}<span>${t('exportPdf')}</span></button>
      <button type="button" class="btn" id="b-imp">${icone('printer', 16)}<span>${t('imprimer')}</span></button>
    </form><div id="r-client-res"></div><div id="resultat"></div>`;
  const form = $('#fr');
  const adapter = () => {
    const ty = $('#r-type').value, releve = ty.startsWith('releve');
    $$('.periode', form).forEach((x) => x.classList.toggle('cache', releve));
    $('.mois', form).classList.toggle('cache', !releve);
    $('.f-client', form).classList.toggle('cache', ty !== 'releve_client');
    $('.f-ent', form).classList.toggle('cache', ty === 'releve_client' || ty === 'entreprise');
    $('.f-service', form).classList.toggle('cache', releve);
    $('.f-cat', form).classList.toggle('cache', releve || ty === 'categorie');
  };
  $('#r-type').onchange = () => { adapter(); $('#resultat').innerHTML = ''; };
  adapter();
  const params = (format) => {
    const v = lireForm(form); const ty = v.type; const releve = ty.startsWith('releve');
    const p = { lang: v.lang, format };
    if (releve) p.mois = v.mois; else { p.du = v.du; p.au = v.au; if (v.service_id) p.service_id = v.service_id; if (v.categorie && ty !== 'categorie') p.categorie = v.categorie; }
    if (v.entreprise_id && ty !== 'releve_client' && ty !== 'entreprise') p.entreprise_id = v.entreprise_id;
    if (ty === 'releve_client') p.client_id = v.client_id;
    return `/api/rapports/${ty}?${new URLSearchParams(p)}`;
  };
  const afficher = async () => {
    const r = await api('GET', params('json'));
    const fmt = (v, type) => (v == null ? '' : type === 'monnaie' ? Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2 }) : v);
    $('#resultat').innerHTML = `<section class="bloc" dir="${r.lang === 'ar' ? 'rtl' : 'ltr'}"><h2>${esc(r.titre)}</h2>
      ${r.sous_titre ? `<p><b>${esc(r.sous_titre)}</b></p>` : ''}<p class="muet">${esc(r.periode)}</p>
      ${r.sections.map((s) => `${s.titre ? `<h3 style="margin:14px 0 6px">${esc(s.titre)}</h3>` : ''}<div class="table-wrap"><table>
        <thead><tr>${s.colonnes.map((col) => `<th class="${col.type ? 'n' : ''}">${esc(col.libelle)}</th>`).join('')}</tr></thead>
        <tbody>${s.lignes.map((l) => `<tr>${s.colonnes.map((col) => `<td class="${col.type ? 'n' : ''}">${esc(fmt(l[col.cle], col.type))}</td>`).join('')}</tr>`).join('') || vide(s.colonnes.length)}</tbody>
        ${s.total ? `<tfoot><tr>${s.colonnes.map((col) => `<td class="${col.type ? 'n' : ''}">${esc(fmt(s.total[col.cle], col.type))}</td>`).join('')}</tr></tfoot>` : ''}
      </table></div>`).join('')}</section>`;
  };
  /** Relevé client : un client doit être choisi dans la liste (erreur affichée sous le champ). */
  const pret = () => {
    if ($('#r-type').value === 'releve_client' && !form.client_id.value) { try { champInvalide($('#r-client-q'), t('choisirClientListe')); } catch { /* */ } return false; }
    return true;
  };
  form.onsubmit = (e) => { e.preventDefault(); if (pret()) occupe(e.submitter || $('#fr button[type=submit]'), () => afficher().catch(echec)); };
  $('#b-xlsx').onclick = () => { if (pret()) telecharger(params('xlsx')); };
  $('#b-pdf').onclick = () => { if (!pret()) return; occupe($('#b-pdf'), async () => {
    try {
      const r = await fetch(params('pdf'), { credentials: 'same-origin' });
      if (!r.ok) throw new Error((await r.json()).erreur);
      if ((r.headers.get('content-type') || '').includes('pdf')) {
        const url = URL.createObjectURL(await r.blob());
        const a = document.createElement('a'); a.href = url; a.download = (r.headers.get('content-disposition') || '').match(/filename="(.+)"/)?.[1] || 'rapport.pdf'; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else window.open(params('pdf'), '_blank');
    } catch (e) { echec(e); }
  }); };
  $('#b-imp').onclick = () => { if (pret()) window.open(params('imprimer'), '_blank'); };
  // recherche client pour le relevé client (combobox accessible : flèches, Entrée, Échap)
  rechercheClient($('#r-client-q'), $('#r-client-res'), (cl) => {
    form.client_id.value = cl ? cl.id : '';
    if (cl) $('#r-client-q').removeAttribute('aria-invalid');
  });
  if (typeInit && (typeInit !== 'releve_client' && typeInit !== 'releve_entreprise' || idInit)) afficher().catch(echec);
};

// ======================= Services, jours d'ouverture, jours fériés =======================
PAGES.services = async (c) => {
  const [services, params, feries] = await Promise.all([api('GET', '/api/services'), api('GET', '/api/parametres'), api('GET', '/api/jours-feries')]);
  const ouverts = JSON.parse(params.jours_ouverture);
  c.innerHTML = `${enTete(t('services'), '', btn(t('nouveauService'), { classe: 'btn-primaire', ic: 'plus', attrs: 'id="b-nouveau"' }))}
    <div class="table-wrap"><table><thead><tr><th scope="col">${t('ordre')}</th><th scope="col">${t('code')}</th><th scope="col">${t('nom')}</th><th scope="col">${t('nomAr')}</th><th scope="col">${t('heureDebut')}</th><th scope="col">${t('heureFin')}</th><th scope="col" class="n">${t('tarif')}</th><th scope="col">${t('statut')}</th><th scope="col"><span class="sr-only">${t('actions')}</span></th></tr></thead>
    <tbody>${services.map((s) => `<tr><td>${s.ordre}</td><td><span class="code">${esc(s.code)}</span></td><td><b>${esc(s.nom)}</b></td><td dir="rtl">${esc(s.nom_ar || '')}</td>
      <td class="chiffre">${s.heure_debut}</td><td class="chiffre">${s.heure_fin}</td><td class="n">${s.tarif ? s.tarif.toLocaleString('fr-FR') + ' ' + esc(params.devise) : ''}</td>
      <td>${s.actif ? `${badge('p-accepte', t('actif'), 'circle-check')}` : `${badge('p-refuse', t('inactif'), 'ban')}`}</td>
      <td class="actions"><button class="btn btn-petit" data-modif="${s.id}">${icone('pencil', 16)}<span>${t('modifier')}</span></button></td></tr>`).join('')}</tbody></table></div>
    <div class="grille g2" style="margin-top:16px">
      <section class="bloc"><div class="bloc-tete"><h2>${icone('calendar', 16)}${t('joursOuverture')}</h2></div>
        <div class="coches" id="jours">${t('jours').map((j, i) => `<label class="coche"><input type="checkbox" value="${i}" ${ouverts.includes(i) ? 'checked' : ''}> ${j}</label>`).join('')}</div>
        <div class="form" style="margin-top:14px">${champ(t('heureFinJournee'), `<input type="time" id="fin-journee" value="${params.heure_fin_journee}">`)}<p class="aide large">${t('heureFinJourneeAide')}</p></div>
        <button class="btn btn-primaire" id="b-jours">${icone('save', 16)}<span>${t('enregistrer')}</span></button></section>
      <section class="bloc"><div class="bloc-tete"><h2>${icone('calendar', 16)}${t('joursFeries')}</h2></div>
        <div class="filtres" style="padding:0;border:0">${champ(t('date'), '<input type="date" id="f-date">')}${champ(t('libelle'), '<input id="f-lib">')}<button class="btn btn-primaire" id="b-ferie">${icone('plus', 16)}<span>${t('ajouter')}</span></button></div>
        <div class="table-wrap"><table><tbody>${feries.map((j) => `<tr><td class="chiffre">${dateFr(j.date)}</td><td>${t('jours')[new Date(j.date + 'T12:00').getDay()]}</td><td>${esc(j.libelle || '')}</td><td class="actions"><button class="btn btn-petit btn-danger" data-suppr="${j.id}" aria-label="${esc(t('supprimer') + ' ' + dateFr(j.date))}">${icone('trash-2', 16)}<span>${t('supprimer')}</span></button></td></tr>`).join('') || vide(4)}</tbody></table></div></section>
    </div>`;
  const recharger = async () => { E.ctx = await api('GET', '/api/contexte'); majEntete(); PAGES.services(c); };
  $('#b-nouveau').onclick = () => ficheService({ actif: 1, ordre: services.length + 1, heure_debut: '', heure_fin: '' }, recharger);
  $$('[data-modif]').forEach((b) => { b.onclick = () => ficheService(services.find((s) => s.id === Number(b.dataset.modif)), recharger); });
  $('#b-jours').onclick = async () => {
    try {
      await api('PUT', '/api/parametres', { jours_ouverture: $$('#jours input:checked').map((i) => Number(i.value)), heure_fin_journee: $('#fin-journee').value });
      toast(t('enregistre')); recharger();
    } catch (e) { echec(e); }
  };
  $('#b-ferie').onclick = async () => {
    try { await api('POST', '/api/jours-feries', { date: $('#f-date').value, libelle: $('#f-lib').value }); recharger(); } catch (e) { echec(e); }
  };
  $$('[data-suppr]').forEach((b) => { b.onclick = async () => { if (!(await confirmer(t('supprimerFerie'), t('supprimer'), true, t('supprimer')))) return; await api('DELETE', `/api/jours-feries/${b.dataset.suppr}`).catch(echec); recharger(); }; });
};
function ficheService(s, apres) {
  fenetre({ titre: s.id ? s.nom : t('nouveauService'),
    corps: `<div class="form">${champ(t('nom'), inp('nom', s.nom, 'required'))}${champ(t('nomAr'), inp('nom_ar', s.nom_ar, 'dir="rtl"'))}
      ${champ(t('code'), inp('code', s.code, 'placeholder="PETIT_DEJEUNER"'))}${champ(t('ordre'), inp('ordre', s.ordre, 'type="number"'))}
      ${champ(t('heureDebut'), inp('heure_debut', s.heure_debut, 'type="time" required'))}${champ(t('heureFin'), inp('heure_fin', s.heure_fin, 'type="time" required'))}
      ${champ(t('tarif'), inp('tarif', s.tarif || 0, 'type="number" min="0" step="0.01"'))}
      <label class="coche"><input type="checkbox" name="actif" ${s.actif ? 'checked' : ''}> ${t('actif')}</label>
      ${s.id ? '' : `<label class="coche large"><input type="checkbox" name="attribuer_a_tous"> ${t('attribuerTous')}</label>`}</div>`,
    boutons: [{ texte: t('annuler'), classe: 'btn-fantome' }, { texte: t('enregistrer'), classe: 'btn-primaire', action: async (f) => {
      await api(s.id ? 'PUT' : 'POST', s.id ? `/api/services/${s.id}` : '/api/services', lireForm(f.el)); toast(t('enregistre')); apres();
    } }] });
}

// ======================= Pointeuses =======================
PAGES.pointeuses = async (c) => {
  const l = await api('GET', '/api/pointeuses');
  c.innerHTML = `${enTete(t('pointeuses'), '', btn(t('nouvellePointeuse'), { classe: 'btn-primaire', ic: 'plus', attrs: 'id="b-nouveau"' }))}
    <div class="table-wrap"><table><thead><tr><th scope="col">${t('nom')}</th><th scope="col">${t('type')}</th><th scope="col">${t('emplacement')}</th><th scope="col">${t('adresseIp')}</th><th scope="col">${t('numeroSerie')}</th><th scope="col">${t('derniereConnexion')}</th><th scope="col">${t('statut')}</th><th scope="col"><span class="sr-only">${t('actions')}</span></th></tr></thead>
    <tbody>${l.map((p) => `<tr><td><b>${esc(p.nom)}</b></td><td>${t(p.type)}</td><td>${esc(p.emplacement || '')}</td><td class="chiffre">${esc(p.adresse_ip || '')}</td><td class="chiffre">${esc(p.numero_serie || '')}</td>
      <td class="chiffre">${esc(p.derniere_connexion || t('jamais'))}</td><td>${p.actif ? `${badge('p-accepte', t('actif'), 'circle-check')}` : `${badge('p-refuse', t('inactif'), 'ban')}`}</td>
      <td class="actions"><a class="btn btn-petit" href="/borne.html#cle=${encodeURIComponent(p.cle_api)}" target="_blank" rel="noopener">${icone('monitor', 16)}<span>${t('ouvrirBorne')}</span></a>
        <button class="btn btn-petit" data-integ="${p.id}">${icone('link', 16)}<span>${t('integration')}</span></button> <button class="btn btn-petit" data-modif="${p.id}">${icone('pencil', 16)}<span>${t('modifier')}</span></button></td></tr>`).join('')}</tbody></table></div>`;
  const recharger = () => PAGES.pointeuses(c);
  $('#b-nouveau').onclick = () => fichePointeuse({ actif: 1, type: 'tablette' }, recharger);
  $$('[data-modif]').forEach((b) => { b.onclick = () => fichePointeuse(l.find((x) => x.id === Number(b.dataset.modif)), recharger); });
  $$('[data-integ]').forEach((b) => { b.onclick = () => raccordement(l.find((x) => x.id === Number(b.dataset.integ)), recharger); });
};
function fichePointeuse(p, apres) {
  fenetre({ titre: p.id ? p.nom : t('nouvellePointeuse'),
    corps: `<div class="form">${champ(t('nom'), inp('nom', p.nom, 'required'))}
      ${champ(t('type'), sel('type', ['tablette', 'zkteco', 'hikvision', 'suprema', 'generique'].map((x) => [x, t(x)]), p.type))}
      ${champ(t('emplacement'), inp('emplacement', p.emplacement))}${champ(t('adresseIp'), inp('adresse_ip', p.adresse_ip))}
      ${champ(t('numeroSerie'), inp('numero_serie', p.numero_serie))}
      <label class="coche"><input type="checkbox" name="actif" ${p.actif ? 'checked' : ''}> ${t('actif')}</label></div>`,
    boutons: [{ texte: t('annuler'), classe: 'btn-fantome' }, { texte: t('enregistrer'), classe: 'btn-primaire', action: async (f) => {
      await api(p.id ? 'PUT' : 'POST', p.id ? `/api/pointeuses/${p.id}` : '/api/pointeuses', lireForm(f.el)); toast(t('enregistre')); E.ctx = await api('GET', '/api/contexte'); apres();
    } }] });
}
function raccordement(p, apres) {
  const ip = (E.ctx.adresses && E.ctx.adresses[0]) || location.hostname;
  const base = `http://${ip}:${E.ctx.port || location.port}`;
  const cle = encodeURIComponent(p.cle_api);
  const code = (x) => `<span class="code" dir="ltr">${x}</span>`;
  const ecran = `<p>${t('rEcran')} ${code(`${base}/borne.html#cle=${cle}`)}</p>`;
  const blocs = {
    tablette: `<p>${t('rTablette1')} ${code(`${base}/borne.html#cle=${cle}`)}</p><p>${t('rTablette2')}</p>`,
    zkteco: `<p>${esc(t('rZk1'))}</p><ul><li>${t('rAdresseServeur')} : ${code(ip)}</li><li>${t('rPort')} : ${code(E.ctx.port || location.port)}</li></ul>
      <p>${esc(t('rZk2'))}</p>${ecran}`,
    hikvision: `<p>${esc(t('rHik1'))}</p><ul><li>URL : ${code(`${base}/api/device/hikvision?cle=${cle}`)}</li><li>${t('rProtocole')}</li></ul>
      <p>${t('rHik2')}</p>${ecran}`,
    suprema: `<p>${esc(t('rSup1'))}</p><ul><li>URL : ${code(`${base}/api/device/suprema?cle=${cle}`)}</li></ul>${ecran}`,
    generique: `<p>${t('rGen1')}</p>
      <p>${code(`POST ${base}/api/device/push`)} ${t('rAvec')} ${code(`{"cle":"${esc(p.cle_api)}","valeur":"NUMERO_BADGE"}`)}</p>
      <p>${t('rOu')} ${code(`GET ${base}/api/device/push?cle=${cle}&amp;valeur=NUMERO_BADGE`)}</p>
      <p>${t('rReponse')} ${code('{"accepte":true|false,"motif":"…","client":"…"}')} — ${t('rDecision')}</p>`,
  };
  fenetre({ titre: `${t('integration')} — ${p.nom}`,
    corps: `${blocs[p.type] || blocs.generique}<p>${t('cleApi')} : <span class="code" dir="ltr">${esc(p.cle_api)}</span></p>`,
    boutons: [{ texte: t('nouvelleCle'), classe: 'btn-danger', action: async () => { if (!await confirmer(t('nouvelleCle') + ' ?', t('nouvelleCle'), true)) return false; await api('POST', `/api/pointeuses/${p.id}/nouvelle-cle`); apres(); } }, { texte: t('fermer'), classe: 'btn-fantome' }] });
}

// ======================= Utilisateurs =======================
PAGES.utilisateurs = async (c) => {
  const l = await api('GET', '/api/utilisateurs');
  c.innerHTML = `${enTete(t('utilisateurs'), '', btn(t('nouvelUtilisateur'), { classe: 'btn-primaire', ic: 'plus', attrs: 'id="b-nouveau"' }))}
    <div class="table-wrap"><table><thead><tr><th scope="col">${t('login')}</th><th scope="col">${t('nom')}</th><th scope="col">${t('role')}</th><th scope="col">${t('habiliteManuel')}</th><th scope="col">${t('derniereConnexion')}</th><th scope="col">${t('statut')}</th><th scope="col"><span class="sr-only">${t('actions')}</span></th></tr></thead>
    <tbody>${l.map((u) => `<tr><td><b>${esc(u.login)}</b></td><td>${esc(u.nom)}</td><td>${u.role === 'admin' ? t('admin') : t('agentRole')}</td>
      <td>${u.role === 'admin' || u.pointage_manuel ? t('oui') : t('non')}</td><td class="chiffre">${esc(u.derniere_connexion || t('jamais'))}</td>
      <td>${u.actif ? `${badge('p-accepte', t('actif'), 'circle-check')}` : `${badge('p-refuse', t('inactif'), 'ban')}`}</td>
      <td class="actions"><button class="btn btn-petit" data-modif="${u.id}">${icone('pencil', 16)}<span>${t('modifier')}</span></button></td></tr>`).join('')}</tbody></table></div>`;
  const recharger = () => PAGES.utilisateurs(c);
  $('#b-nouveau').onclick = () => ficheUtilisateur({ actif: 1, role: 'agent', langue: 'fr' }, recharger);
  $$('[data-modif]').forEach((b) => { b.onclick = () => ficheUtilisateur(l.find((x) => x.id === Number(b.dataset.modif)), recharger); });
};
function ficheUtilisateur(u, apres) {
  fenetre({ titre: u.id ? u.login : t('nouvelUtilisateur'),
    corps: `<div class="form">${champ(t('login'), inp('login', u.login, 'required autocomplete="off"'))}${champ(t('nom'), inp('nom', u.nom, 'required'))}
      ${champ(t('role'), sel('role', [['agent', t('agentRole')], ['admin', t('admin')]], u.role))}
      ${champ('Langue / اللغة', sel('langue', [['fr', 'Français'], ['ar', 'العربية']], u.langue))}
      ${champ(u.id ? t('reinitMdp') : t('mdp'), '<input type="password" name="mot_de_passe" autocomplete="new-password">', 'large')}
      <label class="coche"><input type="checkbox" name="pointage_manuel" ${u.pointage_manuel ? 'checked' : ''}> ${t('habiliteManuel')}</label>
      <label class="coche"><input type="checkbox" name="actif" ${u.actif ? 'checked' : ''}> ${t('actif')}</label></div>`,
    boutons: [{ texte: t('annuler'), classe: 'btn-fantome' }, { texte: t('enregistrer'), classe: 'btn-primaire', action: async (f) => {
      await api(u.id ? 'PUT' : 'POST', u.id ? `/api/utilisateurs/${u.id}` : '/api/utilisateurs', lireForm(f.el)); toast(t('enregistre')); apres();
    } }] });
}

// ======================= Paramètres, sauvegardes, synchronisation =======================
PAGES.parametres = async (c) => {
  const [p, sv, sy] = await Promise.all([api('GET', '/api/parametres'), api('GET', '/api/sauvegardes'), api('GET', '/api/synchro')]);
  const cats = JSON.parse(p.categories || '[]');
  const ko = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' Mo' : Math.ceil(n / 1024) + ' Ko');
  c.innerHTML = `${enTete(t('parametres'))}
    <div class="grille g2">
    <section class="bloc" id="s-gen"><div class="bloc-tete"><h2>${icone('settings', 16)}${t('general')}</h2></div><div class="form">
      ${champ(t('nomRestaurant'), inp('nom_restaurant', p.nom_restaurant), 'large')}
      ${champ(t('categories'), `<textarea name="categories" rows="5">${esc(cats.join('\n'))}</textarea>`, 'large')}
      ${champ(t('dureeAffichage'), inp('duree_affichage_borne', p.duree_affichage_borne, 'type="number" min="1" max="30"'))}
      ${champ(t('devise'), inp('devise', p.devise))}</div>
      <p style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primaire" data-enr="s-gen">${icone('save', 16)}<span>${t('enregistrer')}</span></button></p></section>
    <section class="bloc" id="s-sync"><div class="bloc-tete"><h2>${icone('cloud', 16)}${t('synchroCloud')}</h2></div><div class="form">
      ${champ(t('syncUrl'), inp('sync_url', p.sync_url, 'placeholder="https://…"'), 'large')}
      ${champ(t('syncJeton'), inp('sync_jeton', p.sync_jeton, 'type="password" autocomplete="off"'), 'large')}</div>
      <p class="aide">${t('enAttente')} : <b>${sy.en_attente}</b> — ${t('dernierSucces')} : ${esc(sy.dernier_succes || '—')}${sy.erreur ? ` — <span style="color:var(--color-destructive-text)">${esc(sy.erreur)}</span>` : ''}</p>
      <p style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primaire" data-enr="s-sync">${icone('save', 16)}<span>${t('enregistrer')}</span></button> <button type="button" class="btn" id="b-sync">${icone('refresh-cw', 16)}<span>${t('synchroniser')}</span></button></p></section>
    </div>
    <section class="bloc" id="s-sauv" style="margin-top:16px"><div class="bloc-tete"><h2>${icone('database', 16)}${t('sauvegardes')}</h2></div><div class="form">
      ${champ(t('sauvegardeHeure'), inp('sauvegarde_heure', p.sauvegarde_heure, 'type="time"'))}
      ${champ(t('retention'), inp('sauvegarde_retention_jours', p.sauvegarde_retention_jours, 'type="number" min="1"'))}
      ${champ(t('dossierCopie'), inp('sauvegarde_dossier_copie', p.sauvegarde_dossier_copie, `placeholder="${/Mac/.test(navigator.platform) ? '/Users/…/Google Drive/Sauvegardes pointage' : 'C:\\Users\\…\\OneDrive\\Sauvegardes pointage'}"`), 'large')}</div>
      <p style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primaire" data-enr="s-sauv">${icone('save', 16)}<span>${t('enregistrer')}</span></button> <button type="button" class="btn" id="b-sauv">${icone('database', 16)}<span>${t('sauvegarderMaintenant')}</span></button></p>
      <p class="aide">${t('derniereSauvegarde')} : ${esc(sv.derniere || '—')} — <span class="code">${esc(sv.dossier)}</span></p>
      <div class="table-wrap"><table><thead><tr><th scope="col">${t('fichier')}</th><th scope="col">${t('date')}</th><th scope="col" class="n">${t('taille')}</th><th scope="col"><span class="sr-only">${t('actions')}</span></th></tr></thead>
      <tbody>${sv.liste.map((b) => `<tr><td><span class="code">${esc(b.fichier)}</span></td><td class="chiffre">${esc(b.date)}</td><td class="n">${ko(b.taille)}</td><td class="actions"><a class="btn btn-petit" href="/api/sauvegardes/${encodeURIComponent(b.fichier)}">${icone('download', 16)}<span>${t('telecharger')}</span></a></td></tr>`).join('') || vide(4)}</tbody></table></div></section>`;
  $$('[data-enr]').forEach((b) => { b.onclick = async () => {
    const v = lireForm($('#' + b.dataset.enr));
    if (v.categories !== undefined) v.categories = v.categories.split('\n').map((x) => x.trim()).filter(Boolean);
    try { await api('PUT', '/api/parametres', v); toast(t('enregistre')); E.ctx = await api('GET', '/api/contexte'); } catch (e) { echec(e); }
  }; });
  $('#b-sauv').onclick = async () => { try { await api('POST', '/api/sauvegardes'); toast(t('enregistre')); PAGES.parametres(c); } catch (e) { echec(e); } };
  $('#b-sync').onclick = async () => { try { const r = await api('POST', '/api/synchro'); toast(r.erreur ? r.erreur : t('enregistre'), !!r.erreur); PAGES.parametres(c); } catch (e) { echec(e); } };
};

// ======================= Journal d'audit =======================
PAGES.audit = async (c) => {
  const auj = aujourdhui();
  const d7 = new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10);
  c.innerHTML = `${enTete(t('audit'))}
    <form class="filtres" id="fa">${champ(t('du'), `<input type="date" name="du" value="${d7}">`)}${champ(t('au'), `<input type="date" name="au" value="${auj}">`)}
      ${champ(t('rechercher'), '<input name="q">')}<button type="submit" class="btn btn-primaire">${t('filtrer')}</button></form>
    <div class="table-wrap"><table><thead><tr><th scope="col">${t('date')}</th><th scope="col">${t('utilisateur')}</th><th scope="col">${t('action')}</th><th scope="col">${t('entite')}</th><th scope="col">${t('details')}</th></tr></thead><tbody id="ta"></tbody></table></div>`;
  const charger = async () => {
    const l = await api('GET', '/api/audit?' + new URLSearchParams(lireForm($('#fa'))));
    $('#ta').innerHTML = l.map((a) => `<tr><td class="chiffre" style="white-space:nowrap">${esc(a.date)}</td><td>${esc(a.utilisateur_login || '')}</td><td><b>${esc(a.action)}</b></td>
      <td>${esc(a.entite || '')}${a.entite_id ? ' #' + a.entite_id : ''}</td><td style="max-width:520px;word-break:break-word" class="aide">${esc(a.details || '')}</td></tr>`).join('') || vide(5);
  };
  $('#fa').onsubmit = (e) => { e.preventDefault(); charger().catch(echec); };
  await charger();
};
