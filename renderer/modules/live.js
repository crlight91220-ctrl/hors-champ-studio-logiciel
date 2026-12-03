// =====================================================================
//  Live YouTube — studio de diffusion Hors-Champ
//  Scènes · sources (caméra, écran, image, logo, texte, bandeau nom, couleur)
//  · mixage audio · diffusion RTMP YouTube · enregistrement local
// =====================================================================
import { $, $$, e, icon, toast, modal, hms } from '../lib/ui.js';

const QUALITY = {
  '720p30': { w: 1280, h: 720, fps: 30, vb: 4000, label: '720p · 30 i/s — connexion moyenne (4 Mb/s)' },
  '1080p30': { w: 1920, h: 1080, fps: 30, vb: 6000, label: '1080p · 30 i/s — recommandé (6 Mb/s)' },
  '1080p60': { w: 1920, h: 1080, fps: 60, vb: 9000, label: '1080p · 60 i/s — bonne connexion + bon PC (9 Mb/s)' },
};
const TYPES = { camera: ['Caméra', 'cam'], screen: ['Écran / fenêtre', 'screen'], image: ['Image', 'image'], logo: ['Logo Hors-Champ', 'live'], text: ['Texte', 'text'], lower: ['Bandeau nom', 'user'], color: ['Fond de couleur', 'image'] };
const uid = () => Math.random().toString(36).slice(2, 9);
const RED = '#C23A45', WHITE = '#F3F3F3';

let S;            // état sauvegardé
let ctx, el, canvas, g;
let drawTimer = null, statsOff = null, exitOff = null;
const media = {}; // ressources : vidéos, images…
const lowerState = {}; // bandeaux : { shownAt, hiddenAt }
let sel = null;   // source sélectionnée
let trans = null; // transition en cours { from, start }
let live = { on: false, recs: {}, chains: {}, active: new Set() };
let audio = { ac: null, dest: null, ch: {} };

function defaults() {
  const cam = { id: uid(), type: 'camera', name: 'Caméra', visible: true, x: 0, y: 0, w: 1, h: 1, opacity: 1, props: { deviceId: '' } };
  const logo = () => ({ id: uid(), type: 'logo', name: 'Logo', visible: true, x: 0.77, y: 0.04, w: 0.2, h: 0.065, opacity: 0.9, props: {} });
  return {
    quality: '1080p30', encoder: 'libx264', server: 'rtmp://a.rtmp.youtube.com/live2', abitrate: 160, recordOn: true,
    dests: [{ id: 'yt', name: 'YouTube', platform: 'youtube', format: 'h', server: 'rtmp://a.rtmp.youtube.com/live2', enabled: true, keyName: 'youtube_key' }],
    vertical: { mode: 'flou', offset: 0, preview: false }, recordDir: '', transition: 'fondu',
    scenes: [
      { id: uid(), name: 'Caméra', sources: [cam, logo(), { id: uid(), type: 'lower', name: 'Bandeau', visible: true, x: 0.05, y: 0.76, w: 0.42, h: 0.13, opacity: 1, props: { name: 'Prénom Nom', title: 'Rôle', autoHide: 8 } }] },
      { id: uid(), name: 'Écran + caméra', sources: [{ id: uid(), type: 'screen', name: 'Écran', visible: true, x: 0, y: 0, w: 1, h: 1, opacity: 1, props: { sourceId: '', audio: false } }, { ...structuredClone(cam), id: uid(), x: 0.72, y: 0.68, w: 0.25, h: 0.25 }, logo()] },
      { id: uid(), name: 'Pause', sources: [{ id: uid(), type: 'color', name: 'Fond', visible: true, x: 0, y: 0, w: 1, h: 1, opacity: 1, props: { color: '#0D0D0D' } }, { id: uid(), type: 'logo', name: 'Logo', visible: true, x: 0.3, y: 0.38, w: 0.4, h: 0.16, opacity: 1, props: {} }, { id: uid(), type: 'text', name: 'Texte', visible: true, x: 0.2, y: 0.6, w: 0.6, h: 0.08, opacity: 1, props: { text: 'On revient tout de suite', size: 5, color: '#A5A5A5', align: 'center' } }] },
      { id: uid(), name: 'Fin', sources: [{ id: uid(), type: 'color', name: 'Fond', visible: true, x: 0, y: 0, w: 1, h: 1, opacity: 1, props: { color: '#0D0D0D' } }, { id: uid(), type: 'logo', name: 'Logo', visible: true, x: 0.3, y: 0.36, w: 0.4, h: 0.16, opacity: 1, props: {} }, { id: uid(), type: 'text', name: 'Texte', visible: true, x: 0.15, y: 0.6, w: 0.7, h: 0.08, opacity: 1, props: { text: 'Merci d’avoir regardé · hors-champ-studio.fr', size: 4, color: '#A5A5A5', align: 'center' } }] },
    ],
    audio: [{ id: uid(), type: 'mic', deviceId: 'default', label: 'Micro', gain: 1, muted: false }],
    active: 0,
  };
}
const save = () => window.hc.settings.set({ live: S });
const Q = () => QUALITY[S.quality] || QUALITY['1080p30'];
const scene = () => S.scenes[S.active] || S.scenes[0];

// ----------------------------------------------------------------- médias
async function cameraVideo(deviceId) {
  const k = 'cam:' + (deviceId || 'default');
  if (media[k]) return media[k];
  const v = document.createElement('video'); v.muted = true; v.playsInline = true;
  media[k] = v;
  try {
    const q = Q();
    v.srcObject = await navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: q.fps } }, audio: false });
    await v.play();
  } catch (err) { v.error2 = err.name === 'NotReadableError' ? 'Caméra déjà utilisée par un autre logiciel' : 'Caméra indisponible'; }
  return v;
}
async function screenVideo(sourceId, withAudio) {
  const k = 'scr:' + sourceId;
  if (media[k]) return media[k];
  const v = document.createElement('video'); v.muted = true;
  media[k] = v;
  try {
    await window.hc.capture.prepare(sourceId, false);
    const q = Q();
    v.srcObject = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: q.fps, width: { max: q.w }, height: { max: q.h } }, audio: false });
    await v.play();
  } catch (err) { v.error2 = 'Capture impossible'; }
  return v;
}
function imageEl(path, data) {
  const k = 'img:' + path;
  if (!media[k]) { const i = new Image(); i.src = data || 'file:///' + path.replace(/\\/g, '/').replace(/^\/+/, ''); media[k] = i; }
  return media[k];
}
async function prepareSources(sc) {
  for (const s of sc.sources) {
    if (s.type === 'camera') await cameraVideo(s.props.deviceId);
    if (s.type === 'screen' && s.props.sourceId) await screenVideo(s.props.sourceId);
    if (s.type === 'image' && s.props.path) imageEl(s.props.path, s.props.data);
  }
}
function releaseUnused() {
  const used = new Set();
  for (const sc of S.scenes) for (const s of sc.sources) {
    if (s.type === 'camera') used.add('cam:' + (s.props.deviceId || 'default'));
    if (s.type === 'screen') used.add('scr:' + s.props.sourceId);
    if (s.type === 'image') used.add('img:' + s.props.path);
  }
  for (const k of Object.keys(media)) if (!used.has(k)) { media[k].srcObject?.getTracks().forEach((t) => t.stop()); delete media[k]; }
}

// ----------------------------------------------------------------- dessin
function rectOf(s, W, H) { return [s.x * W, s.y * H, s.w * W, s.h * H]; }
function drawCover(src, sw, sh, x, y, w, h, contain) {
  if (!sw || !sh) return;
  const r = contain ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh);
  const dw = sw * r, dh = sh * r;
  if (contain) g.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  else { const cw = w / r, ch = h / r; g.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, x, y, w, h); }
}
// Correction des couleurs (écrans HDR qui sortent délavés, caméra trop sombre…)
function colorFilter(p) {
  const b = p.bright ?? 1, c = p.contrast ?? 1, sa = p.sat ?? 1;
  return b === 1 && c === 1 && sa === 1 ? '' : `brightness(${b}) contrast(${c}) saturate(${sa})`;
}
function drawLogo(x, y, w, h) {
  const s = h;                                 // carré de l'icône = hauteur du cadre
  g.save(); g.strokeStyle = WHITE; g.lineWidth = s * 0.07; g.lineCap = 'square';
  g.beginPath(); g.moveTo(x + s * .92, y + s * .76); g.lineTo(x + s * .92, y + s * .08); g.lineTo(x + s * .08, y + s * .08); g.lineTo(x + s * .08, y + s * .92); g.lineTo(x + s * .78, y + s * .92); g.stroke();
  const bx = x + s * 1.22; g.fillStyle = RED; g.fillRect(bx, y + s * .05, Math.max(1.5, s * .03), s * .9);
  const tx = bx + s * .25;
  g.fillStyle = WHITE; g.textBaseline = 'alphabetic';
  g.font = `400 ${s * .62}px Anton`; g.fillText('HORS-CHAMP', tx, y + s * .66, Math.max(10, x + w - tx));
  g.font = `600 ${s * .17}px Montserrat`;
  const letters = 'STUDIO'.split(''); let lx = tx + 2;
  for (const c of letters) { g.fillText(c, lx, y + s * .93); lx += g.measureText(c).width + s * .2; }
  g.restore();
}
function drawLower(s, x, y, w, h, now) {
  const st = lowerState[s.id];
  if (!st) return;
  let p;
  if (st.hiddenAt) p = 1 - Math.min(1, (now - st.hiddenAt) / 400);
  else p = Math.min(1, (now - st.shownAt) / 550);
  if (p <= 0) { delete lowerState[s.id]; return; }
  if (!st.hiddenAt && s.props.autoHide > 0 && now - st.shownAt > s.props.autoHide * 1000) st.hiddenAt = now;
  const ease = 1 - Math.pow(1 - p, 3);
  g.save();
  g.beginPath(); g.rect(x, y, w * ease + h * .1, h); g.clip();
  g.fillStyle = 'rgba(13,13,13,.88)'; g.fillRect(x, y, w * ease, h);
  g.fillStyle = RED; g.fillRect(x, y, h * .06, h);
  const pad = h * .26;
  g.globalAlpha = Math.max(0, (ease - .4) / .6);
  g.fillStyle = WHITE; g.font = `400 ${h * .42}px Anton`; g.textBaseline = 'alphabetic';
  g.fillText(String(s.props.name || '').toUpperCase(), x + pad, y + h * .53, w - pad * 1.5);
  g.fillStyle = '#C9C9C9'; g.font = `600 ${h * .17}px Montserrat`;
  const t = String(s.props.title || '').toUpperCase().split('').join(String.fromCharCode(8202));
  g.fillText(t, x + pad + 2, y + h * .82, w - pad * 1.5);
  g.restore();
}
const MEDIA = new Set(['camera', 'screen', 'image', 'color']);
// t = { only: (type) => bool, map: (s) => [x, y, w, h], textH }
function drawScene(sc, alpha, now, t) {
  const W = canvas.width, H = canvas.height;
  for (const s of sc.sources) {
    if (!s.visible || (t?.only && !t.only(s.type))) continue;
    const [x, y, w, h] = t?.map ? t.map(s) : rectOf(s, W, H);
    g.save(); g.globalAlpha = alpha * (s.opacity ?? 1);
    if (s.type === 'color') { g.fillStyle = s.props.color || '#000'; g.fillRect(x, y, w, h); }
    else if (s.type === 'camera' || s.type === 'screen') {
      const v = media[(s.type === 'camera' ? 'cam:' + (s.props.deviceId || 'default') : 'scr:' + s.props.sourceId)];
      if (v && v.readyState >= 2) {
        const f = colorFilter(s.props);
        if (f) g.filter = f;
        drawCover(v, v.videoWidth, v.videoHeight, x, y, w, h, s.type === 'screen' || s.props.fit === 'contain');
        g.filter = 'none';
      }
      else { g.fillStyle = '#151515'; g.fillRect(x, y, w, h); g.fillStyle = '#7A7A7A'; g.font = `500 ${Math.max(12, h * .05)}px Montserrat`; g.textAlign = 'center'; g.fillText(v?.error2 || (s.type === 'screen' && !s.props.sourceId ? 'Choisis l’écran à partager' : 'Connexion…'), x + w / 2, y + h / 2); }
    } else if (s.type === 'image' && s.props.path) { const i = imageEl(s.props.path, s.props.data); if (i.complete && i.naturalWidth) drawCover(i, i.naturalWidth, i.naturalHeight, x, y, w, h, true); }
    else if (s.type === 'logo') drawLogo(x, y, w, h);
    else if (s.type === 'text') {
      const size = (s.props.size || 5) / 100 * (t?.textH || H);
      g.font = `${s.props.bold === false ? 500 : 700} ${size}px Montserrat`; g.fillStyle = s.props.color || WHITE; g.textBaseline = 'middle';
      g.textAlign = s.props.align || 'left';
      const tx = g.textAlign === 'center' ? x + w / 2 : g.textAlign === 'right' ? x + w : x;
      if (s.props.bg) { g.fillStyle = s.props.bg; g.fillRect(x, y, w, h); g.fillStyle = s.props.color || WHITE; }
      g.fillText(s.props.text || '', tx, y + h / 2, w);
    } else if (s.type === 'lower') drawLower(s, x, y, w, h, now);
    g.restore();
  }
}
function drawBoth(t, now) {
  if (trans) {
    const k = Math.min(1, (now - trans.start) / 350);
    drawScene(trans.from, 1, now, t); drawScene(scene(), k, now, t);
  } else drawScene(scene(), 1, now, t);
}

// ---------- sortie verticale 9:16 (Shorts, Instagram, TikTok) ----------
let vcanvas = null, vg = null, base = null, bg = null, blurC = null, blurG = null;
const vertActive = () => (S.dests || []).some((d) => d.enabled && d.format === 'v') || S.vertical?.preview;
function vSize() { const q = Q(); return q.h >= 1080 ? [1080, 1920] : [720, 1280]; }
function setupVertical() {
  const [VW, VH] = vSize();
  if (!vcanvas) { vcanvas = document.createElement('canvas'); vg = vcanvas.getContext('2d', { alpha: false }); base = document.createElement('canvas'); bg = base.getContext('2d', { alpha: false }); blurC = document.createElement('canvas'); blurC.width = 54; blurC.height = 96; blurG = blurC.getContext('2d'); }
  vcanvas.width = VW; vcanvas.height = VH; base.width = canvas.width; base.height = canvas.height;
  const box = $('#l-vprev', el); if (box && !box.contains(vcanvas)) box.prepend(vcanvas);
}
// où placer les habillages (logo, bandeaux, textes) en vertical
function vmap(s) {
  const W = canvas.width, H = canvas.height, VW = vcanvas.width, VH = vcanvas.height;
  const ratio = (s.h * H) / Math.max(1, s.w * W);
  if (s.type === 'logo') { const w = 0.62 * VW; return [(VW - w) / 2, 0.055 * VH, w, w * ratio]; }
  if (s.type === 'lower') { const w = 0.9 * VW; return [0.05 * VW, 0.73 * VH, w, w * ratio]; }
  const size = (s.props.size || 5) / 100 * VW;
  return [0.05 * VW, s.y * VH, 0.9 * VW, size * 1.8];
}
function frameVertical(now) {
  const W = canvas.width, H = canvas.height, VW = vcanvas.width, VH = vcanvas.height;
  // 1. les images (caméras, écran…) sans habillage
  const keep = g; g = bg;
  g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  drawBoth({ only: (ty) => MEDIA.has(ty) }, now);
  // 2. composition 9:16
  g = vg; g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, VW, VH);
  const v = S.vertical || {};
  if (v.mode === 'crop') {
    const sw = Math.min(W, H * 9 / 16), sx = Math.max(0, Math.min(W - sw, (W - sw) / 2 + (v.offset || 0) * W));
    g.drawImage(base, sx, 0, sw, H, 0, 0, VW, VH);
  } else {
    // image entière au milieu + le fond flouté au-dessus et au-dessous
    blurG.drawImage(base, (W - H * 9 / 16) / 2, 0, H * 9 / 16, H, 0, 0, blurC.width, blurC.height);
    g.save(); g.imageSmoothingQuality = 'high'; g.filter = 'blur(18px) brightness(0.45)'; g.drawImage(blurC, -40, -40, VW + 80, VH + 80); g.restore();
    const h = VW * H / W; g.drawImage(base, 0, VH * 0.42 - h / 2, VW, h);
  }
  // 3. habillage replacé pour le vertical
  drawBoth({ only: (ty) => !MEDIA.has(ty), map: vmap, textH: VW }, now);
  g = keep;
}
function frame() {
  const now = performance.now();
  g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
  drawBoth(null, now);
  if (vcanvas && vertActive()) frameVertical(now);
  // vu-mètres
  for (const [id, c] of Object.entries(audio.ch)) {
    const m = el.querySelector(`[data-meter="${id}"]`); if (!m) continue;
    c.an.getFloatTimeDomainData(c.buf);
    let peak = 0; for (const v of c.buf) peak = Math.max(peak, Math.abs(v));
    const db = 20 * Math.log10(peak || 1e-6); m.style.width = Math.max(0, Math.min(100, (db + 60) / 60 * 100)) + '%';
  }
  if (live.on) {
    const sec = (Date.now() - live.startedAt) / 1000;
    const t = el.querySelector('#l-timer'); if (t) t.textContent = hms(sec);
  }
}
function startLoop() { clearInterval(drawTimer); drawTimer = setInterval(frame, 1000 / Q().fps); }

// ----------------------------------------------------------------- audio
async function setupAudio() {
  if (!audio.ac) {
    audio.ac = new AudioContext({ sampleRate: 48000 });
    audio.dest = audio.ac.createMediaStreamDestination();
    const silent = audio.ac.createConstantSource(); const z = audio.ac.createGain(); z.gain.value = 0; silent.connect(z).connect(audio.dest); silent.start();
  }
  for (const c of S.audio) if (!audio.ch[c.id]) await connectChannel(c);
}
async function connectChannel(c) {
  try {
    let stream;
    if (c.type === 'desktop') {
      await window.hc.capture.prepare(c.sourceId || '', true);
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      stream.getVideoTracks().forEach((t) => t.stop());
      if (!stream.getAudioTracks().length) throw new Error('Pas de son');
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: c.deviceId && c.deviceId !== 'default' ? { exact: c.deviceId } : undefined, echoCancellation: false, noiseSuppression: !!c.denoise, autoGainControl: false, channelCount: 2 }, video: false });
    }
    const src = audio.ac.createMediaStreamSource(stream);
    const gain = audio.ac.createGain(); gain.gain.value = c.muted ? 0 : c.gain;
    const an = audio.ac.createAnalyser(); an.fftSize = 1024;
    src.connect(gain); gain.connect(an); gain.connect(audio.dest);
    audio.ch[c.id] = { stream, gain, an, buf: new Float32Array(an.fftSize) };
  } catch (err) { c.error = c.type === 'desktop' ? 'Son du PC indisponible' : 'Micro indisponible'; }
}
function dropChannel(id) { const c = audio.ch[id]; if (!c) return; c.stream.getTracks().forEach((t) => t.stop()); c.gain.disconnect(); delete audio.ch[id]; }

// ----------------------------------------------------------------- destinations
const PLATFORMS = {
  youtube: { label: 'YouTube', format: 'h', server: 'rtmp://a.rtmp.youtube.com/live2', changes: false,
    help: 'YouTube Studio → Créer → Passer au direct → Flux → « Clé de flux ». Elle reste la même d’un live à l’autre.' },
  youtube_v: { label: 'YouTube vertical (Shorts)', format: 'v', server: 'rtmp://a.rtmp.youtube.com/live2', changes: false,
    help: 'Dans YouTube Studio, active le direct en « paysage + portrait » (ou crée un 2e direct), puis copie la clé du flux VERTICAL.' },
  instagram: { label: 'Instagram Live', format: 'v', server: '', changes: true,
    help: 'Sur ordinateur : instagram.com → Créer → Vidéo en direct → copie l’URL du flux et la clé. Nouvelle clé à CHAQUE live. Compte professionnel public avec 1 000 abonnés minimum.' },
  tiktok: { label: 'TikTok LIVE', format: 'v', server: '', changes: true,
    help: 'Depuis TikTok LIVE Studio / la page « clé de diffusion » : copie l’URL du serveur et la clé. Souvent une nouvelle clé à chaque live. Il faut un compte de 18 ans ou plus avec 1 000 abonnés.' },
  custom: { label: 'Autre (Twitch, Facebook…)', format: 'h', server: '', changes: false, help: 'Serveur RTMP et clé donnés par la plateforme.' },
};
const keyName = (d) => d.keyName || 'dest_' + d.id;
async function openDestinations() {
  const has = Object.fromEntries(await Promise.all(S.dests.map(async (d) => [d.id, await window.hc.secret.has(keyName(d))])));
  modal(`<h2>Destinations du live</h2>
    <p class="muted small" style="margin-top:-8px">Le logiciel envoie <strong>deux images</strong> : 16:9 (YouTube classique) et 9:16 (Shorts, Instagram, TikTok, recomposée automatiquement). Les clés sont chiffrées sur ce PC.</p>
    ${S.dests.map((d) => { const P = PLATFORMS[d.platform] || PLATFORMS.custom; return `<div class="panel" style="margin-bottom:10px;padding:14px">
      <div class="btn-row" style="justify-content:space-between"><label class="check" style="margin:0"><input type="checkbox" data-den="${d.id}" ${d.enabled ? 'checked' : ''}> <strong>${e(d.name)}</strong></label>
        <span><span class="badge ${d.format === 'v' ? 'gold' : ''}">${d.format === 'v' ? '9:16 vertical' : '16:9'}</span> <button class="iconbtn" data-ddel="${d.id}" title="Retirer">${icon('trash')}</button></span></div>
      <p class="muted small" style="margin:8px 0">${e(P.help)}</p>
      <div class="grid2" style="gap:10px"><label class="field" style="margin:0"><span>Serveur (URL)</span><input class="inp" data-dsrv="${d.id}" value="${e(d.server || '')}" placeholder="rtmp(s)://…"></label>
        <label class="field" style="margin:0"><span>Clé de stream ${has[d.id] ? '<b style="color:var(--ok)">✓ enregistrée</b>' : ''}</span><input class="inp" type="password" data-dkey="${d.id}" placeholder="${has[d.id] ? 'Laisser vide pour garder' : 'Colle la clé'}" autocomplete="off"></label></div>
      ${d.platform === 'custom' ? `<label class="field" style="margin:8px 0 0"><span>Format</span><select class="inp" data-dfmt="${d.id}"><option value="h"${d.format === 'h' ? ' selected' : ''}>16:9</option><option value="v"${d.format === 'v' ? ' selected' : ''}>9:16 vertical</option></select></label>` : ''}
    </div>`; }).join('')}
    <label class="field"><span>Titre du live (affiché sur le site)</span><input class="inp" id="d-title" maxlength="140" value="${e(S.liveTitle || '')}" placeholder="Ex. : Interview de l’équipe du Phare"></label>
    <label class="check"><input type="checkbox" id="d-site" ${S.showOnSite !== false ? 'checked' : ''}> Afficher le live sur la page « Nos lives » du site</label>
    <div class="btn-row" style="margin:6px 0 14px">${Object.entries(PLATFORMS).map(([k, p]) => `<button class="btn btn-small" data-dadd="${k}">${icon('plus')} ${e(p.label)}</button>`).join('')}</div>
    <div class="btn-row"><button class="btn btn-primary" id="d-save">Enregistrer</button><button class="btn" data-close>Annuler</button></div>`, (m, close) => {
    m.querySelector('[data-close]').addEventListener('click', close);
    $$('[data-dadd]', m).forEach((b) => b.addEventListener('click', () => {
      const P = PLATFORMS[b.dataset.dadd];
      S.dests.push({ id: uid(), name: P.label, platform: b.dataset.dadd, format: P.format, server: P.server, enabled: true }); save(); close(); openDestinations();
    }));
    $$('[data-ddel]', m).forEach((b) => b.addEventListener('click', async () => {
      const d = S.dests.find((x) => x.id === b.dataset.ddel);
      if (!confirm(`Retirer « ${d.name} » ?`)) return;
      await window.hc.secret.set(keyName(d), ''); S.dests = S.dests.filter((x) => x !== d); save(); close(); openDestinations();
    }));
    $('#d-save', m).addEventListener('click', async () => {
      S.liveTitle = $('#d-title', m).value.trim(); S.showOnSite = $('#d-site', m).checked;
      for (const d of S.dests) {
        d.enabled = $(`[data-den="${d.id}"]`, m).checked;
        d.server = $(`[data-dsrv="${d.id}"]`, m).value.trim();
        const f = $(`[data-dfmt="${d.id}"]`, m); if (f) d.format = f.value;
        const k = $(`[data-dkey="${d.id}"]`, m).value.trim();
        if (k) {
          // on accepte aussi l'URL complète collée d'un coup (serveur + clé)
          await window.hc.secret.set(keyName(d), k);
        }
      }
      save(); close(); setupVertical(); renderBottom(); toast('Destinations enregistrées.', 'ok');
    });
  });
}

// ----------------------------------------------------------------- page « Nos lives » du site
let beatTimer = null;
async function siteStatus(on, dests = []) {
  clearInterval(beatTimer); beatTimer = null;
  if (S.showOnSite === false || (on && !dests.length)) return;
  const now = () => new Date().toISOString();
  const patch = on
    ? { is_live: true, title: (S.liveTitle || '').slice(0, 140), platforms: dests.map((d) => ({ platform: d.platform })), started_at: now(), beat_at: now(), youtube_id: null, yt_checked_at: null, updated_by: ctx.me?.id || null }
    : { is_live: false, beat_at: null, youtube_id: null };
  try { await ctx.sb.from('live_status').update(patch).eq('id', 1); } catch {}
  if (on) beatTimer = setInterval(() => ctx.sb.from('live_status').update({ beat_at: now() }).eq('id', 1).then(() => {}, () => {}), 60e3);
}

// ----------------------------------------------------------------- chat (logiciel + tablette)
const CHAT_NAMES = { youtube: 'YouTube', tiktok: 'TikTok' };
const chatMsgs = [];
let chatState = { sources: {}, live: false, clients: 0 };
async function chatTargets() {
  try {
    const rows = must2(await ctx.sb.from('settings').select('key,value').in('key', ['youtube', 'tiktok']));
    const o = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return { youtube: S.chatYoutube || o.youtube || '', tiktok: S.chatTiktok || o.tiktok || '' };
  } catch { return { youtube: S.chatYoutube || '', tiktok: S.chatTiktok || '' }; }
}
const must2 = (r) => { if (r.error) throw r.error; return r.data || []; };
async function chatStart(dests) {
  window.hc.chat.live(true);
  if (S.chatAuto === false) return;
  const t = await chatTargets();
  const want = new Set(dests.map((d) => (d.platform.startsWith('youtube') ? 'youtube' : d.platform)));
  if (want.has('youtube') && t.youtube) window.hc.chat.start('youtube', t.youtube);
  if (want.has('tiktok') && t.tiktok) window.hc.chat.start('tiktok', t.tiktok);
}
function chatStop() { window.hc.chat.live(false); setTimeout(() => { if (!live.on) window.hc.chat.stop(); }, 60e3); }
function chatLine(m) {
  return `<div class="chat-m chat-${e(m.platform)}"><b>${e(m.author || 'Anonyme')}</b>${m.paid ? ` <span class="badge gold">${e(m.paid)}</span>` : ''} ${e(m.text)}</div>`;
}
function renderChatBadge() {
  const b = $('#l-chat', el); if (!b) return;
  const n = Object.values(chatState.sources || {}).filter((x) => x.state === 'connecte').length;
  b.innerHTML = `${icon('mic')} Chat${n ? ` <span class="badge ok">${n}</span>` : ''}${chatState.clients ? ` · 📱 ${chatState.clients}` : ''}`;
}
async function openChat() {
  const [info, t] = await Promise.all([window.hc.chat.info(), chatTargets()]);
  modal(`<h2>Chat des lives</h2>
    <p class="muted small" style="margin-top:-8px">Le logiciel lit les chats YouTube et TikTok tout seul pendant le live (sans clé, sans quota) et les envoie à une tablette ou un téléphone en Wi-Fi.</p>
    <div class="panel" style="padding:14px;margin-bottom:12px">
      <label class="check" style="margin:0"><input type="checkbox" id="c-srv" ${info.running ? 'checked' : ''}> <strong>Envoyer le chat sur une tablette (Wi-Fi)</strong></label>
      <div id="c-addr" style="margin-top:10px">${info.running ? `<p style="margin:0 0 6px">Sur la tablette, ouvre le navigateur et tape :</p>
        ${info.addresses.slice(0, 3).map((a, i) => `<div style="font-size:${i ? 15 : 24}px;font-weight:700;${i ? 'opacity:.6' : ''}">http://${e(a.ip)}:${info.port}</div>`).join('') || '<p class="muted">Pas de réseau détecté.</p>'}
        <p style="margin:10px 0 0">Code : <span style="font-size:28px;font-weight:800;letter-spacing:.2em">${e(info.code)}</span> <button class="btn btn-small" id="c-new">Changer le code</button></p>
        <p class="muted small" style="margin:8px 0 0">La tablette doit être sur le <b>même Wi-Fi</b> que ce PC. Si Windows demande l’accès réseau, clique « Autoriser » (réseaux privés).${info.clients ? ` · <b>${info.clients} écran${info.clients > 1 ? 's' : ''} connecté${info.clients > 1 ? 's' : ''}</b>` : ''}</p>` : ''}</div>
    </div>
    <div class="panel" style="padding:14px;margin-bottom:12px">
      <label class="check" style="margin:0 0 10px"><input type="checkbox" id="c-auto" ${S.chatAuto !== false ? 'checked' : ''}> Lancer les chats automatiquement avec le live</label>
      ${['youtube', 'tiktok'].map((k) => { const st = chatState.sources?.[k]; return `<div class="btn-row" style="margin:6px 0">
        <strong style="width:80px">${CHAT_NAMES[k]}</strong>
        <input class="inp grow" data-ct="${k}" value="${e(k === 'youtube' ? S.chatYoutube || '' : S.chatTiktok || '')}" placeholder="${e(t[k] ? 'Site : ' + t[k] : k === 'youtube' ? '@chaine ou lien de la vidéo' : '@compte')}">
        <span class="badge ${st?.state === 'connecte' ? 'ok' : st?.state === 'erreur' ? 'red' : st ? 'gold' : ''}" title="${e(st?.error || '')}">${e(st ? ({ connecte: 'connecté', erreur: 'erreur', recherche: 'recherche…', connexion: 'connexion…' }[st.state] || st.state) : 'arrêté')}</span>
        ${st ? `<button class="btn btn-small" data-cshow="${k}">Voir la fenêtre</button><button class="btn btn-small" data-cstop="${k}">Arrêter</button>` : `<button class="btn btn-small" data-cgo="${k}">Lancer</button>`}</div>
        ${st?.error ? `<p class="small" style="color:#f08a93;margin:0 0 6px 88px">${e(st.error)}</p>` : ''}`; }).join('')}
      <p class="muted small" style="margin:8px 0 0">Laisse vide pour utiliser les liens YouTube / TikTok du site. Pour tester, colle le lien de n’importe quel live YouTube en cours. TikTok est <b>expérimental</b> (TikTok peut demander une connexion : « Voir la fenêtre »). Instagram ne permet pas de lire les commentaires en dehors de son appli.</p>
    </div>
    <div class="chat-box" id="c-list">${chatMsgs.slice(-60).map(chatLine).join('') || '<p class="muted small">Aucun message pour l’instant.</p>'}</div>
    <div class="btn-row" style="margin-top:12px"><button class="btn" data-close>Fermer</button></div>`, (m, close) => {
    m.querySelector('[data-close]').addEventListener('click', close);
    const reopen = () => { close(); openChat(); };
    const saveTargets = () => { S.chatYoutube = $('[data-ct="youtube"]', m).value.trim(); S.chatTiktok = $('[data-ct="tiktok"]', m).value.trim(); S.chatAuto = $('#c-auto', m).checked; save(); };
    $('#c-auto', m).addEventListener('change', saveTargets);
    $$('[data-ct]', m).forEach((i) => i.addEventListener('change', saveTargets));
    $('#c-srv', m).addEventListener('change', async (ev) => {
      try { await window.hc.chat.serve(ev.target.checked); S.chatServe = ev.target.checked; save(); } catch (err) { toast(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
      reopen();
    });
    $('#c-new', m)?.addEventListener('click', async () => { await window.hc.chat.newCode(); reopen(); });
    $$('[data-cgo]', m).forEach((b) => b.addEventListener('click', async () => {
      saveTargets(); const tt = await chatTargets(); const k = b.dataset.cgo;
      if (!tt[k]) return toast(`Ajoute le lien ${CHAT_NAMES[k]} (ici ou dans « Contenu du site »).`);
      await window.hc.chat.start(k, tt[k]); reopen();
    }));
    $$('[data-cshow]', m).forEach((b) => b.addEventListener('click', () => window.hc.chat.show(b.dataset.cshow)));
    $$('[data-cstop]', m).forEach((b) => b.addEventListener('click', async () => { await window.hc.chat.stop(b.dataset.cstop); reopen(); }));
    const l = $('#c-list', m); l.scrollTop = l.scrollHeight;
  });
}

// ----------------------------------------------------------------- diffusion
const MIME = () => ['video/x-matroska;codecs=avc1,opus', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus'].find((t) => MediaRecorder.isTypeSupported(t));
async function goLive() {
  const q = Q();
  const on = S.dests.filter((d) => d.enabled);
  const hD = on.filter((d) => d.format === 'h'), vD = on.filter((d) => d.format === 'v');
  if (!on.length && !S.recordOn) return toast('Active au moins une destination, ou « Enregistrer sur le PC ».');
  for (const d of on) if (!d.server || !(await window.hc.secret.has(keyName(d)))) { openDestinations(); return toast(`Il manque le serveur ou la clé de « ${d.name} ».`); }
  const fresh = on.filter((d) => PLATFORMS[d.platform]?.changes);
  if (on.length && !confirm(`Lancer le live maintenant sur : ${on.map((d) => d.name).join(', ')} ?${fresh.length ? `\n\n⚠ ${fresh.map((d) => d.name).join(' et ')} : as-tu bien collé la NOUVELLE clé de ce live ?` : ''}\n\nTout ce qui est à l’écran et dans les micros sera diffusé.`)) return;
  await setupAudio();
  const info = await window.hc.info();
  const sep = info.platform === 'win32' ? '\\' : '/';
  const dir = S.recordDir || (info.videos + sep + 'Hors-Champ Studio');
  const d0 = new Date(), p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${d0.getFullYear()}-${p2(d0.getMonth() + 1)}-${p2(d0.getDate())}_${p2(d0.getHours())}h${p2(d0.getMinutes())}`;
  const groups = [];
  const hOut = hD.map((d) => ({ name: d.name, server: d.server, keyName: keyName(d) }));
  if (S.recordOn) hOut.push({ file: `${dir}${sep}Live_${stamp}.mkv` });
  if (hOut.length) groups.push({ id: 'h', canvas, outputs: hOut, w: q.w, h: q.h });
  if (vD.length) {
    setupVertical();
    const vOut = vD.map((d) => ({ name: d.name, server: d.server, keyName: keyName(d) }));
    if (S.recordOn) vOut.push({ file: `${dir}${sep}Live_${stamp}_vertical.mkv` });
    groups.push({ id: 'v', canvas: vcanvas, outputs: vOut });
  }
  live = { on: true, startedAt: Date.now(), stopping: false, recs: {}, chains: {}, active: new Set(), files: [...hOut, ...(groups[1]?.outputs || [])].filter((o) => o.file).map((o) => o.file) };
  for (const gr of groups) {
    try {
      await window.hc.stream.start(gr.id, { outputs: gr.outputs, fps: q.fps, vbitrate: gr.id === 'v' ? Math.round(q.vb * 0.8) : q.vb, abitrate: S.abitrate, encoder: S.encoder });
    } catch (err) {
      toast(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      for (const id of live.active) { live.recs[id]?.stop(); await window.hc.stream.stop(id); }
      live = { on: false, recs: {}, chains: {}, active: new Set() }; return renderBottom();
    }
    const stream = new MediaStream([...gr.canvas.captureStream(q.fps).getVideoTracks(), audio.dest.stream.getAudioTracks()[0].clone()]);
    const rec = new MediaRecorder(stream, { mimeType: MIME(), videoBitsPerSecond: Math.max(12000, q.vb * 2.5) * 1000, audioBitsPerSecond: 256000 });
    live.recs[gr.id] = rec; live.chains[gr.id] = Promise.resolve(); live.active.add(gr.id);
    rec.ondataavailable = (ev) => { if (ev.data.size) live.chains[gr.id] = live.chains[gr.id].then(() => ev.data.arrayBuffer()).then((b) => window.hc.stream.chunk(gr.id, b)); };
    rec.start(200);
  }
  ctx.setLiveDot(true);
  siteStatus(true, on);
  chatStart(on);
  renderBottom();
}
async function stopLive(silent) {
  if (!live.on || live.stopping) return;
  if (!silent && S.dests.some((d) => d.enabled) && !confirm('Arrêter le live partout ?')) return;
  live.stopping = true;
  for (const id of [...live.active]) {
    const rec = live.recs[id];
    await new Promise((res) => { rec.onstop = res; try { rec.stop(); } catch { res(); } });
    await live.chains[id];
    await window.hc.stream.stop(id);
  }
}
function onExit(x) {
  if (!live.on) return;
  live.active.delete(x.id);
  const label = x.id === 'v' ? 'La sortie verticale (Shorts / Instagram / TikTok)' : 'La sortie 16:9';
  if (!live.stopping) {
    if (live.recs[x.id]?.state === 'recording') live.recs[x.id].stop();
    toast(`${label} s’est arrêtée : ${x.error || 'cause inconnue'}. ${live.active.size ? 'L’autre continue.' : 'Vérifie internet et les clés, puis relance.'}`);
  }
  if (live.active.size) return renderBottom();
  const files = live.files, wanted = live.stopping;
  live = { on: false, recs: {}, chains: {}, active: new Set() };
  siteStatus(false); chatStop();
  ctx.setLiveDot(false);
  if (wanted) toast(files?.length ? 'Terminé. Enregistrement : ' + files.join(' · ') : 'Live terminé.', 'ok');
  renderBottom();
}

// ----------------------------------------------------------------- interface
function renderScenes() {
  $('#l-scenes', el).innerHTML = S.scenes.map((sc, i) => `<button class="scene-btn ${i === S.active ? 'active' : ''}" data-scene="${i}">${e(sc.name)}<span class="kbd">F${i + 1}</span></button>`).join('')
    + `<div class="btn-row" style="margin-top:8px"><button class="btn btn-small" id="sc-add">${icon('plus')} Scène</button><button class="btn btn-small" id="sc-ren">Renommer</button>${S.scenes.length > 1 ? `<button class="iconbtn" id="sc-del" title="Supprimer la scène">${icon('trash')}</button>` : ''}</div>`;
  $$('[data-scene]', el).forEach((b) => b.addEventListener('click', () => switchScene(+b.dataset.scene)));
  $('#sc-add', el).addEventListener('click', addScene);
  $('#sc-ren', el).addEventListener('click', () => { const n = prompt('Nouveau nom :', scene().name); if (n) { scene().name = n.slice(0, 30); save(); renderScenes(); } });
  $('#sc-del', el)?.addEventListener('click', () => { if (!confirm(`Supprimer la scène « ${scene().name} » ?`)) return; S.scenes.splice(S.active, 1); S.active = 0; save(); releaseUnused(); renderAll(); });
}
// ---------- presets : partager ses scènes avec l'équipe ----------
function presetData() {
  const clean = structuredClone(S.scenes).map((sc) => ({ ...sc, sources: sc.sources.map((x) => {
    const p = { ...x.props };
    delete p.deviceId; delete p.sourceId;          // propres à chaque PC
    return { ...x, props: p };
  }) }));
  return { app: 'hors-champ-studio', kind: 'live-preset', version: 1, quality: S.quality, transition: S.transition, abitrate: S.abitrate, scenes: clean,
    audio: S.audio.map((a) => ({ id: uid(), type: a.type, deviceId: 'default', gain: a.gain, muted: false, label: a.label })) };
}
async function applyPreset(d, name) {
  if (!d || d.kind !== 'live-preset' || !Array.isArray(d.scenes)) return toast('Ce fichier n’est pas un preset Hors-Champ.');
  if (live.on) return toast('Arrête d’abord le live pour changer de preset.');
  if (!confirm(`Importer « ${name || 'ce preset'} » ?\n\nTes scènes actuelles seront remplacées (ta clé de stream et tes réglages d’enregistrement restent).`)) return;
  for (const c of S.audio) dropChannel(c.id);
  Object.assign(S, { scenes: d.scenes.map((sc) => ({ ...sc, id: uid() })), audio: d.audio || S.audio, quality: QUALITY[d.quality] ? d.quality : S.quality, transition: d.transition || S.transition, abitrate: d.abitrate || S.abitrate, active: 0 });
  sel = null; save(); releaseUnused();
  canvas.width = Q().w; canvas.height = Q().h; startLoop();
  await prepareSources(scene()); await setupAudio();
  renderAll(); await renderMixer();
  toast('Preset importé ✓ Vérifie les caméras dans chaque scène, ajoute ta clé dans Réglages, et c’est parti.', 'ok');
}
async function openPresets() {
  const { data: list, error } = await ctx.sb.from('live_presets').select('id,name,user_id,created_at').order('created_at', { ascending: false });
  const people = Object.fromEntries((await ctx.members()).map((m) => [m.id, m.name]));
  modal(`<h2>Presets de scènes</h2>
    <p class="muted small" style="margin-top:-8px">Un preset = toutes tes scènes, sources, bandeaux et la qualité. <strong>Jamais</strong> ta clé de stream. Les caméras sont à rechoisir sur chaque PC.</p>
    <div class="panel" style="margin-bottom:12px"><h3 style="font-size:15px;margin-bottom:10px">Partager mes scènes</h3>
      <div class="btn-row"><input class="inp grow" id="pr-name" placeholder="Nom du preset (ex. Interview 2 caméras)" maxlength="60" style="flex:1">
      <button class="btn btn-primary" id="pr-share">Partager avec l’équipe</button></div>
      <div class="btn-row" style="margin-top:8px"><button class="btn btn-small" id="pr-export">${icon('folder')} Exporter un fichier</button><button class="btn btn-small" id="pr-import">Importer un fichier…</button></div></div>
    <h3 style="font-size:15px;margin:14px 0 8px">Presets de l’équipe</h3>
    ${error ? '<p class="muted">Hors ligne, ou la mise à jour SQL n’est pas faite.</p>' : list.length ? `<ul class="list">${list.map((p) => `<li><span class="grow"><strong>${e(p.name)}</strong><br><span class="muted small">par ${e(people[p.user_id] || '—')} · ${new Date(p.created_at).toLocaleDateString('fr-FR')}</span></span>
      <button class="btn btn-small btn-primary" data-imp="${p.id}">Importer</button>${p.user_id === ctx.me.id || ctx.me.role === 'admin' ? `<button class="iconbtn" data-delp="${p.id}" title="Supprimer">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted">Aucun preset partagé pour l’instant.</p>'}
    <div class="btn-row" style="margin-top:14px"><button class="btn" data-close>Fermer</button></div>`, (m, close) => {
    m.querySelector('[data-close]').addEventListener('click', close);
    $('#pr-share', m).addEventListener('click', async () => {
      const name = $('#pr-name', m).value.trim(); if (!name) return toast('Donne un nom au preset.');
      const { error: er } = await ctx.sb.from('live_presets').insert({ name, data: presetData(), user_id: ctx.me.id });
      if (er) return toast('Partage impossible : ' + er.message);
      toast('Preset partagé ✓ Les autres le trouvent dans Live → Presets.', 'ok'); close();
    });
    $('#pr-export', m).addEventListener('click', async () => {
      const f = await window.hc.preset.save($('#pr-name', m).value.trim() || 'Preset Hors-Champ', JSON.stringify(presetData()));
      if (f) toast('Preset exporté : ' + f, 'ok');
    });
    $('#pr-import', m).addEventListener('click', async () => {
      const txt = await window.hc.preset.open(); if (!txt) return;
      let d; try { d = JSON.parse(txt); } catch { return toast('Fichier illisible.'); }
      close(); applyPreset(d, 'ce fichier');
    });
    $$('[data-imp]', m).forEach((b) => b.addEventListener('click', async () => {
      const { data: row, error: er } = await ctx.sb.from('live_presets').select('name,data').eq('id', Number(b.dataset.imp)).maybeSingle();
      if (er || !row) return toast('Impossible de charger ce preset.');
      close(); applyPreset(row.data, row.name);
    }));
    $$('[data-delp]', m).forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Supprimer ce preset pour toute l’équipe ?')) return;
      await ctx.sb.from('live_presets').delete().eq('id', Number(b.dataset.delp)); close(); openPresets();
    }));
  });
}
function addScene() {
  const cam = (x, y, w, h) => ({ id: uid(), type: 'camera', name: 'Caméra', visible: true, x, y, w, h, opacity: 1, props: { deviceId: '' } });
  const lower = (name, x, y) => ({ id: uid(), type: 'lower', name, visible: true, x, y, w: 0.36, h: 0.12, opacity: 1, props: { name, title: '', autoHide: 8 } });
  const logo = () => ({ id: uid(), type: 'logo', name: 'Logo', visible: true, x: 0.77, y: 0.04, w: 0.2, h: 0.065, opacity: 0.9, props: {} });
  const T = {
    'Vide': () => [],
    'Interview · 1 caméra': () => [cam(0, 0, 1, 1), lower('Invité·e', 0.05, 0.76), logo()],
    'Interview · 2 caméras côte à côte': () => [{ id: uid(), type: 'color', name: 'Fond', visible: true, x: 0, y: 0, w: 1, h: 1, opacity: 1, props: { color: '#0D0D0D' } },
      { ...cam(0.02, 0.17, 0.47, 0.66), name: 'Caméra 1' }, { ...cam(0.51, 0.17, 0.47, 0.66), name: 'Caméra 2' },
      lower('Journaliste', 0.03, 0.72), lower('Invité·e', 0.52, 0.72), logo()],
    'Interview · invité en grand + journaliste en incrustation': () => [{ ...cam(0, 0, 1, 1), name: 'Invité·e' }, { ...cam(0.73, 0.05, 0.24, 0.24), name: 'Journaliste' }, lower('Invité·e', 0.05, 0.76)],
    'Écran + caméra': () => [{ id: uid(), type: 'screen', name: 'Écran', visible: true, x: 0, y: 0, w: 1, h: 1, opacity: 1, props: { sourceId: '' } }, cam(0.72, 0.68, 0.25, 0.25), logo()],
  };
  modal(`<h2>Nouvelle scène</h2><label class="field"><span>Nom</span><input class="inp" id="ns-name" value="Scène ${S.scenes.length + 1}" maxlength="30"></label>
    <div class="field"><span>Modèle</span><div class="thumbs" style="grid-template-columns:1fr 1fr">${Object.keys(T).map((k, i) => `<button data-tpl="${e(k)}" style="padding:12px">${e(k)}</button>`).join('')}</div></div>
    <button class="btn" data-close>Annuler</button>`, (m, close) => {
    m.querySelector('[data-close]').addEventListener('click', close);
    $$('[data-tpl]', m).forEach((b) => b.addEventListener('click', () => {
      const name = $('#ns-name', m).value.trim() || b.dataset.tpl;
      S.scenes.push({ id: uid(), name: name.slice(0, 30), sources: T[b.dataset.tpl]() }); save(); close();
      switchScene(S.scenes.length - 1);
      if (b.dataset.tpl.startsWith('Interview · 2') || b.dataset.tpl.includes('incrustation')) toast('Choisis la bonne caméra pour chaque source (clique dessus → Réglages de la source).', 'ok');
    }));
  });
}
async function switchScene(i) {
  if (i === S.active || !S.scenes[i]) return;
  await prepareSources(S.scenes[i]);
  if (S.transition === 'fondu') trans = { from: scene(), start: performance.now() };
  S.active = i; sel = null; save();
  // les bandeaux s'affichent automatiquement à l'arrivée sur la scène
  for (const s of scene().sources) if (s.type === 'lower' && s.visible && s.props.autoShow) lowerState[s.id] = { shownAt: performance.now() };
  renderScenes(); renderSources(); renderSel();
}
function renderSources() {
  const sc = scene();
  $('#l-sources', el).innerHTML = sc.sources.length ? [...sc.sources].reverse().map((s) => `<div class="src-row ${sel === s.id ? 'sel' : ''} ${s.visible ? '' : 'off'}" data-src="${s.id}">
      <button data-vis="${s.id}" title="Afficher / masquer">${icon(s.visible ? 'eye' : 'eyeoff')}</button>
      <span class="grow ellipsis">${e(s.name)} <span class="muted small">${e(TYPES[s.type][0])}</span></span>
      ${s.type === 'lower' ? `<button class="btn btn-small" data-lower="${s.id}">${lowerState[s.id] && !lowerState[s.id].hiddenAt ? 'Masquer' : '▶ Afficher'}</button>` : ''}
      <button data-up="${s.id}" title="Monter">${icon('up')}</button><button data-down="${s.id}" title="Descendre">${icon('down')}</button></div>`).join('')
    : '<p class="muted small">Scène vide. Ajoute une source.</p>';
  $$('[data-src]', el).forEach((r) => r.addEventListener('click', (ev) => { if (ev.target.closest('button')) return; sel = r.dataset.src; renderSources(); renderSel(); renderProps(); }));
  $$('[data-vis]', el).forEach((b) => b.addEventListener('click', () => { const s = sc.sources.find((x) => x.id === b.dataset.vis); s.visible = !s.visible; save(); renderSources(); renderSel(); }));
  $$('[data-up]', el).forEach((b) => b.addEventListener('click', () => move(b.dataset.up, 1)));
  $$('[data-down]', el).forEach((b) => b.addEventListener('click', () => move(b.dataset.down, -1)));
  $$('[data-lower]', el).forEach((b) => b.addEventListener('click', () => toggleLower(b.dataset.lower)));
  renderProps();
}
function toggleLower(id) {
  const st = lowerState[id];
  if (st && !st.hiddenAt) st.hiddenAt = performance.now(); else lowerState[id] = { shownAt: performance.now() };
  setTimeout(renderSources, 20);
}
function move(id, dir) {
  const a = scene().sources, i = a.findIndex((x) => x.id === id), j = i + dir;
  if (j < 0 || j >= a.length) return;
  [a[i], a[j]] = [a[j], a[i]]; save(); renderSources();
}
function renderSel() {
  const box = $('#l-sel', el), s = scene().sources.find((x) => x.id === sel);
  if (!s || !s.visible) { box.classList.add('hide'); return; }
  box.classList.remove('hide');
  Object.assign(box.style, { left: s.x * 100 + '%', top: s.y * 100 + '%', width: s.w * 100 + '%', height: s.h * 100 + '%' });
}
const POS = {
  'Plein écran': [0, 0, 1, 1], 'Incrustation bas droite': [0.72, 0.68, 0.25, 0.25], 'Incrustation bas gauche': [0.03, 0.68, 0.25, 0.25],
  'Incrustation haut droite': [0.72, 0.05, 0.25, 0.25], 'Moitié gauche': [0, 0, 0.5, 1], 'Moitié droite': [0.5, 0, 0.5, 1], 'Bandeau bas': [0.05, 0.76, 0.42, 0.13],
};
async function renderProps() {
  const box = $('#l-props', el), s = scene().sources.find((x) => x.id === sel);
  if (!s) { box.innerHTML = '<p class="muted small" style="margin:0">Clique sur une source (dans la liste ou sur l’image) pour la régler. Glisse-la pour la déplacer, tire le coin rouge pour l’agrandir.</p>'; return; }
  const devices = s.type === 'camera' ? (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput') : [];
  const members = s.type === 'lower' ? await ctx.members() : [];
  box.innerHTML = `<div class="grid2" style="gap:10px">
    <label class="field"><span>Nom</span><input class="inp" id="p-name" value="${e(s.name)}" maxlength="30"></label>
    <label class="field"><span>Position</span><select class="inp" id="p-pos"><option value="">Choisir…</option>${Object.keys(POS).map((k) => `<option>${k}</option>`).join('')}</select></label></div>
    ${s.type === 'camera' ? `<label class="field"><span>Caméra</span><select class="inp" id="p-dev"><option value="">Par défaut</option>${devices.map((d, i) => `<option value="${e(d.deviceId)}"${d.deviceId === s.props.deviceId ? ' selected' : ''}>${e(d.label || 'Caméra ' + (i + 1))}</option>`).join('')}</select><small>Carte de capture HDMI / USB, webcam, téléphone (via une appli webcam)…</small></label>
      <label class="check"><input type="checkbox" id="p-fit" ${s.props.fit === 'contain' ? 'checked' : ''}> Image entière (bandes noires) au lieu de remplir</label>` : ''}
    ${s.type === 'screen' ? `<button class="btn btn-small" id="p-pickscreen">${icon('screen')} Choisir l’écran ou la fenêtre</button>` : ''}
    ${s.type === 'camera' || s.type === 'screen' ? `<details style="margin:10px 0" ${s.props.bright || s.props.contrast || s.props.sat ? 'open' : ''}><summary class="small" style="cursor:pointer;color:var(--grey-2)">Couleurs ${s.type === 'screen' ? '(image délavée / trop claire ?)' : ''}</summary>
      ${s.type === 'screen' ? `<button class="btn btn-small" id="p-hdr" style="margin:8px 0">Corriger un écran HDR</button>` : ''}
      <label class="field"><span>Luminosité</span><input type="range" id="p-bright" min="0.5" max="1.5" step="0.01" value="${s.props.bright ?? 1}"></label>
      <label class="field"><span>Contraste</span><input type="range" id="p-contrast" min="0.5" max="1.8" step="0.01" value="${s.props.contrast ?? 1}"></label>
      <label class="field"><span>Saturation</span><input type="range" id="p-sat" min="0" max="2" step="0.01" value="${s.props.sat ?? 1}"></label>
      <button class="btn btn-small" id="p-creset">Remettre à zéro</button></details>` : ''}
    ${s.type === 'image' ? `<button class="btn btn-small" id="p-pickimg">${icon('image')} Choisir une image (PNG, JPG)</button> <span class="muted small">${e(s.props.path || '')}</span>` : ''}
    ${s.type === 'color' ? `<label class="field"><span>Couleur</span><input type="color" id="p-color" value="${e(s.props.color || '#0D0D0D')}"></label>` : ''}
    ${s.type === 'text' ? `<label class="field"><span>Texte</span><input class="inp" id="p-text" value="${e(s.props.text || '')}"></label>
      <div class="grid2" style="gap:10px"><label class="field"><span>Taille</span><input type="range" id="p-size" min="2" max="14" step="0.5" value="${s.props.size || 5}"></label>
      <label class="field"><span>Couleur</span><input type="color" id="p-tcolor" value="${e(s.props.color || '#F3F3F3')}"></label></div>
      <label class="field"><span>Alignement</span><select class="inp" id="p-align">${['left', 'center', 'right'].map((a) => `<option value="${a}"${(s.props.align || 'left') === a ? ' selected' : ''}>${{ left: 'Gauche', center: 'Centré', right: 'Droite' }[a]}</option>`).join('')}</select></label>` : ''}
    ${s.type === 'lower' ? `<label class="field"><span>Membre de l’asso</span><select class="inp" id="p-member"><option value="">— Choisir pour remplir —</option>${members.map((m) => `<option value="${e(m.name)}|${e(m.title || '')}">${e(m.name)}${m.title ? ' · ' + e(m.title) : ''}</option>`).join('')}</select></label>
      <label class="field"><span>Nom affiché</span><input class="inp" id="p-lname" value="${e(s.props.name || '')}" maxlength="40"></label>
      <label class="field"><span>Rôle / sous-titre</span><input class="inp" id="p-ltitle" value="${e(s.props.title || '')}" maxlength="60"></label>
      <div class="grid2" style="gap:10px"><label class="field"><span>Disparaît après (s)</span><input class="inp" type="number" id="p-auto" min="0" max="120" value="${s.props.autoHide ?? 8}"><small>0 = reste affiché</small></label>
      <label class="check" style="margin-top:22px"><input type="checkbox" id="p-autoshow" ${s.props.autoShow ? 'checked' : ''}> S’affiche en arrivant sur la scène</label></div>` : ''}
    <label class="field"><span>Opacité</span><input type="range" id="p-op" min="0.1" max="1" step="0.05" value="${s.opacity ?? 1}"></label>
    <button class="btn btn-small btn-danger" id="p-del">${icon('trash')} Retirer de la scène</button>`;
  const upd = (fn, re) => { fn(); save(); if (re) renderSources(); renderSel(); };
  $('#p-name', box).addEventListener('input', (ev) => upd(() => { s.name = ev.target.value; }));
  $('#p-name', box).addEventListener('change', () => renderSources());
  $('#p-pos', box).addEventListener('change', (ev) => { const p = POS[ev.target.value]; if (p) upd(() => { [s.x, s.y, s.w, s.h] = p; }); });
  $('#p-op', box).addEventListener('input', (ev) => upd(() => { s.opacity = +ev.target.value; }));
  $('#p-del', box).addEventListener('click', () => { scene().sources = scene().sources.filter((x) => x.id !== s.id); sel = null; save(); releaseUnused(); renderSources(); renderSel(); });
  $('#p-dev', box)?.addEventListener('change', async (ev) => { s.props.deviceId = ev.target.value; save(); await cameraVideo(s.props.deviceId); releaseUnused(); });
  $('#p-fit', box)?.addEventListener('change', (ev) => upd(() => { s.props.fit = ev.target.checked ? 'contain' : 'cover'; }));
  $('#p-pickscreen', box)?.addEventListener('click', () => pickScreen(s));
  for (const [id, k] of [['p-bright', 'bright'], ['p-contrast', 'contrast'], ['p-sat', 'sat']]) $('#' + id, box)?.addEventListener('input', (ev) => upd(() => { s.props[k] = +ev.target.value; }));
  $('#p-hdr', box)?.addEventListener('click', () => { Object.assign(s.props, { bright: 0.86, contrast: 1.32, sat: 1.25 }); save(); renderProps(); });
  $('#p-creset', box)?.addEventListener('click', () => { delete s.props.bright; delete s.props.contrast; delete s.props.sat; save(); renderProps(); });
  $('#p-pickimg', box)?.addEventListener('click', async () => { const f = await window.hc.pickFile([{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]); if (f) { s.props.path = f.path; s.props.data = await window.hc.dataUrl(f.path); if (!s.props.data) toast('Image trop lourde pour être partagée dans un preset (4 Mo max), mais elle marche sur ce PC.'); if (s.name === 'Image') s.name = f.name.slice(0, 30); save(); releaseUnused(); renderSources(); } });
  $('#p-color', box)?.addEventListener('input', (ev) => upd(() => { s.props.color = ev.target.value; }));
  $('#p-text', box)?.addEventListener('input', (ev) => upd(() => { s.props.text = ev.target.value; }));
  $('#p-size', box)?.addEventListener('input', (ev) => upd(() => { s.props.size = +ev.target.value; }));
  $('#p-tcolor', box)?.addEventListener('input', (ev) => upd(() => { s.props.color = ev.target.value; }));
  $('#p-align', box)?.addEventListener('change', (ev) => upd(() => { s.props.align = ev.target.value; }));
  $('#p-member', box)?.addEventListener('change', (ev) => { if (!ev.target.value) return; const [n, t] = ev.target.value.split('|'); s.props.name = n; s.props.title = t; s.name = n.slice(0, 30); save(); renderSources(); });
  $('#p-lname', box)?.addEventListener('input', (ev) => upd(() => { s.props.name = ev.target.value; }));
  $('#p-ltitle', box)?.addEventListener('input', (ev) => upd(() => { s.props.title = ev.target.value; }));
  $('#p-auto', box)?.addEventListener('input', (ev) => upd(() => { s.props.autoHide = Math.max(0, +ev.target.value || 0); }));
  $('#p-autoshow', box)?.addEventListener('change', (ev) => upd(() => { s.props.autoShow = ev.target.checked; }));
}
async function pickScreen(s) {
  const list = await window.hc.capture.sources();
  modal(`<h2>Que veux-tu partager ?</h2><div class="thumbs">${list.map((x) => `<button data-id="${e(x.id)}"><img src="${x.thumb}" alt="">${e(x.name)}</button>`).join('')}</div>
    <div class="btn-row" style="margin-top:14px"><button class="btn" data-close>Annuler</button></div>`, (m, close) => {
    m.querySelector('[data-close]').addEventListener('click', close);
    $$('[data-id]', m).forEach((b) => b.addEventListener('click', async () => {
      s.props.sourceId = b.dataset.id; save(); close();
      await screenVideo(s.props.sourceId); releaseUnused();
    }));
  });
}
function addSource() {
  modal(`<h2>Ajouter une source</h2><div class="thumbs">${Object.entries(TYPES).map(([k, [l, ic]]) => `<button data-type="${k}" style="padding:16px;display:flex;gap:10px;align-items:center">${icon(ic)} ${l}</button>`).join('')}</div>
    <div class="btn-row" style="margin-top:14px"><button class="btn" data-close>Annuler</button></div>`, (m, close) => {
    m.querySelector('[data-close]').addEventListener('click', close);
    $$('[data-type]', m).forEach((b) => b.addEventListener('click', async () => {
      const t = b.dataset.type;
      const base = { id: uid(), type: t, name: TYPES[t][0], visible: true, opacity: 1, props: {} };
      const pos = { camera: [0, 0, 1, 1], screen: [0, 0, 1, 1], image: [0.35, 0.3, 0.3, 0.4], logo: [0.77, 0.04, 0.2, 0.065], text: [0.1, 0.45, 0.8, 0.1], lower: [0.05, 0.76, 0.42, 0.13], color: [0, 0, 1, 1] }[t];
      [base.x, base.y, base.w, base.h] = pos;
      if (t === 'text') base.props = { text: 'Texte', size: 5, color: '#F3F3F3', align: 'center' };
      if (t === 'lower') base.props = { name: 'Prénom Nom', title: 'Rôle', autoHide: 8 };
      if (t === 'color') base.props = { color: '#0D0D0D' };
      if (t === 'color') scene().sources.unshift(base); else scene().sources.push(base);
      sel = base.id; save(); close();
      if (t === 'camera') await cameraVideo('');
      renderSources(); renderSel();
      if (t === 'screen') pickScreen(base);
      if (t === 'image') $('#p-pickimg', el)?.click();
    }));
  });
}
async function renderMixer() {
  const box = $('#l-mixer', el);
  const mics = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  box.innerHTML = S.audio.map((c) => `<div class="mixer-ch"><div class="row">${icon(c.type === 'desktop' ? 'screen' : 'mic')}
      ${c.type === 'mic' ? `<select class="inp grow" data-adev="${c.id}" style="padding:5px">${mics.map((d) => `<option value="${e(d.deviceId)}"${d.deviceId === c.deviceId ? ' selected' : ''}>${e(d.label || 'Micro')}</option>`).join('')}</select>` : '<span class="grow">Son du PC</span>'}
      <button class="iconbtn mute ${c.muted ? 'on' : ''}" data-mute="${c.id}" title="Couper">${c.muted ? '✕' : icon('mic')}</button><button class="iconbtn" data-adel="${c.id}" title="Retirer">${icon('trash')}</button></div>
      <div class="meter"><i data-meter="${c.id}" style="width:0"></i></div>
      <div class="row"><input type="range" min="0" max="2" step="0.01" value="${c.gain}" data-gain="${c.id}"><span class="small muted" style="width:44px;text-align:right">${Math.round(20 * Math.log10(c.gain || 0.0001))} dB</span></div>
      ${c.error ? `<span class="small" style="color:#f08a93">${e(c.error)}</span>` : ''}</div>`).join('')
    + `<div class="btn-row" style="margin-top:10px"><button class="btn btn-small" id="a-mic">${icon('plus')} Micro</button>${S.audio.some((c) => c.type === 'desktop') ? '' : `<button class="btn btn-small" id="a-desk">${icon('plus')} Son du PC</button>`}</div>
      <p class="muted small">Vise un niveau dans le vert/jaune, jamais tout au rouge.</p>`;
  $$('[data-gain]', box).forEach((r) => r.addEventListener('input', () => {
    const c = S.audio.find((x) => x.id === r.dataset.gain); c.gain = +r.value;
    if (audio.ch[c.id] && !c.muted) audio.ch[c.id].gain.gain.value = c.gain;
    r.nextElementSibling.textContent = Math.round(20 * Math.log10(c.gain || 0.0001)) + ' dB'; save();
  }));
  $$('[data-mute]', box).forEach((b) => b.addEventListener('click', () => { const c = S.audio.find((x) => x.id === b.dataset.mute); c.muted = !c.muted; if (audio.ch[c.id]) audio.ch[c.id].gain.gain.value = c.muted ? 0 : c.gain; save(); renderMixer(); }));
  $$('[data-adel]', box).forEach((b) => b.addEventListener('click', () => { dropChannel(b.dataset.adel); S.audio = S.audio.filter((x) => x.id !== b.dataset.adel); save(); renderMixer(); }));
  $$('[data-adev]', box).forEach((s) => s.addEventListener('change', async () => { const c = S.audio.find((x) => x.id === s.dataset.adev); c.deviceId = s.value; c.error = null; dropChannel(c.id); save(); await connectChannel(c); renderMixer(); }));
  $('#a-mic', box).addEventListener('click', async () => { const c = { id: uid(), type: 'mic', deviceId: 'default', label: 'Micro', gain: 1, muted: false }; S.audio.push(c); save(); await connectChannel(c); renderMixer(); });
  $('#a-desk', box)?.addEventListener('click', async () => {
    if (ctx.info?.platform === 'darwin') return modal(`<h2>Son du Mac</h2><p>macOS ne laisse pas capter le son de l’ordinateur directement. Installe <b>BlackHole 2ch</b> (gratuit), puis dans « Configuration audio et MIDI » crée un <b>périphérique à sorties multiples</b> (tes haut-parleurs + BlackHole) et choisis-le comme sortie.</p><p>Ensuite ici : <b>+ Micro</b> → choisis « BlackHole 2ch ».</p><div class="btn-row"><button class="btn btn-primary" id="bh">Télécharger BlackHole</button><button class="btn" data-close>OK</button></div>`, (m, close) => { m.querySelector('[data-close]').addEventListener('click', close); $('#bh', m).addEventListener('click', () => window.hc.openExternal('https://existential.audio/blackhole/')); }); const c = { id: uid(), type: 'desktop', gain: 1, muted: false }; S.audio.push(c); save(); await connectChannel(c); renderMixer(); });
}
function renderBottom() {
  const b = $('#l-bottom', el), q = Q();
  const on = S.dests.filter((d) => d.enabled), streaming = on.length > 0;
  const vOn = on.some((d) => d.format === 'v');
  b.innerHTML = `
    <button class="btn" id="b-dest" ${live.on ? 'disabled' : ''}>${icon('live')} ${on.length ? on.map((d) => e(d.name)).join(' · ') : 'Aucune destination'}</button>
    <label class="check"><input type="checkbox" id="b-rec" ${S.recordOn ? 'checked' : ''} ${live.on ? 'disabled' : ''}> Enregistrer sur le PC</label>
    <span class="grow"><span>${e(q.label.split(' — ')[0])}${vOn ? ' + vertical' : ''}</span><span id="b-stats">${live.on ? 'Démarrage…' : ''}</span></span>
    ${live.on ? `<span class="onair ${streaming ? 'on' : 'rec'}">${streaming ? '● EN DIRECT' : '● REC'} <span id="l-timer">00:00:00</span></span>
      <button class="btn btn-big" id="b-stop">${icon('stop')} Arrêter</button>`
      : `<button class="btn" id="b-set">${icon('gear')} Réglages</button><button class="btn btn-big ${streaming ? 'btn-live' : 'btn-primary'}" id="b-go">${icon(streaming ? 'live' : 'rec')} ${streaming ? (on.length > 1 ? `Live sur ${on.length} plateformes` : 'Démarrer le live') + (S.recordOn ? ' + enregistrer' : '') : 'Démarrer l’enregistrement'}</button>`}`;
  $('#b-dest', b).addEventListener('click', openDestinations);
  $('#b-rec', b).addEventListener('change', (ev) => { S.recordOn = ev.target.checked; save(); renderBottom(); });
  $('#b-go', b)?.addEventListener('click', goLive);
  $('#b-stop', b)?.addEventListener('click', () => stopLive());
  $('#b-set', b)?.addEventListener('click', openSettings);
  $('#l-onair', el).className = 'onair' + (live.on ? (streaming ? ' on' : ' rec') : '');
  $('#l-onair', el).textContent = live.on ? (streaming ? '● EN DIRECT' : '● ENREGISTREMENT') : 'HORS ANTENNE';
  const vp = $('#l-vwrap', el); if (vp) vp.classList.toggle('hide', !vertActive());
}
async function openSettings() {
  const [encs, info] = await Promise.all([window.hc.stream.encoders(), window.hc.info()]);
  modal(`<h2>Réglages du live</h2>
    <p class="muted small" style="margin-top:-6px">Les plateformes et les clés de stream se règlent dans <b>Destinations</b> (bouton en bas à gauche).</p>
    <label class="field"><span>Qualité</span><select class="inp" id="s-q">${Object.entries(QUALITY).map(([k, v]) => `<option value="${k}"${k === S.quality ? ' selected' : ''}>${e(v.label)}</option>`).join('')}</select>
      <small>Il faut une connexion montante d’au moins 1,5 × le débit (fais un test sur fast.com).</small></label>
    <label class="field"><span>Encodage</span><select class="inp" id="s-enc">${encs.map((x) => `<option value="${x.id}"${x.id === S.encoder ? ' selected' : ''}>${e(x.label)}</option>`).join('')}</select>
      <small>Si ton PC a une carte graphique NVIDIA/AMD/Intel, choisis-la : le PC chauffera beaucoup moins.</small></label>
    <label class="field"><span>Son</span><select class="inp" id="s-ab">${[128, 160, 192].map((v) => `<option value="${v}"${v === S.abitrate ? ' selected' : ''}>${v} kb/s</option>`).join('')}</select></label>
    <label class="field"><span>Dossier des enregistrements</span><div class="btn-row"><input class="inp grow" id="s-dir" value="${e(S.recordDir || info.videos + (info.platform === 'win32' ? '\\' : '/') + 'Hors-Champ Studio')}" readonly><button class="btn btn-small" id="s-pick">Changer</button></div>
      <small>Format MKV : il ne se corrompt pas si le PC plante. DaVinci Resolve l’ouvre directement.</small></label>
    <label class="field"><span>Image verticale (Shorts, Instagram, TikTok)</span><select class="inp" id="s-vm"><option value="flou"${S.vertical.mode !== 'crop' ? ' selected' : ''}>Image entière + fond flouté (rien n’est coupé)</option><option value="crop"${S.vertical.mode === 'crop' ? ' selected' : ''}>Recadrage plein écran (centre de l’image)</option></select>
      <small>Le logo et les bandeaux sont replacés automatiquement en haut et en bas.</small></label>
    <label class="field"><span>Décalage du recadrage</span><input type="range" id="s-vo" min="-0.35" max="0.35" step="0.01" value="${S.vertical.offset || 0}"><small>Pour garder l’invité dans le cadre en mode recadrage.</small></label>
    <label class="check"><input type="checkbox" id="s-vp" ${S.vertical.preview ? 'checked' : ''}> Toujours afficher l’aperçu vertical</label>
    <label class="field"><span>Changement de scène</span><select class="inp" id="s-tr"><option value="fondu"${S.transition === 'fondu' ? ' selected' : ''}>Fondu</option><option value="coupe"${S.transition === 'coupe' ? ' selected' : ''}>Coupe sèche</option></select></label>
    <div class="btn-row"><button class="btn btn-primary" id="s-save">Enregistrer</button><button class="btn" data-close>Annuler</button><span class="grow"></span><button class="btn btn-small" id="s-studio">${icon('external')} Ouvrir YouTube Studio</button></div>`, (m, close) => {
    m.querySelector('[data-close]').addEventListener('click', close);
    $('#s-studio', m).addEventListener('click', () => window.hc.openExternal('https://studio.youtube.com/'));
    $('#s-pick', m).addEventListener('click', async () => { const p = await window.hc.pickFolder('Dossier des enregistrements'); if (p) $('#s-dir', m).value = p; });
    $('#s-save', m).addEventListener('click', async () => {
      S.vertical = { mode: $('#s-vm', m).value, offset: +$('#s-vo', m).value, preview: $('#s-vp', m).checked };
      const qChanged = S.quality !== $('#s-q', m).value;
      Object.assign(S, { quality: $('#s-q', m).value, encoder: $('#s-enc', m).value, abitrate: +$('#s-ab', m).value, recordDir: $('#s-dir', m).value, transition: $('#s-tr', m).value });
      save(); close();
      if (qChanged) { canvas.width = Q().w; canvas.height = Q().h; startLoop(); }
      setupVertical();
      renderBottom(); toast('Réglages enregistrés.', 'ok');
    });
  });
}

// glisser / redimensionner sur l'image
function wirePointer() {
  const wrap = $('#l-screen', el);
  let drag = null;
  const pt = (ev) => { const r = wrap.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height]; };
  wrap.addEventListener('mousedown', (ev) => {
    const [px, py] = pt(ev);
    const cur = scene().sources.find((x) => x.id === sel);
    const r = wrap.getBoundingClientRect();
    if (cur && Math.abs(px - (cur.x + cur.w)) * r.width < 12 && Math.abs(py - (cur.y + cur.h)) * r.height < 12) {
      drag = { s: cur, mode: 'size', ratio: cur.w / cur.h, px, py, o: { ...cur } }; return;
    }
    const hit = [...scene().sources].reverse().find((s) => s.visible && px >= s.x && px <= s.x + s.w && py >= s.y && py <= s.y + s.h);
    sel = hit?.id || null; renderSources(); renderSel();
    if (hit) drag = { s: hit, mode: 'move', px, py, o: { ...hit } };
  });
  window.addEventListener('mousemove', (ev) => {
    if (!drag || !el.isConnected || el.classList.contains('offstage')) return;
    const [px, py] = pt(ev), s = drag.s, snap = (v) => { for (const t of [0, 0.5, 1]) if (Math.abs(v - t) < 0.012) return t; return v; };
    if (drag.mode === 'move') {
      s.x = drag.o.x + (px - drag.px); s.y = drag.o.y + (py - drag.py);
      s.x = snap(s.x); s.y = snap(s.y);
      if (Math.abs(s.x + s.w - 1) < 0.012) s.x = 1 - s.w; if (Math.abs(s.y + s.h - 1) < 0.012) s.y = 1 - s.h;
    } else {
      let w = Math.max(0.03, drag.o.w + (px - drag.px));
      let h = ['camera', 'screen', 'image', 'logo', 'lower'].includes(s.type) && !ev.shiftKey ? w / drag.ratio : Math.max(0.03, drag.o.h + (py - drag.py));
      s.w = snap(s.x + w) - s.x; s.h = h;
    }
    renderSel();
  });
  window.addEventListener('mouseup', () => { if (drag) { drag = null; save(); } });
  document.addEventListener('keydown', (ev) => {
    if (!el.isConnected || el.classList.contains('offstage') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const m = /^F([1-9])$/.exec(ev.key);
    if (m) { ev.preventDefault(); switchScene(+m[1] - 1); }
    const s = scene().sources.find((x) => x.id === sel);
    if (s && ev.key.startsWith('Arrow')) {
      ev.preventDefault(); const d = ev.shiftKey ? 0.01 : 0.002;
      if (ev.key === 'ArrowLeft') s.x -= d; if (ev.key === 'ArrowRight') s.x += d; if (ev.key === 'ArrowUp') s.y -= d; if (ev.key === 'ArrowDown') s.y += d;
      save(); renderSel();
    }
    if (s && ev.key === 'Delete' && confirm(`Retirer « ${s.name} » de la scène ?`)) { scene().sources = scene().sources.filter((x) => x !== s); sel = null; save(); releaseUnused(); renderSources(); renderSel(); }
  });
}

function renderAll() { renderScenes(); renderSources(); renderSel(); renderBottom(); }

export async function mount(box, c) {
  ctx = c; el = box;
  const st = await window.hc.settings.get();
  S = st.live || defaults();
  if (!S.scenes?.length) S = defaults();
  // anciennes versions : une seule clé YouTube
  if (!S.dests) { S.dests = [{ id: 'yt', name: 'YouTube', platform: 'youtube', format: 'h', server: S.server || 'rtmp://a.rtmp.youtube.com/live2', enabled: S.streamOn !== false, keyName: 'youtube_key' }]; delete S.streamOn; save(); }
  if (!S.vertical) S.vertical = { mode: 'flou', offset: 0, preview: false };
  const q = Q();
  el.innerHTML = `<div class="live">
    <div class="live-top"><h1>Live YouTube</h1><span class="onair" id="l-onair">HORS ANTENNE</span><span class="grow"></span>
      <span class="muted small">Scènes : <span class="kbd">F1</span>…<span class="kbd">F9</span> · déplacer : flèches</span>
      <button class="btn btn-small" id="l-chat">Chat</button><button class="btn btn-small" id="l-presets">Presets</button></div>
    <div class="col"><h3>Scènes</h3><div id="l-scenes"></div></div>
    <div class="stage">
      <div class="prog-row"><div class="screen-wrap" id="l-screen"><canvas id="l-canvas" width="${q.w}" height="${q.h}"></canvas><div class="sel-box hide" id="l-sel"><i></i></div></div>
        <div class="vprev hide" id="l-vwrap"><div id="l-vprev"></div><span class="muted small">9:16</span></div></div>
      <div class="grid2" style="min-height:0;flex:1">
        <div class="col" style="min-height:200px"><h3>Sources <button class="btn btn-small" id="l-addsrc">${icon('plus')} Ajouter</button></h3><div id="l-sources"></div></div>
        <div class="col" style="min-height:200px"><h3>Réglages de la source</h3><div id="l-props"></div></div>
      </div>
    </div>
    <div class="col"><h3>Son</h3><div id="l-mixer"></div></div>
    <div class="live-bottom" id="l-bottom"></div>
  </div>`;
  canvas = $('#l-canvas', el); g = canvas.getContext('2d', { alpha: false });
  setupVertical();
  await document.fonts.load('40px Anton'); await document.fonts.load('600 20px Montserrat');
  $('#l-addsrc', el).addEventListener('click', addSource);
  $('#l-presets', el).addEventListener('click', openPresets);
  $('#l-chat', el).addEventListener('click', openChat);
  // chat : état, messages, et serveur tablette relancé s'il était actif
  const cs = await window.hc.chat.state(); chatState = cs; chatMsgs.push(...(cs.messages || []));
  window.hc.chat.onState((st) => { chatState = st; renderChatBadge(); });
  window.hc.chat.onMessage((msg) => {
    chatMsgs.push(msg); if (chatMsgs.length > 300) chatMsgs.shift();
    const l = document.getElementById('c-list');
    if (l) { const stick = l.scrollHeight - l.scrollTop - l.clientHeight < 60; l.querySelector('p.muted')?.remove(); l.insertAdjacentHTML('beforeend', chatLine(msg)); if (stick) l.scrollTop = l.scrollHeight; }
  });
  if (S.chatServe) window.hc.chat.serve(true).catch(() => {});
  renderChatBadge();
  // demander une fois l'accès caméra/micro pour avoir les noms des appareils
  if (ctx.info?.platform === 'darwin') await window.hc.media.ask(); // Mac : autorisations caméra / micro
  try { const t = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }); t.getTracks().forEach((x) => x.stop()); } catch {}
  await prepareSources(scene());
  await setupAudio();
  renderAll(); await renderMixer();
  wirePointer();
  startLoop();
  const st2 = {};
  statsOff = window.hc.stream.onStats((s) => {
    st2[s.id] = s;
    const b = $('#b-stats', el); if (!b) return;
    const parts = Object.entries(st2).filter(([id]) => live.active?.has(id));
    const slow = parts.some(([, x]) => x.speed && x.speed < 0.95);
    b.innerHTML = parts.map(([id, x]) => `${id === 'v' ? '9:16' : '16:9'} <b>${Math.round(x.fps)}</b> i/s · <b>${x.speed.toFixed(2)}×</b>`).join(' &nbsp; ') + (slow ? ' · <span style="color:#f08a93">PC ou connexion trop lents : baisse la qualité ou coupe une plateforme</span>' : '');
  });
  exitOff = window.hc.stream.onExit(onExit);
}
export function resume() { renderSel(); }
