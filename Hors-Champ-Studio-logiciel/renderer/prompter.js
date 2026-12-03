// Fenêtre plein écran du prompteur
//  - mode « défilement » : le texte monte en continu, tout en douceur
//  - mode « interview »  : une question à la fois, en grand, question suivante avec la télécommande
const T = document.getElementById('text'), L = document.getElementById('line'), C = document.getElementById('count'), H = document.getElementById('hud');
const Q = document.getElementById('q');
let st = { text: '', size: 64, speed: 60, margin: 12, line: 35, mirror: false, upper: false, mode: 'scroll' };
let pos = 0, target = 0, playing = false, last = 0, counting = null, hudT;
let qi = 0, questions = [];

const fmt = (s) => (st.upper ? s.toUpperCase() : s);
function maxPos() { return Math.max(0, T.scrollHeight - innerHeight * (st.line / 100) - st.size * 2); }

function apply() {
  document.body.classList.toggle('mirror', !!st.mirror);
  document.body.classList.toggle('interview', st.mode === 'interview');
  T.style.fontSize = st.size + 'px';
  T.style.left = T.style.right = st.margin + '%';
  T.textContent = fmt(st.text) + '\n\n■ FIN ■\n\n\n\n';
  L.style.top = st.line + '%';
  questions = st.text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  qi = Math.min(qi, Math.max(0, questions.length - 1));
  renderQ(); draw();
}
function renderQ() {
  if (st.mode !== 'interview') return;
  const cur = questions[qi] || '', next = questions[qi + 1] || '';
  Q.style.left = Q.style.right = st.margin + '%';
  Q.innerHTML = `<div class="qn">${questions.length ? `Question ${qi + 1} / ${questions.length}` : 'Aucune question'}</div>
    <div class="qc" style="font-size:${st.size}px">${esc(fmt(cur))}</div>
    ${next ? `<div class="qx" style="font-size:${Math.round(st.size * 0.42)}px">Ensuite : ${esc(fmt(next))}</div>` : '<div class="qx" style="font-size:' + Math.round(st.size * 0.42) + 'px">Dernière question</div>'}`;
}
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function draw() {
  T.style.transform = `translate3d(0, ${innerHeight * st.line / 100 - pos - st.size * 0.6}px, 0)`;
}
function hud(msg) { H.textContent = msg; clearTimeout(hudT); hudT = setTimeout(() => (H.textContent = ''), 1500); }
let lastReport = 0;
function report(force) { if (force || performance.now() - lastReport > 120) { lastReport = performance.now(); window.hc.prompter.pos({ pos, playing, speed: st.speed, qi, qn: questions.length }); } }

// Boucle d'animation : la position suit la cible en douceur (molette, flèches, sauts)
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (st.mode === 'scroll') {
    if (playing) target += st.speed * dt * (st.size / 64);
    const max = maxPos();
    target = Math.max(0, Math.min(max, target));
    const k = 1 - Math.pow(0.0008, dt);           // amortissement indépendant de la fréquence d'écran
    pos += (target - pos) * k;
    if (Math.abs(target - pos) < 0.05) pos = target;
    draw();
    if (playing && target >= max) { playing = false; report(true); }
    report();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame((t) => { last = t; loop(t); });

function start(countdown) {
  if (playing || counting) return;
  if (!countdown) { playing = true; return report(true); }
  let n = countdown; C.style.display = 'grid'; C.textContent = n;
  counting = setInterval(() => {
    n--; if (n > 0) { C.textContent = n; return; }
    clearInterval(counting); counting = null; C.style.display = 'none'; playing = true; report(true);
  }, 1000);
}
function pause() { if (counting) { clearInterval(counting); counting = null; C.style.display = 'none'; } playing = false; report(true); }
function go(i) { qi = Math.max(0, Math.min(questions.length - 1, i)); renderQ(); report(true); }
function run(c, countdown = 0) {
  if (st.mode === 'interview') {
    if (c === 'toggle' || c === 'fwd' || c === 'next') go(qi + 1);
    if (c === 'back' || c === 'prev') go(qi - 1);
    if (c === 'top') go(0);
    return;
  }
  if (c === 'toggle') playing || counting ? pause() : start(target < 5 ? countdown : 0);
  if (c === 'top') { pause(); target = 0; report(true); }
  if (c === 'slower') { st.speed = Math.max(10, st.speed - 10); hud('Vitesse ' + st.speed); report(true); }
  if (c === 'faster') { st.speed = Math.min(300, st.speed + 10); hud('Vitesse ' + st.speed); report(true); }
  if (c === 'back') target -= st.size * 3;
  if (c === 'fwd') target += st.size * 3;
}
window.hc.prompter.onState((s) => {
  const changed = s.text !== st.text || s.mode !== st.mode;
  st = { ...st, ...s };
  if (changed && !playing) { target = pos = s.pos || 0; }
  if (typeof s.qi === 'number' && s.mode === 'interview') qi = s.qi;
  apply();
});
window.hc.prompter.onCmd((m) => { if (m.c === 'goto') go(m.i); else run(m.c, m.countdown); });
addEventListener('keydown', (ev) => {
  const k = ev.key;
  if (k === ' ' || k === 'Enter') { ev.preventDefault(); run('toggle', 3); }
  else if (k === 'ArrowUp') st.mode === 'interview' ? run('prev') : run('faster');
  else if (k === 'ArrowDown') st.mode === 'interview' ? run('next') : run('slower');
  else if (k === 'PageDown' || k === 'b') run(st.mode === 'interview' ? 'next' : 'toggle', 3);   // télécommande : « suivant »
  else if (k === 'PageUp') run(st.mode === 'interview' ? 'prev' : 'back');                       // « précédent »
  else if (k === 'ArrowLeft') run('back');
  else if (k === 'ArrowRight') run('fwd');
  else if (k === 'Home') run('top');
  else if (k === 'Escape') window.close();
});
// molette / pavé tactile : défilement fluide
addEventListener('wheel', (ev) => {
  ev.preventDefault();
  if (st.mode === 'interview') { const now = performance.now(); if (Math.abs(ev.deltaY) > 30 && now - (window._wq || 0) > 600) { window._wq = now; run(ev.deltaY > 0 ? 'next' : 'prev'); } return; }
  target += ev.deltaMode === 1 ? ev.deltaY * 30 : ev.deltaY;
  report(true);
}, { passive: false });
addEventListener('click', () => run('toggle', 3));
addEventListener('resize', () => { draw(); renderQ(); });
document.fonts.ready.then(() => { apply(); window.hc.prompter.ready(); });
