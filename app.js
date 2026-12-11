// app.js — Standalone 100% client-side Valheim Build Inspector (zero backend, files never leave the browser)
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let cur = null, builds = [], rawSources = new WeakMap();
let activeCat = null, activePrefab = null, activeRule = null, activeBandId = null, activeTab = 'snapshot', selectedMarker = null, previewKey = 'summary_markdown';
const prefabMap = Object.create(null);
const prefabReady = fetch('./prefabs.json')
  .then(r => (r.ok ? r.json() : {}))
  .then(data => {
    if (data && typeof data === 'object') {
      for (const [k, v] of Object.entries(data)) {
        if (typeof v === 'string' && v) prefabMap[String(k)] = v;
      }
    }
    return prefabMap;
  })
  .catch(() => prefabMap);
let catalogBuilds = [], fallingwaterEntry = null;
const showToast = msg => { const t = $('#export-toast'); if (t) { t.textContent = msg; t.classList.add('show'); } };
const setBanner = (kind, msg) => {
  const b = $('#status-banner');
  if (!b) return;
  b.className = msg ? `banner ${kind} show` : 'banner';
  b.textContent = msg || '';
};
const flashCopy = (btn, txt, hint = '') => {
  if (!txt) return;
  const o = btn.textContent;
  navigator.clipboard?.writeText(txt).then(() => {
    btn.textContent = 'Copied!';
    if (hint) showToast(hint);
    setTimeout(() => { btn.textContent = o; }, 1300);
  }).catch(() => {});
};
const dlBlob = (text, name, type) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
};
function tryParsePrefabJson(bytes, filename) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let first = 0;
  for (let i = 0; i < Math.min(u8.length, 64); i++) {
    const c = u8[i];
    if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0xef && c !== 0xbb && c !== 0xbf) { first = c; break; }
  }
  const isJsonName = /\.json$/i.test(filename || '');
  if (!isJsonName && first !== 0x7b) return null;
  let parsed;
  try { parsed = JSON.parse(new TextDecoder('utf-8').decode(u8)); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const entries = [];
  if (parsed.schema === 'comfy-prefab-dump/v1' && Array.isArray(parsed.prefabs)) {
    for (const p of parsed.prefabs) {
      if (p && p.hash != null && typeof p.name === 'string' && p.name) entries.push([String(p.hash), p.name]);
    }
    return { entries, gameVersion: parsed.gameVersion || null };
  }
  const keys = Object.keys(parsed);
  if (keys.length > 0 && keys.every(k => /^-?\d+$/.test(k) && typeof parsed[k] === 'string' && parsed[k])) {
    for (const k of keys) entries.push([k, parsed[k]]);
    return { entries, gameVersion: null };
  }
  return null;
}
function buildSpatialAnchorJson(resp, marker) {
  if (typeof window.BuildEngine?.buildSpatialAnchor === 'function') {
    const out = window.BuildEngine.buildSpatialAnchor(resp, marker);
    return typeof out === 'string' ? out : JSON.stringify(out, null, 2);
  }
  const m = marker || (resp.markers || [])[0] || { id: 'center', prefab: 'center', label: resp.slice_id, lng: 0, y: 0, lat: 0, rot_y: 0 };
  return JSON.stringify({
    schema: 'comfy-quest-spatial-anchor/v1',
    slice_id: resp.slice_id,
    anchor_id: m.id,
    prefab: m.prefab,
    label: m.label || m.prefab,
    read_only_export: true,
    radius_m: 12,
    position: { x: Number(m.lng || 0), y: Number(m.y || 0), z: Number(m.lat || 0) },
    rot_y: Number(m.rot_y || 0),
  }, null, 2);
}
function buildCsvFallback(resp) {
  const rows = [['prefab', 'label', 'category', 'count']];
  for (const m of (resp.materials || [])) {
    const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    rows.push([cell(m.prefab), cell(m.label), cell(m.category), String(m.count ?? 0)]);
  }
  return rows.map(r => r.join(',')).join('\n') + '\n';
}
function getBlueprintText(resp) {
  const ex = resp?.exports || {};
  const direct = ex.blueprint || ex.blueprint_text || ex.planbuild_blueprint || resp?.blueprint_text;
  if (typeof direct === 'string' && direct.trim()) return direct;
  if (typeof window.BuildEngine?.exportBlueprint === 'function') return window.BuildEngine.exportBlueprint(resp);
  if (typeof window.BuildEngine?.toBlueprint === 'function') return window.BuildEngine.toBlueprint(resp);
  const src = rawSources.get(resp);
  if (src && /\.blueprint$/i.test(src.name || '')) {
    return new TextDecoder('utf-8').decode(src.bytes instanceof Uint8Array ? src.bytes : new Uint8Array(src.bytes));
  }
  const structs = (resp.markers || []).filter(m => m.kind === 'structure');
  const fp = resp.structure_footprint || resp.footprint || {};
  const ox = structs.length ? (structs.reduce((a, m) => a + Number(m.lng || 0), 0) / structs.length) : 0;
  const oy = Number.isFinite(Number(fp.min_y)) ? Number(fp.min_y) : (structs.length ? Math.min(...structs.map(m => Number(m.y || 0))) : 0);
  const oz = structs.length ? (structs.reduce((a, m) => a + Number(m.lat || 0), 0) / structs.length) : 0;
  const lines = [
    `#Name:${resp.slice_id || 'build'}`,
    '#Creator:Valheim Build Inspector',
    `#Description:Exported locally (${structs.length} structure pieces)`,
    '#Category:Building',
    '#SnapPoints',
    '#Pieces',
  ];
  for (const m of structs) {
    const rad = ((Number(m.rot_y || 0) * Math.PI) / 180) * 0.5;
    const qx = Number.isFinite(m.qx) ? m.qx : 0, qy = Number.isFinite(m.qy) ? m.qy : Math.sin(rad), qz = Number.isFinite(m.qz) ? m.qz : 0, qw = Number.isFinite(m.qw) ? m.qw : Math.cos(rad);
    lines.push(`${m.prefab};${m.category || 'Building'};${(Number(m.lng || 0) - ox).toFixed(4)};${(Number(m.y || 0) - oy).toFixed(4)};${(Number(m.lat || 0) - oz).toFixed(4)};${qx.toFixed(5)};${qy.toFixed(5)};${qz.toFixed(5)};${qw.toFixed(5)};;1;1;1`);
  }
  return lines.join('\n') + '\n';
}
function clearHighlights(redraw = true) {
  activeCat = activePrefab = activeRule = null;
  if (redraw && window.Build3D) { Build3D.setHighlight(null); Build3D.setHighlightRule?.(null); }
  if ($('#clear-filter')) $('#clear-filter').hidden = true;
  if ($('#spectral-caption')) $('#spectral-caption').textContent = 'All categories';
  $$('.spec-seg').forEach(b => b.classList.remove('dim'));
  $$('.spec-chip,.bar-row,.mat-row,.flag').forEach(b => b.classList.remove('on', 'active'));
}
function selectCategory(cat) {
  const next = activeCat === cat ? null : cat; clearHighlights(false); activeCat = next;
  if (window.Build3D) Build3D.setHighlightCategory(activeCat);
  if ($('#spectral-caption')) $('#spectral-caption').textContent = activeCat ? `Highlighting: ${activeCat}` : 'All categories';
  if ($('#clear-filter')) $('#clear-filter').hidden = !activeCat;
  $$('.spec-seg').forEach(b => b.classList.toggle('dim', Boolean(activeCat) && b.dataset.category !== activeCat));
  $$('.spec-chip, .bar-row[data-category]').forEach(b => b.classList.toggle('on', b.dataset.category === activeCat));
}
function selectPrefab(prefab) {
  const next = activePrefab === prefab ? null : prefab; clearHighlights(false); activePrefab = next;
  if (window.Build3D) Build3D.setHighlight(activePrefab);
  if ($('#spectral-caption')) $('#spectral-caption').textContent = activePrefab ? `Highlighting: ${activePrefab}` : 'All categories';
  if ($('#clear-filter')) $('#clear-filter').hidden = !activePrefab;
  $$('.bar-row[data-prefab], .mat-row').forEach(b => b.classList.toggle('on', b.dataset.prefab === activePrefab));
}
function selectRule(rule, label) {
  const next = activeRule === rule ? null : rule; clearHighlights(false); activeRule = next;
  if (window.Build3D?.setHighlightRule) {
    if (activeRule && (activeRule === 'no_pickables' || activeRule === 'gold_dropping_mobs')) { if ($('#toggle-world')) $('#toggle-world').checked = true; Build3D.setShowWorld(true); }
    let n = Build3D.setHighlightRule(activeRule);
    if (activeRule && n === 0) { const ys = $('#y-slice'); if (ys && Number(ys.value) < Number(ys.max)) { setYMax(ys.max); n = Build3D.setHighlightRule(activeRule); } }
    const fl = (cur?.mob_profile?.rule_flags || []).find(f => f.rule === activeRule);
    if (activeRule && n === 0 && (cur?.elevation_bands?.length || 0) > 1) {
      const sy = fl?.samples?.[0]?.y;
      const tb = sy != null ? cur.elevation_bands.find(b => sy >= b.y_min - 50 && sy <= b.y_max + 50) : null;
      applyBand(tb ? tb.id : 'all', false); n = Build3D.setHighlightRule(activeRule);
    }
    if ($('#spectral-caption')) $('#spectral-caption').textContent = activeRule ? `Highlighting ${fl?.label || label || activeRule} (${n} in 3D)${fl?.summary ? ': ' + fl.summary : ''}` : 'All categories';
    if (activeRule) $('.viewer-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  if ($('#clear-filter')) $('#clear-filter').hidden = !activeRule;
  $$('.flag[data-rule], .bar-row[data-rule]').forEach(b => b.classList.toggle('on', b.dataset.rule === activeRule));
}
function setYMax(v) {
  const num = Number(v), ys = $('#y-slice'), yr = $('#y-readout');
  if (window.Build3D) Build3D.setYMax(num);
  if (ys) ys.value = String(num);
  if (yr) yr.textContent = (ys && num >= Number(ys.max)) ? 'All floors' : `≤ ${Math.round(num)}m`;
  $$('.elev-col').forEach(c => c.classList.toggle('on', Math.abs(Number(c.dataset.ymax) - num) < 0.6));
}
function renderTray() {
  const tr = $('#build-tray'); if (!tr) return;
  tr.hidden = builds.length <= 1; if (tr.hidden) return;
  tr.innerHTML = `<span>Loaded builds (${builds.length}):</span>` + builds.map((b, i) => `<button type="button" class="tray-btn${b === cur ? ' on' : ''}" data-bidx="${i}">${esc(b.slice_id || 'Build ' + (i + 1))} (${Number(b.piece_count || 0).toLocaleString()})</button>`).join('');
}
function renderSpectral() {
  const bar = $('#spectral-bar'), leg = $('#spectral-legend'); if (!bar || !leg) return;
  const sp = cur.spectrum || [];
  bar.innerHTML = sp.map(s => `<button type="button" class="spec-seg" data-category="${esc(s.category)}" style="width:${Math.max(1.5, s.pct)}%;background:${esc(s.color)}" title="${esc(s.category)}: ${s.count.toLocaleString()} (${s.pct}%)"></button>`).join('');
  leg.innerHTML = sp.map(s => `<button type="button" class="spec-chip" data-category="${esc(s.category)}"><span class="sw" style="background:${esc(s.color)}"></span>${esc(s.category)} <b>${s.pct}%</b></button>`).join('');
}
function getActiveBand() {
  const bands = cur?.elevation_bands || [];
  if (bands.length <= 1 || activeBandId === 'all') return null;
  return bands.find(b => b.id === activeBandId) || bands.find(b => b.is_primary) || bands[0];
}
function renderBands() {
  const seg = $('#band-seg'), bands = cur?.elevation_bands || [];
  if (!seg) return;
  seg.hidden = bands.length <= 1;
  if (seg.hidden) { seg.innerHTML = ''; return; }
  seg.innerHTML = bands.map(b => `<button type="button" class="band-btn${activeBandId === b.id ? ' on' : ''}" data-band="${esc(b.id)}">${esc(b.label)} (${Number(b.count || 0).toLocaleString()})</button>`).join('')
    + `<button type="button" class="band-btn${activeBandId === 'all' ? ' on' : ''}" data-band="all">All</button>`;
}
function applyBand(bandId, rerenderTab = true) {
  if (!cur) return;
  const bands = cur.elevation_bands || [];
  activeBandId = bands.length > 1 ? (bandId || (bands.find(b => b.is_primary)?.id || bands[0].id)) : 'all';
  const band = getActiveBand(), h = cur.health || {}, fp = cur.structure_footprint || cur.footprint || {};
  const lo = band ? band.y_min : (fp.min_y ?? 0), hi = band ? band.y_max : (fp.max_y ?? 100);
  const ys = $('#y-slice'); if (ys) { ys.min = String(Math.floor(lo)); ys.max = String(Math.ceil(hi)); ys.value = ys.max; }
  if ($('#y-readout')) $('#y-readout').textContent = 'All floors';
  $('#ws-meta').textContent = band
    ? `${Number(h.structure_count ?? cur.piece_count ?? 0).toLocaleString()} structure · ${fp.width_m ?? 0}×${fp.depth_m ?? 0}×${Math.round(band.height_m ?? 0)}m (${band.label})`
    : `${Number(h.structure_count ?? cur.piece_count ?? 0).toLocaleString()} structure · ${fp.width_m ?? 0}×${fp.depth_m ?? 0}×${fp.height_m ?? 0}m`;
  if (window.Build3D?.setYRange) {
    if (band) Build3D.setYRange(band.y_min, band.y_max); else Build3D.setYRange(null, null);
    ['view-3d', 'view-side', 'view-top'].forEach(id => $('#' + id)?.classList.toggle('on', id === 'view-3d'));
  }
  renderBands();
  if (rerenderTab && activeTab === 'snapshot') renderSnapshot();
}
function renderSnapshot() {
  const p = $('#detail-panel'); if (!p || !cur) return;
  const band = getActiveBand();
  const sp = cur.spectrum || [], maxC = Math.max(1, ...sp.map(s => s.count)), eh = (band?.elevation_histogram || cur.elevation_histogram || []), maxE = Math.max(1, ...eh.map(b => b.count));
  const mp = cur.mob_profile || {}, h = cur.health || {}, vp = cur.value_profile || {}, mobs = mp.breakdown || [], maxM = Math.max(1, ...mobs.map(m => m.count));
  const tiers = vp.tiers || [], maxV = Math.max(1, ...tiers.map(t => t.value_score || t.count)), flags = mp.rule_flags || [];
  p.innerHTML = `<div class="quad-grid">
    <div class="quad" id="q-spectrum"><div class="quad-head"><span class="quad-kicker">Q1 · Composition Spectrum</span><span class="quad-stat">${Number(cur.piece_count || 0).toLocaleString()} total</span></div>
      <div class="bar-list">${sp.map(s => `<button class="bar-row${activeCat === s.category ? ' on' : ''}" type="button" data-category="${esc(s.category)}"><span>${esc(s.category)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, Math.round(s.count / maxC * 100))}%;background:${esc(s.color)}"></span></span><span class="bar-num">${s.count.toLocaleString()}</span></button>`).join('')}</div></div>
    <div class="quad" id="q-elevation"><div class="quad-head"><span class="quad-kicker">Q2 · Elevation &amp; Floor Profile${band ? ` (${esc(band.label)})` : ''}</span><span class="quad-stat">Click bar to slice 3D</span></div>
      <div class="elev-chart">${eh.map(b => `<button class="elev-col" type="button" data-ymax="${b.y_max}" title="${esc(b.label)}: ${b.count} pieces"><span class="elev-bar" style="height:${Math.max(4, Math.round(b.count / maxE * 100))}%"></span><span class="elev-lbl">${esc(b.label)}</span></button>`).join('')}</div></div>
    <div class="quad" id="q-mobs"><div class="quad-head"><span class="quad-kicker">Q3 · Mobs, HP &amp; Event Rules</span><span class="quad-stat">${mp.total_mobs || 0} mobs · ${Number(mp.total_hp || 0).toLocaleString()} HP</span></div>
      ${mobs.length ? `<div class="bar-list">${mobs.slice(0, 6).map(m => `<button class="bar-row" type="button" data-prefab="${esc(m.prefab)}"><span>${esc(m.label)}${m.drops_gold ? ' (gold)' : ''}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(4, Math.round(m.count / maxM * 100))}%;background:${m.disposition === 'hostile' ? '#e8735b' : '#68d391'}"></span></span><span class="bar-num">×${m.count}</span></button>`).join('')}</div>` : `<p class="note" style="margin:0">No creatures or NPCs placed in this build.</p>`}
      ${flags.length ? `<div class="flag-list">${flags.map(f => `<button type="button" class="flag ${esc(f.severity || 'warn')}" data-rule="${esc(f.rule || '')}" data-label="${esc(f.rule || 'rule')}" title="Click to locate in 3D">${esc(f.message || f.title || '')}</button>`).join('')}</div>` : `<div class="flag info">No event rule warnings triggered.</div>`}</div>
    <div class="quad" id="q-value"><div class="quad-head"><span class="quad-kicker">Q4 · Material Tier Value &amp; Health</span><span class="quad-stat">FPS: ${esc(h.fps_risk || 'Low')}</span></div>
      <div class="bar-list">${tiers.map(t => `<button type="button" class="bar-row" data-rule="tier:${esc(t.tier)}" data-label="${esc(t.tier)}" title="Click to highlight ${esc(t.tier)} in 3D"><span>${esc(t.tier)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, Math.round((t.value_score || t.count) / maxV * 100))}%;background:${esc(t.color)}"></span></span><span class="bar-num">${t.pct_value ?? t.count}%</span></button>`).join('')}</div>
      <div class="kpi-strip"><span>Peak <strong>${Number(h.peak_zone_pieces || 0).toLocaleString()}</strong>/zone</span><span><strong>${h.light_emitter_count || 0}</strong> lights</span><span><strong>${cur.container_count || 0}</strong> containers</span></div>
      <p class="disc">${esc(vp.source_note || 'Vanilla Valheim material tier estimate.')}</p></div></div>`;
}
function renderPieces() {
  const p = $('#detail-panel'); if (!p || !cur) return;
  p.innerHTML = `<div class="detail-head"><h3>All Pieces (${(cur.materials || []).length} types — click to light up in 3D)</h3><div class="actions"><input class="mini-q" id="mat-q" type="search" placeholder="Filter pieces…"><button class="btn primary sm" id="copy-bom" type="button">Copy Materials List</button></div></div>
    <div class="mat-list">${(cur.materials || []).map(m => `<button class="mat-row${activePrefab === m.prefab ? ' active' : ''}" type="button" data-prefab="${esc(m.prefab)}"><span class="m-lbl">${esc(m.label)}</span><span class="mc">${esc(m.category)}</span><span class="mn">×${m.count}</span></button>`).join('')}</div>`;
}
function renderExport() {
  const p = $('#detail-panel'); if (!p || !cur) return;
  const ex = cur.exports || {}, spot = selectedMarker ? `${selectedMarker.label} (${Number(selectedMarker.lng).toFixed(1)}, ${Number(selectedMarker.lat).toFixed(1)}, Y=${Number(selectedMarker.y).toFixed(1)}m)` : 'Build center (click a piece in 3D first)';
  const multiBtn = builds.length > 1 ? `<button class="btn sm" id="copy-all-tsv" type="button">Copy All ${builds.length} Builds</button>` : '';
  const prevTxt = previewKey === 'summary_tsv' ? (ex.summary_tsv || '') : previewKey === 'pieces_tsv' ? (ex.pieces_tsv || '') : previewKey === 'bom_markdown' ? (cur.bom_markdown || '') : (previewKey === 'agent_prompt_md' && ex.agent_prompt_md) ? ex.agent_prompt_md : (cur.summary_markdown || cur.bom_markdown || '');
  p.innerHTML = `<div class="toast" id="export-toast" role="status"></div><div class="exp-grid">
      <div class="exp-card"><div><h4>Google Sheets &amp; Excel</h4><p>${esc(ex.sheets_formula_note || 'Click cell A1 in Google Sheets and paste — columns split automatically.')}</p></div><div class="actions"><button class="btn primary sm" id="copy-sheets-row" type="button">Copy Summary Row</button><button class="btn sm" id="copy-sheets-bom" type="button">Copy Piece Table</button>${multiBtn}<button class="btn sm" id="dl-csv" type="button">Download .csv</button></div></div>
      <div class="exp-card"><div><h4>Prompt for Your AI Agent</h4><p>Pre-filled with dimensions, mobs, HP, FPS density, and event rule flags for ChatGPT, Claude, or Gemini.</p></div><div class="actions"><button class="btn primary sm" id="copy-agent" type="button">Copy Agent Review Prompt</button></div></div>
      <div class="exp-card"><div><h4>Blueprint, Discord &amp; Quest Anchor</h4><p>Spot: ${esc(spot)}</p></div><div class="actions"><button class="btn sm" id="copy-summary" type="button">Copy Build Summary</button><button class="btn sm" id="copy-bom" type="button">Copy Materials</button><button class="btn sm" id="dl-blueprint" type="button">Download .blueprint</button><button class="btn sm" id="dl-rewind" type="button">Download .rewind</button><button class="btn sm" id="dl-anchor" type="button">Download Anchor JSON</button></div></div>
    </div><pre class="md-preview" id="export-preview">${esc(prevTxt)}</pre>`;
}
function renderTab() {
  $$('.tab-btn').forEach(t => { const on = t.dataset.tab === activeTab; t.classList.toggle('on', on); t.setAttribute('aria-selected', String(on)); });
  if (activeTab === 'snapshot') renderSnapshot(); else if (activeTab === 'pieces') renderPieces(); else renderExport();
  window.BuildWorkbench?.sync(cur);
}
const DEFAULT_FOOT = 'Drag to orbit · Right-drag or double-click a piece to move pivot · Scroll to zoom.';
function renderProvenance(entry) {
  const wsMeta = $('#ws-meta');
  let el = $('#ws-provenance');
  if (!el && wsMeta) {
    el = document.createElement('span');
    el.className = 'note';
    el.id = 'ws-provenance';
    el.hidden = true;
    wsMeta.insertAdjacentElement('afterend', el);
  }
  if (!el) return;
  if (!entry || !entry.provenance) { el.innerHTML = ''; el.hidden = true; return; }
  const prov = entry.provenance;
  const methodMap = { 'measured-fit': 'Measured HABS fit', 'parametric-habs': 'Parametric HABS study', 'in-game-capture': 'In-game Valheim capture' };
  const methodLabel = methodMap[prov.compilation_method] || (prov.compilation_method ? String(prov.compilation_method) : '');
  const archiveId = prov.archive_id ? String(prov.archive_id) : '';
  const methodNote = prov.method_note ? String(prov.method_note) : '';
  const srcUrl = prov.source_url || prov.url || '';
  const parts = [methodLabel, archiveId, methodNote].filter(Boolean);
  let html = parts.map(esc).join(' · ');
  if (typeof srcUrl === 'string' && /^https?:\/\//i.test(srcUrl)) {
    if (html) html += ' · ';
    html += `<a href="${esc(srcUrl)}" target="_blank" rel="noopener">Source</a>`;
  }
  el.innerHTML = html;
  el.hidden = !html;
}
function activateBuild(resp) {
  cur = resp; selectedMarker = null; clearHighlights(false);
  if ($('#selected-piece')) $('#selected-piece').textContent = DEFAULT_FOOT;
  setBanner(resp.warning ? 'warn' : '', resp.warning || '');
  $('#workspace').hidden = false; renderTray();
  const h = resp.health || {}, fp = resp.structure_footprint || resp.footprint || {};
  $('#ws-title').textContent = resp.slice_id || 'Build';
  $('#ws-badge').textContent = (resp.cache_state || 'local').toUpperCase();
  $('#ws-meta').textContent = `${Number(h.structure_count ?? resp.piece_count ?? 0).toLocaleString()} structure · ${fp.width_m ?? 0}×${fp.depth_m ?? 0}×${fp.height_m ?? 0}m`;
  renderProvenance(resp._catalogEntry || null);
  window.GalleryDrawer?.setActive(resp._catalogEntry?.id || null);
  const ys = $('#y-slice'); if (ys) { ys.min = String(Math.floor(fp.min_y ?? 0)); ys.max = String(Math.ceil(fp.max_y ?? 100)); ys.value = ys.max; }
  if ($('#y-readout')) $('#y-readout').textContent = 'All floors';
  if ($('#toggle-world')) $('#toggle-world').checked = false;
  ['view-3d', 'view-side', 'view-top'].forEach(id => $('#' + id)?.classList.toggle('on', id === 'view-3d'));
  if (window.Build3D) { Build3D.setData(resp); Build3D.setViewMode('3d'); }
  applyBand(null, false);
  renderSpectral(); activeTab = 'snapshot'; renderTab();
}
function replaceBuild(nextResp, toastMsg = '') {
  const prevTab = activeTab, ix = builds.indexOf(cur);
  if (ix >= 0) builds[ix] = nextResp; else builds = [nextResp];
  activateBuild(nextResp); activeTab = prevTab; renderTab();
  if (toastMsg) { setBanner('info', toastMsg); showToast(toastMsg); }
}
function onResp(resp, append = false, raw = null) {
  if (raw) rawSources.set(resp, raw);
  if (!append) builds = [resp];
  else {
    const ix = builds.findIndex(x => x.slice_id === resp.slice_id);
    if (ix >= 0) builds[ix] = resp; else builds.push(resp);
  }
  activateBuild(resp);
}
async function parseLocalBytes(bytes, filename) {
  await prefabReady;
  if (!window.BuildEngine || typeof window.BuildEngine.parseBuildBytes !== 'function') {
    throw new Error('BuildEngine.parseBuildBytes is not loaded.');
  }
  return await window.BuildEngine.parseBuildBytes(bytes, filename, prefabMap);
}
async function loadSample(filename = 'fallingwater.blueprint') {
  setBanner('info', `Loading ${filename}…`);
  try {
    const r = await fetch('./' + filename);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const bytes = await r.arrayBuffer();
    const resp = await parseLocalBytes(bytes, filename);
    onResp(resp, false, { bytes, name: filename });
  } catch (e) {
    setBanner('err', `Could not load ${filename}: ` + e.message);
  }
}
async function loadCatalog() {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
  try {
    const r = await fetch('./catalog.json', ctrl ? { signal: ctrl.signal } : undefined);
    if (!r.ok) return [];
    const data = await r.json();
    if (!data || data.schema !== 'valheim-arch-catalog/v1' || !Array.isArray(data.builds) || !data.builds.length) return [];
    catalogBuilds = data.builds;
    fallingwaterEntry = catalogBuilds.find(b => b && typeof b.id === 'string' && b.id.toLowerCase().includes('fallingwater')) || null;
    const feat = catalogBuilds.filter(b => b && b.curation_tier === 'featured');
    const extras = (feat.length ? feat : catalogBuilds.slice(0, 4))
      .filter(b => b && typeof b.id === 'string' && b.id.toLowerCase() !== 'fallingwater' && !b.id.toLowerCase().includes('fallingwater'))
      .slice(0, 4);
    const actions = document.querySelector('.dropbox .actions');
    if (actions) {
      $$('.catalog-pill', actions).forEach(b => b.remove());
      const fw = $('#try-fallingwater');
      for (const entry of extras) {
        const btn = document.createElement('button');
        btn.className = 'btn catalog-pill';
        btn.type = 'button';
        btn.dataset.catalogId = entry.id;
        btn.textContent = entry.title || entry.id;
        btn.addEventListener('click', () => loadCatalogBuild(entry));
        if (fw && fw.nextSibling) fw.insertAdjacentElement('afterend', btn);
        else actions.appendChild(btn);
      }
    }
    window.GalleryDrawer?.init({ builds: catalogBuilds, onSelect: loadCatalogBuild });
    return catalogBuilds;
  } catch (e) {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function loadCatalogBuild(entry) {
  if (!entry) return;
  const path = entry.files?.blueprint || entry.artifacts?.blueprint_url || entry.files?.rewind || entry.artifacts?.rewind_url;
  if (!path) return;
  const url = (/^(https?:|\.\/|\/)/.test(path)) ? path : ('./' + path);
  const fname = path.split('/').pop() || (entry.id + '.blueprint');
  setBanner('info', `Loading ${entry.title || entry.id}…`);
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const bytes = await r.arrayBuffer();
    const resp = await parseLocalBytes(bytes, fname);
    resp._catalogEntry = entry;
    onResp(resp, false, { bytes, name: fname });
    try { history.replaceState(null, '', '?build=' + encodeURIComponent(entry.id)); } catch (e) {}
  } catch (e) {
    setBanner('err', `Could not load ${entry.title || entry.id}: ` + e.message);
  }
}
async function handleFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  await prefabReady;
  const prefabPayloads = [];
  const buildPayloads = [];
  for (const f of files) {
    const bytes = await f.arrayBuffer();
    const dump = tryParsePrefabJson(bytes, f.name);
    if (dump) prefabPayloads.push({ name: f.name, dump });
    else buildPayloads.push({ name: f.name, bytes });
  }
  let mergedCount = 0;
  for (const { dump } of prefabPayloads) {
    for (const [hash, name] of dump.entries) {
      prefabMap[hash] = name;
      mergedCount++;
    }
  }
  if (buildPayloads.length > 0) {
    try {
      const sp = new URLSearchParams(location.search);
      if (sp.has('build')) {
        sp.delete('build');
        const q = sp.toString();
        history.replaceState(null, '', (location.pathname || '') + (q ? '?' + q : '') + (location.hash || ''));
      }
    } catch (e) {}
    for (let i = 0; i < buildPayloads.length; i++) {
      const { name, bytes } = buildPayloads[i];
      setBanner('info', `Inspecting ${name} locally (${i + 1}/${buildPayloads.length})…`);
      try {
        const resp = await parseLocalBytes(bytes, name);
        onResp(resp, builds.length > 0 || i > 0, { bytes, name });
      } catch (e) {
        setBanner('err', `Parse failed (${name}): ` + e.message);
        return;
      }
    }
    if (mergedCount > 0) {
      setBanner('info', `Loaded ${mergedCount.toLocaleString()} modded/1.0.32 prefab hashes locally and parsed ${buildPayloads.length} build(s).`);
    }
  } else if (mergedCount > 0) {
    if (builds.length > 0) {
      const curIdx = Math.max(0, builds.indexOf(cur));
      const nextBuilds = [];
      for (const b of builds) {
        const src = rawSources.get(b);
        if (src) {
          const reparsed = await parseLocalBytes(src.bytes, src.name);
          if (b._catalogEntry) reparsed._catalogEntry = b._catalogEntry;
          rawSources.set(reparsed, src);
          nextBuilds.push(reparsed);
        } else {
          nextBuilds.push(b);
        }
      }
      builds = nextBuilds;
      activateBuild(builds[curIdx] || builds[0]);
      setBanner('info', `Loaded ${mergedCount.toLocaleString()} modded/1.0.32 prefab hashes locally — re-parsed current build.`);
    } else {
      setBanner('info', `Loaded ${mergedCount.toLocaleString()} modded/1.0.32 prefab hashes locally.`);
    }
  }
}
function wire() {
  $('#try-fallingwater')?.addEventListener('click', () => (fallingwaterEntry ? loadCatalogBuild(fallingwaterEntry) : loadSample('fallingwater.blueprint')));
  const fileInput = $('#rewind-file');
  fileInput?.addEventListener('change', e => {
    const fl = e.target.files;
    handleFiles(fl).finally(() => { fileInput.value = ''; });
  });
  const dropLabel = document.querySelector('label[for="rewind-file"]');
  dropLabel?.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput?.click(); }
  });
  const dz = $('#drop-zone');
  let dragDepth = 0;
  document.addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; dz?.classList.add('over'); });
  document.addEventListener('dragover', e => { e.preventDefault(); dz?.classList.add('over'); });
  document.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (dragDepth === 0) dz?.classList.remove('over'); });
  document.addEventListener('drop', e => {
    e.preventDefault();
    dragDepth = 0;
    dz?.classList.remove('over');
    if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
  });
  const views = { 'view-3d': '3d', 'view-side': 'side', 'view-top': 'top' };
  Object.entries(views).forEach(([id, m]) => $('#' + id)?.addEventListener('click', () => {
    Object.keys(views).forEach(k => $('#' + k)?.classList.toggle('on', k === id));
    window.Build3D?.setViewMode(m);
  }));
  $('#y-slice')?.addEventListener('input', e => setYMax(e.target.value));
  $('#toggle-world')?.addEventListener('change', e => window.Build3D?.setShowWorld(e.target.checked));
  $('#reset-view')?.addEventListener('click', () => {
    selectedMarker = null;
    if ($('#selected-piece')) $('#selected-piece').textContent = DEFAULT_FOOT;
    window.Build3D?.resetView(); window.Build3D?.setViewMode('3d');
    const ys = $('#y-slice'); if (ys) setYMax(ys.max);
    Object.keys(views).forEach(k => $('#' + k)?.classList.toggle('on', k === 'view-3d'));
  });
  $('#clear-filter')?.addEventListener('click', () => clearHighlights(true));
  $('#dl-png')?.addEventListener('click', () => {
    if (!cur || !window.Build3D) return;
    const a = document.createElement('a');
    a.href = Build3D.exportPngDataUrl(cur.slice_id, $('#ws-meta')?.textContent || '', cur.spectrum || []);
    a.download = (cur.slice_id || 'build') + '-spectrum.png';
    a.click();
  });
  $$('.tab-btn').forEach(t => t.addEventListener('click', () => { activeTab = t.dataset.tab; renderTab(); }));
  document.addEventListener('click', e => {
    const bb = e.target.closest('.band-btn'); if (bb) return applyBand(bb.dataset.band, true);
    const tr = e.target.closest('.tray-btn'); if (tr) return activateBuild(builds[Number(tr.dataset.bidx)]);
    const seg = e.target.closest('.spec-seg, .spec-chip, .bar-row[data-category]'); if (seg) return selectCategory(seg.dataset.category);
    const ruleBtn = e.target.closest('[data-rule]'); if (ruleBtn?.dataset.rule) return selectRule(ruleBtn.dataset.rule, ruleBtn.dataset.label);
    const mob = e.target.closest('.bar-row[data-prefab]');
    if (mob) { if ($('#toggle-world')) $('#toggle-world').checked = true; window.Build3D?.setShowWorld(true); return selectPrefab(mob.dataset.prefab); }
    const col = e.target.closest('.elev-col'); if (col) return setYMax(col.dataset.ymax);
    const row = e.target.closest('.mat-row'); if (row) return selectPrefab(row.dataset.prefab);
    const ex = cur?.exports || {}, setP = (k, t) => { previewKey = k; if ($('#export-preview')) $('#export-preview').textContent = t; };
    if (e.target.id === 'copy-sheets-row' && ex.summary_tsv) { setP('summary_tsv', ex.summary_tsv); return flashCopy(e.target, ex.summary_tsv, 'Copied summary row — click cell A1 in Google Sheets and paste (columns split automatically).'); }
    if (e.target.id === 'copy-sheets-bom' && ex.pieces_tsv) { setP('pieces_tsv', ex.pieces_tsv); return flashCopy(e.target, ex.pieces_tsv, 'Copied piece table — paste straight into Google Sheets or Excel.'); }
    if (e.target.id === 'copy-all-tsv' && builds.length > 1) {
      const hdr = (builds[0].exports?.summary_tsv || '').split('\n')[0];
      const tsv = [hdr, ...builds.map(b => (b.exports?.summary_tsv || '').split('\n')[1]).filter(Boolean)].join('\n');
      setP('summary_tsv', tsv);
      return flashCopy(e.target, tsv, `Copied all ${builds.length} builds — click cell A1 in Google Sheets and paste!`);
    }
    if (e.target.id === 'dl-csv' && cur) return dlBlob(ex.pieces_csv || buildCsvFallback(cur), (cur.slice_id || 'build') + '-pieces.csv', 'text/csv;charset=utf-8');
    if (e.target.id === 'copy-agent' && ex.agent_prompt_md) { setP('agent_prompt_md', ex.agent_prompt_md); return flashCopy(e.target, ex.agent_prompt_md, 'Copied agent prompt — paste into ChatGPT, Claude, or Gemini.'); }
    if (e.target.id === 'copy-bom' && cur) { setP('bom_markdown', cur.bom_markdown || ''); return flashCopy(e.target, cur.bom_markdown, 'Copied full materials list — paste into Discord or a guild doc.'); }
    if (e.target.id === 'copy-summary' && cur) { setP('summary_markdown', cur.summary_markdown || ''); return flashCopy(e.target, cur.summary_markdown, 'Copied Discord handoff summary — paste straight into your guild build-review channel.'); }
    if (e.target.id === 'dl-blueprint' && cur) return dlBlob(getBlueprintText(cur), (cur.slice_id || 'build') + '.blueprint', 'text/plain;charset=utf-8');
    if (e.target.id === 'dl-rewind' && cur && window.BuildEngine?.serializeRewind) return dlBlob(window.BuildEngine.serializeRewind(cur.markers || [], { noSupportWear: true, header: cur._rewindHeader }), (cur.slice_id || 'build') + (cur._transforms?.length ? '-edited.rewind' : '.rewind'), 'application/octet-stream');
    if (e.target.id === 'dl-anchor' && cur) return dlBlob(buildSpatialAnchorJson(cur, selectedMarker), (cur.slice_id || 'build') + '-anchor.json', 'application/json');
  });
  document.addEventListener('input', e => {
    if (e.target.id !== 'mat-q') return;
    const q = e.target.value.toLowerCase();
    $$('.mat-row').forEach(r => { r.hidden = Boolean(q) && !r.textContent.toLowerCase().includes(q); });
  });
  if (window.Build3D && $('#build-canvas')) {
    Build3D.init($('#build-canvas'), $('#map-tip'), (m, pivoted) => {
      selectedMarker = m;
      if ($('#selected-piece')) $('#selected-piece').textContent = m
        ? `${pivoted ? 'Pivot: ' : 'Selected: '}${m.label || m.prefab} (${Number(m.lng).toFixed(1)}, ${Number(m.lat).toFixed(1)}, Y=${Number(m.y).toFixed(1)}m)`
        : DEFAULT_FOOT;
    });
  }
  loadCatalog().then(() => {
    const params = new URLSearchParams(location.search);
    const initBuild = params.get('build');
    if (initBuild) {
      const match = catalogBuilds.find(b => b && b.id === initBuild);
      if (match) { loadCatalogBuild(match); return; }
    }
    const initSample = params.get('sample') || params.get('slice');
    if (initSample === 'fallingwater') {
      if (fallingwaterEntry) loadCatalogBuild(fallingwaterEntry);
      else loadSample('fallingwater.blueprint');
    }
  });
}
window.ValheimBuildApp = {
  getPrefabCount: () => Object.keys(prefabMap).length, prefabMap, prefabReady, getCatalog: () => catalogBuilds, loadCatalogBuild, replaceBuild,
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
