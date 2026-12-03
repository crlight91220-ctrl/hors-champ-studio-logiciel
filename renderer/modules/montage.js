// Montage automatique des rediffs : l'IA repère les meilleurs moments, ffmpeg monte
import { $, $$, e, icon, gb, toast, modal, hms } from '../lib/ui.js';

let el, ctx, offProg = null;
const st = { file: null, info: null, analysis: null, opts: null, busy: false };
const TYPE = { drole: ['Drôle', 'gold'], fort: ['Fort', 'red'], info: ['Info', ''], emotion: ['Émotion', 'ok'] };
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const outDirOf = (f) => f.replace(/\.[^.\\/]+$/, '') + '_montage';
const clean = (m) => String(m || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function unmount() { offProg?.(); }
export async function mount(box, c) {
  el = box; ctx = c;
  const saved = (await window.hc.settings.get()).montage || {};
  st.opts = { minutes: 5, shorts: 3, master: 'prores', compress: true, subtitles: true, context: '', ...saved };
  offProg = window.hc.edit.onProgress(progress);
  if (st.analysis) return review();
  home();
}
export function resume() {}

async function keyModal() {
  modal(`<h2>Clé IA gratuite (Groq)</h2>
    <p>Le montage auto utilise <strong>Groq</strong> : la transcription et l’IA sont <strong>gratuites</strong>, sans carte bancaire (environ 8 h de vidéo par jour).</p>
    <ol class="small" style="line-height:1.9;padding-left:18px">
      <li>Va sur <a href="#" id="k-link">console.groq.com</a> et crée un compte (Google ou e-mail).</li>
      <li>Menu <strong>API Keys</strong> → <strong>Create API Key</strong> → nomme-la « Hors-Champ ».</li>
      <li>Copie la clé (elle commence par <code>gsk_</code>) et colle-la ici.</li></ol>
    <label class="field"><span>Clé Groq</span><input type="password" class="inp" id="k-val" placeholder="gsk_…" autocomplete="off"><small>Chiffrée sur ce PC. Ne la partage pas.</small></label>
    <div class="btn-row"><button class="btn btn-primary" id="k-save">Enregistrer</button><button class="btn" data-close>Annuler</button></div>`, (m, close) => {
    m.querySelector('[data-close]').addEventListener('click', close);
    $('#k-link', m).addEventListener('click', (ev) => { ev.preventDefault(); window.hc.openExternal('https://console.groq.com/keys'); });
    $('#k-save', m).addEventListener('click', async () => {
      const v = $('#k-val', m).value.trim();
      if (!/^gsk_/.test(v)) return toast('Ça ne ressemble pas à une clé Groq (elle commence par gsk_).');
      await window.hc.secret.set('groq_key', v); close(); toast('Clé enregistrée ✓', 'ok'); home();
    });
  });
}

async function home() {
  const [hasKey, recent] = await Promise.all([window.hc.secret.has('groq_key'), window.hc.edit.recent()]);
  const o = st.opts;
  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Montage auto</h1><span class="grow"></span><button class="btn btn-small" id="m-key">${icon('gear')} Clé IA ${hasKey ? '✓' : ''}</button></div>
    ${hasKey ? '' : `<div class="flash warn">Pour commencer, ajoute ta clé IA gratuite (2 minutes). <button class="btn btn-small" id="m-key2" style="margin-left:10px">Configurer</button></div>`}
    <div class="grid2" style="align-items:start">
      <div class="panel"><h2><span class="num">1</span>La vidéo</h2>
        ${recent.length ? `<p class="muted small" style="margin-top:0">Derniers enregistrements du live :</p><ul class="list">${recent.map((r) => `<li><span class="grow"><strong class="ellipsis" style="display:block">${e(r.name)}</strong><span class="muted small">${new Date(r.mtime).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })} · ${gb(r.size)}</span></span><button class="btn btn-small ${st.file === r.path ? 'btn-primary' : ''}" data-pick="${e(r.path)}">${st.file === r.path ? '✓ Choisie' : 'Choisir'}</button></li>`).join('')}</ul>` : '<p class="muted small">Aucun enregistrement du live trouvé.</p>'}
        <button class="btn" id="m-file" style="margin-top:10px">${icon('folder')} Choisir une autre vidéo…</button>
        ${st.file ? `<div class="pathbox" style="margin-top:12px">${e(st.file)}${st.info ? `<br><span style="color:var(--white)">${hms(st.info.duration)} · ${st.info.width}×${st.info.height}</span>` : ''}</div>` : ''}
      </div>
      <div class="panel"><h2><span class="num">2</span>Ce que tu veux</h2>
        <label class="field"><span>De quoi parle la vidéo ? (aide l’IA, facultatif)</span><input class="inp" id="o-context" maxlength="200" value="${e(o.context)}" placeholder="Ex. live coulisses du tournage du Dernier Silence avec Timothé"></label>
        <div class="grid2" style="gap:12px">
          <label class="field"><span>Best-of 16:9</span><select class="inp" id="o-min">${[0, 2, 3, 5, 8, 10, 15].map((n) => `<option value="${n}"${n === o.minutes ? ' selected' : ''}>${n ? 'environ ' + n + ' min' : 'Pas de best-of'}</option>`).join('')}</select></label>
          <label class="field"><span>Shorts 9:16</span><select class="inp" id="o-shorts">${[0, 1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}"${n === o.shorts ? ' selected' : ''}>${n ? n + ' short' + (n > 1 ? 's' : '') : 'Aucun'}</option>`).join('')}</select></label>
        </div>
        <label class="field"><span>Qualité du best-of</span><select class="inp" id="o-master">
          <option value="prores"${o.master === 'prores' ? ' selected' : ''}>Non compressé (ProRes) — pour retoucher dans DaVinci</option>
          <option value="mp4"${o.master === 'mp4' ? ' selected' : ''}>MP4 très haute qualité — prêt à publier</option></select>
          <small>Le ProRes est énorme (≈ 1 Go par minute en 1080p) mais garde toute la qualité.</small></label>
        <label class="check"><input type="checkbox" id="o-compress" ${o.compress ? 'checked' : ''}> Faire aussi la <strong>rediff complète compressée</strong> (MP4 léger, à publier ou archiver)</label>
        <label class="check"><input type="checkbox" id="o-subs" ${o.subtitles ? 'checked' : ''}> Sous-titres incrustés sur les Shorts</label>
        <p class="muted small">Tu reçois aussi les sous-titres .srt de toute la vidéo, à mettre sur YouTube.</p>
      </div>
    </div>
    <div class="btn-row" style="margin-top:16px"><button class="btn btn-primary btn-big" id="m-go" ${st.file && hasKey ? '' : 'disabled'}>${icon('live')} Analyser la vidéo</button>
      <span class="muted small">Étape 1 : l’IA repère les moments. Tu valides, puis le logiciel monte.</span></div>
  </div>`;
  $('#m-key', el).addEventListener('click', keyModal); $('#m-key2', el)?.addEventListener('click', keyModal);
  const pick = async (f) => { st.file = f; st.info = await window.hc.edit.probe(f).catch(() => null); const cached = await window.hc.edit.cached(outDirOf(f)); home(); if (cached && confirm('Cette vidéo a déjà été analysée. Reprendre l’analyse précédente (sans réutiliser l’IA) ?')) { st.analysis = cached; review(); } };
  $$('[data-pick]', el).forEach((b) => b.addEventListener('click', () => pick(b.dataset.pick)));
  $('#m-file', el).addEventListener('click', async () => { const f = await window.hc.edit.pickVideo(); if (f) pick(f); });
  const saveOpts = () => { Object.assign(o, { context: $('#o-context', el).value.trim(), minutes: +$('#o-min', el).value, shorts: +$('#o-shorts', el).value, master: $('#o-master', el).value, compress: $('#o-compress', el).checked, subtitles: $('#o-subs', el).checked }); window.hc.settings.set({ montage: o }); };
  $$('input,select', el).forEach((i) => i.addEventListener('change', saveOpts));
  $('#m-go', el).addEventListener('click', () => { saveOpts(); analyze(); });
}

function busyView(title) {
  st.busy = true;
  el.innerHTML = `<div class="page"><div class="page-head"><h1>Montage auto</h1></div><div class="panel"><h2 id="b-title">${e(title)}</h2>
    <p class="muted" id="b-label" style="margin:0 0 10px">Préparation…</p><div class="progress"><i id="b-bar" style="width:0%"></i></div>
    <p class="muted small" id="b-eta"></p><ul class="list small" id="b-done"></ul>
    <button class="btn btn-danger" id="b-cancel" style="margin-top:12px">Annuler</button></div></div>`;
  $('#b-cancel', el).addEventListener('click', () => { if (confirm('Annuler ?')) window.hc.edit.cancel(); });
}
let lastStep = '', stepStart = 0;
function progress(s) {
  const bar = $('#b-bar', el); if (!bar) return;
  if (s.step !== lastStep) {
    if (lastStep) $('#b-done', el).insertAdjacentHTML('beforeend', `<li>${icon('check')} <span>${e($('#b-label', el).textContent.replace(/….*$/, ''))}</span></li>`);
    lastStep = s.step; stepStart = Date.now();
  }
  $('#b-label', el).textContent = s.label;
  bar.style.width = Math.round((s.p || 0) * 100) + '%';
  const el2 = (Date.now() - stepStart) / 1000;
  $('#b-eta', el).textContent = s.p > 0.03 && s.p < 1 ? `Encore environ ${hms(el2 / s.p - el2)} pour cette étape` : '';
}

async function analyze() {
  busyView('Analyse de la vidéo');
  lastStep = '';
  try {
    st.analysis = await window.hc.edit.analyze({ file: st.file, outDir: outDirOf(st.file), title: st.file.split(/[\\/]/).pop(), context: st.opts.context, bestOfMinutes: st.opts.minutes, shorts: st.opts.shorts });
    st.busy = false;
    if (!st.analysis.moments.length) { toast('L’IA n’a trouvé aucun moment marquant. Essaie de décrire la vidéo dans « De quoi parle la vidéo ».'); return home(); }
    review();
  } catch (err) {
    st.busy = false;
    const m = clean(err.message);
    if (m === 'NO_KEY') { home(); return keyModal(); }
    toast(/ANNUL/.test(m) ? 'Analyse annulée.' : m); home();
  }
}

function review() {
  const A = st.analysis;
  const sel = { best: new Set(A.bestOf), shorts: new Set(A.shorts) };
  const total = () => [...sel.best].reduce((t, id) => { const m = A.moments.find((x) => x.id === id); return t + (m ? m.end - m.start : 0); }, 0);
  const src = 'file:///' + st.file.replace(/\\/g, '/').replace(/^\/+/, '');
  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Les moments trouvés</h1><span class="grow"></span><button class="btn btn-small" id="r-back">← Autre vidéo</button></div>
    <div class="grid2" style="grid-template-columns:1.3fr 1fr;align-items:start">
      <div class="panel">
        <p class="muted small" style="margin-top:0">${A.moments.length} moments repérés dans ${hms(A.duration)} de vidéo. Coche ce que tu veux garder. Clique sur ▶ pour vérifier.</p>
        <ul class="list" id="r-list">${A.moments.map((m) => `<li>
          <button class="iconbtn" data-play="${m.id}" title="Voir">${icon('play')}</button>
          <span class="grow"><strong>${e(m.titre)}</strong> <span class="badge ${TYPE[m.type]?.[1] || ''}">${e(TYPE[m.type]?.[0] || m.type)}</span><br>
            <span class="muted small">${mmss(m.start)} → ${mmss(m.end)} · ${Math.round(m.end - m.start)} s · note ${m.score}/10</span></span>
          <label class="check small"><input type="checkbox" data-best="${m.id}" ${sel.best.has(m.id) ? 'checked' : ''}> Best-of</label>
          <label class="check small" title="${m.end - m.start > 62 ? 'Coupé à 60 s' : ''}"><input type="checkbox" data-short="${m.id}" ${sel.shorts.has(m.id) ? 'checked' : ''}> Short</label></li>`).join('')}</ul>
      </div>
      <div style="position:sticky;top:20px">
        <div class="panel"><video id="r-video" src="${e(src)}" controls preload="metadata" style="width:100%;background:#000;aspect-ratio:16/9"></video>
          <p class="muted small" id="r-now" style="margin:8px 0 0"></p></div>
        <div class="panel">
          <div class="stats"><div class="stat"><b id="r-total">${hms(total())}</b><span>Durée du best-of</span></div><div class="stat"><b id="r-ns">${sel.shorts.size}</b><span>Shorts</span></div></div>
          <p class="muted small">Sortie : ${st.opts.master === 'prores' ? 'best-of ProRes (DaVinci)' : 'best-of MP4 HQ'}${st.opts.compress ? ' · rediff compressée' : ''} · sous-titres .srt<br>Dossier : ${e(outDirOf(st.file))}</p>
          <button class="btn btn-primary btn-big" id="r-go" style="width:100%">${icon('check')} Lancer le montage</button>
        </div>
      </div>
    </div></div>`;
  const video = $('#r-video', el);
  let stopAt = null;
  video.addEventListener('timeupdate', () => { if (stopAt && video.currentTime >= stopAt) { video.pause(); stopAt = null; } });
  video.addEventListener('error', () => { $('#r-now', el).textContent = 'Aperçu indisponible pour ce format (le montage marchera quand même).'; });
  $$('[data-play]', el).forEach((b) => b.addEventListener('click', () => { const m = A.moments.find((x) => x.id === +b.dataset.play); video.currentTime = m.start; stopAt = m.end; video.play(); $('#r-now', el).textContent = '▶ ' + m.titre; }));
  $$('[data-best]', el).forEach((c) => c.addEventListener('change', () => { c.checked ? sel.best.add(+c.dataset.best) : sel.best.delete(+c.dataset.best); $('#r-total', el).textContent = hms(total()); }));
  $$('[data-short]', el).forEach((c) => c.addEventListener('change', () => { c.checked ? sel.shorts.add(+c.dataset.short) : sel.shorts.delete(+c.dataset.short); $('#r-ns', el).textContent = sel.shorts.size; }));
  $('#r-back', el).addEventListener('click', () => { st.analysis = null; home(); });
  $('#r-go', el).addEventListener('click', () => {
    if (!sel.best.size && !sel.shorts.size && !st.opts.compress) return toast('Coche au moins un moment.');
    renderAll([...sel.best], [...sel.shorts]);
  });
}

async function renderAll(bestOf, shorts) {
  $('#r-video', el)?.pause();
  busyView('Montage en cours');
  lastStep = '';
  try {
    const r = await window.hc.edit.render({ file: st.file, outDir: outDirOf(st.file), analysis: st.analysis, bestOf, shorts, master: st.opts.master, compress: st.opts.compress, subtitles: st.opts.subtitles });
    st.busy = false;
    const name = (f) => f.split(/[\\/]/).pop();
    el.innerHTML = `<div class="page"><div class="page-head"><h1>Montage terminé ✓</h1></div>
      <div class="panel"><div class="flash ok">${r.files.length} fichiers créés dans ${e(outDirOf(st.file))}</div>
        <ul class="list">${r.files.map((f) => `<li>${icon(/SHORT/.test(f) ? 'play' : /\.srt$/.test(f) ? 'text' : 'live')}<span class="grow ellipsis">${e(name(f))}</span><button class="btn btn-small" data-open="${e(f)}">Ouvrir</button></li>`).join('')}</ul>
        <div class="btn-row" style="margin-top:14px"><button class="btn btn-primary" id="d-folder">${icon('folder')} Ouvrir le dossier</button><button class="btn" id="d-again">Changer la sélection</button><button class="btn" id="d-new">Autre vidéo</button></div>
        <p class="muted small" style="margin-top:12px">Dans DaVinci : glisse le fichier ProRes dans la timeline. Les .srt s’importent dans YouTube Studio → Sous-titres.</p></div></div>`;
    $$('[data-open]', el).forEach((b) => b.addEventListener('click', () => window.hc.openPath(b.dataset.open)));
    $('#d-folder', el).addEventListener('click', () => window.hc.openPath(outDirOf(st.file)));
    $('#d-again', el).addEventListener('click', review);
    $('#d-new', el).addEventListener('click', () => { st.analysis = null; st.file = null; home(); });
    new Notification('Hors-Champ Studio', { body: 'Montage auto terminé ✓' });
  } catch (err) {
    st.busy = false;
    const m = clean(err.message);
    toast(/ANNUL/.test(m) ? 'Montage annulé.' : 'Erreur pendant le montage : ' + m);
    review();
  }
}
