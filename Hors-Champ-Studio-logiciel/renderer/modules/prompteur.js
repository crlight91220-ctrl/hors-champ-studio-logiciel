// Prompteur : on écrit / charge le texte ici, il défile sur un 2e écran (ou plein écran ici)
import { $, $$, e, icon, toast } from '../lib/ui.js';

let st, el, offs = [], playing = false, pos = 0, raf = null, last = 0, qi = 0, qn = 0;
const DEF = { text: 'Colle ou écris ton texte ici.\n\nUne idée par paragraphe, des phrases courtes : c’est plus facile à lire face caméra.\n\nEspace = lecture / pause · ↑ ↓ = vitesse · ← → = reculer / avancer · Échap = fermer.', size: 64, speed: 60, mirror: false, flipV: false, margin: 12, line: 35, color: '#FFFFFF', bg: '#000000', countdown: 3, upper: false, mode: 'scroll' };

const push = () => { const { _t, ...clean } = st; window.hc.prompter.state({ ...clean, playing, pos, qi }); };
const persist = () => { const { _t, ...clean } = st; window.hc.settings.set({ prompter: clean }); };

export function unmount() { offs.forEach((f) => f()); offs = []; cancelAnimationFrame(raf); }
export async function mount(box) {
  el = box;
  const saved = (await window.hc.settings.get()).prompter;
  st = { ...DEF, ...(saved || {}) };
  const screens = await window.hc.screens();
  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Prompteur</h1><span class="grow"></span>
      <button class="btn" id="p-load">${icon('folder')} Ouvrir un .txt</button></div>
    <div class="prompt-layout">
      <div><textarea class="prompt-text" id="p-text" spellcheck="true">${e(st.text)}</textarea>
        <p class="muted small" id="p-words"></p></div>
      <div>
        <div class="panel">
          <label class="field"><span>Mode</span><select class="inp" id="p-mode">
            <option value="scroll"${st.mode !== 'interview' ? ' selected' : ''}>Défilement — texte lu face caméra</option>
            <option value="interview"${st.mode === 'interview' ? ' selected' : ''}>Interview — une question à la fois</option></select>
            <small id="p-modehelp"></small></label>
          <label class="field"><span>Écran du prompteur</span><select class="inp" id="p-screen">${screens.map((s) => `<option value="${s.id}">${e(s.label)}</option>`).join('')}</select>
            <small>Branche l’écran du prompteur (ou une tablette en 2e écran) puis choisis-le.</small></label>
          <button class="btn btn-primary btn-big" style="width:100%" id="p-open">${icon('screen')} Ouvrir le prompteur</button>
          <div class="ctrl-big" style="margin-top:10px" id="ctrl-scroll">
            <button class="btn" id="c-back" title="Revenir au début">⏮</button>
            <button class="btn" id="c-play">${icon('play')} Lecture</button>
            <button class="btn" id="c-slow" title="Moins vite">−</button><button class="btn" id="c-fast" title="Plus vite">+</button>
          </div>
          <div class="ctrl-big" style="margin-top:10px" id="ctrl-int">
            <button class="btn" id="q-prev">◀ Précédente</button><button class="btn btn-primary" id="q-next">Suivante ▶</button>
          </div>
          <div class="prompt-mini" id="p-mini" style="margin-top:12px"><div class="line"></div><div class="inner"></div></div>
        </div>
        <div class="panel">
          <label class="field"><span>Vitesse <b id="v-speed"></b></span><input type="range" id="p-speed" min="10" max="250" value="${st.speed}"></label>
          <label class="field"><span>Taille du texte <b id="v-size"></b></span><input type="range" id="p-size" min="28" max="160" value="${st.size}"></label>
          <label class="field"><span>Marges sur les côtés</span><input type="range" id="p-margin" min="0" max="30" value="${st.margin}"></label>
          <label class="field"><span>Ligne de lecture (hauteur)</span><input type="range" id="p-line" min="15" max="60" value="${st.line}"></label>
          <label class="check"><input type="checkbox" id="p-mirror" ${st.mirror ? 'checked' : ''}> Miroir horizontal (prompteur avec vitre sur la caméra)</label>
          <label class="check"><input type="checkbox" id="p-upper" ${st.upper ? 'checked' : ''}> Tout en majuscules</label>
          <label class="field" style="margin-top:8px"><span>Compte à rebours avant de défiler</span><select class="inp" id="p-count">${[0, 3, 5].map((n) => `<option value="${n}"${n === st.countdown ? ' selected' : ''}>${n ? n + ' secondes' : 'Aucun'}</option>`).join('')}</select></label>
        </div>
      </div>
    </div></div>`;

  const lab = () => { $('#v-speed', el).textContent = st.speed; $('#v-size', el).textContent = st.size + ' px'; };
  const words = () => { const n = (st.text.match(/\S+/g) || []).length, nq = st.text.split(/\n\s*\n/).filter((x) => x.trim()).length; $('#p-words', el).textContent = st.mode === 'interview' ? `${nq} question${nq > 1 ? 's' : ''}` : `${n} mots · environ ${Math.max(1, Math.round(n / 150))} min à l’oral`; };
  const modeUI = () => {
    const i = st.mode === 'interview';
    $('#ctrl-scroll', el).classList.toggle('hide', i); $('#ctrl-int', el).classList.toggle('hide', !i);
    $('#p-speed', el).closest('.field').classList.toggle('hide', i);
    $('#p-modehelp', el).textContent = i ? 'Sépare chaque question par une ligne vide. Télécommande « suivant » ou flèche ↓ = question suivante.' : 'Espace ou télécommande = lecture / pause. Molette = avancer / reculer en douceur.';
  };
  lab(); words(); mini(); modeUI();
  $('#p-mode', el).addEventListener('change', (ev) => { st.mode = ev.target.value; qi = 0; modeUI(); words(); mini(); push(); persist(); });
  $('#q-prev', el).addEventListener('click', () => cmd('prev'));
  $('#q-next', el).addEventListener('click', () => cmd('next'));
  $('#p-text', el).addEventListener('input', (ev) => { st.text = ev.target.value; words(); mini(); push(); clearTimeout(st._t); st._t = setTimeout(persist, 600); });
  for (const [id, k, num] of [['p-speed', 'speed', 1], ['p-size', 'size', 1], ['p-margin', 'margin', 1], ['p-line', 'line', 1]]) {
    $('#' + id, el).addEventListener('input', (ev) => { st[k] = num ? +ev.target.value : ev.target.value; lab(); mini(); push(); persist(); });
  }
  $('#p-mirror', el).addEventListener('change', (ev) => { st.mirror = ev.target.checked; push(); persist(); });
  $('#p-upper', el).addEventListener('change', (ev) => { st.upper = ev.target.checked; mini(); push(); persist(); });
  $('#p-count', el).addEventListener('change', (ev) => { st.countdown = +ev.target.value; persist(); });
  $('#p-load', el).addEventListener('click', async () => {
    const f = await window.hc.pickFile([{ name: 'Texte', extensions: ['txt', 'fountain', 'md'] }]);
    if (!f) return; if (f.text == null) return toast('Seuls les fichiers .txt sont lus (copie-colle depuis Word ou Google Docs).');
    st.text = f.text; $('#p-text', el).value = f.text; words(); mini(); push(); persist();
  });
  $('#p-open', el).addEventListener('click', async () => { await window.hc.prompter.open(+$('#p-screen', el).value); });
  $('#c-play', el).addEventListener('click', () => cmd('toggle'));
  $('#c-back', el).addEventListener('click', () => cmd('top'));
  $('#c-slow', el).addEventListener('click', () => cmd('slower'));
  $('#c-fast', el).addEventListener('click', () => cmd('faster'));
  offs.push(window.hc.prompter.onReady(() => push()));
  offs.push(window.hc.prompter.onPos((p) => { pos = p.pos; playing = p.playing; qi = p.qi ?? qi; qn = p.qn ?? qn; if (p.speed) { st.speed = p.speed; $('#p-speed', el).value = st.speed; lab(); } playBtn(); mini(); }));
  offs.push(window.hc.prompter.onClosed(() => { playing = false; playBtn(); }));
}
function cmd(c) {
  if (st.mode === 'interview' && (c === 'next' || c === 'prev')) {
    const n = st.text.split(/\n\s*\n/).filter((x) => x.trim()).length;
    qi = Math.max(0, Math.min(n - 1, qi + (c === 'next' ? 1 : -1))); mini();
    return window.hc.prompter.cmd({ c: 'goto', i: qi });
  }
  window.hc.prompter.cmd({ c, countdown: st.countdown });
}
function playBtn() { const b = $('#c-play', el); if (b) b.innerHTML = playing ? `${icon('pause')} Pause` : `${icon('play')} Lecture`; }
function mini() {
  const m = $('#p-mini', el); if (!m) return;
  if (st.mode === 'interview') {
    const qs = st.text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    const inner = m.querySelector('.inner');
    inner.style.top = '14%'; inner.style.fontSize = '18px'; inner.style.left = inner.style.right = '6%';
    inner.innerHTML = `<div style="color:var(--red-txt);font-size:11px;letter-spacing:.2em;margin-bottom:8px">QUESTION ${Math.min(qi + 1, qs.length)} / ${qs.length}</div>${e(qs[qi] || '')}`;
    m.querySelector('.line').style.display = 'none';
    return;
  }
  m.querySelector('.line').style.display = '';
  const inner = m.querySelector('.inner'), scale = 0.28;
  inner.textContent = st.upper ? st.text.toUpperCase() : st.text;
  inner.style.fontSize = st.size * scale + 'px'; inner.style.lineHeight = 1.35;
  inner.style.left = inner.style.right = st.margin + '%';
  m.querySelector('.line').style.top = st.line + '%';
  inner.style.top = (m.clientHeight * st.line / 100 - pos * scale) + 'px';
}
export function resume() {}
