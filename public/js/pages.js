// Pages : supervision, pointages, clients, entreprises.
'use strict';

const AVATAR = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#E2E8F0"/><circle cx="20" cy="15" r="7" fill="#94A3B8"/><path d="M6 38c2-9 8-13 14-13s12 4 14 13z" fill="#94A3B8"/></svg>');

/** Lignes cliquables : toute la ligne réagit à la souris ; au clavier et pour les lecteurs d'écran,
 *  l'action passe par le bouton [data-ouvrir] (nom du client) — un vrai bouton, annoncé comme tel. */
function lignesCliquables(tbody, action) {
  $$('tr[data-id]', tbody).forEach((tr) => {
    tr.onclick = (e) => {
      const cible = e.target.closest('button, a');
      if (cible && !cible.hasAttribute('data-ouvrir')) return;
      action(Number(tr.dataset.id), tr);
    };
  });
}
const enTete = (titre, sous, outils = '') => `<div class="titre-page"><div><h1>${esc(titre)}</h1>${sous ? `<span class="sous">${esc(sous)}</span>` : ''}</div><div class="outils">${outils}</div></div>`;

// ======================= Supervision temps réel =======================
function lignePointage(p, nouveau = false) {
  const nom = p.client ? `${p.client.nom} ${p.client.prenom}` : (p.code === 'INCONNU' ? `${t('identifiant')} ?` : '—');
  return `<li class="${nouveau ? 'nouveau' : ''}">
    <img class="vignette" alt="" width="40" height="40" src="${p.client && p.client.photo ? p.client.photo : AVATAR}">
    <div style="min-width:0"><div class="qui">${esc(nom)}</div>
      <div class="quoi">${pastille(p.statut)}${p.service ? `<span>${esc(nomService(p.service))}</span>` : ''}<span>${esc(motifTraduit(p))}</span>${p.manuel ? badge('p-info', t('manuel'), 'hand') : ''}${p.hors_ligne ? badge('p-alerte', t('horsLigne'), 'wifi-off') : ''}</div></div>
    <div class="quand"><b>${heureCourte(p.heure)}</b>${esc(p.pointeuse ? p.pointeuse.nom : '')}</div></li>`;
}

PAGES.supervision = async (c) => {
  let d = await api('GET', '/api/supervision');
  const enLigne = (p) => p.actif && p.derniere_connexion && (Date.now() - new Date(p.derniere_connexion.replace(' ', 'T')).getTime() < 10 * 60e3);
  const rendreKpis = () => {
    const s = d.service ? d.services.find((x) => x.id === d.service.id) : null;
    const pct = s && s.ayants_droit ? Math.round((s.servis / s.ayants_droit) * 100) : null;
    const actives = d.pointeuses.filter((p) => p.actif);
    return `
      <div class="kpi principal-kpi"><span class="etiquette">${icone('utensils', 16)}${t('servisService')}${s ? ` — ${esc(nomService(s))}` : ''}</span>
        <span class="valeur">${s ? s.servis : '—'} ${s ? `<small>${t('surAyantsDroit')} ${s.ayants_droit}</small>` : ''}</span>
        <div class="jauge" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct || 0}" aria-label="${esc(t('tauxPassage'))}"><i style="transform:scaleX(${(pct || 0) / 100})"></i></div></div>
      <div class="kpi"><span class="etiquette">${icone('chart-column', 16)}${t('tauxPassage')}</span><span class="valeur">${pct == null ? '—' : pct + '<small> %</small>'}</span><span class="note">${s ? `${s.heure_debut}–${s.heure_fin}` : t('aucunService')}</span></div>
      <div class="kpi"><span class="etiquette">${icone('circle-x', 16)}${t('refusJour')}</span><span class="valeur">${s ? s.refus : '—'}</span><span class="note">${t('journee')} ${dateFr(d.date_service)}</span></div>
      <div class="kpi ${d.alertes.length ? 'alerte' : ''}"><span class="etiquette">${icone('triangle-alert', 16)}${t('alertesJour')}</span><span class="valeur">${d.alertes.length}</span><span class="note">${t('journee')} ${dateFr(d.date_service)}</span></div>
      <div class="kpi"><span class="etiquette">${icone('scan-line', 16)}${t('pointeusesEnLigne')}</span><span class="valeur">${actives.filter(enLigne).length}<small> / ${actives.length}</small></span><span class="note">&nbsp;</span></div>`;
  };
  const rendreServices = () => d.services.map((s) => {
    const enCours = d.service && d.service.id === s.id;
    const pct = s.ayants_droit ? Math.min(1, s.servis / s.ayants_droit) : 0;
    return `<div class="bloc service-carte"><div class="tete"><b>${esc(nomService(s))}</b><span class="muet chiffre">${s.heure_debut}–${s.heure_fin}</span>${enCours ? badge('p-info', t('serviceEnCours'), 'clock') : ''}</div>
      <div class="chiffres"><span>${t('servis')} <b>${s.servis}</b> / ${s.ayants_droit}</span><span>${t('refus')} <b>${s.refus}</b></span>${s.annules ? `<span>${t('annule')} <b>${s.annules}</b></span>` : ''}</div>
      <div class="jauge" aria-hidden="true"><i style="transform:scaleX(${pct})"></i></div></div>`;
  }).join('');
  const rendrePointeuses = () => d.pointeuses.map((p) => `<tr><td><b>${esc(p.nom)}</b><div class="aide">${esc(p.emplacement || '')}</div></td>
      <td>${!p.actif ? badge('p-refuse', t('inactif'), 'ban') : enLigne(p) ? badge('p-accepte', t('enLigne'), 'wifi') : badge('p-alerte', t('horsLigneDepuis'), 'wifi-off')}</td>
      <td class="n muet">${p.derniere_connexion ? esc(dateFr(p.derniere_connexion.slice(0, 10)).slice(0, 5) + ' ' + p.derniere_connexion.slice(11, 16)) : t('jamais')}</td></tr>`).join('');
  const rendreAlertes = () => (d.alertes.length ? `<ul class="flux">${d.alertes.map((a) => lignePointage(a)).join('')}</ul>` : `<div class="vide-etat">${icone('shield-check', 28)}<span>${t('aucuneAlerte')}</span></div>`);
  const rendreFlux = () => (d.derniers.length ? d.derniers.map((p) => lignePointage(p)).join('') : `<li style="display:block"><div class="vide-etat">${icone('list-checks', 28)}<span>${t('aucunPointage')}</span></div></li>`);

  c.innerHTML = `${enTete(t('supervision'), `${E.ctx.restaurant} — ${t('journee')} ${dateFr(d.date_service)}`, peutForcer() ? btn(t('pointageManuel'), { classe: 'btn-primaire', ic: 'hand', attrs: 'id="b-manuel"' }) : '')}
    <div id="bandeau"></div>
    <section class="kpis" id="kpis" aria-label="${esc(t('supervision'))}">${rendreKpis()}</section>
    <section class="services-ligne" id="services">${rendreServices()}</section>
    <div class="grille g-sup">
      <section class="bloc"><div class="bloc-tete"><h2>${icone('list-checks', 18)}${t('derniersPointages')}</h2></div><ul class="flux" id="flux">${rendreFlux()}</ul></section>
      <div class="pile">
        <section class="bloc"><div class="bloc-tete"><h2>${icone('triangle-alert', 18)}${t('alertes')}</h2></div><div id="alertes">${rendreAlertes()}</div></section>
        <section class="bloc"><div class="bloc-tete"><h2>${icone('scan-line', 18)}${t('etatPointeuses')}</h2></div><div class="table-wrap"><table><tbody id="tpointeuses">${rendrePointeuses()}</tbody></table></div>
          ${estAdmin() && d.synchro ? `<p class="aide" style="margin-top:8px">${icone('cloud', 14)} ${t('synchroCloud')} : ${d.synchro.en_attente} ${t('enAttente')}${d.synchro.erreur ? ` (${esc(d.synchro.erreur)})` : ''}</p>` : ''}</section>
      </div></div>`;
  if ($('#b-manuel')) $('#b-manuel').onclick = () => fenetrePointageManuel();

  let minuterie;
  const rafraichir = () => { clearTimeout(minuterie); minuterie = setTimeout(async () => {
    try {
      d = await api('GET', '/api/supervision'); if (E.page !== 'supervision') return;
      $('#kpis').innerHTML = rendreKpis(); $('#services').innerHTML = rendreServices(); $('#alertes').innerHTML = rendreAlertes(); $('#tpointeuses').innerHTML = rendrePointeuses();
    } catch { /* */ }
  }, 400); };
  E.ecouteurs.add((type, p) => {
    if (type === 'pointage') {
      const flux = $('#flux'); if (!flux) return;
      if (flux.querySelector('.vide-etat')) flux.innerHTML = '';
      flux.insertAdjacentHTML('afterbegin', lignePointage(p, true));
      while (flux.children.length > 60) flux.lastElementChild.remove();
      rafraichir();
    } else if (type === 'alerte') {
      bip(false);
      const nom = p.client ? `${p.client.nom} ${p.client.prenom}` : '';
      $('#bandeau').innerHTML = `<div class="bandeau-alerte" role="alert">${icone('triangle-alert', 20)}<div><b>${t('alerteDouble')} : ${esc(nom)}</b><br>${esc(nomService(p.service))} — ${esc(motifTraduit(p))} — ${esc(p.pointeuse ? p.pointeuse.nom : '')} ${heureCourte(p.heure)}</div>
        ${btn(t('fermer'), { classe: 'btn-petit', attrs: 'id="b-ok-alerte"' })}</div>`;
      $('#b-ok-alerte').onclick = () => { $('#bandeau').innerHTML = ''; };
    } else if (type === 'annulation') rafraichir();
  });
  const auto = setInterval(() => { if (E.page !== 'supervision') return clearInterval(auto); rafraichir(); }, 60000);
};

/** RG6 : pointage manuel d'un client sans badge, motif obligatoire. */
function fenetrePointageManuel() {
  let choisi = null;
  const services = E.ctx.services.filter((s) => s.actif);
  const f = fenetre({
    titre: t('pointageManuel'),
    corps: `<div class="form">
      ${champ(t('chercherClient'), `<div class="champ-icone">${icone('search', 16)}<input id="m-q" required></div>`, 'large')}
      <div class="large" id="m-res"></div>
      ${champ(t('service'), sel('service_id', [['', `${t('serviceAuto')}${E.ctx.service ? ' (' + nomService(E.ctx.service) + ')' : ''}`], ...services.map((s) => [s.id, nomService(s)])], ''), 'large')}
      ${champ(t('motif'), '<textarea name="motif" required></textarea>', 'large')}</div>`,
    boutons: [{ texte: t('annuler'), classe: 'btn-fantome' }, { texte: t('valider'), classe: 'btn-primaire', icone: 'check', action: async (fx) => {
      if (!choisi) throw champInvalide($('#m-q', fx.el), t('choisirClientListe'));
      const v = lireForm(fx.el);
      if (!v.motif.trim()) throw champInvalide($('[name=motif]', fx.el), t('champObligatoire'));
      const r = await api('POST', '/api/pointages/manuel', { client_id: choisi.id, service_id: v.service_id || null, motif: v.motif });
      toast(`${choisi.nom} ${choisi.prenom} — ${motifTraduit(r)}`, r.statut !== 'accepte');
      bip(r.statut === 'accepte');
    } }],
  });
  rechercheClient($('#m-q', f.el), $('#m-res', f.el), (cl) => {
    choisi = cl;
    if (cl) { $('#m-q', f.el).removeAttribute('aria-invalid'); $('[name=motif]', f.el).focus(); }
  });
}

// ======================= Pointages (historique) =======================
PAGES.pointages = async (c) => {
  const services = E.ctx.services;
  c.innerHTML = `${enTete(t('pointages'), '', peutForcer() ? btn(t('pointageManuel'), { classe: 'btn-primaire', ic: 'hand', attrs: 'id="b-manuel"' }) : '')}
    <form class="filtres" id="filtres">
      ${champ(t('rechercher'), `<div class="champ-icone">${icone('search', 16)}<input name="q" type="search"></div>`, 'recherche')}
      ${champ(t('du'), `<input type="date" name="du" value="${aujourdhui()}">`)}
      ${champ(t('au'), `<input type="date" name="au" value="${aujourdhui()}">`)}
      ${champ(t('service'), sel('service_id', [['', t('tous')], ...services.map((s) => [s.id, nomService(s)])], ''))}
      ${champ(t('statut'), sel('statut', [['', t('tous')], ['accepte', t('accepte')], ['refuse', t('refuse')], ['annule', t('annule')]], ''))}
      ${champ(t('pointeuse'), sel('pointeuse_id', [['', t('toutes')], ...E.ctx.pointeuses.map((p) => [p.id, p.nom])], ''))}
      <label class="coche"><input type="checkbox" name="manuel"> ${t('manuel')}</label>
      <button class="btn btn-primaire" type="submit">${icone('sliders-horizontal', 16)}<span>${t('filtrer')}</span></button></form>
    <div class="table-wrap"><table><thead><tr><th scope="col">${t('heure')}</th><th scope="col">${t('client')}</th><th scope="col">${t('service')}</th><th scope="col">${t('pointeuse')}</th>
      <th scope="col">${t('statut')}</th><th scope="col">${t('motif')}</th><th scope="col">${t('agent')}</th><th scope="col"><span class="sr-only">${t('actions')}</span></th></tr></thead><tbody id="tp">${squelette(8)}</tbody></table></div>
    <div class="pied-table" id="compte" role="status"></div>`;
  if ($('#b-manuel')) $('#b-manuel').onclick = () => fenetrePointageManuel();
  const charger = async () => {
    const v = lireForm($('#filtres'));
    const qs = new URLSearchParams({ du: v.du, au: v.au, service_id: v.service_id, statut: v.statut, pointeuse_id: v.pointeuse_id, q: v.q, manuel: v.manuel ? '1' : '' });
    const lignes = await api('GET', '/api/pointages?' + qs);
    $('#tp').innerHTML = lignes.map((p) => `<tr>
      <td class="n" style="text-align:start;white-space:nowrap">${dateFr(p.heure.slice(0, 10))} <b>${p.heure.slice(11, 19)}</b></td>
      <td>${p.client_id ? `<button type="button" class="btn-lien" data-client="${p.client_id}">${esc(p.nom)} ${esc(p.prenom)}</button>` : `<span class="muet">${esc(p.identifiant_apercu || '—')}</span>`}</td>
      <td>${esc(E.lang === 'ar' && p.service_ar ? p.service_ar : p.service || '—')}</td><td>${esc(p.pointeuse || '—')}</td>
      <td><div style="display:flex;gap:4px;flex-wrap:wrap">${pastille(p.statut)}${p.manuel ? badge('p-info', t('manuel'), 'hand') : ''}${p.hors_ligne ? badge('p-alerte', t('horsLigne'), 'wifi-off') : ''}</div></td>
      <td>${esc(motifTraduit({ code: p.code_motif, motif: p.motif }))}${p.statut === 'annule' ? `<div class="aide">${t('annulePar')} ${esc(p.annule_par_login)} : ${esc(p.motif_annulation)}</div>` : ''}</td>
      <td>${esc(p.agent || '')}</td>
      <td class="actions">${estAdmin() && p.statut === 'accepte' ? btn(t('annuler'), { classe: 'btn-danger btn-petit', ic: 'rotate-ccw', attrs: `data-annuler="${p.id}"` }) : ''}</td></tr>`).join('') || vide(8);
    const nA = lignes.filter((x) => x.statut === 'accepte').length, nR = lignes.filter((x) => x.statut === 'refuse').length;
    $('#compte').innerHTML = `<span>${lignes.length} ${t('resultats')}</span>${badge('p-accepte', `${t('accepte')} : ${nA}`, 'circle-check')}${badge('p-refuse', `${t('refuse')} : ${nR}`, 'circle-x')}`;
    $$('[data-client]').forEach((b) => { b.onclick = () => ficheClient(Number(b.dataset.client)); });
    $$('[data-annuler]').forEach((b) => { b.onclick = () => annulerPointage(Number(b.dataset.annuler), charger); });
  };
  $('#filtres').onsubmit = (e) => { e.preventDefault(); occupe(e.submitter || $('#filtres button[type=submit]'), () => charger().catch(echec)); };
  await charger();
};

/** RG7 : annulation par l'administrateur, motif obligatoire. */
function annulerPointage(id, apres) {
  fenetre({ titre: t('annulerPointage'), taille: 'etroite', corps: champ(t('motifAnnulation'), '<textarea name="motif" required></textarea>'),
    boutons: [{ texte: t('fermer'), classe: 'btn-fantome' }, { texte: t('annulerPointage'), classe: 'btn-danger-plein', icone: 'rotate-ccw', action: async (f) => {
      await api('POST', `/api/pointages/${id}/annuler`, { motif: lireForm(f.el).motif }); toast(t('enregistre')); apres && apres();
    } }] });
}

// ======================= Clients =======================
PAGES.clients = async (c) => {
  const admin = estAdmin();
  c.innerHTML = `${enTete(t('clients'), admin ? '' : t('lectureSeule'), admin
    ? `${btn(t('modeleImport'), { ic: 'file-spreadsheet', attrs: 'id="b-modele"' })}${btn(t('importExcel'), { ic: 'upload', attrs: 'id="b-import"' })}${btn(t('nouveauClient'), { classe: 'btn-primaire', ic: 'plus', attrs: 'id="b-nouveau"' })}` : '')}
    <form class="filtres" id="filtres">
      ${champ(t('rechercher'), `<div class="champ-icone">${icone('search', 16)}<input name="q" type="search" placeholder="${esc(t('chercherClient'))}"></div>`, 'recherche')}
      ${champ(t('categorie'), sel('categorie', [['', t('toutes')], ...E.ctx.categories.map((x) => [x, x])], ''))}
      ${champ(t('entreprise'), sel('entreprise_id', [['', t('toutes')], ...E.ctx.entreprises.map((x) => [x.id, x.nom])], ''))}
      ${champ(t('statut'), sel('actif', [['', t('tous')], ['1', t('actif')], ['0', t('inactif')]], '1'))}
      <label class="coche"><input type="checkbox" name="expire"> ${t('expiresSeulement')}</label>
      <button class="btn btn-primaire" type="submit">${icone('sliders-horizontal', 16)}<span>${t('filtrer')}</span></button></form>
    <div class="table-wrap"><table><thead><tr><th scope="col">${t('nom')}</th><th scope="col">${t('categorie')}</th><th scope="col">${t('entreprise')}</th><th scope="col">${t('telephone')}</th>
      <th scope="col">${t('droits')}</th><th scope="col">${t('validite')}</th><th scope="col">${t('identifiants')}</th><th scope="col">${t('statut')}</th></tr></thead><tbody id="tc">${squelette(8)}</tbody></table></div>
    <div class="pied-table"><span id="compte" role="status"></span>
      <nav class="pagination" aria-label="${esc(t('page'))}">
        <button type="button" class="btn btn-petit" id="b-prec">${icone('chevron-left', 16)}<span>${t('precedent')}</span></button>
        <span id="num-page" class="chiffre"></span>
        <button type="button" class="btn btn-petit" id="b-suiv"><span>${t('suivant')}</span>${icone('chevron-right', 16)}</button></nav></div>`;
  const PAR_PAGE = 100; let pageCli = 0;
  const ICI = { badge: 'credit-card', empreinte: 'fingerprint', visage: 'scan-face', qr: 'qr-code' };
  const charger = async () => {
    const v = lireForm($('#filtres'));
    const r = await api('GET', '/api/clients?' + new URLSearchParams({ q: v.q, categorie: v.categorie, entreprise_id: v.entreprise_id, actif: v.actif, expire: v.expire ? '1' : '', limite: PAR_PAGE, decalage: pageCli * PAR_PAGE }));
    const auj = aujourdhui();
    $('#tc').innerHTML = r.lignes.map((cl) => `<tr class="cliquable" data-id="${cl.id}">
      <td><div class="cellule-client"><span class="avatar-initiales" aria-hidden="true">${esc(initiales(cl.nom + ' ' + cl.prenom))}</span><div><button type="button" class="btn-lien" data-ouvrir><b>${esc(cl.nom)}</b> ${esc(cl.prenom)}</button>${cl.matricule ? `<div class="aide chiffre">${esc(cl.matricule)}</div>` : ''}</div></div></td>
      <td>${esc(cl.categorie || '')}</td><td>${esc(cl.entreprise || '')}</td><td class="chiffre">${esc(cl.telephone || '')}</td>
      <td>${cl.droits.map((id) => esc(nomService(E.ctx.services.find((s) => s.id === id)))).join(', ')}</td>
      <td class="chiffre" style="white-space:nowrap">${cl.date_debut || cl.date_fin ? `${dateFr(cl.date_debut) || '…'} ${fleche()} ${dateFr(cl.date_fin) || '…'}` : ''}${cl.date_fin && cl.date_fin < auj ? ' ' + badge('p-refuse', t('expire'), 'calendar') : ''}</td>
      <td>${cl.identifiants ? `<span style="display:inline-flex;gap:6px" title="${esc([...new Set(cl.identifiants.split(','))].map((x) => t(x)).join(', '))}">${[...new Set(cl.identifiants.split(','))].map((x) => `<span aria-label="${esc(t(x))}" role="img">${icone(ICI[x] || 'info', 16)}</span>`).join('')}</span>` : badge('p-alerte', '—', 'triangle-alert')}</td>
      <td>${cl.actif ? badge('p-accepte', t('actif'), 'circle-check') : badge('p-refuse', t('desactive'), 'ban')}</td></tr>`).join('') || vide(8);
    const nbPages = Math.max(1, Math.ceil(r.total / PAR_PAGE));
    $('#compte').textContent = r.total ? `${pageCli * PAR_PAGE + 1}–${pageCli * PAR_PAGE + r.lignes.length} / ${r.total} ${t('resultats')}` : `0 ${t('resultats')}`;
    $('#num-page').textContent = `${t('page')} ${pageCli + 1} / ${nbPages}`;
    $('#b-prec').disabled = pageCli === 0; $('#b-suiv').disabled = pageCli + 1 >= nbPages;
    $('.pagination').classList.toggle('cache', nbPages < 2);
    lignesCliquables($('#tc'), (id, tr) => { $$('#tc tr.selection').forEach((x) => x.classList.remove('selection')); tr.classList.add('selection'); ficheClient(id, charger); });
  };
  $('#filtres').onsubmit = (e) => { e.preventDefault(); pageCli = 0; occupe($('#filtres button[type=submit]'), () => charger().catch(echec)); };
  $('#b-prec').onclick = () => { if (pageCli > 0) { pageCli--; occupe($('#b-prec'), () => charger().catch(echec)); } };
  $('#b-suiv').onclick = () => { pageCli++; occupe($('#b-suiv'), () => charger().catch(echec)); };
  if (admin) {
    $('#b-nouveau').onclick = () => ficheClient(null, charger);
    $('#b-modele').onclick = () => telecharger('/api/clients/modele-import');
    $('#b-import').onclick = () => importerClients(charger);
  }
  await charger();
};

function importerClients(apres) {
  return fenetre({ titre: t('importExcel'), taille: 'etroite',
    corps: `${champ(t('choisirFichier'), '<input type="file" accept=".xlsx" id="fichier">')}<div id="res-import" role="status"></div>`,
    boutons: [{ texte: t('fermer'), classe: 'btn-fantome' }, { texte: t('importExcel'), classe: 'btn-primaire', icone: 'upload', action: async (fx) => {
      const file = $('#fichier', fx.el).files[0]; if (!file) throw new Error(t('choisirFichier'));
      const r = await api('POST', '/api/clients/import', { fichier: await lireFichier(file) });
      $('#res-import', fx.el).innerHTML = `<h3 style="margin:16px 0 8px">${t('resultatImport')}</h3><div style="display:flex;gap:6px;flex-wrap:wrap">${badge('p-accepte', `${r.crees} ${t('crees')}`, 'plus')}${badge('p-info', `${r.modifies} ${t('modifies')}`, 'pencil')}${badge(r.erreurs.length ? 'p-refuse' : 'p-neutre', `${r.erreurs.length} ${t('erreurs')}`, 'triangle-alert')}</div>
        ${r.erreurs.length ? `<ul class="aide">${r.erreurs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
      apres && apres(); E.ctx = await api('GET', '/api/contexte');
      return false;
    } }] });
}

/** Fiche client dans le panneau de détail : création / modification (admin) ou consultation (agent). */
async function ficheClient(id, apres) {
  const admin = estAdmin();
  const cl = id ? await api('GET', `/api/clients/${id}`) : { actif: 1, droits: E.ctx.services.filter((s) => s.actif).map((s) => s.id), identifiants: [], derniers_pointages: [] };
  let photo = cl.photo || null, photoModifiee = false;
  const dis = admin ? '' : 'disabled';
  const auj = aujourdhui();
  const statut = !id ? '' : !cl.actif ? badge('p-refuse', t('desactive'), 'ban') : cl.date_fin && cl.date_fin < auj ? badge('p-refuse', t('expire'), 'calendar') : badge('p-accepte', t('actif'), 'circle-check');
  const corps = `
    ${id ? `<div class="entete-fiche"><img alt="" src="${photo || AVATAR}" id="apercu-tete"><div><h2>${esc(cl.nom)} ${esc(cl.prenom)}</h2><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${statut}${cl.categorie ? badge('p-neutre', cl.categorie) : ''}${cl.entreprise ? badge('p-neutre', cl.entreprise, 'building-2') : ''}</div></div></div>` : ''}
    <div class="form">
    <div class="section-form">${t('photo')}</div>
    <div class="large photo-client"><img id="apercu-photo" alt="" width="104" height="104" src="${photo || AVATAR}">
      ${admin ? `<div class="boutons"><label class="btn btn-petit">${icone('image', 16)}<span>${t('choisirPhoto')}</span><input type="file" accept="image/*" id="f-photo" class="sr-only"></label>
        ${btn(t('prendrePhoto'), { classe: 'btn-petit', ic: 'camera', attrs: 'id="b-webcam"' })}${btn(t('retirerPhoto'), { classe: 'btn-petit btn-fantome', ic: 'trash-2', attrs: 'id="b-sans-photo"' })}</div>` : ''}</div>
    <div class="section-form">${t('identite')}</div>
    ${champ(t('nom'), inp('nom', cl.nom, `required autocomplete="off" ${dis}`))}${champ(t('prenom'), inp('prenom', cl.prenom, `autocomplete="off" ${dis}`))}
    ${champ(t('telephone'), inp('telephone', cl.telephone, `type="tel" ${dis}`))}${champ(t('matricule'), inp('matricule', cl.matricule, dis))}
    <div class="section-form">${t('rattachement')}</div>
    ${champ(t('categorie'), `<input name="categorie" list="l-cat" value="${esc(cl.categorie || '')}" ${dis}><datalist id="l-cat">${E.ctx.categories.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`)}
    ${champ(t('entreprise'), sel('entreprise_id', [['', '—'], ...E.ctx.entreprises.map((x) => [x.id, x.nom])], cl.entreprise_id, dis))}
    <div class="section-form">${t('droits')}</div>
    <fieldset class="large" style="border:0;padding:0;margin:0"><legend class="sr-only">${t('droits')}</legend><div class="coches">${E.ctx.services.map((s) => `<label class="coche"><input type="checkbox" name="droits" data-liste="1" value="${s.id}" ${cl.droits.includes(s.id) ? 'checked' : ''} ${dis}> ${esc(nomService(s))} <span class="muet chiffre">${s.heure_debut}–${s.heure_fin}</span></label>`).join('')}</div></fieldset>
    <div class="section-form">${t('validite')}</div>
    ${champ(t('debut'), `<input type="date" name="date_debut" value="${esc(cl.date_debut || '')}" ${dis}>`)}
    ${champ(t('fin'), `<input type="date" name="date_fin" value="${esc(cl.date_fin || '')}" ${dis}>`)}
    <label class="coche large"><input type="checkbox" name="actif" ${cl.actif ? 'checked' : ''} ${dis}> ${t('actif')}</label>
  </div>
  <div id="zone-ident"></div><div id="zone-histo"></div>`;
  const boutons = admin ? [{ texte: t('fermer'), classe: 'btn-fantome' }, { texte: t('enregistrer'), classe: 'btn-primaire', icone: 'save', action: async (f) => {
    const v = lireForm(f.el);
    if (!v.nom.trim()) throw champInvalide($('[name=nom]', f.el), t('champObligatoire'));
    const corpsReq = { ...v, droits: (v.droits || []).map(Number), actif: v.actif };
    if (photoModifiee) corpsReq.photo = photo;
    const r = await api(id ? 'PUT' : 'POST', id ? `/api/clients/${id}` : '/api/clients', corpsReq);
    toast(t('enregistre')); apres && apres();
    if (!id) { f.fermer(); ficheClient(r.id, apres); return false; }
  } }] : [{ texte: t('fermer'), classe: 'btn-fantome' }];
  const f = fenetre({ titre: id ? t('ficheClient') : t('nouveauClient'), tiroir: true, corps, boutons });
  const majPhoto = (p) => { photo = p; photoModifiee = true; $('#apercu-photo', f.el).src = p || AVATAR; $('#apercu-photo', f.el).dispatchEvent(new Event('change', { bubbles: true })); if ($('#apercu-tete', f.el)) $('#apercu-tete', f.el).src = p || AVATAR; };
  if (admin) {
    $('#f-photo', f.el).onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const img = new Image(); img.onload = () => majPhoto(redimensionner(img)); img.src = await lireFichier(file);
    };
    $('#b-sans-photo', f.el).onclick = () => majPhoto(null);
    $('#b-webcam', f.el).onclick = () => webcam(majPhoto);
  }
  if (id) { rendreIdentifiants(f, cl); rendreHistorique(f, cl); }
}

function rendreIdentifiants(f, cl) {
  const admin = estAdmin();
  const ICI = { badge: 'credit-card', empreinte: 'fingerprint', visage: 'scan-face', qr: 'qr-code' };
  const z = $('#zone-ident', f.el);
  z.innerHTML = `<h3 style="margin:24px 0 8px">${t('identifiants')}</h3>
    <div class="table-wrap"><table><tbody>${cl.identifiants.map((i) => `<tr><td><span style="display:inline-flex;gap:8px;align-items:center">${icone(ICI[i.type], 16)}${t(i.type)}</span></td><td class="chiffre">${esc(i.apercu || '')}</td><td class="aide">${esc(i.cree_le.slice(0, 10))}</td>
      <td class="actions">${admin && i.type === 'qr' ? btn(t('voirQr'), { classe: 'btn-petit', ic: 'qr-code', attrs: `data-qr="${i.id}"` }) : ''}${admin ? `<button type="button" class="btn btn-petit btn-danger btn-icone" data-suppr="${i.id}" aria-label="${esc(t('supprimer') + ' ' + t(i.type))}">${icone('trash-2', 16)}</button>` : ''}</td></tr>`).join('') || vide(4)}</tbody></table></div>
    ${admin ? `<div class="form" style="margin-top:12px;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) auto;align-items:end">
      ${champ(t('type'), sel('i-type', [['badge', t('badge')], ['empreinte', t('empreinte')], ['visage', t('visage')], ['qr', t('qr')]], 'badge', 'id="i-type" data-sans-garde'))}
      ${champ(t('valeur'), `<input id="i-valeur" autocomplete="off" data-sans-garde placeholder="${esc(t('valeurBadge'))}">`)}
      ${btn(t('ajouter'), { classe: 'btn-primaire', ic: 'plus', attrs: 'id="b-ajout-ident"' })}</div>` : ''}`;
  const recharger = async () => { const n = await api('GET', `/api/clients/${cl.id}`); Object.assign(cl, n); rendreIdentifiants(f, cl); };
  $$('[data-suppr]', z).forEach((b) => { b.onclick = async () => { if (await confirmer(t('supprimer') + ' ?', t('supprimer'), true)) { await api('DELETE', `/api/identifiants/${b.dataset.suppr}`).catch(echec); recharger(); } }; });
  $$('[data-qr]', z).forEach((b) => { b.onclick = async () => afficherQr((await api('GET', `/api/identifiants/${b.dataset.qr}/qr`)).lien_qr, cl); });
  if (!admin) return;
  const type = $('#i-type', z), val = $('#i-valeur', z);
  type.onchange = () => { val.disabled = type.value === 'qr'; val.placeholder = type.value === 'badge' ? t('valeurBadge') : type.value === 'qr' ? '' : t('valeurBio'); };
  const ajouter = () => occupe($('#b-ajout-ident', z), async () => {
    try {
      const r = await api('POST', `/api/clients/${cl.id}/identifiants`, { type: type.value, valeur: val.value });
      val.value = ''; toast(t('enregistre')); await recharger();
      if (r.lien_qr) afficherQr(r.lien_qr, cl);
    } catch (e) { echec(e); }
  });
  $('#b-ajout-ident', z).onclick = ajouter;
  val.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } }; // lecteur USB : numéro + Entrée
}

function afficherQr(lien, cl) {
  const hote = (E.ctx.adresses && E.ctx.adresses[0] && ['localhost', '127.0.0.1'].includes(location.hostname)) ? `${location.protocol}//${E.ctx.adresses[0]}:${location.port || E.ctx.port}` : location.origin;
  const url = hote + lien;
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  fenetre({ titre: `${t('qr')} — ${cl.nom} ${cl.prenom}`, taille: 'etroite',
    corps: `<div class="qr-carte" id="carte-qr">${q.createSvgTag({ cellSize: 6, margin: 2, scalable: true, alt: t('qr') })}<h3>${esc(cl.nom)} ${esc(cl.prenom)}</h3><p class="aide">${t('qrExplication')}</p><p class="code">${esc(url)}</p></div>`,
    boutons: [{ texte: t('copier'), icone: 'copy', action: async () => { await navigator.clipboard.writeText(url); toast(t('copie')); return false; } },
      { texte: t('imprimer'), classe: 'btn-primaire', icone: 'printer', action: () => { const w = window.open('', '_blank'); w.document.write(`<html><body style="font-family:sans-serif;text-align:center">${$('#carte-qr').innerHTML}<script>window.print()<\/script></body></html>`); w.document.close(); return false; } }] });
}

function rendreHistorique(f, cl) {
  $('#zone-histo', f.el).innerHTML = `<h3 style="margin:24px 0 8px">${t('historique')}</h3><div class="table-wrap"><table><tbody>
    ${cl.derniers_pointages.map((p) => `<tr><td class="chiffre" style="white-space:nowrap">${dateFr(p.heure.slice(0, 10))} ${p.heure.slice(11, 16)}</td><td>${esc(p.service || '—')}</td><td>${pastille(p.statut)}</td><td>${esc(p.motif || '')}</td></tr>`).join('') || vide(4)}
    </tbody></table></div>`;
}

function webcam(rappel) {
  let flux;
  const f = fenetre({ titre: t('prendrePhoto'), taille: 'etroite', corps: '<video class="webcam" autoplay playsinline muted></video>',
    boutons: [{ texte: t('annuler'), classe: 'btn-fantome' }, { texte: t('capturer'), classe: 'btn-primaire', icone: 'camera', action: (fx) => { rappel(redimensionner($('video', fx.el))); } }] });
  f.onFermer = () => flux && flux.getTracks().forEach((x) => x.stop());
  navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } })
    .then((s) => { flux = s; $('video', f.el).srcObject = s; })
    .catch((e) => f.erreur(e.message));
}

// ======================= Entreprises =======================
PAGES.entreprises = async (c) => {
  const charger = async () => {
    const l = await api('GET', '/api/entreprises');
    c.innerHTML = `${enTete(t('entreprises'), '', btn(t('nouvelleEntreprise'), { classe: 'btn-primaire', ic: 'plus', attrs: 'id="b-nouveau"' }))}
      <div class="table-wrap"><table><thead><tr><th scope="col">${t('nom')}</th><th scope="col">${t('contact')}</th><th scope="col">${t('telephone')}</th><th scope="col">${t('email')}</th><th scope="col" class="n">${t('nbClients')}</th><th scope="col">${t('statut')}</th><th scope="col"><span class="sr-only">${t('actions')}</span></th></tr></thead>
      <tbody>${l.map((e) => `<tr><td><div class="cellule-client"><span class="avatar-initiales" aria-hidden="true">${icone('building-2', 16)}</span><b>${esc(e.nom)}</b></div></td><td>${esc(e.contact || '')}</td><td class="chiffre">${esc(e.telephone || '')}</td><td>${esc(e.email || '')}</td>
        <td class="n">${e.nb_clients}</td><td>${e.actif ? badge('p-accepte', t('actif'), 'circle-check') : badge('p-refuse', t('inactif'), 'ban')}</td>
        <td class="actions">${btn(t('releveMensuel'), { classe: 'btn-petit', ic: 'file-text', attrs: `data-releve="${e.id}"` })}${btn(t('modifier'), { classe: 'btn-petit', ic: 'pencil', attrs: `data-modif="${e.id}"` })}</td></tr>`).join('') || vide(7)}</tbody></table></div>`;
    $('#b-nouveau').onclick = () => ficheEntreprise({ actif: 1 }, charger);
    $$('[data-modif]').forEach((b) => { b.onclick = () => ficheEntreprise(l.find((x) => x.id === Number(b.dataset.modif)), charger); });
    $$('[data-releve]').forEach((b) => { b.onclick = () => { location.hash = `#/rapports/releve_entreprise/${b.dataset.releve}`; }; });
  };
  await charger();
};
function ficheEntreprise(e, apres) {
  fenetre({ titre: e.id ? e.nom : t('nouvelleEntreprise'),
    corps: `<div class="form">${champ(t('nom'), inp('nom', e.nom, 'required'), 'large')}${champ(t('contact'), inp('contact', e.contact))}${champ(t('telephone'), inp('telephone', e.telephone, 'type="tel"'))}
      ${champ(t('email'), inp('email', e.email, 'type="email"'))}${champ(t('adresse'), inp('adresse', e.adresse))}
      <label class="coche"><input type="checkbox" name="actif" ${e.actif ? 'checked' : ''}> ${t('actif')}</label></div>`,
    boutons: [{ texte: t('annuler'), classe: 'btn-fantome' }, { texte: t('enregistrer'), classe: 'btn-primaire', icone: 'save', action: async (f) => {
      await api(e.id ? 'PUT' : 'POST', e.id ? `/api/entreprises/${e.id}` : '/api/entreprises', lireForm(f.el));
      toast(t('enregistre')); E.ctx = await api('GET', '/api/contexte'); apres && apres();
    } }] });
}
