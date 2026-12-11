import fs from 'node:fs';
import path from 'node:path';

const E18_FILES = [
  '/home/derek/Downloads/e18_colo(1)',
  '/home/derek/Downloads/e18tip',
  '/home/derek/Downloads/e18plac',
  '/home/derek/Downloads/e18eich',
];

function inspectRewindBinary(buf, assert) {
  assert(buf.length >= 135, `rewind_too_short:${buf.length}`);
  const magic = buf.readInt32LE(0);
  const count = buf.readInt32LE(4);
  assert(magic === 29 && count > 0, `bad_rewind_header:magic=${magic},count=${count}`);
  const pos = 20 + 87;
  assert(buf[pos] === 0 && buf[pos + 1] === 0 && buf[pos + 2] === 0 && buf[pos + 3] === 3, 'bad_zdo_int_bucket_hdr');
  const pairs = new Map();
  for (let k = 0; k < 3; k++) {
    pairs.set(buf.readInt32LE(pos + 4 + k * 8), buf.readInt32LE(pos + 8 + k * 8));
  }
  assert(pairs.get(-1943636578) === 0, `m_noSupportWear=${pairs.get(-1943636578)}!=0`);
  return { magic, count, noSupportWear: pairs.get(-1943636578) };
}

export async function runE2eSuite({ browser, baseUrl, rootDir, assert, attachListeners, runChecks }) {
  const t0 = performance.now();
  const cat = JSON.parse(fs.readFileSync(path.join(rootDir, 'catalog.json'), 'utf8'));
  const feat = (cat.builds || []).filter(b => b.curation_tier === 'featured');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const net = attachListeners(page);
  const errors = [];

  const specs = [
    ['S1_landing_budgets', 0.20, async () => {
      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);
      const pills = await page.locator('.dropbox .actions button').count();
      const vbarBtns = await page.locator('.viewer-bar button').count();
      assert(pills >= 2 && pills <= 5, `sample_buttons=${pills} expected=2..5`);
      assert(vbarBtns === 4, `viewer_bar_buttons=${vbarBtns} expected=4`);
    }],
    ['S2_featured_builds_and_rewind', 0.35, async () => {
      assert(feat.length >= 4, `featured_count=${feat.length}`);
      for (const b of feat) {
        const bid = b.id;
        if (bid.toLowerCase().includes('fallingwater')) await page.locator('#try-fallingwater').click();
        else await page.locator(`button.catalog-pill[data-catalog-id="${bid}"]`).click();
        await page.waitForSelector('#workspace:not([hidden])', { timeout: 6000 });
        await page.waitForFunction(aid => {
          const p = document.querySelector('#ws-provenance');
          return p && !p.hidden && p.textContent.includes(aid);
        }, b.provenance?.archive_id || '', { timeout: 5000 });
        await page.locator('#tab-export').click();
        await page.waitForSelector('#export-preview', { timeout: 3000 });
        const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#dl-rewind').click()]);
        const dlPath = await dl.path();
        assert(dlPath, `${bid}:missing_download_path`);
        inspectRewindBinary(fs.readFileSync(dlPath), assert);
      }
    }],
    ['S3_deeplink_sd0401', 0.20, async () => {
      await page.goto(`${baseUrl}/?build=habs-sd0401-f2`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#workspace:not([hidden])', { timeout: 6000 });
      await page.waitForTimeout(200);
      const prov = await page.locator('#ws-provenance').innerText();
      assert(prov.includes('HABS SD-401') && prov.includes('Measured HABS fit'), `deeplink_prov=${prov}`);
    }],
    ['S4_local_rewind_drops', 0.25, async () => {
      const existing = E18_FILES.filter(fp => fs.existsSync(fp));
      const files = existing.length ? existing : [path.join(rootDir, 'builds/habs-tn0304/build.rewind')];
      for (const fp of files) {
        const prevTitle = await page.locator('#ws-title').innerText();
        await page.setInputFiles('#rewind-file', fp);
        await page.waitForFunction(prev => {
          const b = document.querySelector('#status-banner')?.textContent || '';
          const p = document.querySelector('#ws-provenance');
          const t = document.querySelector('#ws-title')?.textContent || '';
          return !b.startsWith('Inspecting ') && p?.hidden === true && (t !== prev || t.length > 0);
        }, prevTitle, { timeout: 10000 });
        assert(await page.locator('#ws-provenance').evaluate(el => el.hidden) === true, `${path.basename(fp)}:prov_visible`);
        assert(await page.locator('#drop-zone').evaluate(el => el.classList.contains('compact')) === true, `${path.basename(fp)}:not_compact`);
        await page.locator('#tab-snapshot').click();
        await page.waitForSelector('#q-mobs', { timeout: 3000 });
        assert((await page.locator('#ws-meta').innerText()).trim().length > 0, `${path.basename(fp)}:empty_meta`);
        const hasMd = await page.evaluate(() => {
          const p = window.BuildEngine.parseBuildBytes(new TextEncoder().encode('#Name:T\n#Pieces\nwood_floor;Building;0;0;0;0;0;0;1'), 't.blueprint', {});
          return (p.bom_markdown || '').length >= 30 && (p.summary_markdown || '').length >= 30;
        });
        assert(hasMd, `${path.basename(fp)}:missing_markdown`);
      }
    }],
  ];

  try {
    return await runChecks(specs, errors, net, t0);
  } finally {
    await ctx.close();
  }
}
