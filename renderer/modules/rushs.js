import { $, $$, e, icon, gb, today, ymd, frDate, toast, hms } from '../lib/ui.js';

const CAMS = ['CAM-A', 'CAM-B', 'CAM-C', 'SON', 'DRONE', 'PHOTO', 'GOPRO'];
let timer = null, offProgress = null;

export function unmount() { clearInterval(timer); offProgress?.(); }

export async function mount(el, ctx) {
  const settings = await window.hc.settings.get();
  const st = {
    drives: [], source: null, scan: null, busy: false,
    dests: settings.rushDests?.length ? settings.rushDests : [],
    projectId: settings.rushProject || '', projectFree: '', date: today(), camera: settings.rushCamera || 'CAM-A', card: '', verify: true,
  };
  const projects = await ctx.projects();
  const pName = () => (st.projectId === '__free' ? st.projectFree.trim() || 'Hors projet' : projects.find((p) => String(p.id) === String(st.projectId))?.title || 'Hors projet');
  const counter = () => { const k = `${st.projectId}|${st.date}|${st.camera}`; return (settings.rushCounters?.[k] || 0) + 1; };

  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Rushs</h1><span class="grow"></span><span class="muted small">Copie sur plusieurs disques · vérification SHA-1 de chaque fichier · rapport</span></div>
    <div id="work"></div>
  </div>`;
  const work = $('#work', el);

  async function refreshDrives(force) {
    if (st.busy) return;
    const list = await window.hc.drives();
    const sig = JSON.stringify(list.map((d) => d.path + d.free));
    if (!force && sig === JSON.stringify(st.drives.map((d) => d.path + d.free))) return;
    st.drives = list;
    if (st.source && !list.some((d) => d.path === st.source.path)) { st.source = null; st.scan = null; }
    if (!st.source) { const c = list.filter((d) => d.card); if (c.length === 1) await pick(c[0].path, false); }
    render();
  }
  async function pick(p, rerender = true) {
    st.source = st.drives.find((d) => d.path === p) || { path: p, name: p.split(/[\\/]/).filter(Boolean).pop() || p };
    st.scan = null; if (rerender) render();
    st.scan = await window.hc.offload.scan(p);
    if (st.scan.first) st.date = ymd(st.scan.first);
    st.card = st.card || `Carte ${counter()}`;
    render();
  }

  function finalPath(dest) {
    const safe = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[<>:"/\\|?*]+/g, '-').trim() || 'Sans-nom';
    const sep = dest.includes('\\') ? '\\' : '/';
    return [dest.replace(/[\\/]$/, ''), safe(pName()), st.date, safe([st.camera, st.card].filter(Boolean).join('_'))].join(sep);
  }

  function render() {
    if (st.busy) return;
    const cards = st.drives.filter((d) => d.card), others = st.drives.filter((d) => !d.card);
    const destDrives = st.dests.map((d) => ({ d, drive: st.drives.find((x) => d.toUpperCase().startsWith(x.path.toUpperCase())) }));
    const sameDisk = new Set(destDrives.map((x) => x.drive?.path || x.d)).size < destDrives.length;
    const can = st.source && st.scan && st.dests.length && !st.dests.some((d) => st.source && d.toUpperCase().startsWith(st.source.path.toUpperCase()));
    work.innerHTML = `
    <div class="panel"><h2><span class="num">1</span>La carte <span class="grow"></span><button class="btn btn-small" id="r-refresh">${icon('refresh')} Actualiser</button> <button class="btn btn-small" id="r-folder">${icon('folder')} Un dossier…</button></h2>
      ${cards.length ? `<div class="drives">${cards.map((d) => `<button class="drive ${st.source?.path === d.path ? 'sel' : ''}" data-src="${e(d.path)}">${icon('card')}<b>${e(d.name || 'Carte')} <span class="muted">${e(d.letter)}</span></b><span class="muted small">${gb(d.size - d.free)} utilisés sur ${gb(d.size)}</span></button>`).join('')}</div>`
        : `<p class="muted" style="margin:0">Aucune carte détectée. Mets la carte dans le lecteur : elle apparaît toute seule. ${others.length ? 'Tu peux aussi choisir un disque ou un dossier.' : ''}</p>`}
      ${others.length ? `<details style="margin-top:10px"><summary class="muted small" style="cursor:pointer">Autres disques (${others.length})</summary><div class="drives" style="margin-top:8px">${others.map((d) => `<button class="drive ${st.source?.path === d.path ? 'sel' : ''}" data-src="${e(d.path)}">${icon('disk')}<b>${e(d.name || 'Disque')} <span class="muted">${e(d.letter)}</span></b><span class="muted small">${gb(d.free)} libres</span></button>`).join('')}</div></details>` : ''}
      ${st.source ? `<div style="margin-top:14px">${st.scan ? `<div class="stats">
        <div class="stat"><b>${st.scan.videos}</b><span>Vidéos</span></div><div class="stat"><b>${st.scan.files}</b><span>Fichiers au total</span></div>
        <div class="stat"><b>${gb(st.scan.bytes)}</b><span>À copier</span></div>
        ${st.scan.first ? `<div class="stat"><b style="font-size:20px;padding-top:8px">${e(frDate(st.scan.first))}</b><span>Première vidéo</span></div>` : ''}</div>` : '<p class="muted">Lecture de la carte…</p>'}</div>` : ''}
    </div>

    <div class="panel"><h2><span class="num">2</span>Où ranger</h2>
      <div class="grid2">
        <label class="field"><span>Projet</span><select id="r-project"><option value="">— Hors projet —</option>${projects.map((p) => `<option value="${p.id}"${String(p.id) === String(st.projectId) ? ' selected' : ''}>${e(p.title)}</option>`).join('')}<option value="__free"${st.projectId === '__free' ? ' selected' : ''}>Autre (je tape le nom)…</option></select></label>
        ${st.projectId === '__free' ? `<label class="field"><span>Nom du dossier</span><input type="text" id="r-free" value="${e(st.projectFree)}" maxlength="60"></label>` : '<span></span>'}
        <label class="field"><span>Jour de tournage</span><input type="date" id="r-date" value="${e(st.date)}"><small>${st.scan?.first ? 'Pris sur la date des vidéos de la carte.' : ''}</small></label>
        <div class="grid2" style="gap:12px">
          <label class="field"><span>Caméra / source</span><input type="text" id="r-cam" list="r-cams" value="${e(st.camera)}" maxlength="20"><datalist id="r-cams">${CAMS.map((c) => `<option value="${c}">`).join('')}</datalist></label>
          <label class="field"><span>Carte</span><input type="text" id="r-card" value="${e(st.card)}" maxlength="30" placeholder="Carte 1"></label>
        </div>
      </div>
    </div>

    <div class="panel"><h2><span class="num">3</span>Copies <span class="grow"></span><button class="btn btn-small" id="r-adddest" ${st.dests.length >= 3 ? 'disabled' : ''}>${icon('plus')} Ajouter un disque</button></h2>
      ${st.dests.length ? st.dests.map((d, i) => { const dr = destDrives[i].drive; return `<div class="dest">${icon('disk')}<span class="grow"><strong>Copie ${i + 1}</strong> · <span class="muted">${e(d)}</span><br>
        <span class="small ${dr && st.scan && dr.free < st.scan.bytes * 1.02 ? '' : 'muted'}" style="${dr && st.scan && dr.free < st.scan.bytes * 1.02 ? 'color:#f08a93' : ''}">${dr ? `${gb(dr.free)} libres sur ${e(dr.name || dr.letter)}` : 'Disque non branché ?'}</span></span>
        <button class="btn btn-small" data-chdest="${i}">Changer</button><button class="iconbtn" data-rmdest="${i}" title="Retirer">${icon('trash')}</button></div>`; }).join('')
        : '<p class="muted" style="margin-top:0">Choisis où copier. Le mieux : <strong>2 disques différents</strong> (par ex. le disque de montage + un disque de sauvegarde).</p>'}
      ${st.dests.length === 1 ? '<div class="flash warn">Une seule copie : si ce disque lâche, les rushs sont perdus. Ajoute un 2e disque si tu peux.</div>' : ''}
      ${sameDisk ? '<div class="flash warn">Deux copies sont sur le même disque : ça ne protège pas si le disque tombe en panne.</div>' : ''}
      ${st.dests.length && st.source ? `<div class="muted small" style="margin:12px 0 6px">Les fichiers iront dans :</div><div class="pathbox">${st.dests.map((d) => e(finalPath(d))).join('<br>')}</div>` : ''}
      <label class="check" style="margin-top:12px"><input type="checkbox" id="r-verify" ${st.verify ? 'checked' : ''}> Vérifier chaque copie après (recommandé : relit tout pour être sûr à 100 %)</label>
      <div class="btn-row" style="margin-top:14px"><button class="btn btn-primary btn-big" id="r-go" ${can ? '' : 'disabled'}>${icon('card')} Lancer le déchargement</button>
        ${!st.source ? '<span class="muted small">Choisis la carte.</span>' : !st.dests.length ? '<span class="muted small">Ajoute au moins un disque.</span>' : ''}</div>
    </div>`;

    $$('[data-src]', work).forEach((b) => b.addEventListener('click', () => pick(b.dataset.src)));
    $('#r-refresh', work).addEventListener('click', () => refreshDrives(true));
    $('#r-folder', work).addEventListener('click', async () => { const p = await window.hc.pickFolder('Dossier à décharger'); if (p) pick(p); });
    $('#r-project', work).addEventListener('change', (ev) => { st.projectId = ev.target.value; st.card = `Carte ${counter()}`; window.hc.settings.set({ rushProject: st.projectId }); render(); });
    $('#r-free', work)?.addEventListener('input', (ev) => { st.projectFree = ev.target.value; updatePath(); });
    $('#r-date', work).addEventListener('change', (ev) => { st.date = ev.target.value || today(); render(); });
    $('#r-cam', work).addEventListener('input', (ev) => { st.camera = ev.target.value; updatePath(); });
    $('#r-cam', work).addEventListener('change', () => window.hc.settings.set({ rushCamera: st.camera }));
    $('#r-card', work).addEventListener('input', (ev) => { st.card = ev.target.value; updatePath(); });
    $('#r-verify', work).addEventListener('change', (ev) => { st.verify = ev.target.checked; });
    const saveDests = () => window.hc.settings.set({ rushDests: st.dests });
    $('#r-adddest', work).addEventListener('click', async () => { const p = await window.hc.pickFolder('Dossier où ranger les rushs (ex. D:\\RUSHS)'); if (p && !st.dests.includes(p)) { st.dests.push(p); saveDests(); render(); } });
    $$('[data-chdest]', work).forEach((b) => b.addEventListener('click', async () => { const p = await window.hc.pickFolder('Dossier où ranger les rushs'); if (p) { st.dests[+b.dataset.chdest] = p; saveDests(); render(); } }));
    $$('[data-rmdest]', work).forEach((b) => b.addEventListener('click', () => { st.dests.splice(+b.dataset.rmdest, 1); saveDests(); render(); }));
    $('#r-go', work).addEventListener('click', start);
  }
  function updatePath() { const pb = $('.pathbox', work); if (pb) pb.innerHTML = st.dests.map((d) => e(finalPath(d))).join('<br>'); }

  async function start() {
    st.busy = true;
    const t0 = Date.now();
    work.innerHTML = `<div class="panel"><h2 id="p-title">Copie en cours…</h2>
      <p class="muted" id="p-file" style="margin:0 0 10px">Préparation…</p>
      <div class="progress"><i id="p-bar" style="width:0%"></i></div>
      <div class="stats" style="margin-top:14px"><div class="stat"><b id="p-pct">0 %</b><span>Avancement</span></div><div class="stat"><b id="p-speed">—</b><span>Vitesse</span></div>
        <div class="stat"><b id="p-eta">—</b><span>Temps restant</span></div><div class="stat"><b id="p-count">0</b><span>Fichiers</span></div></div>
      <p class="muted small">Ne retire pas la carte et ne débranche pas les disques. Le PC ne se mettra pas en veille.</p>
      <button class="btn btn-danger" id="p-cancel">Annuler</button></div>`;
    $('#p-cancel', work).addEventListener('click', () => { if (confirm('Annuler le déchargement ? Ce qui est déjà copié reste sur les disques (relancer reprendra là où ça s’est arrêté).')) window.hc.offload.cancel(); });
    offProgress = window.hc.offload.onProgress((p) => {
      const ph = p.phase === 'verify' ? 'Vérification des copies…' : p.phase === 'repair' ? 'Réparation d’un fichier…' : 'Copie en cours…';
      $('#p-title', work).textContent = ph;
      $('#p-file', work).textContent = p.file || '';
      const pct = p.bytesTotal ? Math.min(100, (p.bytesDone / p.bytesTotal) * 100) : 0;
      $('#p-bar', work).style.width = pct.toFixed(1) + '%';
      $('#p-pct', work).textContent = Math.floor(pct) + ' %';
      $('#p-speed', work).textContent = p.speed ? Math.round(p.speed / 1e6) + ' Mo/s' : '—';
      $('#p-eta', work).textContent = p.speed ? hms(Math.max(0, (p.bytesTotal - p.bytesDone) / p.speed)) : '—';
      $('#p-count', work).textContent = `${p.done}/${p.total}`;
    });
    const projectId = st.projectId && st.projectId !== '__free' ? Number(st.projectId) : null;
    let res, err;
    try {
      res = await window.hc.offload.start({ source: st.source.path, destinations: st.dests, project: pName(), date: st.date, camera: st.camera.trim(), card: st.card.trim(), verify: st.verify, operator: ctx.me.name });
    } catch (x) { err = x; }
    offProgress?.(); st.busy = false;
    if (err) {
      const cancelled = /ANNUL/.test(err.message);
      work.innerHTML = `<div class="panel"><h2>${cancelled ? 'Déchargement annulé' : 'Problème pendant le déchargement'}</h2><div class="flash ${cancelled ? 'warn' : ''}">${e(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</div><button class="btn" id="back">Revenir</button></div>`;
      $('#back', work).addEventListener('click', render); return;
    }
    // compteur de cartes pour ce projet / jour / caméra
    const k = `${st.projectId}|${st.date}|${st.camera}`;
    settings.rushCounters = { ...(settings.rushCounters || {}), [k]: counter() };
    await window.hc.settings.set({ rushCounters: settings.rushCounters });
    let sent = false;
    try {
      sent = await ctx.saveToSite('rush_offloads', { project_id: projectId, shoot_date: st.date, camera: st.camera.trim().slice(0, 40), card_label: st.card.trim().slice(0, 80), files: res.files, bytes: res.bytes, verified: !!res.verified, destinations: res.roots, folder: res.roots[0].slice(-300), note: res.errors.length ? `${res.errors.length} fichier(s) en erreur` : '', user_id: ctx.me.id });
    } catch (x) { toast('Le site n’a pas accepté l’enregistrement : ' + x.message); }
    work.innerHTML = `<div class="panel">
      <h2>${res.ok ? '✓ Carte déchargée' + (res.verified ? ' et vérifiée' : '') : '⚠ Déchargement terminé avec des erreurs'}</h2>
      ${res.ok ? `<div class="flash ok">${res.files} fichiers · ${gb(res.bytes)} · ${res.roots.length} copie${res.roots.length > 1 ? 's' : ''}${res.verified ? ' identiques au bit près' : ''} · ${hms(res.seconds)}${res.repaired ? ` · ${res.repaired} fichier(s) recopié(s) automatiquement` : ''}${res.skipped ? ` · ${res.skipped} déjà présent(s)` : ''}</div>`
        : `<div class="flash">${res.errors.length} copie(s) ne sont pas identiques à la carte. <strong>Ne formate pas la carte</strong> : relance le déchargement ou change de disque.</div><div class="pathbox">${res.errors.slice(0, 20).map((x) => e(x.dest + ' — ' + x.file)).join('<br>')}</div>`}
      <div class="pathbox" style="margin:12px 0">${res.roots.map((r) => e(r)).join('<br>')}</div>
      <p class="muted small">Un rapport (_HC_rapport…txt) et les empreintes des fichiers sont dans chaque dossier. ${sent ? 'Le déchargement est noté sur le site.' : ''}</p>
      <div class="btn-row">${res.roots.map((r, i) => `<button class="btn" data-open="${i}">${icon('folder')} Ouvrir la copie ${i + 1}</button>`).join('')}
        ${res.ok && (/^[A-Z]:\\$/i.test(st.source.path) || st.source.path.startsWith('/Volumes/')) ? `<button class="btn" id="eject">Éjecter la carte</button>` : ''}
        <button class="btn btn-primary" id="next">Carte suivante</button></div>
      ${res.ok && res.verified ? '<p class="muted small" style="margin-top:12px">Tu peux formater la carte dans la caméra.</p>' : ''}
    </div>`;
    $$('[data-open]', work).forEach((b) => b.addEventListener('click', () => window.hc.openPath(res.roots[+b.dataset.open])));
    $('#eject', work)?.addEventListener('click', async () => { toast((await window.hc.offload.eject(st.source.path)) ? 'Carte éjectée, tu peux la retirer.' : 'Éjection impossible : retire-la depuis Windows.', 'ok'); });
    $('#next', work).addEventListener('click', () => { st.source = null; st.scan = null; st.card = `Carte ${counter()}`; refreshDrives(true); });
    new Notification('Hors-Champ Studio', { body: res.ok ? `Carte déchargée (${res.files} fichiers, ${gb(res.bytes)}).` : 'Déchargement terminé avec des erreurs.' });
  }

  render();
  await refreshDrives(true);
  timer = setInterval(() => refreshDrives(false), 3000);
}
export function resume() {}
