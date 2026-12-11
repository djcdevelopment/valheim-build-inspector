// public/build_3d.js — Interactive 3D Perspective Orbit Viewer (Valheim/Unity Z-handedness, direct pivot orbit, interactive E/Y/N gizmo)
window.Build3D = (() => {
  const COLORS = { Structure: '#d7a86e', 'Roofs & Beams': '#75c9f1', Containers: '#f6c453', 'Craft & Fire': '#e8735b', 'Portals & Decor': '#b794f4', 'Creatures & Other': '#68d391' };
  let canvas, ctx, tipEl, onSelectCb, markers = [], mode = '3d', yaw = -0.62, pitch = 0.50, zoom = 1.0;
  let showWorld = false, customPivot = false;
  let highlightPrefab = null, highlightCategory = null, highlightRule = null, yMax = Infinity, yRange = null, selectedId = null, peakZone = null;
  let minX = 0, maxX = 0, minY = 0, maxY = 0, minZ = 0, maxZ = 0, cx = 0, cy = 0, cz = 0, dcx = 0, dcy = 0, dcz = 0, R = 1, D = 24, drag = null;
  let gizmoHits = [];
  let pieceShapes = {}, shapesFetched = false, glCanvas = null, glActive = false, meshVersion = 1;
  const inBand = m => !yRange || (m.y >= yRange[0] - 0.5 && m.y <= yRange[1] + 0.5);

  function computeBounds() {
    const s = markers.filter(m => m.kind === 'structure' && inBand(m));
    if (!s.length) { minX = maxX = minY = maxY = minZ = maxZ = cx = cy = cz = dcx = dcy = dcz = 0; R = 1; D = 24; peakZone = null; customPivot = false; return; }
    minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity; minZ = Infinity; maxZ = -Infinity;
    for (const m of s) { if (m.lng < minX) minX = m.lng; if (m.lng > maxX) maxX = m.lng; if (m.y < minY) minY = m.y; if (m.y > maxY) maxY = m.y; if (m.lat < minZ) minZ = m.lat; if (m.lat > maxZ) maxZ = m.lat; }
    dcx = cx = (minX + maxX) / 2; dcy = cy = (minY + maxY) / 2; dcz = cz = (minZ + maxZ) / 2; customPivot = false;
    R = Math.max(maxX - minX + 2, maxY - minY + 2, maxZ - minZ + 2, 2.4) / 2; D = Math.max(5.5, R * 2.35);
    const counts = {};
    for (const m of s) { const k = Math.floor(m.lng / 64) + ',' + Math.floor(m.lat / 64); counts[k] = (counts[k] || 0) + 1; }
    let best = null, bn = -1; for (const k in counts) if (counts[k] > bn) { bn = counts[k]; best = k; }
    peakZone = best ? best.split(',').map(Number) : null;
  }

  // Valheim / Unity left-handed basis: +X East (right), +Y Up, +Z North (forward / up in Top-Down).
  function project(x, y, z) {
    const dx = x - cx, dy = y - cy, dz = z - cz;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const x1 = dx * cyw - dz * syw, z1 = dx * syw + dz * cyw;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const y2 = dy * cp + z1 * sp, zInto = -dy * sp + z1 * cp;
    const f = Math.min(canvas.width, canvas.height) * 0.98 * zoom;
    const persp = f / Math.max(0.5, D + zInto);
    return { x: canvas.width / 2 + x1 * persp, y: canvas.height / 2 - y2 * persp, depth: -zInto, k: persp };
  }
  function rotVec(vx, vy, vz) {
    const cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const x1 = vx * cyw - vz * syw, z1 = vx * syw + vz * cyw;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    return { x: x1, y: vy * cp + z1 * sp, z: -vy * sp + z1 * cp };
  }
  const visibleMarkers = () => markers.filter(m => inBand(m) && m.y <= yMax && (m.kind === 'structure' || showWorld));
  function shade(hex, f) { const n = parseInt((hex || '#888888').slice(1), 16); return `rgb(${Math.min(255, Math.round(((n >> 16) & 255) * f))},${Math.min(255, Math.round(((n >> 8) & 255) * f))},${Math.min(255, Math.round((n & 255) * f))})`; }

  function matchRule(m) {
    if (!highlightRule) return false;
    const p = (m.prefab || '').toLowerCase();
    if (highlightRule === 'no_pickables' || highlightRule === 'pickables') return p.startsWith('pickable_');
    if (highlightRule === 'gold_dropping_mobs' || highlightRule === 'gold_mobs') return p.startsWith('goblin') || p.startsWith('troll');
    if (highlightRule === 'high_fps_zone_density' || highlightRule === 'peak_zone') { if (!peakZone) return false; return Math.floor(m.lng / 64) === peakZone[0] && Math.floor(m.lat / 64) === peakZone[1]; }
    if (highlightRule.startsWith('tier:')) {
      if (m.kind !== 'structure') return false;
      const t = highlightRule.slice(5);
      if (t === 'Dvergr / Admin') return p.includes('dvergrprops_') || p.includes('piece_dvergr_') || p.includes('treasurechest_dvergr') || p === 'dverger_demister';
      if (t === 'Crystal') return p.includes('crystal');
      if (t === 'Black Marble') return p.includes('blackmarble') || p.includes('blackforge') || p.includes('magetable') || p.includes('hexagonal') || p.includes('turret');
      if (t === 'Iron / Metal') return p.includes('iron') || p.includes('forge') || p.includes('blackmetal') || p.includes('armorstand') || p.includes('guard_stone');
      if (t === 'Darkwood') return p.includes('darkwood');
      if (t === 'Stone') return p.includes('stone') || p.includes('hearth');
      if (t === 'Wood') return true;
      return false;
    }
    return false;
  }

  function drawGizmo(w) {
    const gx = w - 46, gy = 46, len = 24;
    ctx.fillStyle = 'rgba(11,16,19,0.72)'; ctx.beginPath(); ctx.arc(gx, gy, 33, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(143,164,173,0.28)'; ctx.lineWidth = 1; ctx.stroke();
    const axes = [
      { id: 'E', lbl: 'E', col: '#ff6b6b', v: rotVec(1, 0, 0), yaw: -Math.PI / 2, pitch: 0.04 },
      { id: 'Y', lbl: 'Y', col: '#68d391', v: rotVec(0, 1, 0), yaw: 0, pitch: 1.54 },
      { id: 'N', lbl: 'N', col: '#63b3ed', v: rotVec(0, 0, 1), yaw: 0, pitch: 0.04 },
    ].sort((a, b) => b.v.z - a.v.z);
    gizmoHits = [];
    for (const a of axes) {
      const ex = gx + a.v.x * len, ey = gy - a.v.y * len;
      ctx.strokeStyle = a.col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.fillStyle = a.col; ctx.beginPath(); ctx.arc(ex, ey, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = 'bold 10px monospace'; ctx.fillText(a.lbl, ex + (a.v.x >= 0 ? 5 : -13), ey + (a.v.y >= 0 ? -3 : 10));
      gizmoHits.push({ x: ex, y: ey, yaw: a.yaw, pitch: a.pitch, id: a.id });
    }
  }

  function draw() {
    if (!ctx || !canvas) return;
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#070c0f'; ctx.fillRect(0, 0, w, h);
    const spanX = Math.max(2, maxX - minX), spanZ = Math.max(2, maxZ - minZ);
    const step = Math.max(Math.round(Math.max(spanX, spanZ) / 8), 2);
    ctx.strokeStyle = 'rgba(117,201,241,0.12)'; ctx.lineWidth = 1;
    for (let gx = minX; gx <= maxX + 0.01; gx += step) { const a = project(gx, minY, minZ), b = project(gx, minY, maxZ); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    for (let gz = minZ; gz <= maxZ + 0.01; gz += step) { const a = project(minX, minY, gz), b = project(maxX, minY, gz); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    const anyHi = Boolean(highlightPrefab || highlightCategory || highlightRule);
    const isMatch = m => Boolean((highlightPrefab && m.prefab === highlightPrefab) || (highlightCategory && m.category === highlightCategory) || matchRule(m));
    glActive = false;
    if (window.CadMeshGL && typeof window.CadMeshGL.render === 'function') {
      if (!glCanvas) glCanvas = document.createElement('canvas');
      if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
      const bandMarkers = markers.filter(m => inBand(m) && (m.kind === 'structure' || showWorld));
      if (window.CadMeshGL.render(glCanvas, {
        markers: bandMarkers, shapes: pieceShapes, meshVersion,
        cx, cy, cz, yaw, pitch, zoom, R, D, minX, maxX, minY, maxY, minZ, maxZ,
        yMax, selectedId, anyHi, isMatch, colors: COLORS,
      })) {
        ctx.drawImage(glCanvas, 0, 0);
        glActive = true;
      }
    }
    if (highlightRule === 'high_fps_zone_density' || highlightRule === 'peak_zone') {
      if (peakZone) { const q = [[peakZone[0] * 64, minY, peakZone[1] * 64], [(peakZone[0] + 1) * 64, minY, peakZone[1] * 64], [(peakZone[0] + 1) * 64, minY, (peakZone[1] + 1) * 64], [peakZone[0] * 64, minY, (peakZone[1] + 1) * 64]].map(v => project(v[0], v[1], v[2])); ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); for (let i = 1; i < 4; i++) ctx.lineTo(q[i].x, q[i].y); ctx.closePath(); ctx.fillStyle = 'rgba(255,77,79,0.18)'; ctx.fill(); ctx.strokeStyle = '#ff4d4f'; ctx.lineWidth = 2; ctx.stroke(); }
    }
    if (maxY - minY >= 0.5) {
      const pLo = project(minX, minY, minZ), pHi = project(minX, maxY, minZ);
      ctx.strokeStyle = 'rgba(215,168,110,0.35)'; ctx.beginPath(); ctx.moveTo(pLo.x, pLo.y); ctx.lineTo(pHi.x, pHi.y); ctx.stroke();
      ctx.fillStyle = '#8fa4ad'; ctx.font = '11px monospace'; ctx.fillText(`${Math.round(maxY - minY)}m H`, pHi.x + 5, pHi.y + 4);
    }
    if (!glActive) {
      const vis = visibleMarkers();
      const proj = vis.map(m => ({ m, pr: project(m.lng, m.y, m.lat) }));
      proj.sort((a, b) => a.pr.depth - b.pr.depth);
      const baseSz = vis.length > 2500 ? 2.4 : (vis.length > 600 ? 3.5 : 4.8);
      const ySpan = Math.max(1, maxY - minY);
      for (const { m, pr } of proj) {
        const match = isMatch(m);
        const isSel = selectedId && m.id === selectedId;
        ctx.globalAlpha = anyHi && !match ? 0.13 : 0.94;
        if (m.kind === 'npc') {
          const s = Math.max(4.5, baseSz * 1.9 * Math.sqrt(zoom));
          ctx.fillStyle = match ? '#ff4d4f' : '#34d399';
          ctx.beginPath(); ctx.moveTo(pr.x, pr.y - s); ctx.lineTo(pr.x + s * 0.78, pr.y); ctx.lineTo(pr.x, pr.y + s); ctx.lineTo(pr.x - s * 0.78, pr.y); ctx.closePath(); ctx.fill();
          if (match || isSel) { ctx.strokeStyle = match ? '#f6c453' : '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke(); }
        } else {
          const f = 0.56 + 0.44 * Math.min(1, Math.max(0, (m.y - minY) / ySpan));
          const sz = Math.max(1.8, baseSz * (match ? 1.55 : 1.0) * Math.sqrt(zoom));
          const col = match ? '#ff4d4f' : shade(COLORS[m.category] || '#8899aa', f);
          ctx.fillStyle = shade(COLORS[m.category] || '#8899aa', f * 0.62);
          ctx.fillRect(pr.x - sz, pr.y - sz * 0.45, sz * 2, sz * 1.25);
          ctx.fillStyle = col;
          ctx.fillRect(pr.x - sz, pr.y - sz * 0.9, sz * 2, sz * 0.85);
          if (match || isSel) { ctx.strokeStyle = isSel ? '#ffffff' : '#f6c453'; ctx.lineWidth = 1.4; ctx.strokeRect(pr.x - sz - 1.5, pr.y - sz - 1.5, sz * 2 + 3, sz * 2 + 3); }
        }
      }
      ctx.globalAlpha = 1;
    }
    // Subtle 3D origin marker ONLY when pivot has been moved off-center (Reset Camera clears it immediately).
    if (customPivot) {
      const aLen = Math.max(3, R * 0.14), o = project(cx, cy, cz);
      const ax = [[project(cx + aLen, cy, cz), '#ff6b6b'], [project(cx, cy + aLen, cz), '#68d391'], [project(cx, cy, cz + aLen), '#63b3ed']];
      ctx.lineWidth = 1.8;
      for (const [pt, col] of ax) { ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(pt.x, pt.y); ctx.stroke(); }
      ctx.fillStyle = '#f6c453'; ctx.beginPath(); ctx.arc(o.x, o.y, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    if (Number.isFinite(yMax) && yMax < maxY) {
      const q = [[minX, yMax, minZ], [maxX, yMax, minZ], [maxX, yMax, maxZ], [minX, yMax, maxZ]].map(v => project(v[0], v[1], v[2]));
      ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); for (let i = 1; i < 4; i++) ctx.lineTo(q[i].x, q[i].y); ctx.closePath();
      ctx.fillStyle = 'rgba(117,201,241,0.12)'; ctx.fill(); ctx.strokeStyle = '#f6c453'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#f6c453'; ctx.font = 'bold 11px monospace'; ctx.fillText(`Slice Y ≤ ${Math.round(yMax)}m`, q[1].x - 70, q[1].y - 6);
    }
    ctx.fillStyle = '#cfe3ee'; ctx.font = 'bold 11px monospace';
    ctx.fillText(mode.toUpperCase() + ' VIEW', 14, 20);
    drawGizmo(w);
  }

  function canvasXY(e) {
    const rect = canvas.getBoundingClientRect();
    return { mx: (e.clientX - rect.left) * (canvas.width / rect.width), my: (e.clientY - rect.top) * (canvas.height / rect.height), rect };
  }
  function hitGizmo(mx, my) {
    for (const g of gizmoHits) if (Math.hypot(g.x - mx, g.y - my) <= 13) return g;
    return null;
  }
  function pickAt(e, radius = 20) {
    const { mx, my, rect } = canvasXY(e);
    let front = null, frontDepth = -Infinity, near = null, nearD = radius;
    for (const m of visibleMarkers()) {
      const pr = project(m.lng, m.y, m.lat), d = Math.hypot(pr.x - mx, pr.y - my);
      if (d <= 11 && pr.depth > frontDepth) { frontDepth = pr.depth; front = m; }
      if (d < nearD) { nearD = d; near = m; }
    }
    return { best: front || near, mx, my, rect };
  }

  function init(cv, tip, cb) {
    canvas = cv; ctx = cv.getContext('2d'); tipEl = tip; onSelectCb = cb;
    if (!shapesFetched && typeof fetch === 'function') {
      shapesFetched = true;
      fetch('./piece_shapes.json').then(r => (r.ok ? r.json() : null)).then(d => {
        if (d && (d.shapes || typeof d === 'object')) { pieceShapes = Object.assign({}, d.shapes || d, pieceShapes); meshVersion++; draw(); }
      }).catch(() => {});
    }
    if (!cv.hasAttribute('tabindex')) cv.setAttribute('tabindex', '0');
    cv.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, yaw, pitch, cx, cy, cz, shift: e.shiftKey || e.button === 2 || e.button === 1, moved: 0 }; });
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('dblclick', e => {
      const { best, mx, my } = pickAt(e, 28);
      if (hitGizmo(mx, my)) return;
      if (best) { selectedId = best.id; api.setPivot(best.lng, best.y, best.lat); if (onSelectCb) onSelectCb(best, true); }
      else { selectedId = null; api.resetPivot(); if (onSelectCb) onSelectCb(null, false); }
    });
    cv.addEventListener('mousemove', e => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
        if (drag.shift) {
          const pxPerM = (Math.min(canvas.width, canvas.height) * 0.98 * zoom) / Math.max(4, D);
          const wx = -dx / pxPerM, wy = dy / pxPerM;
          const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
          cx = drag.cx + (wx * cyw + wy * syw * sp);
          cy = drag.cy + (wy * cp);
          cz = drag.cz + (-wx * syw + wy * cyw * sp);
          customPivot = true;
        } else {
          yaw = drag.yaw + dx * 0.008; pitch = Math.max(-1.54, Math.min(1.54, drag.pitch + dy * 0.008));
        }
        draw();
      } else if (tipEl) {
        const { best, mx, my, rect } = pickAt(e, 18);
        const gh = hitGizmo(mx, my);
        cv.style.cursor = gh ? 'pointer' : 'grab';
        if (best && !gh) { tipEl.hidden = false; tipEl.style.left = Math.min(rect.width - 190, Math.max(8, e.clientX - rect.left + 12)) + 'px'; tipEl.style.top = Math.max(8, e.clientY - rect.top - 28) + 'px'; tipEl.textContent = `${best.label} · ${best.category} · Y=${Number(best.y).toFixed(1)}m`; }
        else tipEl.hidden = true;
      }
    });
    window.addEventListener('mouseup', e => {
      if (!drag) return;
      const moved = drag.moved; drag = null;
      if (moved > 5 || e.target !== cv) return;
      const { best, mx, my } = pickAt(e, 22);
      const gh = hitGizmo(mx, my);
      if (gh) { yaw = gh.yaw; pitch = gh.pitch; mode = gh.id === 'Y' ? 'top' : 'side'; draw(); return; }
      selectedId = best ? best.id : null;
      meshVersion++;
      draw();
      if (onSelectCb) onSelectCb(best, false);
    });
    cv.addEventListener('mouseleave', () => { if (tipEl) tipEl.hidden = true; });
    cv.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(0.35, Math.min(6, zoom * (e.deltaY < 0 ? 1.14 : 0.88))); draw(); }, { passive: false });
    cv.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { e.preventDefault(); yaw += 0.12; draw(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); yaw -= 0.12; draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); pitch = Math.min(1.54, pitch + 0.08); draw(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); pitch = Math.max(-1.54, pitch - 0.08); draw(); }
      else if (e.key === 'Escape') { selectedId = null; draw(); if (onSelectCb) onSelectCb(null, false); }
      else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); api.resetView(); if (onSelectCb) onSelectCb(null, false); }
    });
    let tDrag = null;
    cv.addEventListener('touchstart', e => { if (e.touches.length === 1) { const t = e.touches[0]; tDrag = { x: t.clientX, y: t.clientY, yaw, pitch }; } }, { passive: true });
    cv.addEventListener('touchmove', e => { if (tDrag && e.touches.length === 1) { const t = e.touches[0]; const dx = t.clientX - tDrag.x, dy = t.clientY - tDrag.y; yaw = tDrag.yaw + dx * 0.008; pitch = Math.max(-1.54, Math.min(1.54, tDrag.pitch + dy * 0.008)); draw(); } }, { passive: true });
    cv.addEventListener('touchend', () => { tDrag = null; });
  }

  const api = {
    init,
    setPieceShapes(map) {
      if (map && typeof map === 'object') { pieceShapes = Object.assign({}, pieceShapes, map.shapes || map); meshVersion++; draw(); }
      return Object.keys(pieceShapes).length;
    },
    setData(resp) { markers = (resp && resp.markers) || []; showWorld = false; highlightPrefab = null; highlightCategory = null; highlightRule = null; selectedId = null; yMax = Infinity; yRange = null; meshVersion++; computeBounds(); this.resetView(); return visibleMarkers().length; },
    setYRange(lo, hi) { yRange = (lo != null && hi != null && Number.isFinite(Number(lo)) && Number.isFinite(Number(hi))) ? [Number(lo), Number(hi)] : null; yMax = Infinity; meshVersion++; computeBounds(); this.resetView(); return visibleMarkers().length; },
    setYMax(v) { yMax = (v == null || !Number.isFinite(Number(v))) ? Infinity : Number(v); draw(); return visibleMarkers().length; },
    setPivot(x, y, z) { if ([x, y, z].every(v => Number.isFinite(Number(v)))) { cx = Number(x); cy = Number(y); cz = Number(z); customPivot = true; draw(); } },
    resetPivot() { cx = dcx; cy = dcy; cz = dcz; customPivot = false; draw(); },
    setShowWorld(f) { showWorld = Boolean(f); meshVersion++; draw(); return visibleMarkers().length; },
    setHighlight(p) { highlightPrefab = p || null; highlightCategory = null; highlightRule = null; meshVersion++; draw(); return highlightPrefab ? visibleMarkers().filter(m => m.prefab === highlightPrefab).length : 0; },
    setHighlightCategory(c) { highlightCategory = c || null; highlightPrefab = null; highlightRule = null; meshVersion++; draw(); return highlightCategory ? visibleMarkers().filter(m => m.category === highlightCategory).length : 0; },
    setHighlightRule(rule) {
      if (!rule) { highlightRule = null; meshVersion++; draw(); return 0; }
      highlightRule = rule; highlightPrefab = null; highlightCategory = null;
      if (rule === 'no_pickables' || rule === 'pickables' || rule === 'gold_dropping_mobs' || rule === 'gold_mobs') showWorld = true;
      meshVersion++;
      draw();
      return visibleMarkers().filter(m => matchRule(m)).length;
    },
    setViewMode(m) { mode = m || '3d'; if (mode === '3d') { yaw = -0.62; pitch = 0.50; } else if (mode === 'side') { yaw = 0.0; pitch = 0.04; } else if (mode === 'top') { yaw = 0.0; pitch = 1.54; } draw(); return this.getState(); },
    resetView() { mode = '3d'; yaw = -0.62; pitch = 0.50; zoom = 1.0; cx = dcx; cy = dcy; cz = dcz; customPivot = false; selectedId = null; meshVersion++; draw(); },
    getState() { return { mode, yaw, pitch, zoom, visibleCount: visibleMarkers().length, showWorld, customPivot, selectedId, highlightPrefab, highlightCategory, highlightRule, yMax, yRange, pivot: { x: cx, y: cy, z: cz }, renderer: glActive ? 'webgl2' : '2d' }; },
    exportPngDataUrl(title, subtitle, spectrum) {
      const off = document.createElement('canvas'); off.width = 960; off.height = 540;
      const oc = off.getContext('2d'); oc.fillStyle = '#0b1013'; oc.fillRect(0, 0, 960, 540);
      oc.fillStyle = '#edf5f2'; oc.font = 'bold 20px system-ui,sans-serif'; oc.fillText(title || 'Valheim Build', 24, 32);
      oc.fillStyle = '#9eb0ad'; oc.font = '13px monospace'; oc.fillText(subtitle || '', 24, 52);
      if (canvas) oc.drawImage(canvas, 24, 64, 912, 418);
      if (Array.isArray(spectrum) && spectrum.length) {
        const total = spectrum.reduce((a, s) => a + (s.pct || 0), 0) || 1;
        let x = 24;
        for (const seg of spectrum) { const wSeg = 912 * (seg.pct || 0) / total; oc.fillStyle = seg.color || '#888'; oc.fillRect(x, 498, wSeg, 16); x += wSeg; }
        oc.fillStyle = '#9eb0ad'; oc.font = '11px monospace';
        let lx = 24;
        for (const seg of spectrum) { const wSeg = 912 * (seg.pct || 0) / total; oc.fillText(`${seg.label || seg.category || ''} ${Math.round((seg.pct || 0) / total * 100)}%`, lx, 530); lx += Math.max(60, wSeg); }
      }
      return off.toDataURL('image/png');
    },
  };
  return api;
})();
