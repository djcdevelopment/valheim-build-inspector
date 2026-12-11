import fs from 'node:fs';
import path from 'node:path';

const REQ_EXPORTS = [
  '#dl-rewind', '#dl-blueprint', '#dl-anchor', '#copy-bom', '#copy-summary',
  '#copy-sheets-row', '#copy-sheets-bom', '#dl-csv', '#copy-agent',
];

function isExpectedOfflineConsoleErr(msg) {
  return /Failed to load resource|status of 404|net::ERR_FAILED/i.test(msg);
}

export async function runCatalogSuite({ browser, baseUrl, rootDir, checkHygiene, candidate, assert, attachListeners, runChecks }) {
  const t0 = performance.now();
  const cat = JSON.parse(fs.readFileSync(path.join(rootDir, 'catalog.json'), 'utf8'));
  const builds = cat.builds || [];
  const nBuilds = builds.length;
  const errors = [];

  const targetSrc = candidate?.target === 'app.js'
    ? candidate.code
    : fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
  for (const d of checkHygiene('app.js', targetSrc)) errors.push(`hygiene:${d}`);

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(() => {
    window.__fetchLog = [];
    const orig = window.fetch.bind(window);
    window.fetch = (u, opts) => {
      window.__fetchLog.push({ url: String(u), hasSignal: Boolean(opts && opts.signal) });
      return orig(u, opts);
    };
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  const net = attachListeners(page);

  const specs = [
    ['S1_catalog_load_and_budgets', 0.16, async () => {
      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);
      const sampleBtns = await page.locator('.dropbox .actions button').count();
      const pillIds = await page.locator('.dropbox .actions .catalog-pill').evaluateAll(els => els.map(e => e.dataset.catalogId));
      const vbarBtns = await page.locator('.viewer-bar button').count();
      const catLen = await page.evaluate(() => window.ValheimBuildApp?.getCatalog?.()?.length ?? -1);
      const catSignal = await page.evaluate(() => (window.__fetchLog || []).some(f => f.url.includes('catalog.json') && f.hasSignal));
      assert(sampleBtns === 5, `sample_btns=${sampleBtns} expected=5`);
      assert(pillIds.length === 4, `catalog_pills=${pillIds.length} expected=4`);
      assert(!pillIds.some(id => id.toLowerCase().includes('fallingwater')), 'dup_fallingwater_pill');
      const archiveIds = new Set(builds.filter(b => b.curation_tier !== 'featured').map(b => b.id));
      assert(!pillIds.some(id => archiveIds.has(id)), `archive_leaked_to_pills:${pillIds.join(',')}`);
      assert(vbarBtns === 4, `viewer_bar_btns=${vbarBtns} expected=4`);
      assert(catLen === nBuilds, `getCatalog_len=${catLen} expected=${nBuilds}`);
      assert(catSignal, 'catalog_fetch_missing_abort_signal');
      assert(!net.console.length && !net.page.length && !net.http.length && !net.api.length, `boot_errs=${JSON.stringify(net)}`);
    }],
    ['S2_offline_404_and_reject', 0.16, async () => {
      const offCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        const p404 = await offCtx.newPage();
        const e404 = attachListeners(p404);
        await p404.route('**/catalog.json', r => r.fulfill({ status: 404, body: 'Not Found' }));
        await p404.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
        await p404.waitForTimeout(250);
        assert(await p404.locator('.catalog-pill').count() === 0, 'pills_present_on_404');
        assert(!(await p404.locator('#status-banner').evaluate(el => el.classList.contains('err'))), 'err_banner_on_404');
        await p404.locator('#try-fallingwater').click();
        await p404.waitForSelector('#workspace:not([hidden])', { timeout: 6000 });
        await p404.waitForTimeout(200);
        assert((await p404.locator('#ws-title').innerText()).toLowerCase().includes('fallingwater'), 'fw_fallback_title_fail');
        const provCnt = await p404.locator('#ws-provenance').count();
        assert(provCnt === 0 || await p404.locator('#ws-provenance').evaluate(el => el.hidden && !el.innerHTML.trim()), 'prov_visible_on_offline_fw');
        const jsErrs404 = e404.console.filter(m => !isExpectedOfflineConsoleErr(m)).concat(e404.page);
        assert(!jsErrs404.length, `offline_404_js_errs=${jsErrs404.join('|')}`);

        const pRej = await offCtx.newPage();
        const eRej = attachListeners(pRej);
        await pRej.route('**/catalog.json', r => r.abort('failed'));
        await pRej.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
        await pRej.waitForTimeout(250);
        assert(await pRej.locator('.catalog-pill').count() === 0, 'pills_present_on_reject');
        assert(!(await pRej.locator('#status-banner').evaluate(el => el.classList.contains('err'))), 'err_banner_on_reject');
        const jsErrsRej = eRej.console.filter(m => !isExpectedOfflineConsoleErr(m)).concat(eRej.page);
        assert(!jsErrsRej.length, `offline_rej_js_errs=${jsErrsRej.join('|')}`);
      } finally {
        await offCtx.close();
      }
    }],
    ['S3_pill_provenance_and_url', 0.18, async () => {
      await page.locator('button.catalog-pill[data-catalog-id="habs-sd0401-f2"]').click();
      await page.waitForSelector('#workspace:not([hidden])', { timeout: 6000 });
      await page.waitForTimeout(250);
      const provInfo = await page.evaluate(() => {
        const p = document.querySelector('#ws-provenance');
        const wt = document.querySelector('.ws-title');
        const wm = document.querySelector('#ws-meta');
        const a = p?.querySelector('a');
        const kids = wt ? [...wt.children] : [];
        return {
          ok: Boolean(p && !p.hidden && p.parentNode === wt && kids.indexOf(p) > kids.indexOf(wm)),
          text: p?.textContent || '',
          href: a?.getAttribute('href') || '',
          target: a?.getAttribute('target') || '',
          rel: a?.getAttribute('rel') || '',
        };
      });
      assert(provInfo.ok && provInfo.text.includes('Measured HABS fit') && provInfo.text.includes('HABS SD-401'), `sd_prov_fail:${provInfo.text}`);
      assert(provInfo.href === 'https://www.loc.gov/item/sd0401/' && provInfo.target === '_blank' && provInfo.rel.includes('noopener'), `sd_link_fail:${provInfo.href}`);
      assert(page.url().includes('build=habs-sd0401-f2'), `sd_url_fail:${page.url()}`);

      await page.locator('#try-fallingwater').click();
      await page.waitForTimeout(250);
      const fwProv = await page.locator('#ws-provenance').innerText();
      assert(fwProv.includes('Parametric HABS study') && fwProv.includes('HABS PA-1690'), `fw_prov_fail:${fwProv}`);
      assert(await page.locator('.viewer-bar button').count() === 4, 'vbar_mutated_after_catalog');
      assert(await page.locator('.viewer-bar #ws-provenance, .viewer-bar .catalog-pill').count() === 0, 'vbar_polluted');
    }],
    ['S4_deeplink_and_legacy_sample', 0.17, async () => {
      await page.goto(`${baseUrl}/?build=habs-sd0401-f2`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#workspace:not([hidden])', { timeout: 6000 });
      await page.waitForTimeout(250);
      const provTxt = await page.locator('#ws-provenance').innerText();
      assert(provTxt.includes('Measured HABS fit') && provTxt.includes('HABS SD-401'), `deeplink_prov_fail:${provTxt}`);

      const legCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        const lp = await legCtx.newPage();
        await lp.route('**/catalog.json', r => r.fulfill({ status: 404, body: 'Not Found' }));
        await lp.goto(`${baseUrl}/?sample=fallingwater`, { waitUntil: 'networkidle' });
        await lp.waitForSelector('#workspace:not([hidden])', { timeout: 6000 });
        await lp.waitForTimeout(200);
        assert((await lp.locator('#ws-title').innerText()).toLowerCase().includes('fallingwater'), 'legacy_sample_fail');
      } finally {
        await legCtx.close();
      }
    }],
    ['S5_local_drop_compact_mode', 0.16, async () => {
      assert(!(await page.locator('#drop-zone').evaluate(el => el.classList.contains('compact'))), 'compact_should_be_off_for_catalog');
      const bpBuf = Buffer.from('#Name:MyLocalFort\n#Pieces\nwood_floor;Building;0;0;0;0;0;0;1\n', 'utf8');
      await page.setInputFiles('#rewind-file', { name: 'my_local_fort.blueprint', mimeType: 'text/plain', buffer: bpBuf });
      await page.waitForFunction(() => document.querySelector('#ws-title')?.textContent?.includes('MyLocalFort'), null, { timeout: 5000 });
      await page.waitForTimeout(120);
      assert(await page.locator('#ws-provenance').evaluate(el => el.hidden === true && el.innerHTML.trim() === ''), 'prov_not_cleared_on_local_drop');
      assert(!page.url().includes('build='), `build_param_not_cleared:${page.url()}`);
      assert(await page.locator('#drop-zone').evaluate(el => el.classList.contains('compact')), 'compact_local_mode_not_activated');
    }],
    ['S6_workbench_exports_and_prefabs', 0.17, async () => {
      await page.locator('#tab-export').click();
      await page.waitForTimeout(120);
      for (const sel of REQ_EXPORTS) assert(await page.locator(sel).count() === 1, `missing_export:${sel}`);
      for (const [sel, suffix] of [['#dl-rewind', '.rewind'], ['#dl-blueprint', '.blueprint'], ['#dl-anchor', '-anchor.json'], ['#dl-csv', '.csv']]) {
        const [dl] = await Promise.all([page.waitForEvent('download'), page.locator(sel).click()]);
        assert(dl.suggestedFilename().endsWith(suffix), `bad_dl_${sel}:${dl.suggestedFilename()}`);
      }
      await page.locator('#copy-bom').click();
      await page.locator('#copy-summary').click();
      assert(await page.locator('#wb-export-bar').count() === 1, 'missing_workbench_bar');
      assert(await page.locator('#wb-export-bar .wb-act[data-wb="rot-cw"]').count() === 1, 'missing_wb_rot_cw');
      assert(await page.locator('#wb-export-bar .wb-act[data-wb="rot-ccw"]').count() === 1, 'missing_wb_rot_ccw');
      assert(await page.locator('#wb-export-bar .wb-act[data-wb="center-origin"]').count() === 1, 'missing_wb_center');
      await page.locator('#wb-export-bar .wb-act[data-wb="rot-cw"]').click();
      await page.waitForTimeout(120);
      assert((await page.locator('#ws-badge').innerText()).trim() === 'EDITED', 'wb_rotate_badge_not_edited');
      await page.locator('#wb-export-bar .wb-act[data-wb="reset"]').click();
      await page.waitForTimeout(120);
      assert((await page.locator('#ws-badge').innerText()).trim() !== 'EDITED', 'wb_reset_failed');
      await page.locator('#view-top').click();
      assert(await page.evaluate(() => window.Build3D.getState().mode) === 'top', 'view_top_btn_fail');
      await page.locator('#reset-view').click();
      assert(await page.evaluate(() => window.Build3D.getState().mode) === '3d', 'reset_view_btn_fail');
      const before = await page.evaluate(() => window.ValheimBuildApp.getPrefabCount());
      const dumpBuf = Buffer.from(JSON.stringify({ schema: 'comfy-prefab-dump/v1', prefabs: [{ hash: 9991, name: 'mod_hearth' }, { hash: 9992, name: 'mod_wall' }] }), 'utf8');
      await page.setInputFiles('#rewind-file', { name: 'prefab-dump.json', mimeType: 'application/json', buffer: dumpBuf });
      await page.waitForFunction(b => window.ValheimBuildApp.getPrefabCount() >= b + 2, before, { timeout: 5000 });
      const apiOk = await page.evaluate(() => {
        const a = window.ValheimBuildApp || {};
        return typeof a.getPrefabCount === 'function' && typeof a.getCatalog === 'function'
          && typeof a.loadCatalogBuild === 'function' && typeof a.replaceBuild === 'function'
          && Boolean(a.prefabMap) && Boolean(a.prefabReady);
      });
      assert(apiOk, 'valheim_build_app_api_incomplete');
    }],
  ];

  try {
    return await runChecks(specs, errors, net, t0);
  } finally {
    await ctx.close();
  }
}
