// =====================================================================
//  Diffusion YouTube : le studio (fenêtre) produit un flux WebM/Matroska
//  (image composée + son mixé) ; ffmpeg l'encode en H.264/AAC et l'envoie
//  en RTMP à YouTube, et/ou l'enregistre sur le disque.
// =====================================================================
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');

function ffmpegBin() {
  try {
    let p = require('ffmpeg-static');
    if (p && p.includes('app.asar')) p = p.replace('app.asar', 'app.asar.unpacked');
    return p || 'ffmpeg';
  } catch { return 'ffmpeg'; }
}

// Encodeurs matériels disponibles (NVIDIA / Intel / AMD) : beaucoup moins lourds pour le PC
function encoders(bin = ffmpegBin()) {
  return new Promise((resolve) => {
    execFile(bin, ['-hide_banner', '-encoders'], { windowsHide: true, timeout: 8000 }, (err, out) => {
      const list = [{ id: 'libx264', label: 'Processeur (x264) — marche partout' }];
      const s = String(out || '');
      if (s.includes('h264_nvenc')) list.unshift({ id: 'h264_nvenc', label: 'Carte graphique NVIDIA (NVENC)' });
      if (s.includes('h264_qsv')) list.push({ id: 'h264_qsv', label: 'Intel Quick Sync' });
      if (s.includes('h264_amf')) list.push({ id: 'h264_amf', label: 'Carte graphique AMD' });
      if (s.includes('h264_videotoolbox')) list.unshift({ id: 'h264_videotoolbox', label: 'Puce du Mac (VideoToolbox) — recommandé sur Mac' });
      resolve(list);
    });
  });
}

function videoArgs(o) {
  const fps = o.fps || 30, vb = o.vbitrate || 4500, gop = String(fps * 2);
  const common = ['-b:v', `${vb}k`, '-maxrate', `${vb}k`, '-bufsize', `${vb * 2}k`, '-g', gop, '-keyint_min', gop, '-pix_fmt', 'yuv420p', '-r', String(fps)];
  switch (o.encoder) {
    case 'h264_nvenc': return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'll', '-rc', 'cbr', ...common];
    case 'h264_qsv': return ['-c:v', 'h264_qsv', '-preset', 'veryfast', ...common];
    case 'h264_amf': return ['-c:v', 'h264_amf', '-usage', 'lowlatency', '-rc', 'cbr', ...common];
    case 'h264_videotoolbox': return ['-c:v', 'h264_videotoolbox', '-realtime', '1', '-allow_sw', '1', '-profile:v', 'high', ...common];
    default: return ['-c:v', 'libx264', '-preset', o.preset || 'veryfast', '-tune', 'zerolatency', '-profile:v', 'high', ...common];
  }
}

function buildArgs(o) {
  const args = ['-hide_banner', '-loglevel', 'info', '-stats', '-fflags', '+genpts', '-thread_queue_size', '1024', '-i', 'pipe:0',
    '-map', '0:v:0', '-map', '0:a:0?', ...videoArgs(o),
    '-c:a', 'aac', '-b:a', `${o.abitrate || 160}k`, '-ar', '48000', '-ac', '2'];
  const outs = (o.outputs || []).map((x) => [x.format, x.url]);
  if (o.rtmp) outs.push(['flv', o.rtmp]);
  if (o.record) outs.push(['matroska', o.record]);
  if (!outs.length) throw new Error('Rien à faire : ni diffusion ni enregistrement.');
  if (outs.length === 1) args.push('-f', outs[0][0], outs[0][1]);
  else args.push('-flags', '+global_header', '-f', 'tee', outs.map(([f, u]) => `[f=${f}:onfail=ignore]${u.replace(/([|\[\]])/g, '\\$1')}`).join('|'));
  return args;
}

class Streamer extends EventEmitter {
  constructor() { super(); this.proc = null; this.startedAt = 0; }
  get running() { return !!this.proc; }

  start(o) {
    if (this.proc) throw new Error('Déjà en cours.');
    const args = buildArgs(o);
    this.proc = spawn(o.bin || ffmpegBin(), args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    this.startedAt = Date.now();
    this.lastLines = [];
    let buf = '';
    this.proc.stderr.on('data', (d) => {
      buf += d.toString();
      const parts = buf.split(/[\r\n]+/); buf = parts.pop();
      for (const line of parts) {
        const m = /frame=\s*(\d+).*?fps=\s*([\d.]+).*?bitrate=\s*(?:([\d.]+)\s*kbits\/s|N\/A).*?speed=\s*(?:([\d.]+)x|N\/A)/.exec(line);
        if (m) this.emit('stats', { frames: +m[1], fps: +m[2], kbps: m[3] ? +m[3] : 0, speed: m[4] ? +m[4] : 0 });
        else if (line.trim()) { this.lastLines.push(line.trim()); this.lastLines = this.lastLines.slice(-15); }
      }
    });
    this.proc.stdin.on('error', () => {});
    this.proc.on('exit', (code) => {
      const err = code && code !== 255 ? this.lastLines.filter((l) => /error|failed|refused|invalid|denied|unauthor|could not/i.test(l)).slice(-3).join(' · ') || `ffmpeg s'est arrêté (code ${code})` : null;
      this.proc = null;
      this.emit('exit', { code, error: err, seconds: Math.round((Date.now() - this.startedAt) / 1000) });
    });
    return args;
  }

  write(chunk) {
    if (this.proc && this.proc.stdin.writable) this.proc.stdin.write(Buffer.from(chunk));
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.proc) return resolve();
      const p = this.proc;
      const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 8000);
      p.once('exit', () => { clearTimeout(t); resolve(); });
      try { p.stdin.end(); } catch { p.kill(); }
    });
  }
}

module.exports = { Streamer, encoders, buildArgs, ffmpegBin };
