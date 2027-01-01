'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { getGameData, getFontBuffer, getTexture } = require('./lib/unityAssets');

const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_PORT = Number(process.env.PORT) || 3971;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
};

function getSaveBaseDir() {
  const userProfile = process.env.USERPROFILE || 'C:\\Users\\quan';
  return path.join(userProfile, 'AppData', 'LocalLow', 'lowiro', 'infalsus');
}

function isPathInsideBase(targetPath) {
  const base = path.resolve(getSaveBaseDir()).toLowerCase();
  const resolved = path.resolve(targetPath).toLowerCase();
  return resolved.startsWith(base + path.sep);
}

function isGameRunning() {
  try {
    const out = execFileSync(
      'tasklist',
      ['/FI', 'IMAGENAME eq infalsus.exe', '/NH'],
      { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    return /infalsus\.exe/i.test(out);
  } catch {
    return false;
  }
}

function discoverLocalSaves() {
  const base = getSaveBaseDir();
  const results = [];
  if (!fs.existsSync(base)) return results;
  try {
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const relDir = path.join(base, entry.name, 'release');
      if (!fs.existsSync(relDir)) continue;
      for (const f of fs.readdirSync(relDir)) {
        if (/^savestate_V6\.sav$/i.test(f)) {
          const fp = path.join(relDir, f);
          const st = fs.statSync(fp);
          results.push({
            steamId: entry.name,
            fileName: f,
            path: fp,
            size: st.size,
            mtime: st.mtime.toISOString(),
            hasBackup: fs.existsSync(fp + '.bak'),
          });
        }
      }
    }
  } catch {
    // ignore permission errors in sandbox
  }
  return results;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      // API: Game Data
      if (pathname === '/api/gamedata' && req.method === 'GET') {
        const data = getGameData();
        sendJson(res, 200, data);
        return;
      }

      // API: Texture stream (BC7/DXT5/RGBA32 mip0)
      if (pathname === '/api/texture' && req.method === 'GET') {
        const key = url.searchParams.get('key');
        if (!key || (!key.startsWith('release/') && !key.startsWith('char/'))) {
          res.writeHead(400);
          res.end('Invalid key');
          return;
        }
        const tex = getTexture(key);
        if (!tex) {
          res.writeHead(404);
          res.end('Texture not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'X-Tex-Width': String(tex.width),
          'X-Tex-Height': String(tex.height),
          'X-Tex-Format': String(tex.format),
          'X-Tex-Aspect': tex.aspect || '',
          'X-Tex-Trim': tex.trimAlpha ? '1' : '0',
          'Cache-Control': 'public, max-age=3600',
        });
        res.end(tex.data);
        return;
      }

      // API: Discover local save files & running state
      if (pathname === '/api/local-saves' && req.method === 'GET') {
        sendJson(res, 200, {
          saves: discoverLocalSaves(),
          gameRunning: isGameRunning(),
        });
        return;
      }

      // API: Load local save file
      if (pathname === '/api/local-save' && req.method === 'GET') {
        const target = url.searchParams.get('path');
        if (!target || !isPathInsideBase(target) || !/^savestate_V6\.sav$/i.test(path.basename(target))) {
          sendJson(res, 403, { error: 'Invalid save file path.' });
          return;
        }
        if (!fs.existsSync(target)) {
          sendJson(res, 404, { error: 'Save file not found.' });
          return;
        }
        const buf = fs.readFileSync(target);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'X-Save-Name': path.basename(target),
          'X-Game-Running': isGameRunning() ? '1' : '0',
          'Cache-Control': 'no-store',
        });
        res.end(buf);
        return;
      }

      // API: Save local save file (with auto backup + running process guard)
      if (pathname === '/api/local-save' && req.method === 'POST') {
        const target = url.searchParams.get('path');
        if (!target || !isPathInsideBase(target) || !/^savestate_V6\.sav$/i.test(path.basename(target))) {
          sendJson(res, 403, { error: 'Invalid save file path.' });
          return;
        }
        if (isGameRunning()) {
          sendJson(res, 409, {
            error: 'In Falsus (infalsus.exe) is currently running! Please exit the game before overwriting the save file.',
          });
          return;
        }
        const body = await readRequestBody(req);
        if (body.length < 100 || body[0] !== 0x0a) {
          sendJson(res, 400, {
            error: `Invalid save data payload (length=${body.length}, header=0x${body[0]?.toString(16)}).`,
          });
          return;
        }
        if (fs.existsSync(target)) {
          const origBak = target + '.bak';
          if (!fs.existsSync(origBak)) {
            fs.copyFileSync(target, origBak);
          }
          fs.copyFileSync(target, target + '.prev.bak');
        }
        const tmpPath = target + '.tmp';
        fs.writeFileSync(tmpPath, body);
        fs.renameSync(tmpPath, target);
        sendJson(res, 200, {
          ok: true,
          path: target,
          size: body.length,
          backup: target + '.bak',
          rollingBackup: target + '.prev.bak',
          savedAt: new Date().toISOString(),
        });
        return;
      }

      // Extracted Supreme OTF fonts
      if (pathname.startsWith('/assets/fonts/') && req.method === 'GET') {
        const fontFile = path.basename(pathname);
        const buf = getFontBuffer(fontFile);
        if (!buf) {
          res.writeHead(404);
          res.end('Font not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'font/otf',
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(buf);
        return;
      }

      // Static files in public/
      let rel = pathname === '/' ? '/index.html' : pathname;
      const safePath = path.normalize(path.join(PUBLIC_DIR, rel));
      if (!safePath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
        const ext = path.extname(safePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(safePath).pipe(res);
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      console.error('Server error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: err.message || 'Internal Server Error' });
      }
    }
  });
}

if (require.main === module) {
  // Warm up game data & font cache on startup
  try {
    const data = getGameData();
    console.log(
      `[In Falsus] Loaded game data: ${data.recipes.length} recipes, ${data.songs.length} songs, ${data.storyIds.length} stories, ${data.encounters.length} encounters`
    );
  } catch (err) {
    console.error('[In Falsus] Warning loading game data:', err.message);
  }

  const server = createServer();
  server.listen(DEFAULT_PORT, '127.0.0.1', () => {
    console.log(`\n  ✦ In Falsus Save Editor running at http://localhost:${DEFAULT_PORT}\n`);
  });
}

module.exports = { createServer };
