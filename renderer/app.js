// =====================================================================
//  Hors-Champ Studio — interface du logiciel
// =====================================================================
import { $, $$, e, icon, logoSvg, initials, toast } from './lib/ui.js';
import * as Home from './modules/home.js';
import * as Rushs from './modules/rushs.js';
import * as Live from './modules/live.js';
import * as Prompteur from './modules/prompteur.js';
import * as Montage from './modules/montage.js';

const MODULES = { home: Home, rushs: Rushs, live: Live, montage: Montage, prompteur: Prompteur };
const NAV = [['home', 'Accueil', 'home'], ['rushs', 'Rushs', 'card'], ['live', 'Live YouTube', 'live'], ['montage', 'Montage auto', 'play'], ['prompteur', 'Prompteur', 'text']];

const info = await window.hc.info();
const sb = window.supabase.createClient(info.config.SUPABASE_URL, info.config.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'hc-app-auth' },
});

// ---------- file d'attente hors-ligne (ex. déchargement fait sur un tournage sans réseau) ----------
const QKEY = 'hc-queue';
const queue = () => JSON.parse(localStorage.getItem(QKEY) || '[]');
async function flushQueue() {
  const q = queue(); if (!q.length || !navigator.onLine) return;
  const left = [];
  for (const item of q) {
    const { error } = await sb.from(item.table).insert(item.row);
    if (error && /fetch|network|Failed/i.test(error.message)) left.push(item);
  }
  localStorage.setItem(QKEY, JSON.stringify(left));
  if (q.length !== left.length) toast(`${q.length - left.length} enregistrement(s) envoyé(s) au site.`, 'ok');
}
async function saveToSite(table, row) {
  try {
    const { error } = await sb.from(table).insert(row);
    if (!error) return true;
    if (!/fetch|network|Failed/i.test(error.message)) throw error;
  } catch (err) { if (!/fetch|network|Failed/i.test(String(err.message))) throw err; }
  localStorage.setItem(QKEY, JSON.stringify([...queue(), { table, row }]));
  toast('Pas de connexion : ce sera envoyé au site dès que le PC retrouve internet.');
  return false;
}

// ---------- profil & droits ----------
async function loadProfile(user) {
  try {
    const { data, error } = await sb.from('profiles').select('id,name,email,role,perms,title,active').eq('id', user.id).maybeSingle();
    if (error) throw error;
    if (data) localStorage.setItem('hc-profile', JSON.stringify(data));
    return data;
  } catch {
    const cached = JSON.parse(localStorage.getItem('hc-profile') || 'null');
    return cached && cached.id === user.id ? { ...cached, offline: true } : null;
  }
}
const allowed = (p) => p && p.active && (p.role === 'admin' || (p.perms || []).includes('logiciel.utiliser'));

let projectsCache = JSON.parse(localStorage.getItem('hc-projects') || '[]');
async function projects() {
  try {
    const { data, error } = await sb.from('projects').select('id,title,slug,status,year').order('updated_at', { ascending: false });
    if (error) throw error;
    projectsCache = data; localStorage.setItem('hc-projects', JSON.stringify(data));
  } catch {}
  return projectsCache;
}
let membersCache = JSON.parse(localStorage.getItem('hc-members') || '[]');
async function members() {
  try {
    const { data, error } = await sb.from('profiles').select('id,name,title,role').eq('active', true).order('name');
    if (error) throw error;
    membersCache = data; localStorage.setItem('hc-members', JSON.stringify(data));
  } catch {}
  return membersCache;
}

// ---------- écran de connexion ----------
function loginScreen(msg = '') {
  $('#root').innerHTML = `<div class="login"><div class="login-box">
    <div class="lockup">${logoSvg()}<span style="width:1.5px;height:46px;background:var(--red-txt)"></span><span><b>HORS-CHAMP</b><small>Studio</small></span></div>
    <div class="panel">
      <h2 style="font-size:22px;margin-bottom:6px">Connexion</h2>
      <p class="muted small" style="margin:0 0 16px">Avec ton compte de l’espace membres (même e-mail, même mot de passe).</p>
      ${msg ? `<div class="flash">${e(msg)}</div>` : ''}
      <form id="login">
        <label class="field"><span>E-mail</span><input type="email" name="email" required autocomplete="username" value="${e(localStorage.getItem('hc-last-email') || '')}"></label>
        <label class="field"><span>Mot de passe</span><input type="password" name="password" required autocomplete="current-password"></label>
        <button class="btn btn-primary btn-big" style="width:100%" type="submit">Se connecter</button>
      </form>
      <p class="small muted" style="margin:14px 0 0">Mot de passe oublié ? <a href="#" id="forgot">Le changer sur le site</a></p>
    </div>
    <p class="muted small" style="text-align:center;margin-top:14px">Version ${e(info.version)}</p></div></div>`;
  $('#forgot').addEventListener('click', (ev) => { ev.preventDefault(); window.hc.openExternal(info.config.SITE_URL + '/espace/connexion.html'); });
  const f = $('#login');
  (f.email.value ? f.password : f.email).focus();
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true; btn.textContent = 'Connexion…';
    localStorage.setItem('hc-last-email', f.email.value.trim());
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    if (error) return loginScreen(/Invalid login/i.test(error.message) ? 'E-mail ou mot de passe incorrect.' : /fetch|network/i.test(error.message) ? 'Pas de connexion internet. La première connexion doit se faire en ligne.' : error.message);
    boot();
  });
}

// ---------- application ----------
let current = null, currentName = '';
const ctx = { sb, info, projects, members, saveToSite, go: (n) => show(n), me: null, liveOn: false, setLiveDot: (on) => { ctx.liveOn = on; renderNav(); } };

function renderNav() {
  $$('.nav button').forEach((b) => {
    b.classList.toggle('active', b.dataset.go === currentName);
    b.querySelector('.live-dot')?.remove();
    if (b.dataset.go === 'live' && ctx.liveOn) b.insertAdjacentHTML('beforeend', '<span class="live-dot"></span>');
  });
}

// Le module Live reste monté quand on change de page : la diffusion ne doit jamais s'arrêter.
const mounted = {};
async function show(name) {
  if (!MODULES[name]) name = 'home';
  if (current && currentName !== name) {
    if (currentName === 'live') $('#mod-live').classList.add('offstage');
    else { await MODULES[currentName].unmount?.(); $('#mod-' + currentName)?.remove(); }
  }
  currentName = name; current = MODULES[name];
  localStorage.setItem('hc-last-page', name);
  let box = $('#mod-' + name);
  if (!box) {
    box = document.createElement('div'); box.id = 'mod-' + name;
    $('.main').appendChild(box);
    await MODULES[name].mount(box, ctx);
    mounted[name] = true;
  } else { box.classList.remove('offstage', 'hide'); MODULES[name].resume?.(); }
  renderNav();
}

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return loginScreen();
  const me = await loadProfile(session.user);
  if (!me) { quiet = true; await sb.auth.signOut(); return loginScreen('Compte introuvable. Connecte-toi d’abord une fois au site.'); }
  if (!allowed(me)) { quiet = true; await sb.auth.signOut(); return loginScreen('Ton compte n’a pas accès au logiciel. Demande à un admin de cocher « Utiliser le logiciel Hors-Champ » dans tes permissions.'); }
  ctx.me = me;
  $('#root').innerHTML = `<div class="app">
    <aside class="side">
      <div class="brand">${logoSvg()}<span class="brand-sep"></span><span><b>HORS-CHAMP</b><small>Studio</small></span></div>
      <nav class="nav">${NAV.map(([k, l, ic]) => `<button data-go="${k}">${icon(ic)}<span>${l}</span></button>`).join('')}</nav>
      <div class="side-foot">
        <div id="upd"></div>
        <div class="net" id="net"><i></i><span>En ligne</span></div>
        <div class="me"><span class="avatar">${e(initials(me.name))}</span><div class="grow"><strong class="ellipsis" style="display:block">${e(me.name)}</strong><span class="muted small">${e(me.title || me.role)}</span></div>
          <button class="iconbtn" id="logout" title="Se déconnecter">${icon('logout')}</button></div>
      </div>
    </aside>
    <main class="main"></main></div>`;
  $$('.nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
  $('#logout').addEventListener('click', async () => {
    if (ctx.liveOn) return toast('Arrête d’abord le live ou l’enregistrement.');
    if (!confirm('Se déconnecter du logiciel ?')) return;
    await sb.auth.signOut(); location.reload();
  });
  const net = () => { $('#net').classList.toggle('off', !navigator.onLine); $('#net span').textContent = navigator.onLine ? 'En ligne' : 'Hors ligne (tout marche, envoi au site plus tard)'; if (navigator.onLine) flushQueue(); };
  window.addEventListener('online', net); window.addEventListener('offline', net); net();
  document.addEventListener('keydown', (ev) => { if ((ev.ctrlKey || ev.metaKey) && /^[1-5]$/.test(ev.key)) show(NAV[+ev.key - 1][0]); });
  const upd = (u) => {
    if (!u) return;
    if (u.state === 'manual') {
      $('#upd').innerHTML = `<button class="btn btn-primary btn-small" id="upd-dl" style="width:100%">Nouvelle version ${e(u.version)} · Télécharger</button>`;
      return $('#upd-dl').addEventListener('click', () => window.hc.openExternal(u.url));
    }
    $('#upd').innerHTML = u.state === 'ready'
      ? `<button class="btn btn-primary btn-small" id="upd-go" style="width:100%">Mise à jour ${e(u.version)} prête · Redémarrer</button>`
      : `<div class="small muted">Téléchargement de la mise à jour… ${u.percent || 0} %</div>`;
    $('#upd-go')?.addEventListener('click', async () => {
      if (ctx.liveOn) return toast('Arrête d’abord le live : la mise à jour redémarre le logiciel.');
      if (!(await window.hc.update.install())) toast('Impossible maintenant : réessaie après le live.');
    });
  };
  window.hc.update.onStatus(upd); window.hc.update.status().then(upd);
  show(localStorage.getItem('hc-last-page') || 'home');
}

let quiet = false;
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && !quiet && !$('.login')) location.reload(); });
boot().catch((err) => { console.error(err); loginScreen('Erreur au démarrage : ' + err.message); });
