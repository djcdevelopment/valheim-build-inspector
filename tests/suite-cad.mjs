import fs from 'node:fs';
import path from 'node:path';

const REQ_BUILD3D_API = [
  'init', 'setData', 'setYRange', 'setYMax', 'setPivot', 'resetPivot',
  'setShowWorld', 'setHighlight', 'setHighlightCategory', 'setHighlightRule',
  'setViewMode', 'resetView', 'getState', 'exportPngDataUrl', 'setPieceShapes',
];

function pixelStatsFn(warmOnly = false) {
  const c = document.getElementById('build-canvas');
  const ctx = c && c.getContext('2d');
  if (!ctx) return { err: 'no_2d_ctx' };
  const w = c.width, h = c.height, d = ctx.getImageData(0, 0, w, h).data;
  const gw = w >> 1, gh = h >> 1, mask = new Uint8Array(gw * gh), shades = new Set();
  let solid = 0, total = 0, minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((x < 125 && y < 36) || (x > w - 96 && y < 96)) continue;
      total++;
      const i = (y * w + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
      const hit = warmOnly ? (r >= 60 && r - b >= 18) : (Math.abs(r - 7) + Math.abs(g - 12) + Math.abs(b - 15) >= 65);
      if (hit) {
        solid++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        mask[(y >> 1) * gw + (x >> 1)] = 1;
        shades.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
      }
    }
  }
  const vis = new Uint8Array(gw * gh), q = new Int32Array(gw * gh);
  let maxBlob = 0;
  for (let idx = 0; idx < mask.length; idx++) {
    if (!mask[idx] || vis[idx]) continue;
    let hd = 0, tl = 0; q[tl++] = idx; vis[idx] = 1;
    while (hd < tl) {
      const cur = q[hd++], cx = cur % gw, cy = (cur - cx) / gw;
      if (cx > 0 && mask[cur - 1] && !vis[cur - 1]) { vis[cur - 1] = 1; q[tl++] = cur - 1; }
      if (cx + 1 < gw && mask[cur + 1] && !vis[cur + 1]) { vis[cur + 1] = 1; q[tl++] = cur + 1; }
      if (cy > 0 && mask[cur - gw] && !vis[cur - gw]) { vis[cur - gw] = 1; q[tl++] = cur - gw; }
      if (cy + 1 < gh && mask[cur + gw] && !vis[cur + gw]) { vis[cur + gw] = 1; q[tl++] = cur + gw; }
    }
    if (tl > maxBlob) maxBlob = tl;
  }
  return {
    solid, total, ratio: solid / Math.max(1, total),
    blobRatio: (maxBlob * 4) / Math.max(1, total), shades: shades.size,
    bw: maxX >= minX ? maxX - minX + 1 : 0, bh: maxY >= minY ? maxY - minY + 1 : 0,
  };
}

export async function runCadSuite({ browser, baseUrl, rootDir, checkHygiene, candidate, assert, attachListeners, runChecks }) {
  const t0 = performance.now();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  const net = attachListeners(page);
  const errors = [];

  const targetSrc = candidate?.target === 'cad_mesh_gl.js'
    ? candidate.code
    : fs.readFileSync(path.join(rootDir, 'cad_mesh_gl.js'), 'utf8');
  for (const d of checkHygiene('cad_mesh_gl.js', targetSrc)) errors.push(`hygiene:${d}`);

  const loadBuild = async bid => {
    await page.goto(`${baseUrl}/?build=${bid}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#workspace:not([hidden])', { timeout: 8000 });
    await page.waitForTimeout(400);
  };

  const specs = [
    ['S1_habs_tn0304_webgl2', 0.18, async () => {
      await loadBuild('habs-tn0304');
      const miss = await page.evaluate(req => window.Build3D ? req.filter(k => typeof window.Build3D[k] !== 'function') : ['Build3D'], REQ_BUILD3D_API);
      assert(!miss.length, `missing_api=${miss.join(',')}`);
      assert(await page.evaluate(() => typeof window.CadMeshGL?.render === 'function'), 'cad_mesh_gl_not_active');
      assert(net.okUrls.some(u => u.includes('piece_shapes.json')), 'piece_shapes_not_fetched');
      const st = await page.evaluate(() => window.Build3D.getState());
      const px = await page.evaluate(pixelStatsFn, false);
      assert(!px.err, `canvas_err=${px.err}`);
      assert(st.visibleCount >= 50 && st.renderer === 'webgl2', `renderer=${st.renderer} vis=${st.visibleCount}`);
      assert(px.ratio >= 0.045, `solid_ratio=${px.ratio.toFixed(4)}<0.045`);
      assert(px.blobRatio >= 0.025, `blob_ratio=${px.blobRatio.toFixed(4)}<0.025`);
      assert(px.shades >= 10, `shades=${px.shades}<10`);
      assert(!net.console.length && !net.page.length, `webgl_errs=${net.console.concat(net.page).join('|')}`);
    }],
    ['S2_fallingwater_solid', 0.18, async () => {
      await loadBuild('fallingwater-pa1690');
      const st = await page.evaluate(() => window.Build3D.getState());
      const px = await page.evaluate(pixelStatsFn, false);
      assert(st.visibleCount >= 600 && px.ratio >= 0.08, `fw_vis=${st.visibleCount} ratio=${px.ratio.toFixed(4)}`);
      assert(px.blobRatio >= 0.04 && px.shades >= 12, `fw_blob=${px.blobRatio.toFixed(4)} shades=${px.shades}`);
    }],
    ['S3_quat_orientation', 0.18, async () => {
      const qRes = await page.evaluate(statsSrc => {
        const stat = eval(`(${statsSrc})`);
        window.Build3D.setPieceShapes({ woodwall: { k: 'box', s: [2.0, 2.0, 0.22], c: [0, 0, 0] } });
        const mk = (qy, qw, ry) => ({ markers: [{ id: 'w0', prefab: 'woodwall', label: 'Wood Wall', category: 'Structure', kind: 'structure', lng: 0, y: 0, lat: 0, rot_y: ry, qx: 0, qy, qz: 0, qw }] });
        window.Build3D.setData(mk(0, 1, 0)); window.Build3D.setViewMode('top'); const a = stat(true);
        window.Build3D.setData(mk(0.70710678, 0.70710678, 90)); window.Build3D.setViewMode('top'); const b = stat(true);
        window.Build3D.setData(mk(0, 1, 0)); window.Build3D.setViewMode('side'); const side = stat(true);
        return { a, b, side };
      }, pixelStatsFn.toString());
      const ar0 = qRes.a.bw / Math.max(1, qRes.a.bh);
      const ar1 = qRes.b.bw / Math.max(1, qRes.b.bh);
      assert(qRes.a.bw >= 20 && ar0 > 2.5, `q0_ar=${ar0.toFixed(2)} bw=${qRes.a.bw} bh=${qRes.a.bh}`);
      assert(qRes.b.bh >= 20 && ar1 < 0.4, `q90_ar=${ar1.toFixed(2)} bw=${qRes.b.bw} bh=${qRes.b.bh}`);
      assert(qRes.side.bh >= 20, `side_bh=${qRes.side.bh}<20`);
    }],
    ['S4_floor_slice', 0.16, async () => {
      await loadBuild('habs-tn0304');
      const v0 = await page.evaluate(() => window.Build3D.getState().visibleCount);
      const full = (await page.evaluate(pixelStatsFn, false)).solid;
      await page.locator('#y-slice').evaluate(el => { el.value = '1'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(80);
      const readout = await page.locator('#y-readout').innerText();
      assert(readout !== 'All floors', `slider_readout_unchanged:${readout}`);
      await page.evaluate(() => window.Build3D.setYMax(1.0));
      const v1 = await page.evaluate(() => window.Build3D.getState().visibleCount);
      const sl = (await page.evaluate(pixelStatsFn, false)).solid;
      await page.evaluate(() => window.Build3D.setYMax(Infinity));
      const rest = (await page.evaluate(pixelStatsFn, false)).solid;
      assert(v1 > 0 && v1 < v0 && full > 0 && sl > 0 && sl < full * 0.70, `slice_px=${sl}/${full} v=${v1}/${v0}`);
      assert(Math.abs(rest - full) / Math.max(1, full) < 0.05, `restore_px=${rest}/${full}`);
    }],
    ['S5_camera_orbit_export', 0.15, async () => {
      const res = await page.evaluate(() => {
        const cv = document.getElementById('build-canvas');
        const baseU = cv.toDataURL('image/png');
        const exp = window.Build3D.exportPngDataUrl('Test', 'Sub', [{ category: 'Structure', pct: 60, color: '#d7a86e' }, { category: 'Roofs & Beams', pct: 40, color: '#75c9f1' }]);
        const hc = window.Build3D.setHighlightCategory('Roofs & Beams');
        const uCat = cv.toDataURL('image/png');
        const hp = window.Build3D.setHighlight('woodwall');
        const hr = window.Build3D.setHighlightRule('tier:Wood');
        window.Build3D.setHighlightRule(null);
        cv.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        const uOrb = cv.toDataURL('image/png');
        const sm = window.Build3D.setViewMode('side');
        const tm = window.Build3D.setViewMode('top');
        window.Build3D.setPivot(2, 1, 2); const cp1 = window.Build3D.getState().customPivot;
        window.Build3D.resetPivot(); const cp0 = window.Build3D.getState().customPivot;
        window.Build3D.resetView();
        return { exp, hc, hp, hr, diffCat: uCat !== baseU, diffOrb: uOrb !== baseU, sm: sm.mode, tm: tm.mode, cp1, cp0, m: window.Build3D.getState().mode };
      });
      assert(typeof res.exp === 'string' && res.exp.startsWith('data:image/png;base64,'), 'bad_export_png_prefix');
      assert(Buffer.from(res.exp.split(',', 2)[1], 'base64').length > 8192, 'export_png_too_small');
      assert(res.hc > 0 && res.hp > 0 && res.hr > 0 && res.diffCat && res.diffOrb, 'hi_or_orbit_fail');
      assert(res.sm === 'side' && res.tm === 'top' && res.cp1 === true && res.cp0 === false && res.m === '3d', 'view_fail');
    }],
    ['S6_perf_4000_pieces', 0.15, async () => {
      const p6 = await page.evaluate(statsSrc => {
        const stat = eval(`(${statsSrc})`);
        const prefabs = ['wood_floor', 'woodwall', 'wood_roof_45', 'stone_wall_4x2'];
        const cats = ['Structure', 'Structure', 'Roofs & Beams', 'Structure'];
        const markers = [];
        for (let i = 0; i < 4000; i++) {
          const ix = i % 25, iz = ((i / 25) | 0) % 20, iy = (i / 500) | 0, k = i & 3, ang = k * (Math.PI / 4);
          markers.push({ id: 'm' + i, prefab: prefabs[k], label: prefabs[k], category: cats[k], kind: 'structure', lng: ix * 2, y: iy * 2, lat: iz * 2, rot_y: ang * 180 / Math.PI, qx: 0, qy: Math.sin(ang / 2), qz: 0, qw: Math.cos(ang / 2) });
        }
        const tA = performance.now();
        window.Build3D.setData({ markers });
        const cv = document.getElementById('build-canvas');
        for (let k = 0; k < 10; k++) cv.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        return { ms: performance.now() - tA, px: stat(false) };
      }, pixelStatsFn.toString());
      assert(p6.ms < 2500 && p6.px.ratio >= 0.04, `perf_ms=${Math.round(p6.ms)} ratio=${p6.px.ratio.toFixed(4)}`);
    }],
  ];

  try {
    return await runChecks(specs, errors, net, t0);
  } finally {
    await ctx.close();
  }
}
