import { e, icon, gb, frDate } from '../lib/ui.js';

export async function mount(el, ctx) {
  const first = (ctx.me.name || '').split(' ')[0];
  el.innerHTML = `<div class="page">
    <div class="page-head"><h1>Salut ${e(first)} 👋</h1></div>
    <div class="tiles">
      <button class="tile" data-go="rushs">${icon('card')}<h3>Rushs</h3><span class="muted">Vider une carte mémoire sur 2 disques, avec vérification de chaque fichier et rangement par projet.</span></button>
      <button class="tile" data-go="live">${icon('live')}<h3>Live YouTube</h3><span class="muted">Studio de diffusion : caméras, écran, bandeaux de noms, logo, son, enregistrement.</span></button>
      <button class="tile" data-go="montage">${icon('play')}<h3>Montage auto</h3><span class="muted">L’IA repère les moments drôles et forts d’une rediff : best-of 16:9, Shorts sous-titrés, rediff compressée.</span></button>
      <button class="tile" data-go="prompteur">${icon('text')}<h3>Prompteur</h3><span class="muted">Texte qui défile sur un 2e écran ou une tablette, en miroir pour un prompteur sur caméra.</span></button>
    </div>
    <div class="panel" style="margin-top:20px"><h2>Derniers déchargements</h2><div id="last"><p class="muted">Chargement…</p></div></div>
    <p class="muted small" style="margin-top:18px">Raccourcis : <span class="kbd">Ctrl</span>+<span class="kbd">1</span> à <span class="kbd">5</span> pour changer de module.</p>
  </div>`;
  el.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => ctx.go(b.dataset.go)));
  const [projects, res] = await Promise.all([ctx.projects(), ctx.sb.from('rush_offloads').select('*').order('created_at', { ascending: false }).limit(6).then((r) => r, () => ({ data: null }))]);
  const pt = Object.fromEntries(projects.map((p) => [p.id, p.title]));
  const rows = res?.data || [];
  el.querySelector('#last').innerHTML = rows.length ? `<ul class="list">${rows.map((r) => `<li><span class="badge ${r.verified ? 'ok' : 'red'}">${r.verified ? 'Vérifié' : 'Non vérifié'}</span>
    <span class="grow"><strong>${e(pt[r.project_id] || 'Hors projet')}</strong> · ${e([r.camera, r.card_label].filter(Boolean).join(' · '))}<br><span class="muted small">${e(frDate(r.shoot_date))} · ${r.files} fichiers · ${gb(r.bytes)}</span></span></li>`).join('')}</ul>`
    : `<p class="muted">${res?.data ? 'Aucun déchargement pour l’instant.' : 'Hors ligne : l’historique s’affichera avec internet.'}</p>`;
}
