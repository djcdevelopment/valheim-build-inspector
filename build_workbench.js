// build_workbench.js — Non-destructive Builder Workbench (Cut 2 compact density + Cut 3 lossless transform & clean)
window.BuildWorkbench = (() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const originals = new WeakMap();
  const GOLD_PREFIXES = ['goblin', 'troll'];
  let activeResp = null;

  function isGoldMob(m) {
    if (m.kind !== 'npc') return false;
    const p = String(m.prefab || '').toLowerCase();
    return GOLD_PREFIXES.some(k => p.startsWith(k));
  }
  function isPickable(m) { return String(m.prefab || '').toLowerCase().startsWith('pickable_'); }

  function ensureOrigin(resp) {
    if (!resp) return null;
    if (!originals.has(resp)) {
      const snap = {
        markers: (resp.markers || []).map(m => ({ ...m })),
        slice_id: resp.slice_id,
        _rewindHeader: resp._rewindHeader,
        _catalogEntry: resp._catalogEntry,
      };
      originals.set(resp, snap);
    }
    return originals.get(resp);
  }

  function applyTransform(resp, label, fn) {
    if (!resp || !window.BuildEngine?.analyzeMarkers || !window.ValheimBuildApp?.replaceBuild) return;
    const orig = ensureOrigin(resp);
    const nextMarkers = fn((resp.markers || []).map(m => ({ ...m })));
    if (!nextMarkers.length) return;
    const nextTx = [...(resp._transforms || []), label];
    const next = window.BuildEngine.analyzeMarkers(nextMarkers, resp.slice_id, {
      _rewindHeader: resp._rewindHeader,
      _transforms: nextTx,
    });
    if (resp._catalogEntry) next._catalogEntry = resp._catalogEntry;
    originals.set(next, orig);
    window.ValheimBuildApp.replaceBuild(next, `Applied: ${label} (${next.piece_count.toLocaleString()} pcs — ready to download .rewind / .blueprint).`);
  }

  function rotateY(markers, deg) {
    const struct = markers.filter(m => m.kind === 'structure');
    const src = struct.length ? struct : markers;
    let mnX = Infinity, mxX = -Infinity, mnZ = Infinity, mxZ = -Infinity;
    for (const m of src) {
      const x = Number(m.lng || 0), z = Number(m.lat || 0);
      if (x < mnX) mnX = x; if (x > mxX) mxX = x; if (z < mnZ) mnZ = z; if (z > mxZ) mxZ = z;
    }
    const ox = (mnX + mxX) * 0.5, oz = (mnZ + mxZ) * 0.5;
    const rad = (deg * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
    const hc = Math.cos(rad * 0.5), hs = Math.sin(rad * 0.5);
    return markers.map(m => {
      const dx = Number(m.lng || 0) - ox, dz = Number(m.lat || 0) - oz;
      const nx = ox + dx * c + dz * s, nz = oz - dx * s + dz * c;
      let qx = 0, qy = 0, qz = 0, qw = 1;
      if (Number.isFinite(m.qx) && Number.isFinite(m.qy) && Number.isFinite(m.qz) && Number.isFinite(m.qw)) {
        qx = m.qx; qy = m.qy; qz = m.qz; qw = m.qw;
      } else {
        const a = (Number(m.rot_y || 0) * Math.PI / 180) * 0.5; qy = Math.sin(a); qw = Math.cos(a);
      }
      const rqx = hc * qx + hs * qz, rqy = hc * qy + hs * qw, rqz = hc * qz - hs * qx, rqw = hc * qw - hs * qy;
      const rotY = Math.atan2(2 * (rqw * rqy + rqx * rqz), 1 - 2 * (rqy * rqy + rqz * rqz)) * 180 / Math.PI;
      return { ...m, x: nx, lng: nx, z: nz, lat: nz, qx: rqx, qy: rqy, qz: rqz, qw: rqw, rot_y: rotY };
    });
  }

  function centerAndGround(markers, resp) {
    const fp = resp.structure_footprint || {};
    const prim = (resp.elevation_bands || []).find(b => b.is_primary);
    const ox = Number(fp.center_x || 0), oz = Number(fp.center_z || 0);
    const oy = prim ? Number(prim.y_min || 0) : Number(fp.min_y || 0);
    return markers.map(m => ({ ...m, x: Number(m.lng || 0) - ox, lng: Number(m.lng || 0) - ox, y: Number(m.y || 0) - oy, z: Number(m.lat || 0) - oz, lat: Number(m.lat || 0) - oz }));
  }

  function resetOriginal(resp) {
    const orig = originals.get(resp);
    if (!orig || !window.BuildEngine?.analyzeMarkers || !window.ValheimBuildApp?.replaceBuild) return;
    const restored = window.BuildEngine.analyzeMarkers(orig.markers.map(m => ({ ...m })), orig.slice_id, { _rewindHeader: orig._rewindHeader });
    if (orig._catalogEntry) restored._catalogEntry = orig._catalogEntry;
    originals.set(restored, orig);
    window.ValheimBuildApp.replaceBuild(restored, 'Restored original unmodified build.');
  }

  function sync(resp) {
    activeResp = resp || null;
    const dz = $('#drop-zone');
    if (dz) dz.classList.toggle('compact', Boolean(resp && !resp._catalogEntry));
    const badge = $('#ws-badge');
    if (badge && resp) {
      const edited = Boolean(resp._transforms && resp._transforms.length);
      badge.textContent = edited ? 'EDITED' : (resp.cache_state || 'local').toUpperCase();
      badge.className = 'pill ' + (edited ? 'p-warn' : 'p-live');
    }
    if (resp) ensureOrigin(resp);
    renderInlineControls(resp);
  }

  function renderInlineControls(resp) {
    if (!resp) return;
    const flags = resp.mob_profile?.rule_flags || [];
    const pick = flags.find(f => f.rule === 'no_pickables');
    const gold = flags.find(f => f.rule === 'gold_dropping_mobs');
    const edited = Boolean(resp._transforms && resp._transforms.length);

    // 1. Contextual Fix-It strip inside Q3 (ONLY when violations or active edits exist!)
    const q3 = $('#q-mobs');
    if (q3 && !$('#wb-q3-fix', q3) && (pick || gold || edited)) {
      const bar = document.createElement('div');
      bar.className = 'wb-q3-fix';
      bar.id = 'wb-q3-fix';
      const btns = [];
      if (pick) btns.push(`<button type="button" class="btn sm wb-act" data-wb="strip-pickables">Strip ${pick.count} Pickables</button>`);
      if (gold) btns.push(`<button type="button" class="btn sm wb-act" data-wb="strip-gold">Strip ${gold.count} Gold Mob${gold.count > 1 ? 's' : ''}</button>`);
      if (edited) {
        btns.push('<button type="button" class="btn primary sm wb-act" data-wb="dl-clean-rewind">Download Cleaned .rewind</button>');
        btns.push('<button type="button" class="btn sm wb-act" data-wb="reset">Undo Edits</button>');
      }
      bar.innerHTML = btns.join('');
      q3.appendChild(bar);
    }

    // 2. Transform & Clean bar at top of Export & Integrations tab
    const expGrid = $('#detail-panel .exp-grid');
    if (expGrid && !$('#wb-export-bar')) {
      const wb = document.createElement('div');
      wb.className = 'wb-bar';
      wb.id = 'wb-export-bar';
      const txSummary = edited
        ? `<span class="wb-status">Active edits: ${esc(resp._transforms.join(' · '))}</span>`
        : `<span class="wb-status">Non-destructive · ${resp._rewindHeader ? 'Lossless .rewind ZDO patch (preserves chests, signs & portals)' : 'Full quaternion export'}</span>`;
      wb.innerHTML = `<div class="wb-head"><strong>Transform &amp; Clean Before Export</strong>${txSummary}</div>
        <div class="actions">
          <button type="button" class="btn sm wb-act" data-wb="rot-ccw">↺ Rotate -90°</button>
          <button type="button" class="btn sm wb-act" data-wb="rot-cw">↻ Rotate +90°</button>
          <button type="button" class="btn sm wb-act" data-wb="center-origin">Center &amp; Ground (0,0,0)</button>
          ${pick ? `<button type="button" class="btn sm wb-act" data-wb="strip-pickables">Strip ${pick.count} Pickables</button>` : ''}
          ${gold ? `<button type="button" class="btn sm wb-act" data-wb="strip-gold">Strip ${gold.count} Gold Mobs</button>` : ''}
          ${edited ? '<button type="button" class="btn sm wb-act" data-wb="reset">Reset Original</button>' : ''}
        </div>`;
      expGrid.parentNode.insertBefore(wb, expGrid);
    }
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('.wb-act');
    if (!btn || !activeResp) return;
    const act = btn.dataset.wb;
    if (act === 'rot-cw') applyTransform(activeResp, 'Rotated +90°', ms => rotateY(ms, 90));
    else if (act === 'rot-ccw') applyTransform(activeResp, 'Rotated -90°', ms => rotateY(ms, -90));
    else if (act === 'center-origin') applyTransform(activeResp, 'Centered & Grounded (0,0,0)', ms => centerAndGround(ms, activeResp));
    else if (act === 'strip-pickables') {
      const n = (activeResp.markers || []).filter(isPickable).length;
      if (n > 0) applyTransform(activeResp, `Stripped ${n} pickables`, ms => ms.filter(m => !isPickable(m)));
    } else if (act === 'strip-gold') {
      const n = (activeResp.markers || []).filter(isGoldMob).length;
      if (n > 0) applyTransform(activeResp, `Stripped ${n} gold mob${n > 1 ? 's' : ''}`, ms => ms.filter(m => !isGoldMob(m)));
    } else if (act === 'reset') resetOriginal(activeResp);
    else if (act === 'dl-clean-rewind') {
      if (window.BuildEngine?.serializeRewind) {
        const bytes = window.BuildEngine.serializeRewind(activeResp.markers || [], { noSupportWear: true, header: activeResp._rewindHeader });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        a.download = (activeResp.slice_id || 'build') + '-clean.rewind';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 500);
      }
    }
  });

  return { sync, rotateY, centerAndGround, isPickable, isGoldMob };
})();
