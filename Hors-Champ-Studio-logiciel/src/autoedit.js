// =====================================================================
//  Montage automatique des rediffs
//   1. extrait le son, le découpe en morceaux et le transcrit (Groq Whisper, gratuit)
//   2. mesure l'énergie du son (rires, cris, applaudissements)
//   3. une IA (Groq, gratuite) choisit les moments drôles / forts / intéressants
//   4. ffmpeg fabrique : la rediff complète compressée, le best-of 16:9 en haute qualité,
//      des Shorts 9:16 sous-titrés, et les sous-titres .srt
// =====================================================================
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const GROQ = 'https://api.groq.com/openai/v1';
const STT_MODEL = 'whisper-large-v3-turbo';
const LLM_MODELS = ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'qwen/qwen3-32b', 'llama-3.1-8b-instant'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- ffmpeg
function run(bin, args, { onLine, signal } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true });
    let err = '', buf = '';
    signal?.addEventListener('abort', () => { try { p.kill('SIGKILL'); } catch {} reject(new Error('ANNULÉ')); });
    p.stderr.on('data', (d) => {
      const s = d.toString(); err += s; if (err.length > 200000) err = err.slice(-100000);
      buf += s; const lines = buf.split(/[\r\n]+/); buf = lines.pop();
      lines.forEach((l) => onLine?.(l));
    });
    p.stdout.on('data', (d) => { const s = d.toString(); s.split(/\r?\n/).forEach((l) => l && onLine?.(l)); });
    p.on('error', reject);
    p.on('close', (code) => code === 0 ? resolve(err) : reject(new Error(err.split(/[\r\n]+/).filter((l) => l.trim() && !/^\s*(frame|size)=/.test(l)).slice(-4).join(' · ') || 'ffmpeg code ' + code)));
  });
}
const tsec = (s) => { const m = /(\d+):(\d+):([\d.]+)/.exec(s); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; };

async function probe(bin, file) {
  let out = '';
  try { await run(bin, ['-hide_banner', '-i', file], { onLine: (l) => { out += l + '\n'; } }); } catch (e) { out += e.message; }
  const dur = /Duration:\s*([\d:.]+)/.exec(out);
  const v = /Stream.*Video:.*?(\d{3,5})x(\d{3,5})/.exec(out);
  const fps = /([\d.]+)\s*fps/.exec(out);
  return { duration: dur ? tsec(dur[1]) : 0, width: v ? +v[1] : 1920, height: v ? +v[2] : 1080, fps: fps ? +fps[1] : 30, hasAudio: /Audio:/.test(out) };
}

// Progression d'un rendu ffmpeg ("time=00:01:02.33")
const progressOf = (total, cb) => (l) => { const m = /time=\s*(\d+:\d+:[\d.]+)/.exec(l); if (m && total) cb(Math.min(1, tsec(m[1]) / total)); };

// ---------------------------------------------------------------- Groq
async function groqFetch(url, key, opts, signal) {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (signal?.aborted) throw new Error('ANNULÉ');
    const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + key }, signal });
    if (r.status === 429 || r.status >= 500) {             // trop de demandes : on attend et on réessaie
      const wait = Math.min(65, Number(r.headers.get('retry-after')) || 10 * (attempt + 1));
      await sleep(wait * 1000); continue;
    }
    const body = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error('Clé Groq refusée : vérifie-la dans les réglages du montage auto.');
    if (!r.ok) throw Object.assign(new Error('Groq : ' + (body?.error?.message || r.status)), { status: r.status, body });
    return body;
  }
  throw new Error('Groq ne répond pas (trop de demandes). Réessaie dans quelques minutes.');
}

async function transcribeChunk(file, key, offset, signal) {
  const fd = new FormData();
  fd.append('file', new Blob([await fsp.readFile(file)], { type: 'audio/mpeg' }), path.basename(file));
  fd.append('model', STT_MODEL);
  fd.append('language', 'fr');
  fd.append('response_format', 'verbose_json');
  fd.append('temperature', '0');
  const b = await groqFetch(GROQ + '/audio/transcriptions', key, { method: 'POST', body: fd }, signal);
  return (b.segments || []).map((s) => ({ start: +(s.start + offset).toFixed(2), end: +(s.end + offset).toFixed(2), text: String(s.text || '').trim() })).filter((s) => s.text);
}

let workingModel = null;
async function chat(key, messages, signal) {
  const models = workingModel ? [workingModel] : LLM_MODELS;
  let lastErr;
  for (const model of models) {
    try {
      const b = await groqFetch(GROQ + '/chat/completions', key, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, temperature: 0.3, response_format: { type: 'json_object' }, max_tokens: 4000 }) }, signal);
      workingModel = model;
      return JSON.parse(b.choices?.[0]?.message?.content || '{}');
    } catch (e) {
      lastErr = e;
      if (e.message === 'ANNULÉ' || /Clé Groq/.test(e.message)) throw e;
      if (![400, 404].includes(e.status)) throw e;      // modèle retiré / inconnu : on essaie le suivant
    }
  }
  throw lastErr || new Error('Aucun modèle IA disponible chez Groq.');
}

// ---------------------------------------------------------------- énergie du son (1 valeur par seconde)
async function loudness(bin, audioFile, signal) {
  const vals = [];
  await run(bin, ['-hide_banner', '-nostats', '-i', audioFile, '-af', 'asetnsamples=n=16000:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level', '-f', 'null', '-'], {
    signal, onLine: (l) => { const m = /RMS_level=(-?[\d.]+|-inf)/.exec(l); if (m) vals.push(m[1] === '-inf' ? -90 : +m[1]); },
  });
  return vals;
}

// ---------------------------------------------------------------- analyse complète
/**
 * analyze({ file, key, ffmpeg, title, context, bestOfMinutes, shorts }, onStep) -> { duration, segments, moments, bestOf[], shorts[] }
 */
async function analyze(o, onStep = () => {}, signal) {
  const bin = o.ffmpeg;
  const info = await probe(bin, o.file);
  if (!info.duration) throw new Error('Impossible de lire cette vidéo.');
  if (!info.hasAudio) throw new Error('Cette vidéo n’a pas de son : impossible de repérer les moments.');
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'hc-montage-'));
  try {
    // 1. son compressé, mono 16 kHz, morceaux de 10 min (~2,5 Mo chacun : sous la limite de 25 Mo de Groq)
    onStep({ step: 'audio', label: 'Extraction du son…', p: 0 });
    const full = path.join(tmp, 'son.wav');
    await run(bin, ['-hide_banner', '-y', '-i', o.file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', full], { signal, onLine: progressOf(info.duration, (p) => onStep({ step: 'audio', label: 'Extraction du son…', p })) });
    await run(bin, ['-hide_banner', '-y', '-i', full, '-c:a', 'libmp3lame', '-b:a', '32k', '-f', 'segment', '-segment_time', '600', '-reset_timestamps', '1', path.join(tmp, 'part%03d.mp3')], { signal });
    const parts = (await fsp.readdir(tmp)).filter((f) => /^part\d+\.mp3$/.test(f)).sort();

    // 2. transcription
    const segments = [];
    for (let i = 0; i < parts.length; i++) {
      onStep({ step: 'stt', label: `Transcription de tout ce qui est dit… (${i + 1}/${parts.length})`, p: i / parts.length });
      segments.push(...await transcribeChunk(path.join(tmp, parts[i]), o.key, i * 600, signal));
      if (i < parts.length - 1) await sleep(3500);           // 20 demandes / minute max en gratuit
    }
    onStep({ step: 'stt', label: 'Transcription terminée', p: 1 });

    // 3. énergie du son
    onStep({ step: 'energy', label: 'Repérage des rires et des moments forts…', p: 0 });
    const rms = await loudness(bin, full, signal);
    const finite = rms.filter((v) => v > -80);
    const mean = finite.reduce((a, b) => a + b, 0) / Math.max(1, finite.length);
    const sd = Math.sqrt(finite.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, finite.length)) || 1;
    const energyAt = (a, b) => { const sl = rms.slice(Math.floor(a), Math.ceil(b) + 1); return sl.length ? Math.max(...sl) : mean; };
    const tag = (s) => {
      const z = (energyAt(s.start, s.end) - mean) / sd;
      const laugh = /\b(rires?|ha ?ha|hahaha|mdr|ptdr|\(rire|applaudissements?)\b/i.test(s.text);
      return z > 1.6 || laugh ? (laugh ? ' [RIRES]' : ' [SON FORT]') : '';
    };

    // 4. l'IA choisit les moments, par fenêtres de ~12 minutes (limites du gratuit)
    const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const lines = segments.map((s) => `[${fmt(s.start)}-${fmt(s.end)}]${tag(s)} ${s.text}`);
    const windows = [];
    let cur = [], size = 0;
    for (const l of lines) { cur.push(l); size += l.length; if (size > 14000) { windows.push(cur); cur = []; size = 0; } }
    if (cur.length) windows.push(cur);
    const SYS = `Tu es monteur vidéo pour la chaîne YouTube de Hors-Champ Studio, une association de jeunes qui fait du cinéma et des lives.
On te donne la transcription horodatée d'une rediffusion de live (${o.title || 'sans titre'}${o.context ? ' — ' + o.context : ''}).
[RIRES] et [SON FORT] signalent des réactions dans le son.
Repère les meilleurs moments : drôles, émouvants, réactions fortes, anecdotes, infos intéressantes, phrases qui donnent envie de regarder.
Chaque moment doit être compréhensible seul (commence au début d'une phrase, finit à la fin d'une idée), entre 15 et 90 secondes.
Réponds UNIQUEMENT en JSON : {"moments":[{"start":"m:ss","end":"m:ss","titre":"titre court accrocheur","type":"drole|fort|info|emotion","score":1-10,"short":true|false}]}
"short": true si le moment marche en format vertical de 20 à 60 s sans contexte.`;
    const parseT = (v) => { if (typeof v === 'number') return v; const p = String(v).split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : +v || 0; };
    let moments = [];
    for (let i = 0; i < windows.length; i++) {
      onStep({ step: 'ai', label: `L’IA choisit les meilleurs moments… (${i + 1}/${windows.length})`, p: i / windows.length });
      const r = await chat(o.key, [{ role: 'system', content: SYS }, { role: 'user', content: windows[i].join('\n') }], signal);
      for (const m of r.moments || []) {
        const start = parseT(m.start), end = parseT(m.end);
        if (end - start >= 5 && end <= info.duration + 1) moments.push({ start, end: Math.min(end, info.duration), titre: String(m.titre || 'Moment').slice(0, 90), type: m.type || 'fort', score: Math.max(1, Math.min(10, +m.score || 5)), short: !!m.short });
      }
      if (i < windows.length - 1) await sleep(20000);          // tokens / minute limités en gratuit
    }
    onStep({ step: 'ai', label: 'Moments trouvés', p: 1 });
    // dédoublonne (moments qui se chevauchent : on garde le meilleur)
    moments.sort((a, b) => b.score - a.score);
    const kept = [];
    for (const m of moments) if (!kept.some((k) => m.start < k.end && m.end > k.start)) kept.push(m);
    moments = kept.sort((a, b) => a.start - b.start).map((m, i) => ({ id: i + 1, ...m }));

    const picks = selectDefaults(moments, o.bestOfMinutes || 5, o.shorts ?? 3);
    return { duration: info.duration, width: info.width, height: info.height, fps: info.fps, segments, moments, ...picks, model: workingModel };
  } finally {
    fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

// Choix par défaut : les meilleurs moments jusqu'à la durée voulue, et les meilleurs « shorts »
function selectDefaults(moments, minutes, nShorts) {
  const byScore = [...moments].sort((a, b) => b.score - a.score);
  const best = []; let total = 0;
  for (const m of byScore) { const d = m.end - m.start; if (total + d > minutes * 60 + 20) continue; best.push(m.id); total += d; }
  const shorts = byScore.filter((m) => m.short && m.end - m.start <= 75).slice(0, nShorts).map((m) => m.id);
  return { bestOf: best, shorts };
}

// ---------------------------------------------------------------- sous-titres
const srtTime = (t) => { const ms = Math.round(t * 1000); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
function toSrt(segments, from = 0, to = Infinity) {
  return segments.filter((s) => s.end > from && s.start < to).map((s, i) => `${i + 1}\n${srtTime(Math.max(0, s.start - from))} --> ${srtTime(Math.min(to, s.end) - from)}\n${s.text}\n`).join('\n');
}
// Sous-titres façon Shorts : 3-4 mots à la fois, gros, centrés
function toAss(segments, from, to) {
  const t = (x) => { x = Math.max(0, x); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, s = (x % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(m).padStart(2, '0')}:${s}`; };
  const ev = [];
  for (const s of segments.filter((x) => x.end > from && x.start < to)) {
    const words = s.text.replace(/[(\[][^)\]]*[)\]]/g, ' ').split(/\s+/).filter(Boolean); if (!words.length) continue;   // sans « (rires) »
    const per = (s.end - s.start) / words.length;
    for (let i = 0; i < words.length; i += 3) {
      const a = s.start + i * per - from, b = s.start + Math.min(words.length, i + 3) * per - from;
      if (b <= 0 || a >= to - from) continue;
      ev.push(`Dialogue: 0,${t(a)},${t(Math.min(b, to - from))},Main,,0,0,0,,${words.slice(i, i + 3).join(' ').toUpperCase().replace(/[{}]/g, '')}`);
    }
  }
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Main,Montserrat,86,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,6,2,2,80,80,520,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${ev.join('\n')}\n`;
}

// ---------------------------------------------------------------- rendus
/**
 * render({ file, ffmpeg, outDir, analysis, bestOf:[ids], shorts:[ids], master:'prores'|'mp4', compress:true, subtitles:true, fontsDir }, onStep)
 */
async function render(o, onStep = () => {}, signal) {
  const bin = o.ffmpeg, A = o.analysis;
  const base = path.basename(o.file).replace(/\.[^.]+$/, '');
  await fsp.mkdir(o.outDir, { recursive: true });
  const out = { files: [] };
  const byId = Object.fromEntries(A.moments.map((m) => [m.id, m]));
  const PAD = 0.4;

  // sous-titres de toute la rediff (pour YouTube)
  const srt = path.join(o.outDir, `${base}_sous-titres.srt`);
  await fsp.writeFile(srt, toSrt(A.segments), 'utf8'); out.files.push(srt);
  await fsp.writeFile(path.join(o.outDir, `${base}_moments.json`), JSON.stringify({ moments: A.moments, bestOf: o.bestOf, shorts: o.shorts }, null, 2), 'utf8');

  // 1. best-of 16:9 haute qualité (pour DaVinci ou publication)
  const picks = o.bestOf.map((id) => byId[id]).filter(Boolean).sort((a, b) => a.start - b.start);
  if (picks.length) {
    const parts = [];
    for (const m of picks) {
      const last = parts.at(-1), s = Math.max(0, m.start - PAD), e = Math.min(A.duration, m.end + PAD);
      if (last && s <= last.e + 1) last.e = Math.max(last.e, e); else parts.push({ s, e });
    }
    const total = parts.reduce((t, p) => t + (p.e - p.s), 0);
    // une entrée par morceau (-ss/-t) : ffmpeg ne décode que ce qu'il faut, sans saturer la mémoire
    const inputs = parts.flatMap((p) => ['-ss', p.s.toFixed(3), '-t', (p.e - p.s).toFixed(3), '-i', o.file]);
    const fc = parts.map((p, i) => `[${i}:v]setpts=PTS-STARTPTS,fps=${Math.round(A.fps) || 30},format=yuv420p[v${i}];[${i}:a]asetpts=PTS-STARTPTS,aresample=48000,afade=t=in:d=0.08,afade=t=out:st=${Math.max(0, p.e - p.s - 0.12).toFixed(3)}:d=0.12[a${i}]`).join(';')
      + ';' + parts.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${parts.length}:v=1:a=1[v][a]`;
    const prores = o.master !== 'mp4';
    const file = path.join(o.outDir, `${base}_BEST-OF_16x9${prores ? '_ProRes.mov' : '_HQ.mp4'}`);
    const vcodec = prores ? ['-c:v', 'prores_ks', '-profile:v', '2', '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le', '-c:a', 'pcm_s16le'] : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart'];
    const fcFile = path.join(o.outDir, '.filtre-bestof.txt');
    await fsp.writeFile(fcFile, fc);
    await run(bin, ['-hide_banner', '-y', ...inputs, '-filter_complex_script', fcFile, '-map', '[v]', '-map', '[a]', ...vcodec, file], { signal, onLine: progressOf(total, (p) => onStep({ step: 'bestof', label: `Best-of 16:9 (${prores ? 'ProRes, pour DaVinci' : 'MP4 haute qualité'})…`, p })) });
    fsp.rm(fcFile, { force: true }).catch(() => {});
    out.files.push(file); out.bestOf = file;
    await fsp.writeFile(path.join(o.outDir, `${base}_BEST-OF_sous-titres.srt`), (() => { let off = 0; const all = []; for (const p of parts) { for (const s of A.segments.filter((x) => x.end > p.s && x.start < p.e)) all.push({ start: Math.max(p.s, s.start) - p.s + off, end: Math.min(p.e, s.end) - p.s + off, text: s.text }); off += p.e - p.s; } return toSrt(all); })(), 'utf8');
  }

  // 2. Shorts 9:16 (recadrage au centre + sous-titres incrustés)
  const sh = o.shorts.map((id) => byId[id]).filter(Boolean);
  for (let i = 0; i < sh.length; i++) {
    const m = sh[i];
    const s = Math.max(0, m.start - 0.2), e = Math.min(A.duration, m.end + 0.3, s + 60);
    const name = `${base}_SHORT-${i + 1}_${m.titre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').slice(0, 40)}.mp4`;
    const file = path.join(o.outDir, name);
    const crop = `crop=w='min(iw,ih*9/16)':h=ih:x='(iw-min(iw,ih*9/16))/2+${(o.offsetX || 0)}*iw':y=0,scale=1080:1920:flags=lanczos,setsar=1`;
    let vf = crop;
    let assFile = null;
    if (o.subtitles !== false) {
      assFile = path.join(o.outDir, `.short${i + 1}.ass`);
      await fsp.writeFile(assFile, toAss(A.segments, s, e), 'utf8');
      const esc = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
      vf += `,subtitles='${esc(assFile)}'${o.fontsDir ? `:fontsdir='${esc(o.fontsDir)}'` : ''}`;
    }
    const args = (filter) => ['-hide_banner', '-y', '-ss', s.toFixed(3), '-to', e.toFixed(3), '-i', o.file, '-vf', filter, '-af', 'afade=t=in:d=0.1,loudnorm=I=-14:TP=-1.5:LRA=11', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', file];
    const label = `Short ${i + 1}/${sh.length} : « ${m.titre} »…`;
    try { await run(bin, args(vf), { signal, onLine: progressOf(e - s, (p) => onStep({ step: 'short', label, p })) }); }
    catch (err) {
      if (err.message === 'ANNULÉ' || !assFile) throw err;
      await run(bin, args(crop), { signal, onLine: progressOf(e - s, (p) => onStep({ step: 'short', label: label + ' (sans sous-titres)', p })) });
    }
    if (assFile) fsp.rm(assFile, { force: true }).catch(() => {});
    out.files.push(file); (out.shorts ||= []).push(file);
  }

  // 3. la rediff complète, compressée (à publier telle quelle ou à archiver)
  if (o.compress !== false) {
    const file = path.join(o.outDir, `${base}_REDIFF_compressee.mp4`);
    await run(bin, ['-hide_banner', '-y', '-i', o.file, '-c:v', 'libx264', '-preset', 'medium', '-crf', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', file], { signal, onLine: progressOf(A.duration, (p) => onStep({ step: 'compress', label: 'Rediff complète compressée…', p })) });
    out.files.push(file); out.compressed = file;
  }
  return out;
}

module.exports = { analyze, render, probe, selectDefaults, toSrt, toAss };
