import fs from 'node:fs';
import path from 'node:path';

const NON_FEAT_IDS = ['habs-tx1037', 'habs-co0395', 'habs-sd0412', 'habs-tn0305', 'habs-md2171'];

export async function runDrawerSuite({ browser, baseUrl, rootDir, checkHygiene, candidate, assert, attachListeners, runChecks }) {
  const t0 = performance.now();
  const cat = JSON.parse(fs.readFileSync(path.join(rootDir, 'catalog.json'), 'utf8'));
  const builds = cat.builds || [];
  const nBuilds = builds.length;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.setDefaultTimeout(3500);
  const net = attachListeners(page);
  const errors = [];

  const targetSrc = candidate?.target === 'gallery_drawer.js'
    ? candidate.code
    : fs.readFileSync(path.join(rootDir, 'gallery_drawer.js'), 'utf8');
  for (const d of checkHygiene('gallery_drawer.js', targetSrc)) errors.push(`hygiene:${d}`);

  const specs = [
    ['S1_toggle_invariants', 0.20, async () => {
      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);
      const tog = page.locator('#gallery-toggle');
      assert(await tog.count() === 1 && await tog.isVisible(), 'missing_visible_#gallery-toggle');
      const txt = await tog.innerText();
      assert(txt.includes(`All ${nBuilds} Builds`), `toggle_text=${JSON.stringify(txt)} expected All ${nBuilds} Builds`);
      assert(await tog.getAttribute('aria-expanded') === 'false', 'aria_expanded_not_false');
      assert(await page.locator('#gallery-drawer').evaluate(el => el.hidden) === true, 'drawer_not_hidden_initially');
      assert(await page.locator('.viewer-bar button').count() === 4, `viewer_bar_btns=${await page.locator('.viewer-bar button').count()}`);
      assert(await page.locator('.dropbox .actions button').count() === 5, `dropbox_actions_btns=${await page.locator('.dropbox .actions button').count()}`);
      assert(!net.console.length && !net.page.length && !net.http.length && !net.api.length, `errs=${JSON.stringify(net)}`);
    }],
    ['S2_drawer_cards', 0.22, async () => {
      await page.locator('#gallery-toggle').click();
      await page.waitForTimeout(180);
      const dr = page.locator('#gallery-drawer');
      assert(await dr.evaluate(el => el.hidden) === false && await dr.isVisible(), 'drawer_did_not_open');
      assert(await page.locator('#gallery-toggle').getAttribute('aria-expanded') === 'true', 'aria_expanded_not_true');
      const dzB = await page.locator('#drop-zone').boundingBox();
      const drB = await dr.boundingBox();
      assert(dzB && drB && dzB.y + dzB.height - 4 <= drB.y && drB.y <= dzB.y + dzB.height + 45, 'proximity_fail');
      const cards = page.locator('#gallery-drawer .gallery-card:not([hidden])');
      assert(await cards.count() === nBuilds, `visible_cards=${await cards.count()} expected=${nBuilds}`);
      const ids = await cards.evaluateAll(els => els.map(e => e.dataset.buildId));
      const miss = NON_FEAT_IDS.filter(id => !ids.includes(id));
      assert(!miss.length, `missing_archive_cards=${miss.join(',')}`);
      for (const b of builds) {
        const c = page.locator(`#gallery-drawer .gallery-card[data-build-id="${b.id}"]`);
        const t = await c.innerText();
        const aid = b.provenance?.archive_id || '';
        const pcs = String(b.metrics?.piece_count ?? '');
        assert(t.includes(b.title) && t.includes(aid) && t.includes(pcs) && t.includes('m'), `card_fields_missing:${b.id}`);
        assert(t.includes('1.0.32'), `missing_1032_badge:${b.id}`);
        const dl = c.locator('a[href$=".rewind"]');
        const rwName = (b.artifacts?.rewind_url || '').split('/').pop();
        assert(await dl.count() === 1 && (await dl.getAttribute('href') || '').includes(rwName), `missing_rewind_dl:${b.id}`);
        assert(await c.locator('.gallery-copy').count() === 1, `missing_copy_link:${b.id}`);
      }
      const txCp = page.locator('#gallery-drawer .gallery-card[data-build-id="habs-tx1037"] .gallery-copy');
      await txCp.click();
      await page.waitForTimeout(120);
      assert((await txCp.innerText()).includes('Copied'), `copy_feedback=${await txCp.innerText()}`);
      assert(await dr.isVisible(), 'copy_closed_drawer');
    }],
    ['S3_filter_search', 0.20, async () => {
      const q = page.locator('#gallery-search');
      const vis = page.locator('#gallery-drawer .gallery-card:not([hidden])');
      assert(await q.count() === 1 && await q.isVisible(), 'missing_#gallery-search');
      await q.fill('Bastrop');
      await page.waitForTimeout(80);
      assert(await vis.count() === 1 && await vis.first().getAttribute('data-build-id') === 'habs-tx1037', 'bastrop_filter_fail');
      await q.fill('tx1037');
      await page.waitForTimeout(80);
      assert(await vis.count() === 1 && await vis.first().getAttribute('data-build-id') === 'habs-tx1037', 'tx1037_filter_fail');
      await q.fill('');
      await page.waitForTimeout(80);
      assert(await vis.count() === nBuilds, 'clear_search_fail');
      const pitchText = b => `${b.subtitle || ''} ${b.provenance?.method_note || ''} ${b.provenance?.notes || ''}`;
      const n26 = builds.filter(b => pitchText(b).includes('26°')).length;
      const n45 = builds.filter(b => pitchText(b).includes('45°')).length;
      const filters = [
        ['26°', n26, n26, 'habs-tx1037'],
        ['45°', n45, n45, 'habs-tn0304'],
        ['Stone / Mixed', 1, 3, 'fallingwater-pa1690'],
        ['All', nBuilds, nBuilds, 'habs-tx1037'],
      ];
      for (const [label, lo, hi, mustId] of filters) {
        const fb = page.locator('#gallery-drawer .gallery-filter', { hasText: label }).first();
        assert(await fb.count() === 1, `missing_filter:${label}`);
        await fb.click();
        await page.waitForTimeout(80);
        const cnt = await vis.count();
        const ids = await vis.evaluateAll(els => els.map(e => e.dataset.buildId));
        assert(cnt >= lo && cnt <= hi && ids.includes(mustId), `filter_${label}:cnt=${cnt}`);
      }
    }],
    ['S4_select_and_close', 0.22, async () => {
      await page.locator('#gallery-drawer .gallery-card[data-build-id="habs-tx1037"]').click();
      await page.waitForSelector('#workspace:not([hidden])', { timeout: 8000 });
      await page.waitForTimeout(400);
      const st = await page.evaluate(() => window.Build3D && window.Build3D.getState());
      assert(st && st.visibleCount > 100 && st.renderer === 'webgl2', `build3d_state=${JSON.stringify(st)}`);
      assert(page.url().includes('build=habs-tx1037'), `url_missing_build:${page.url()}`);
      assert(await page.locator('#gallery-drawer').evaluate(el => el.hidden) === true, 'drawer_did_not_collapse');
      assert(await page.locator('#gallery-drawer .gallery-card[data-build-id="habs-tx1037"].active').count() === 1, 'active_card_not_set');
      await page.locator('#gallery-toggle').click();
      await page.waitForTimeout(100);
      const act = page.locator('#gallery-drawer .gallery-card.active');
      assert(await act.count() === 1 && await act.first().getAttribute('data-build-id') === 'habs-tx1037', 'active_count_fail');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      assert(await page.locator('#gallery-drawer').evaluate(el => el.hidden) === true, 'escape_did_not_close');
      await page.locator('#gallery-toggle').click();
      await page.waitForTimeout(80);
      await page.locator('#gallery-toggle').click();
      await page.waitForTimeout(80);
      assert(await page.locator('#gallery-drawer').evaluate(el => el.hidden) === true, 'toggle_did_not_close');
    }],
    ['S5_active_sync_regressions', 0.16, async () => {
      await page.locator('#try-fallingwater').click();
      await page.waitForTimeout(400);
      const st = await page.evaluate(() => window.Build3D.getState());
      assert(st.visibleCount >= 600, `fw_vis=${st.visibleCount}`);
      assert(await page.locator('#gallery-drawer .gallery-card[data-build-id="fallingwater-pa1690"].active').count() === 1, 'fw_active_sync_fail');
      await page.goto(`${baseUrl}/?build=habs-sd0401-f2`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#workspace:not([hidden])', { timeout: 8000 });
      await page.waitForTimeout(250);
      assert((await page.locator('#ws-provenance').innerText()).includes('HABS SD-401'), 'deeplink_prov_fail');
      assert(await page.locator('#gallery-drawer .gallery-card[data-build-id="habs-sd0401-f2"].active').count() === 1, 'deeplink_active_fail');
      assert(await page.locator('.viewer-bar button').count() === 4, 'viewer_bar_mutated');
      assert(await page.locator('.dropbox .actions button').count() === 5, 'dropbox_actions_mutated');
    }],
  ];

  try {
    return await runChecks(specs, errors, net, t0);
  } finally {
    await ctx.close();
  }
}
