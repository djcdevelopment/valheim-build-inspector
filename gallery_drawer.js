window.GalleryDrawer = (() => {
  let builds = [], onSelect = null, activeId = null, filter = 'all', query = '', docBound = false;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = v => Number(v || 0).toFixed(1).replace(/\.0$/, '');
  const isStone = b => /stone|concrete|marble|masonry|cantilever|fallingwater|parametric|mixed/i.test([b.id, b.title, b.subtitle, b.provenance?.compilation_method, b.provenance?.method_note].join(' '));
  const hasPitch = (b, d) => new RegExp(d + '\\s*(?:°|deg)', 'i').test([b.subtitle, b.provenance?.method_note].join(' '));
  const methodLabel = m => ({ 'measured-fit': 'Measured fit', 'parametric-habs': 'Parametric', 'in-game-capture': 'In-game' }[m] || m || '');
  const matches = (b, f) => f === 'all' ? true : f === 'stone' ? isStone(b) : f === 'wood' ? !isStone(b) : f === '26' ? hasPitch(b, 26) : f === '45' ? hasPitch(b, 45) : true;
  const cardHTML = b => {
    const fp = (b.metrics?.footprint_m || [0, 0, 0]).map(fmt).join('×');
    const pc = Number(b.metrics?.piece_count || 0).toLocaleString();
    const m = b.provenance?.compilation_method;
    const p26 = hasPitch(b, 26), p45 = hasPitch(b, 45);
    const feat = b.curation_tier === 'featured';
    const tags = `<span class="gallery-tag">${esc(methodLabel(m))}</span><span class="gallery-tag ver">1.0.32</span>${p26 ? '<span class="gallery-tag pitch">26°</span>' : ''}${p45 ? '<span class="gallery-tag pitch">45°</span>' : ''}${feat ? '<span class="gallery-tag feat">Featured</span>' : ''}<span class="gallery-tag loaded" hidden>Loaded</span>`;
    const foot = feat ? 'Featured' : 'Click to inspect';
    const dl = b.artifacts?.rewind_url ? `<a class="gallery-dl" href="${esc(b.artifacts.rewind_url)}" download="${esc(b.id)}.rewind">.rewind</a>` : '';
    return `<div class="gallery-card" role="button" tabindex="0" data-build-id="${esc(b.id)}"><div class="gallery-card-head"><h3 class="gallery-title">${esc(b.title || b.id)}</h3><span class="gallery-id">${esc(b.provenance?.archive_id || b.id)}</span></div><div class="gallery-meta">${fp}m · ${pc} pcs</div><div class="gallery-tags">${tags}</div><div class="gallery-foot"><span class="gallery-foot-l">${foot}</span><div class="gallery-actions"><button type="button" class="gallery-copy" data-copy-id="${esc(b.id)}">Link</button>${dl}</div></div></div>`;
  };
  function render() {
    const drawer = document.getElementById('gallery-drawer');
    if (!drawer) return;
    const cards = builds.map(cardHTML).join('');
    drawer.innerHTML = `<div class="gallery-bar"><div class="gallery-filters"><button class="gallery-filter on" data-filter="all" type="button">All</button><button class="gallery-filter" data-filter="wood" type="button">Wood</button><button class="gallery-filter" data-filter="stone" type="button">Stone / Mixed</button><button class="gallery-filter" data-filter="26" type="button">26°</button><button class="gallery-filter" data-filter="45" type="button">45°</button></div><div class="gallery-search-wrap"><input class="mini-q" id="gallery-search" type="search" placeholder="Search title, HABS ID…" aria-label="Search historic builds"><span class="gallery-count" id="gallery-count">${builds.length} / ${builds.length}</span></div></div><div class="gallery-grid">${cards}<div class="gallery-empty" id="gallery-empty" hidden>No matching builds.</div></div>`;
    drawer.querySelectorAll('.gallery-filter').forEach(btn => btn.addEventListener('click', () => { filter = btn.dataset.filter; drawer.querySelectorAll('.gallery-filter').forEach(x => x.classList.toggle('on', x === btn)); applyFilters(); }));
    const search = drawer.querySelector('#gallery-search');
    search?.addEventListener('input', () => { query = search.value; applyFilters(); });
    drawer.querySelectorAll('.gallery-card').forEach(card => {
      card.addEventListener('click', e => { if (e.target.closest('.gallery-copy') || e.target.closest('.gallery-dl')) return; select(card); });
      card.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('.gallery-copy') && !e.target.closest('.gallery-dl')) { e.preventDefault(); select(card); } });
    });
    drawer.querySelectorAll('.gallery-copy').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.copyId;
      const url = new URL('?build=' + encodeURIComponent(id), location.href).href;
      navigator.clipboard?.writeText(url).catch(() => {});
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = 'Link'; }, 1300);
    }));
    drawer.querySelectorAll('.gallery-dl').forEach(a => a.addEventListener('click', e => e.stopPropagation()));
    if (!docBound) { docBound = true; document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) close(); }); }
    applyFilters();
    syncActive();
  }
  function select(card) {
    const id = card.dataset.buildId;
    const entry = builds.find(b => b.id === id);
    if (!entry) return;
    setActive(id);
    close();
    onSelect ? onSelect(entry) : window.ValheimBuildApp?.loadCatalogBuild?.(entry);
  }
  function applyFilters() {
    const drawer = document.getElementById('gallery-drawer');
    if (!drawer) return;
    const q = query.trim().toLowerCase();
    const qs = q.replace(/[-_\s]+/g, '');
    let shown = 0;
    drawer.querySelectorAll('.gallery-card').forEach(card => {
      const b = builds.find(x => x.id === card.dataset.buildId);
      if (!b) { card.hidden = true; return; }
      let ok = matches(b, filter);
      if (ok && q) {
        const hay = [b.id, b.title, b.subtitle, b.provenance?.archive_id, b.provenance?.method_note, b.provenance?.compilation_method, b.curation_tier].join(' ').toLowerCase();
        ok = hay.includes(q) || hay.replace(/[-_\s]+/g, '').includes(qs);
      }
      card.hidden = !ok;
      if (ok) shown++;
    });
    const count = drawer.querySelector('#gallery-count');
    if (count) count.textContent = `${shown} / ${builds.length}`;
    const empty = drawer.querySelector('#gallery-empty');
    if (empty) empty.hidden = shown > 0;
  }
  function syncActive() {
    const drawer = document.getElementById('gallery-drawer');
    if (!drawer) return;
    drawer.querySelectorAll('.gallery-card').forEach(card => {
      const on = card.dataset.buildId === activeId;
      card.classList.toggle('active', on);
      card.setAttribute('aria-current', on ? 'true' : 'false');
      const tag = card.querySelector('.gallery-tag.loaded');
      if (tag) tag.hidden = !on;
    });
  }
  function setActive(id) { activeId = id || null; syncActive(); }
  function open() {
    const drawer = document.getElementById('gallery-drawer');
    const btn = document.getElementById('gallery-toggle');
    if (!drawer) return;
    drawer.hidden = false;
    if (btn) { btn.setAttribute('aria-expanded', 'true'); btn.classList.add('open'); btn.textContent = `All ${builds.length} Builds ▴`; }
  }
  function close() {
    const drawer = document.getElementById('gallery-drawer');
    const btn = document.getElementById('gallery-toggle');
    if (!drawer) return;
    drawer.hidden = true;
    if (btn) { btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('open'); btn.textContent = `All ${builds.length} Builds ▾`; }
  }
  function toggle() { const d = document.getElementById('gallery-drawer'); if (!d) return; d.hidden ? open() : close(); }
  function init(opts) {
    builds = Array.isArray(opts?.builds) ? opts.builds : [];
    onSelect = opts?.onSelect || null;
    const slot = document.getElementById('gallery-toggle-slot');
    const drawer = document.getElementById('gallery-drawer');
    if (!builds.length) {
      if (slot) slot.innerHTML = '';
      if (drawer) { drawer.innerHTML = ''; drawer.hidden = true; }
      return;
    }
    if (slot) {
      slot.innerHTML = `<button id="gallery-toggle" class="btn gallery-toggle" type="button" aria-expanded="false" aria-controls="gallery-drawer">All ${builds.length} Builds ▾</button>`;
      slot.querySelector('#gallery-toggle')?.addEventListener('click', toggle);
    }
    render();
    close();
  }
  return { init, setActive, open, close, toggle };
})();
