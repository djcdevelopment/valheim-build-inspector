#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runDrawerSuite } from './suite-drawer.mjs';
import { runCadSuite } from './suite-cad.mjs';
import { runCatalogSuite } from './suite-catalog.mjs';
import { runE2eSuite } from './suite-e2e.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');
const SUITE_ORDER = ['drawer', 'cad', 'catalog', 'e2e'];
const DEFAULT_TARGET_BY_SUITE = { drawer: 'gallery_drawer.js', cad: 'cad_mesh_gl.js', catalog: 'app.js' };

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.blueprint': 'text/plain; charset=utf-8',
  '.rewind': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const HYGIENE_RULES = {
  'gallery_drawer.js': { maxLoc: 190, noCdn: /https?:\/\/|unpkg\.com|jsdelivr|cdnjs/i, noModule: true, noViewerBar: true },
  'cad_mesh_gl.js': { maxLoc: 240, noCdn: /https?:\/\/|unpkg\.com|jsdelivr|cdnjs|three\.min/i, noModule: false, noViewerBar: false },
  'app.js': { maxLoc: 560, noCdn: null, noModule: true, noViewerBar: true },
};

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function cleanErr(err, limit = 220) {
  return String(err?.message || err).replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function attachListeners(page) {
  const errs = { console: [], page: [], http: [], api: [], okUrls: [] };
  page.on('console', m => { if (m.type() === 'error') errs.console.push(m.text()); });
  page.on('pageerror', e => errs.page.push(String(e)));
  page.on('response', r => {
    if (r.status() >= 400) errs.http.push(`${r.status()}:${r.url()}`);
    else errs.okUrls.push(r.url());
  });
  page.on('request', r => { if (r.url().includes('/api/')) errs.api.push(r.url()); });
  return errs;
}

async function runChecks(specs, errors, net, t0) {
  const checks = {};
  let score = 0, checksPassed = 0;
  for (const [name, w, fn] of specs) {
    try { await fn(); checks[name] = true; score += w; checksPassed++; }
    catch (err) { checks[name] = false; errors.push(`${name}:${cleanErr(err)}`); }
  }
  if (net.console.length || net.page.length || net.http.length || net.api.length) {
    errors.push(`runtime_errs:c=${net.console.slice(0, 2)},p=${net.page.slice(0, 2)},r=${net.http.slice(0, 2)},a=${net.api.slice(0, 2)}`);
  }
  const passed = checksPassed === specs.length && errors.length === 0;
  return {
    passed, score: Number((passed ? 1.0 : Math.min(0.99, score)).toFixed(4)),
    checks_passed: checksPassed, checks_total: specs.length, checks, errors,
    elapsed_ms: Math.round(performance.now() - t0),
  };
}

function parseArgs(argv) {
  const opts = { suite: 'all', candidate: null, target: null, root: DEFAULT_ROOT };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--suite' || a === '-s') && argv[i + 1]) opts.suite = argv[++i];
    else if (a === '--candidate' && argv[i + 1]) opts.candidate = argv[++i];
    else if (a === '--target' && argv[i + 1]) opts.target = argv[++i];
    else if ((a === '--worktree' || a === '--root') && argv[i + 1]) opts.root = path.resolve(argv[++i]);
    else if (a === '--help' || a === '-h') {
      console.error('Usage: node tests/verify-viewer.mjs [--suite all|drawer|cad|catalog|e2e] [--candidate path.js] [--target file.js]');
      process.exit(0);
    }
  }
  return opts;
}

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  const candidates = [
    'playwright',
    process.env.PLAYWRIGHT_MODULE_PATH,
    '/home/derek/.cache/discengine-browser/node_modules/playwright',
  ].filter(Boolean);
  let lastErr = null;
  for (const modPath of candidates) {
    try { return req(modPath); }
    catch (err) { lastErr = err; }
  }
  throw new Error(`playwright_not_found:${lastErr?.message || 'none'}`);
}

function resolveChromiumExecutable(pw) {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH && fs.existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  try {
    const def = pw.chromium.executablePath();
    if (def && fs.existsSync(def)) return def;
  } catch {}
  const cacheDir = '/home/derek/.cache/ms-playwright';
  if (fs.existsSync(cacheDir)) {
    const dirs = fs.readdirSync(cacheDir).filter(d => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = path.join(cacheDir, d, sub);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  return undefined;
}

function checkSyntax(filename, code) {
  try { new vm.Script(code, { filename }); return null; }
  catch (err) { return `js_syntax:${cleanErr(err, 240)}`; }
}

function checkHygiene(targetName, code) {
  const rule = HYGIENE_RULES[targetName];
  const diags = [];
  const loc = code.split(/\r?\n/).length;
  const noCmt = code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
  if (rule?.maxLoc && loc > rule.maxLoc) diags.push(`loc_over_${rule.maxLoc}:${loc}`);
  if (rule?.noCdn && rule.noCdn.test(code)) diags.push('forbidden_cdn_url');
  let moduleLeak = false;
  if (rule?.noModule) {
    if (/^\s*(?:import\s+.+\s+from\s+|export\s+(?:default|const|let|var|function|class|\{))/m.test(noCmt) || /\brequire\s*\(/.test(noCmt)) {
      diags.push('module_syntax_leak');
      moduleLeak = true;
    }
  }
  if (rule?.noViewerBar && /\.viewer-bar/.test(noCmt)) diags.push('forbidden_viewer_bar_touch');
  if (!moduleLeak) {
    const synErr = checkSyntax(targetName, code);
    if (synErr) diags.push(synErr);
  }
  return diags;
}

function resolveCandidate(opts) {
  if (!opts.candidate) return null;
  const absPath = path.resolve(opts.candidate);
  if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) return { missing: true, absPath };
  const code = fs.readFileSync(absPath, 'utf8');
  const base = path.basename(absPath);
  let target = opts.target || null;
  if (!target && base.endsWith('.js') && fs.existsSync(path.join(opts.root, base))) target = base;
  if (!target && DEFAULT_TARGET_BY_SUITE[opts.suite]) target = DEFAULT_TARGET_BY_SUITE[opts.suite];
  if (!target) target = base;
  return { missing: false, absPath, target, code, bytes: Buffer.from(code, 'utf8') };
}

function startStaticServer(rootDir, candidate) {
  const absRoot = path.resolve(rootDir);
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(reqUrl.pathname);
      if (pathname === '/') pathname = '/index.html';
      if (candidate && pathname === '/' + candidate.target) {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Content-Length': candidate.bytes.length, 'Cache-Control': 'no-store' });
        res.end(candidate.bytes);
        return;
      }
      const filePath = path.resolve(absRoot, '.' + pathname);
      if (!filePath.startsWith(absRoot + path.sep) && filePath !== absRoot) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      fs.stat(filePath, (err, st) => {
        if (err || !st.isFile()) { res.writeHead(404); res.end('Not Found'); return; }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store' });
        fs.createReadStream(filePath).pipe(res);
      });
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve({ server: srv, baseUrl: `http://127.0.0.1:${srv.address().port}` }));
  });
}

function emit(payload, hasCandidate) {
  console.log(JSON.stringify(payload));
  process.exit(payload.passed || hasCandidate ? 0 : 1);
}

async function main() {
  const t0 = performance.now();
  const opts = parseArgs(process.argv.slice(2));
  const hasCandidate = Boolean(opts.candidate);
  const selected = opts.suite === 'all' ? SUITE_ORDER : (SUITE_ORDER.includes(opts.suite) ? [opts.suite] : null);
  if (!selected) {
    emit({ schema_valid: false, exit_code: 1, oracle_score: 0, baseline_score: 0, holdout_seeds: 0, passed: false, suite: opts.suite, suites: {}, errors: [`unknown_suite:${opts.suite}`], elapsed_ms: Math.round(performance.now() - t0), diagnostics: `FAIL: unknown_suite:${opts.suite}` }, false);
  }

  const candidate = resolveCandidate(opts);
  if (candidate?.missing) {
    const err = `missing_candidate:${candidate.absPath}`;
    emit({ schema_valid: false, exit_code: 0, oracle_score: 0, baseline_score: 0, holdout_seeds: 0, passed: false, suite: opts.suite, suites: {}, errors: [err], elapsed_ms: Math.round(performance.now() - t0), diagnostics: `FAIL: ${err}` }, hasCandidate);
  }
  if (candidate) {
    const synErr = checkSyntax(candidate.target, candidate.code);
    if (synErr) {
      emit({ schema_valid: false, exit_code: 0, oracle_score: 0, baseline_score: 0, holdout_seeds: 0, passed: false, suite: opts.suite, suites: {}, errors: [synErr], elapsed_ms: Math.round(performance.now() - t0), diagnostics: `FAIL: ${synErr}` }, hasCandidate);
    }
  }

  const pw = loadPlaywright();
  const executablePath = resolveChromiumExecutable(pw);
  const { server, baseUrl } = await startStaticServer(opts.root, candidate);
  let browser = null;
  const suites = {};
  const errors = [];
  const runners = { drawer: runDrawerSuite, cad: runCadSuite, catalog: runCatalogSuite, e2e: runE2eSuite };

  try {
    browser = await pw.chromium.launch({
      headless: true,
      executablePath,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
    });
    for (const name of selected) {
      const res = await runners[name]({ browser, baseUrl, rootDir: opts.root, checkHygiene, candidate, assert, attachListeners, runChecks });
      suites[name] = res;
      for (const e of res.errors) errors.push(`${name}:${e}`);
    }
  } catch (err) {
    errors.push(`runner:${cleanErr(err, 300)}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await new Promise(r => server.close(r));
  }

  const suiteVals = Object.values(suites);
  const passed = suiteVals.length === selected.length && suiteVals.every(s => s.passed) && errors.length === 0;
  const oracleScore = suiteVals.length ? Number((suiteVals.reduce((a, s) => a + s.score, 0) / selected.length).toFixed(4)) : 0;
  const totalChecks = suiteVals.reduce((a, s) => a + s.checks_total, 0);
  const passedChecks = suiteVals.reduce((a, s) => a + s.checks_passed, 0);
  const suitesPassed = suiteVals.filter(s => s.passed).length;

  emit({
    schema_valid: passed,
    exit_code: 0,
    oracle_score: oracleScore,
    baseline_score: 0,
    holdout_seeds: passedChecks,
    passed,
    suite: opts.suite,
    suites,
    errors,
    elapsed_ms: Math.round(performance.now() - t0),
    diagnostics: passed
      ? `PASS(${opts.suite}: ${suitesPassed}/${selected.length} suites, ${passedChecks}/${totalChecks} checks)`
      : `FAIL(${opts.suite}: ${suitesPassed}/${selected.length} suites, ${passedChecks}/${totalChecks} checks): ${errors.join('; ').slice(0, 1200)}`,
  }, hasCandidate);
}

main();
