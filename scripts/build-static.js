'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');
const { getGameData, getFontBuffer, getTexture } = require('../lib/unityAssets');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function isWebpBuffer(buf) {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function buildJobs(gd) {
  const jobs = [];
  for (const ch of gd.characters) {
    jobs.push({
      key: ch.artKey,
      outRel: `assets/textures/chars/${ch.name.toLowerCase()}.webp`,
      maxW: 720,
      quality: 0.93,
    });
  }
  for (const r of gd.recipes) {
    jobs.push({
      key: r.cardArtKey,
      outRel: `assets/textures/cards/${r.idStr}.webp`,
      maxW: 608,
      quality: 0.9,
    });
  }
  for (const s of gd.songs) {
    jobs.push({
      key: s.jacketKey,
      outRel: `assets/textures/songs/${s.base}.webp`,
      maxW: 384,
      quality: 0.89,
    });
  }
  jobs.push({
    key: gd.backgrounds.workshop,
    outRel: 'assets/textures/bg/workshop.webp',
    maxW: 1600,
    quality: 0.82,
  });
  return jobs;
}

function buildBakeHtml(jobs) {
  const jobsJson = JSON.stringify(jobs).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Texture Baker</title></head>
<body>
<pre id="log">Starting...</pre>
<script type="module">
import { decodeTextureToUrl } from '/js/bc7-webgl.js';

const jobs = ${jobsJson};
const logEl = document.getElementById('log');

async function run() {
  let done = 0;
  for (const job of jobs) {
    const url = await decodeTextureToUrl(job.key);
    if (!url) throw new Error('decodeTextureToUrl returned null for ' + job.key);

    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Image load failed for ' + job.key));
      img.src = url;
    });

    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (w > job.maxW) {
      const scale = job.maxW / w;
      w = job.maxW;
      h = Math.max(1, Math.round(h * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', job.quality));
    if (!blob || blob.size === 0) throw new Error('WebP encode failed for ' + job.key);

    const buf = await blob.arrayBuffer();
    const up = await fetch('/__bake-upload?rel=' + encodeURIComponent(job.outRel), {
      method: 'POST',
      headers: { 'Content-Type': 'image/webp' },
      body: buf,
    });
    if (!up.ok) throw new Error('Upload failed for ' + job.outRel + ' HTTP ' + up.status);

    URL.revokeObjectURL(url);
    done++;
    logEl.textContent = 'Baked ' + done + '/' + jobs.length + ': ' + job.outRel;
  }

  await fetch('/__bake-done', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ count: done }),
  });
}

run().catch(async (err) => {
  logEl.textContent = 'ERROR: ' + (err && err.stack ? err.stack : err);
  await fetch('/__bake-error', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: String(err && err.stack ? err.stack : err),
  }).catch(() => {});
});
</script>
</body>
</html>`;
}

function copyStaticFrontend() {
  fs.mkdirSync(path.join(DIST_DIR, 'css'), { recursive: true });
  fs.mkdirSync(path.join(DIST_DIR, 'js'), { recursive: true });
  fs.copyFileSync(path.join(PUBLIC_DIR, 'index.html'), path.join(DIST_DIR, 'index.html'));
  fs.copyFileSync(path.join(PUBLIC_DIR, 'css', 'infalsus.css'), path.join(DIST_DIR, 'css', 'infalsus.css'));
  for (const f of ['app.js', 'memorypack.js', 'bc7-webgl.js']) {
    fs.copyFileSync(path.join(PUBLIC_DIR, 'js', f), path.join(DIST_DIR, 'js', f));
  }
}

function writeStaticGameData(gd) {
  const staticGd = JSON.parse(JSON.stringify(gd));
  const charUrlByKey = new Map();
  for (const ch of staticGd.characters) {
    const newUrl = `/assets/textures/chars/${ch.name.toLowerCase()}.webp`;
    charUrlByKey.set(ch.artKey, newUrl);
    ch.artKey = newUrl;
  }
  const cardUrlByIdStr = new Map();
  const cardUrlByOldKey = new Map();
  for (const r of staticGd.recipes) {
    const newUrl = `/assets/textures/cards/${r.idStr}.webp`;
    cardUrlByIdStr.set(r.idStr, newUrl);
    cardUrlByOldKey.set(r.cardArtKey, newUrl);
    cardUrlByOldKey.set(r.cardArtFullKey, newUrl);
    cardUrlByOldKey.set(r.cardArtSmallKey, newUrl);
    r.cardArtKey = newUrl;
    r.cardArtFullKey = newUrl;
    r.cardArtSmallKey = newUrl;
  }
  for (const k of Object.keys(staticGd.cardNames)) {
    const cn = staticGd.cardNames[k];
    if (cn && cn.artKey && cardUrlByOldKey.has(cn.artKey)) {
      cn.artKey = cardUrlByOldKey.get(cn.artKey);
    }
  }
  for (const s of staticGd.songs) {
    const newUrl = `/assets/textures/songs/${s.base}.webp`;
    s.jacketKey = newUrl;
    s.jacketSmallKey = newUrl;
  }
  staticGd.backgrounds = {
    workshop: '/assets/textures/bg/workshop.webp',
    campusNight: '/assets/textures/bg/workshop.webp',
  };

  fs.mkdirSync(path.join(DIST_DIR, 'assets'), { recursive: true });
  const outPath = path.join(DIST_DIR, 'assets', 'gamedata.json');
  fs.writeFileSync(outPath, JSON.stringify(staticGd));
  return fs.statSync(outPath).size;
}

function writeVercelJson() {
  const cfg = {
    cleanUrls: true,
    headers: [
      {
        source: '/assets/textures/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/assets/fonts/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ],
  };
  fs.writeFileSync(path.join(DIST_DIR, 'vercel.json'), JSON.stringify(cfg, null, 2) + '\n');
}

async function runBake(jobs) {
  let resolveDone;
  let rejectDone;
  const donePromise = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  const bakeHtml = buildBakeHtml(jobs);
  let uploadedCount = 0;
  let uploadedBytes = 0;

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/__bake') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(bakeHtml);
        return;
      }
      if (url.pathname === '/js/bc7-webgl.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(fs.readFileSync(path.join(PUBLIC_DIR, 'js', 'bc7-webgl.js')));
        return;
      }
      if (url.pathname === '/api/texture') {
        const key = url.searchParams.get('key');
        const tex = getTexture(key);
        if (!tex) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'X-Tex-Width': String(tex.width),
          'X-Tex-Height': String(tex.height),
          'X-Tex-Format': String(tex.format),
          'X-Tex-Aspect': tex.aspect || '',
          'X-Tex-Trim': tex.trimAlpha ? '1' : '0',
        });
        res.end(tex.data);
        return;
      }
      if (url.pathname === '/__bake-upload' && req.method === 'POST') {
        const rel = url.searchParams.get('rel');
        if (!rel || rel.includes('..') || !rel.startsWith('assets/textures/')) {
          res.writeHead(400);
          res.end('Bad path');
          return;
        }
        const body = await readBody(req);
        if (!isWebpBuffer(body)) {
          res.writeHead(400);
          res.end('Invalid WebP header');
          return;
        }
        const dst = path.join(DIST_DIR, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, body);
        uploadedCount++;
        uploadedBytes += body.length;
        if (uploadedCount % 25 === 0 || uploadedCount === jobs.length) {
          console.log(`  Baked ${uploadedCount}/${jobs.length} (${(uploadedBytes / 1024 / 1024).toFixed(2)} MB)`);
        }
        res.writeHead(200);
        res.end('OK');
        return;
      }
      if (url.pathname === '/__bake-done' && req.method === 'POST') {
        await readBody(req);
        res.writeHead(200);
        res.end('OK');
        resolveDone({ uploadedCount, uploadedBytes });
        return;
      }
      if (url.pathname === '/__bake-error' && req.method === 'POST') {
        const msg = (await readBody(req)).toString('utf8');
        res.writeHead(200);
        res.end('OK');
        rejectDone(new Error('Browser baker error: ' + msg));
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      rejectDone(err);
      if (!res.headersSent) {
        res.writeHead(500);
        res.end(String(err));
      }
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'infalsus-bake-'));
  let chrome = null;
  let timer = null;

  try {
    chrome = spawn(
      CHROME_PATH,
      [
        '--headless=new',
        '--use-angle=d3d11',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        `--user-data-dir=${profileDir}`,
        `http://127.0.0.1:${port}/__bake`,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let stderrTail = '';
    chrome.stderr.on('data', (d) => {
      stderrTail = (stderrTail + d.toString('utf8')).slice(-2000);
    });
    chrome.on('error', (err) => rejectDone(new Error('Chrome spawn error: ' + err.message)));

    timer = setTimeout(() => {
      rejectDone(new Error(`Bake timed out after 120s (uploaded ${uploadedCount}/${jobs.length}). stderr:\n${stderrTail}`));
    }, 120000);

    return await donePromise;
  } finally {
    if (timer) clearTimeout(timer);
    if (chrome && !chrome.killed) {
      try { chrome.kill('SIGKILL'); } catch {}
    }
    server.close();
    // Wait briefly so Chrome releases file locks on temp profile
    await new Promise((r) => setTimeout(r, 400));
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

(async () => {
  console.log('[build-static] Preparing dist/...');
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  for (const sub of [
    'assets/fonts',
    'assets/textures/chars',
    'assets/textures/cards',
    'assets/textures/songs',
    'assets/textures/bg',
    'css',
    'js',
  ]) {
    fs.mkdirSync(path.join(DIST_DIR, sub), { recursive: true });
  }

  // 1. Copy fonts
  let fontBytes = 0;
  for (const f of ['Supreme-Regular.otf', 'Supreme-Medium.otf', 'Supreme-Bold.otf']) {
    const buf = getFontBuffer(f);
    fs.writeFileSync(path.join(DIST_DIR, 'assets', 'fonts', f), buf);
    fontBytes += buf.length;
  }
  console.log(`[build-static] Copied 3 Supreme fonts (${(fontBytes / 1024).toFixed(1)} KB)`);

  // 2. Load game data & bake textures via headless Chrome WebGL2
  const gd = getGameData();
  const jobs = buildJobs(gd);
  console.log(`[build-static] Baking ${jobs.length} WebP textures via headless Chrome...`);
  const { uploadedCount, uploadedBytes } = await runBake(jobs);

  // Verify every single file exists and is valid WebP
  for (const job of jobs) {
    const fp = path.join(DIST_DIR, job.outRel);
    if (!fs.existsSync(fp)) throw new Error('Missing baked file: ' + fp);
    const hdr = Buffer.alloc(12);
    const fd = fs.openSync(fp, 'r');
    fs.readSync(fd, hdr, 0, 12, 0);
    fs.closeSync(fd);
    if (!isWebpBuffer(hdr)) throw new Error('Invalid WebP header in ' + fp);
  }
  console.log(
    `[build-static] Verified ${uploadedCount} WebP textures (${(uploadedBytes / 1024 / 1024).toFixed(2)} MB total)`
  );

  // 3. Static gamedata.json, frontend files, vercel.json
  const gdSize = writeStaticGameData(gd);
  copyStaticFrontend();
  writeVercelJson();
  console.log(`[build-static] Wrote assets/gamedata.json (${(gdSize / 1024).toFixed(1)} KB), frontend, and vercel.json`);

  // Total dist size summary
  let totalFiles = 0;
  let totalBytes = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(fp);
      else {
        totalFiles++;
        totalBytes += fs.statSync(fp).size;
      }
    }
  };
  walk(DIST_DIR);
  console.log(`[build-static] DONE! dist/ contains ${totalFiles} files (${(totalBytes / 1024 / 1024).toFixed(2)} MB)`);
})().catch((err) => {
  console.error('[build-static] FAILED:', err);
  process.exit(1);
});
