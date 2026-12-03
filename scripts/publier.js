// =====================================================================
//  Envoie le code du logiciel sur GitHub puis crée l'étiquette de version.
//  GitHub construit alors tout seul les versions Windows + Mac (voir
//  .github/workflows/construire.yml) et les publie dans « Releases ».
//  Utilisation : GH_TOKEN=... node scripts/publier.js
// =====================================================================
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const { owner, repo } = pkg.build.publish[0];
const version = pkg.version;
const token = process.env.GH_TOKEN;
const API = `https://api.github.com/repos/${owner}/${repo}`;
const SKIP = /^(node_modules|installateur|\.git|dist|out)$|(-log\.txt|\.log)$/i;

if (!token) { console.error('Pas de jeton GitHub.'); process.exit(1); }

async function gh(method, url, body) {
  const r = await fetch(url.startsWith('http') ? url : API + url, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'hors-champ-studio' },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(`${r.status} ${data.message || ''}`); e.status = r.status; throw e; }
  return data;
}

function list(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.test(e.name)) continue;
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...list(path.join(dir, e.name), r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

(async () => {
  try {
    const repoInfo = await gh('GET', '');
    const branch = repoInfo.default_branch || 'main';
    try { await gh('GET', `/git/ref/tags/v${version}`); console.error(`La version ${version} existe déjà sur GitHub.`); process.exit(3); } catch (e) { if (e.status !== 404) throw e; }

    let parent = null;
    try { parent = (await gh('GET', `/git/ref/heads/${branch}`)).object.sha; } catch (e) { if (e.status !== 404 && e.status !== 409) throw e; }

    const files = list(ROOT);
    console.log(`  Envoi de ${files.length} fichiers…`);
    const tree = [];
    for (const f of files) {
      const blob = await gh('POST', '/git/blobs', { content: fs.readFileSync(path.join(ROOT, f)).toString('base64'), encoding: 'base64' });
      tree.push({ path: f, mode: f.endsWith('.bat') || f.endsWith('.sh') ? '100755' : '100644', type: 'blob', sha: blob.sha });
    }
    const t = await gh('POST', '/git/trees', { tree });
    const commit = await gh('POST', '/git/commits', { message: `Version ${version}`, tree: t.sha, parents: parent ? [parent] : [] });
    if (parent) await gh('PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: true });
    else await gh('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });
    await gh('POST', '/git/refs', { ref: `refs/tags/v${version}`, sha: commit.sha });
    console.log(`  OK : version ${version} envoyée.`);
    console.log(`  Construction Windows + Mac en cours : https://github.com/${owner}/${repo}/actions`);
  } catch (e) {
    if (e.status === 401) console.error('  Jeton refusé (expiré ou mal collé).');
    else if (e.status === 403 || e.status === 404) console.error(`  Accès refusé (${e.message}). Vérifie que le jeton a bien les cases « repo » ET « workflow ».`);
    else console.error('  Erreur : ' + e.message);
    process.exit(2);
  }
})();
