// =====================================================================
//  Déchargement de cartes mémoire : copie vers 1 à 3 destinations,
//  empreinte SHA-1 calculée pendant la lecture, puis relecture de chaque
//  copie pour vérifier qu'elle est identique au bit près.
// =====================================================================
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const SKIP = /^(System Volume Information|\$RECYCLE\.BIN|\.Spotlight-V100|\.Trashes|\.fseventsd|\.TemporaryItems|\.DS_Store|Thumbs\.db|desktop\.ini)$/i;
const MEDIA = /\.(mp4|mov|mxf|mts|m2ts|avi|mkv|braw|r3d|crm|insv|lrv|thm|wav|mp3|bwf|aac|jpg|jpeg|heic|arw|cr2|cr3|nef|raf|dng|rw2|orf|xml|xmp|cpi|mpl|bdm|bin|smi|ppn|ini)$/i;

async function walk(dir, base = dir, out = []) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (SKIP.test(e.name) || e.name.startsWith('._')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, base, out);
    else if (e.isFile()) {
      const st = await fsp.stat(full);
      out.push({ abs: full, rel: path.relative(base, full), size: st.size, mtime: st.mtime });
    }
  }
  return out;
}

// Résumé d'une carte (nombre de fichiers, vidéos, taille, dates)
async function scan(source) {
  const files = await walk(source);
  const videos = files.filter((f) => /\.(mp4|mov|mxf|mts|m2ts|avi|mkv|braw|r3d|crm|insv)$/i.test(f.rel));
  const dates = videos.map((f) => f.mtime.getTime()).sort();
  return {
    files: files.length,
    videos: videos.length,
    bytes: files.reduce((s, f) => s + f.size, 0),
    first: dates.length ? new Date(dates[0]).toISOString() : null,
    last: dates.length ? new Date(dates.at(-1)).toISOString() : null,
    media: files.filter((f) => MEDIA.test(f.rel)).length,
  };
}

const safe = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Sans-nom';

// Dossier final : <destination>/<Projet>/<AAAA-MM-JJ>/<CAM-A_Carte-1>/
function targetFolder(dest, { project, date, camera, card }) {
  return path.join(dest, safe(project), safe(date), safe([camera, card].filter(Boolean).join('_') || 'Carte'));
}

async function freeSpace(dir) {
  try {
    const s = await fsp.statfs(dir);
    return s.bavail * s.bsize;
  } catch { return null; }
}

function hashFile(file, onBytes, signal) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    const rs = fs.createReadStream(file, { highWaterMark: 4 * 1024 * 1024 });
    signal?.addEventListener('abort', () => rs.destroy(new Error('ANNULÉ')));
    rs.on('data', (b) => { h.update(b); onBytes?.(b.length); });
    rs.on('error', reject);
    rs.on('end', () => resolve(h.digest('hex')));
  });
}

// Copie un fichier vers plusieurs destinations en le lisant une seule fois
function copyMulti(src, dsts, onBytes, signal) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    const rs = fs.createReadStream(src, { highWaterMark: 4 * 1024 * 1024 });
    const ws = dsts.map((d) => fs.createWriteStream(d));
    let done = false;
    const fail = (err) => { if (done) return; done = true; rs.destroy(); ws.forEach((w) => w.destroy()); reject(err); };
    signal?.addEventListener('abort', () => fail(new Error('ANNULÉ')));
    ws.forEach((w) => w.on('error', fail));
    rs.on('error', fail);
    rs.on('data', (chunk) => {
      h.update(chunk);
      onBytes?.(chunk.length);
      let waiting = 0;
      for (const w of ws) {
        if (!w.write(chunk)) { waiting++; w.once('drain', () => { if (--waiting === 0) rs.resume(); }); }
      }
      if (waiting) rs.pause();
    });
    rs.on('end', async () => {
      try {
        await Promise.all(ws.map((w) => new Promise((ok, ko) => { w.end(); w.on('finish', ok); w.on('error', ko); })));
        done = true; resolve(h.digest('hex'));
      } catch (err) { fail(err); }
    });
  });
}

/**
 * Lance le déchargement.
 * opts = { source, destinations[], project, date, camera, card, verify=true }
 * onProgress({ phase, file, done, total, bytesDone, bytesTotal, speed })
 */
async function offload(opts, onProgress = () => {}, signal) {
  const { source, verify = true } = opts;
  const dests = [...new Set((opts.destinations || []).filter(Boolean))];
  if (!dests.length) throw new Error('Choisis au moins un disque de destination.');
  const files = await walk(source);
  if (!files.length) throw new Error('Aucun fichier trouvé sur la carte.');
  const total = files.reduce((s, f) => s + f.size, 0);

  const roots = dests.map((d) => targetFolder(d, opts));
  for (const r of roots) {
    if (path.resolve(r).startsWith(path.resolve(source) + path.sep)) throw new Error('La destination ne peut pas être sur la carte elle-même.');
    await fsp.mkdir(r, { recursive: true });
    const free = await freeSpace(r);
    if (free != null && free < total * 1.02) throw new Error(`Pas assez de place sur ${r} (il faut ${(total / 1e9).toFixed(1)} Go).`);
  }

  const t0 = Date.now();
  let bytesDone = 0;
  const tick = (phase, file, i) => onProgress({
    phase, file, done: i, total: phase === 'verify' ? files.length * dests.length : files.length, bytesDone, bytesTotal: phase === 'verify' ? total * dests.length : total,
    speed: bytesDone / Math.max(0.5, (Date.now() - t0) / 1000),
  });

  // 1. Copie
  const sums = [];
  const skipped = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const outs = roots.map((r) => path.join(r, f.rel));
    // déjà copié à l'identique (reprise après coupure) ? on vérifie la taille, le hash viendra après
    const already = await Promise.all(outs.map((o) => fsp.stat(o).then((s) => s.size === f.size).catch(() => false)));
    for (const o of outs) await fsp.mkdir(path.dirname(o), { recursive: true });
    let sum;
    if (already.every(Boolean)) {
      sum = await hashFile(f.abs, (n) => { bytesDone += n; }, signal);
      skipped.push(f.rel);
    } else {
      let last = 0;
      sum = await copyMulti(f.abs, outs, (n) => { bytesDone += n; if (Date.now() - last > 150) { last = Date.now(); tick('copy', f.rel, i); } }, signal);
    }
    for (const o of outs) await fsp.utimes(o, new Date(), f.mtime).catch(() => {});
    sums.push({ rel: f.rel, size: f.size, sha1: sum });
    tick('copy', f.rel, i + 1);
  }

  // 2. Vérification : on relit chaque copie
  const errors = [];
  if (verify) {
    bytesDone = 0;
    let n = 0;
    for (const r of roots) {
      for (const s of sums) {
        let last = 0;
        const got = await hashFile(path.join(r, s.rel), (b) => { bytesDone += b; if (Date.now() - last > 150) { last = Date.now(); tick('verify', s.rel, n); } }, signal)
          .catch((err) => 'ERREUR ' + err.message);
        if (got !== s.sha1) errors.push({ dest: r, file: s.rel, expected: s.sha1, got });
        tick('verify', s.rel, ++n);
      }
    }
  }

  // 2 bis. Réparation automatique : on recopie une fois les fichiers en erreur puis on revérifie
  let repaired = 0;
  for (const err of [...errors]) {
    const src = files.find((f) => f.rel === err.file);
    const out = path.join(err.dest, err.file);
    try {
      onProgress({ phase: 'repair', file: err.file, done: repaired, total: errors.length, bytesDone: 0, bytesTotal: src.size, speed: 0 });
      await copyMulti(src.abs, [out], null, signal);
      await fsp.utimes(out, new Date(), src.mtime).catch(() => {});
      if ((await hashFile(out, null, signal)) === err.expected) { errors.splice(errors.indexOf(err), 1); repaired++; }
    } catch (e) { if (e.message === 'ANNULÉ') throw e; }
  }

  // 3. Rapport + empreintes dans chaque destination
  const when = new Date();
  const report = [
    'HORS-CHAMP STUDIO — RAPPORT DE DÉCHARGEMENT',
    `Date            : ${when.toLocaleString('fr-FR')}`,
    `Projet          : ${opts.project || '—'}`,
    `Jour de tournage: ${opts.date || '—'}`,
    `Caméra / carte  : ${[opts.camera, opts.card].filter(Boolean).join(' · ') || '—'}`,
    `Source          : ${source}`,
    `Fichiers        : ${files.length}  (${(total / 1e9).toFixed(2)} Go)`,
    `Copies          : ${roots.join('  |  ')}`,
    `Vérification    : ${verify ? (errors.length ? `ÉCHEC sur ${errors.length} fichier(s)` : 'OK — toutes les copies sont identiques (SHA-1)') : 'non faite'}${repaired ? ` · ${repaired} fichier(s) recopié(s) automatiquement` : ''}`,
    `Opérateur       : ${opts.operator || '—'}`,
    '',
    ...errors.map((e) => `!! ${e.dest} :: ${e.file} attendu ${e.expected} obtenu ${e.got}`),
  ].join('\r\n');
  const sha = sums.map((s) => `${s.sha1}  ${s.rel.replace(/\\/g, '/')}`).join('\n') + '\n';
  const stamp = when.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  for (const r of roots) {
    await fsp.writeFile(path.join(r, `_HC_rapport_${stamp}.txt`), report, 'utf8');
    await fsp.writeFile(path.join(r, `_HC_empreintes_${stamp}.sha1`), sha, 'utf8');
  }

  return {
    ok: !errors.length, files: files.length, bytes: total, roots, errors, skipped: skipped.length, repaired,
    seconds: Math.round((Date.now() - t0) / 1000), verified: verify && !errors.length,
  };
}

module.exports = { scan, offload, targetFolder, safe, walk };
