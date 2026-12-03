// =====================================================================
//  Chat unifié des lives : YouTube (+ TikTok, expérimental)
//  - lit les chats dans des fenêtres cachées (aucune clé API, aucun quota)
//  - les envoie au logiciel ET à une tablette sur le même Wi-Fi
//    (petit serveur web local : http://IP-du-PC:8787, protégé par un code à 4 chiffres)
// =====================================================================
const { BrowserWindow, session, net } = require('electron');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const PORT = 8787;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

// Script injecté dans la page du chat : surveille les nouveaux messages et les « imprime » dans la console
const SCRAPERS = {
  youtube: `(() => {
    if (window.__hc) return; window.__hc = 1;
    const seen = new Set();
    const txt = (el) => el ? [...el.childNodes].map((n) => n.nodeType === 3 ? n.textContent : (n.alt || n.textContent || '')).join('').trim() : '';
    const grab = (n) => {
      if (!n.tagName || seen.has(n.id)) return;
      const tag = n.tagName.toLowerCase();
      if (!/^yt-live-chat-(text-message|paid-message|membership-item|paid-sticker)-renderer$/.test(tag)) return;
      seen.add(n.id);
      const m = { id: n.id, author: (n.querySelector('#author-name')?.textContent || '').trim(), text: txt(n.querySelector('#message')),
        paid: (n.querySelector('#purchase-amount, #purchase-amount-chip')?.textContent || '').trim(),
        member: tag.includes('membership'), mod: !!n.querySelector('yt-live-chat-author-badge-renderer[type="moderator"]'),
        owner: !!n.querySelector('yt-live-chat-author-badge-renderer[type="owner"]'),
        avatar: n.querySelector('#author-photo img')?.src || '' };
      if (m.text || m.paid || m.member) console.log('HCCHAT' + JSON.stringify(m));
    };
    const start = () => {
      const items = document.querySelector('yt-live-chat-item-list-renderer #items');
      if (!items) return setTimeout(start, 1000);
      [...items.children].slice(-30).forEach(grab);
      new MutationObserver((ms) => ms.forEach((x) => x.addedNodes.forEach(grab))).observe(items, { childList: true });
      console.log('HCSTATE' + JSON.stringify({ ok: true }));
    };
    start();
  })();`,
  tiktok: `(() => {
    if (window.__hc) return; window.__hc = 1;
    let n = 0; const seen = new WeakSet();
    const grab = (el) => {
      if (!el.querySelectorAll) return;
      const list = el.matches?.('[data-e2e="chat-message"]') ? [el] : [...el.querySelectorAll('[data-e2e="chat-message"]')];
      for (const c of list) {
        if (seen.has(c)) continue; seen.add(c);
        const author = (c.querySelector('[data-e2e="message-owner-name"]')?.textContent || '').trim();
        let text = (c.innerText || '').trim();
        if (author && text.startsWith(author)) text = text.slice(author.length).replace(/^[\\s:：]+/, '');
        if (text) console.log('HCCHAT' + JSON.stringify({ id: 'tt' + (++n) + '-' + Date.now(), author, text }));
      }
    };
    const start = () => {
      const root = document.querySelector('[data-e2e="chat-message"]')?.parentElement || document.body;
      grab(document.body);
      new MutationObserver((ms) => ms.forEach((x) => x.addedNodes.forEach(grab))).observe(document.body, { childList: true, subtree: true });
      console.log('HCSTATE' + JSON.stringify({ ok: true }));
    };
    document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();
  })();`,
};

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address)) out.push({ name, ip: a.address });
  }
  // Wi-Fi / Ethernet d'abord, adaptateurs virtuels (VirtualBox, WSL, VPN) à la fin
  const virt = /virtual|vbox|vmware|wsl|hyper-v|vethernet|docker|tailscale|zerotier|loopback|utun|bridge/i;
  return out.sort((a, b) => virt.test(a.name) - virt.test(b.name) || (/^192\.168\./.test(b.ip) - /^192\.168\./.test(a.ip)));
}

// Cherche la vidéo en direct d'une chaîne (youtube.com/@pseudo/live) sans clé API
async function findYoutubeLive(channel) {
  const s = String(channel || '').trim();
  let url = null, m;
  if ((m = /(?:v=|youtu\.be\/|\/live\/)([\w-]{11})/.exec(s))) return m[1];         // lien direct vers la vidéo
  if ((m = /(UC[\w-]{22})/.exec(s))) url = `https://www.youtube.com/channel/${m[1]}/live`;
  else if ((m = /@([\w.\-·]+)/.exec(s))) url = `https://www.youtube.com/@${m[1]}/live`;
  else if (/^[\w.\-]+$/.test(s)) url = `https://www.youtube.com/@${s}/live`;
  if (!url) return null;
  const r = await net.fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9', Cookie: 'SOCS=CAI; CONSENT=YES+1' } });
  if (!r.ok) return null;
  const html = await r.text();
  const c = /<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/.exec(html);
  if (!c || !/"isLiveNow":true|"isLive":true/.test(html)) return null;
  return c[1];
}

class ChatHub extends EventEmitter {
  constructor(staticDir) {
    super();
    this.staticDir = staticDir;
    this.sources = {};        // platform -> { win, state, url, timer }
    this.messages = [];       // les 300 derniers
    this.clients = new Set(); // tablettes connectées (SSE)
    this.server = null;
    this.code = String(crypto.randomInt(1000, 10000));
    this.status = { live: false, startedAt: 0 };
  }

  // ---------- messages ----------
  push(platform, m) {
    const msg = { id: platform + ':' + (m.id || crypto.randomUUID()), platform, author: String(m.author || '').slice(0, 80), text: String(m.text || '').slice(0, 600),
      paid: m.paid || '', member: !!m.member, mod: !!m.mod, owner: !!m.owner, at: Date.now() };
    if (this.messages.some((x) => x.id === msg.id)) return;
    this.messages.push(msg); if (this.messages.length > 300) this.messages.shift();
    this.emit('message', msg);
    this.broadcast('message', msg);
  }
  setState(platform, state, extra = {}) {
    const s = this.sources[platform]; if (!s) return;
    Object.assign(s, { state, ...extra });
    const st = this.states();
    this.emit('state', st); this.broadcast('state', st);
  }
  states() {
    return { sources: Object.fromEntries(Object.entries(this.sources).map(([k, s]) => [k, { state: s.state, error: s.error || '' }])), ...this.status, clients: this.clients.size };
  }
  setLive(on) { this.status = { live: on, startedAt: on ? Date.now() : 0 }; const st = this.states(); this.emit('state', st); this.broadcast('state', st); }

  // ---------- sources ----------
  async start(platform, target) {
    this.stop(platform);
    const s = this.sources[platform] = { state: 'recherche', target, tries: 0 };
    this.setState(platform, 'recherche');
    if (platform === 'youtube') {
      const tryFind = async () => {
        if (this.sources[platform] !== s) return;
        s.tries++;
        let id = null;
        try { id = await findYoutubeLive(target); } catch {}
        if (this.sources[platform] !== s) return;
        if (!id) { this.setState(platform, 'recherche', { error: s.tries > 3 ? 'Live YouTube pas encore trouvé (il apparaît 20 à 60 s après le début)…' : '' }); s.timer = setTimeout(tryFind, 15000); return; }
        this.open(platform, `https://www.youtube.com/live_chat?is_popout=1&v=${id}`);
      };
      tryFind();
    } else if (platform === 'tiktok') {
      const m = /@([\w.\-]+)/.exec(String(target || ''));
      if (!m) return this.setState(platform, 'erreur', { error: 'Lien TikTok manquant (Contenu du site → Lien TikTok).' });
      this.open(platform, `https://www.tiktok.com/@${m[1]}/live`);
    }
  }
  open(platform, url) {
    const s = this.sources[platform];
    const ses = session.fromPartition('persist:chat');
    ses.setUserAgent(UA);
    ses.cookies.set({ url: 'https://www.youtube.com', name: 'SOCS', value: 'CAI', domain: '.youtube.com', secure: true, sameSite: 'lax', expirationDate: Date.now() / 1000 + 3e7 }).catch(() => {});
    const w = new BrowserWindow({ show: false, width: 420, height: 720, title: 'Chat ' + platform, webPreferences: { session: ses, backgroundThrottling: false, contextIsolation: true, sandbox: true } });
    w.setMenuBarVisibility(false);
    w.webContents.setAudioMuted(true);
    s.win = w; s.url = url;
    w.on('close', (ev) => { if (this.sources[platform]?.win === w && !w.__closing) { ev.preventDefault(); w.hide(); } });
    w.webContents.on('console-message', (...args) => {
      const msg = typeof args[0] === 'object' && args[0]?.message !== undefined ? args[0].message : args[2];
      if (typeof msg !== 'string') return;
      if (msg.startsWith('HCCHAT')) { try { this.push(platform, JSON.parse(msg.slice(6))); } catch {} }
      else if (msg.startsWith('HCSTATE')) this.setState(platform, 'connecte', { error: '' });
    });
    const inject = () => w.webContents.executeJavaScript(SCRAPERS[platform]).catch(() => {});
    w.webContents.on('did-finish-load', () => { inject(); setTimeout(inject, 4000); });
    w.webContents.on('did-fail-load', (e, code, desc) => { if (code !== -3) this.setState(platform, 'erreur', { error: 'Page du chat inaccessible (' + desc + ')' }); });
    w.webContents.on('render-process-gone', () => this.setState(platform, 'erreur', { error: 'Le chat s’est fermé, relance-le.' }));
    w.loadURL(url).catch(() => {});
    this.setState(platform, 'connexion');
    // si au bout de 25 s aucun chat n'est détecté (connexion demandée, captcha…), on prévient
    s.timer = setTimeout(() => { if (this.sources[platform] === s && s.state !== 'connecte') this.setState(platform, 'erreur', { error: 'Chat pas détecté : clique « Voir la fenêtre » (connexion ou vérification demandée ?)' }); }, 25000);
  }
  show(platform) { const w = this.sources[platform]?.win; if (w) { w.show(); w.focus(); } }
  stop(platform) {
    const s = this.sources[platform]; if (!s) return;
    clearTimeout(s.timer);
    if (s.win && !s.win.isDestroyed()) { s.win.__closing = true; s.win.destroy(); }
    delete this.sources[platform];
    const st = this.states(); this.emit('state', st); this.broadcast('state', st);
  }
  stopAll() { Object.keys(this.sources).forEach((k) => this.stop(k)); }

  // ---------- serveur Wi-Fi pour la tablette ----------
  info() { return { running: !!this.server, port: PORT, code: this.code, addresses: lanAddresses(), clients: this.clients.size }; }
  serve() {
    if (this.server) return Promise.resolve(this.info());
    const page = () => fs.readFileSync(path.join(this.staticDir, 'tablette.html'));
    this.server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      const ok = u.searchParams.get('code') === this.code;
      res.setHeader('Cache-Control', 'no-store');
      if (u.pathname === '/' || u.pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY' }); return res.end(page());
      }
      if (u.pathname === '/check') { res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok })); }
      if (u.pathname === '/events') {
        if (!ok) { res.writeHead(403); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
        res.write('retry: 2000\n\n');
        res.write(`event: hello\ndata: ${JSON.stringify({ messages: this.messages.slice(-80), state: this.states() })}\n\n`);
        this.clients.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 20000);
        req.on('close', () => { clearInterval(ping); this.clients.delete(res); const st = this.states(); this.emit('state', st); });
        const st = this.states(); this.emit('state', st);
        return;
      }
      res.writeHead(404); res.end();
    });
    return new Promise((resolve, reject) => {
      this.server.once('error', (err) => { this.server = null; reject(err.code === 'EADDRINUSE' ? new Error(`Le port ${PORT} est déjà utilisé (le logiciel est ouvert deux fois ?).`) : err); });
      this.server.listen(PORT, '0.0.0.0', () => resolve(this.info()));
    });
  }
  unserve() {
    for (const c of this.clients) c.end();
    this.clients.clear();
    this.server?.close(); this.server = null;
  }
  newCode() { this.code = String(crypto.randomInt(1000, 10000)); for (const c of this.clients) c.end(); this.clients.clear(); return this.info(); }
  broadcast(event, data) {
    const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of this.clients) c.write(line);
  }
}

module.exports = { ChatHub, findYoutubeLive, lanAddresses, PORT };
