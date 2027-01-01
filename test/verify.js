'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { pathToFileURL } = require('url');
const { getGameData, getFontBuffer, getTexture } = require('../lib/unityAssets');
const { createServer } = require('../server');

const ROOT = path.join(__dirname, '..');
const ORIG_SAVE =
  'C:\\Users\\quan\\.gemini\\antigravity\\brain\\8461e76d-170b-439f-8300-e920c1f4b3a6\\scratch\\savestate_V6.sav.orig';

function httpGet(port, urlPath) {
  return new Promise((resolve, reject) => {
    http
      .get({ hostname: '127.0.0.1', port, path: urlPath }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      })
      .on('error', reject);
  });
}

function assertCleanTex(key, expectedW, expectedH, expectedBytes) {
  const t = getTexture(key);
  if (!t) throw new Error(`Texture missing: ${key}`);
  if (expectedW && t.width !== expectedW) throw new Error(`${key}: width ${t.width} !== ${expectedW}`);
  if (expectedH && t.height !== expectedH) throw new Error(`${key}: height ${t.height} !== ${expectedH}`);
  if (expectedBytes && t.data.length !== expectedBytes) {
    throw new Error(`${key}: bytes ${t.data.length} !== ${expectedBytes}`);
  }
  const head = t.data.subarray(0, 64).toString('latin1');
  if (head.includes('archive:/')) {
    throw new Error(`${key}: corrupted header! Starts with archive:/ StreamingInfo instead of .resS pixels!`);
  }
  console.log(`OK texture ${key}: ${t.width}x${t.height} fmt=${t.format} bytes=${t.data.length}`);
}

(async () => {
  // 1. Fonts
  for (const f of ['Supreme-Regular.otf', 'Supreme-Medium.otf', 'Supreme-Bold.otf']) {
    const buf = getFontBuffer(f);
    if (!buf || buf.subarray(0, 4).toString('ascii') !== 'OTTO') {
      throw new Error(`Font failed: ${f}`);
    }
    console.log(`OK font ${f}: ${buf.length} bytes`);
  }

  // 2. Game data, Act categorization, and clean names
  const gd = getGameData();
  console.log('OK gameData:', {
    acts: gd.acts.length,
    recipes: gd.recipes.length,
    songs: gd.songs.length,
    stories: gd.stories.length,
    packs: gd.packs.length,
    encounters: gd.encounters.length,
    iotas: gd.iotas.length,
  });
  if (gd.recipes.length !== 42) throw new Error(`Expected 42 recipes, got ${gd.recipes.length}`);
  if (gd.songs.length !== 91) throw new Error(`Expected 91 songs, got ${gd.songs.length}`);
  if (gd.storyIds.length !== 236 || gd.stories.length !== 236) {
    throw new Error(`Expected 236 stories, got ${gd.stories.length}`);
  }
  if (gd.packs.length < 9) throw new Error(`Expected >=9 packs, got ${gd.packs.length}`);

  // Act distribution check
  const actCounts = {};
  for (const st of gd.stories) actCounts[st.act] = (actCounts[st.act] || 0) + 1;
  console.log('OK story counts by Act:', actCounts);
  if (
    actCounts['act-1'] !== 51 ||
    actCounts['act-2'] !== 48 ||
    actCounts['act-2b'] !== 36 ||
    actCounts['act-3'] !== 38 ||
    actCounts['act-4'] !== 60 ||
    actCounts['act-4b'] !== 3
  ) {
    throw new Error(`Unexpected story Act distribution: ${JSON.stringify(actCounts)}`);
  }

  // Clean encounters check
  if (gd.encounters.length !== 76) {
    throw new Error(`Expected 76 playable encounters, got ${gd.encounters.length}`);
  }
  for (const e of gd.encounters) {
    if (!e.code || !e.title || !e.act) throw new Error(`Incomplete encounter: ${JSON.stringify(e)}`);
    if (/^(zzz-|demo-)/i.test(e.code) || /^(zzz-|demo-)/i.test(e.slug) || /^AARC/i.test(e.title)) {
      throw new Error(`Dummy encounter leaked: ${JSON.stringify(e)}`);
    }
    if (e.title === e.code) throw new Error(`Encounter title equals raw code: ${JSON.stringify(e)}`);
  }
  const encActCounts = {};
  for (const e of gd.encounters) encActCounts[e.act] = (encActCounts[e.act] || 0) + 1;
  console.log('OK encounter counts by Act:', encActCounts);

  // Song & Pack title checks
  const tokonagi = gd.songs.find((s) => s.base === 'tokonagi');
  if (!tokonagi || tokonagi.title !== 'Tokonagi [▓]') {
    throw new Error(`Unexpected tokonagi title: ${tokonagi && tokonagi.title}`);
  }
  const tutSongs = gd.songs.filter((s) => s.base.startsWith('tutorial'));
  const tutTitles = new Set(tutSongs.map((s) => s.title));
  if (tutTitles.size !== tutSongs.length) {
    throw new Error(`Duplicate tutorial song titles: ${JSON.stringify(tutSongs.map((s) => s.title))}`);
  }
  for (const s of gd.songs) {
    if (/\n/.test(s.title) || /\n/.test(s.artist)) throw new Error(`Newline in song: ${s.base}`);
  }
  for (const p of gd.packs) {
    if (/\n/.test(p.name)) throw new Error(`Newline in pack: ${p.slug}`);
  }
  console.log('OK song & pack titles clean (including Tokonagi [▓] and distinct tutorial Albedo variants)');

  // 3. Textures — verify genuine standing character illustrations + ALL 42 vertical card arts + ALL 91 song jackets
  const expectedChars = [
    ['Nia', 2048, 2048, 12],
    ['Mei', 2048, 2048, 12],
    ['Ayame', 4096, 4096, 25],
    ['Iris', 4096, 4096, 25],
    ['Story', 4096, 4096, 25],
  ];
  for (let i = 0; i < expectedChars.length; i++) {
    const [name, ew, eh, efmt] = expectedChars[i];
    const ch = gd.characters[i];
    if (!ch.artKey.startsWith('char/')) {
      throw new Error(`Character ${name} still using non-char artKey: ${ch.artKey}`);
    }
    if (ch.artKey.includes('cardart')) {
      throw new Error(`Character ${name} still using cardart!`);
    }
    const t = getTexture(ch.artKey);
    if (!t || t.width !== ew || t.height !== eh || t.format !== efmt) {
      throw new Error(`Character ${name} texture mismatch: ${t && JSON.stringify({ w: t.width, h: t.height, fmt: t.format })}`);
    }
    if (t.aspect !== '6500/8186' || !t.trimAlpha) {
      throw new Error(`Character ${name} missing standing aspect/trim metadata: ${t.aspect}, ${t.trimAlpha}`);
    }
    if (t.data.subarray(0, 64).toString('latin1').includes('archive:/')) {
      throw new Error(`Character ${name} corrupted header!`);
    }
    console.log(`OK char sprite ${name} (${ch.artKey}): ${t.width}x${t.height} fmt=${t.format} aspect=${t.aspect} trim=${t.trimAlpha}`);
  }

  assertCleanTex('release/if-gamedata/assets/cardart/1-1-n.mat', 1024, 2048, 2097152);
  assertCleanTex('release/if-gamedata/assets/cardart/1-1-n_small.mat', 512, 512, 262144);
  assertCleanTex('release/if-gamedata/songs/bethere.png', null, null, null);
  assertCleanTex('release/if-gamedata/songs/bethere_small.png', 256, 256, 65536);
  assertCleanTex('release/sp-story/assets/bg/workshop.png', 4096, 2048, 8388608);

  for (const r of gd.recipes) {
    const t = getTexture(r.cardArtKey);
    if (!t || t.width !== 1024 || t.height !== 2048 || t.format !== 25) {
      throw new Error(`Card art not full-res vertical: ${r.cardArtKey}`);
    }
    if (t.aspect !== '19/30') {
      throw new Error(`Card art missing 19/30 aspect: ${r.cardArtKey} => ${t.aspect}`);
    }
    if (t.data.subarray(0, 64).toString('latin1').includes('archive:/')) {
      throw new Error(`Card art failed/corrupted: ${r.cardArtKey}`);
    }
  }
  for (const s of gd.songs) {
    const t = getTexture(s.jacketKey);
    if (!t || t.data.subarray(0, 64).toString('latin1').includes('archive:/')) {
      throw new Error(`Song jacket failed/corrupted: ${s.jacketKey}`);
    }
  }
  console.log('OK ALL 5 standing char sprites, ALL 42 vertical 19:30 card arts, and ALL 91 song jackets verified clean');

  // 4. WebGL shader & 100% English localization check
  const bc7Src = fs.readFileSync(path.join(ROOT, 'public', 'js', 'bc7-webgl.js'), 'utf8');
  if (bc7Src.includes('1.0 - a_uv.y')) throw new Error('bc7-webgl.js still flips V upside-down!');
  if (!bc7Src.includes('v_uv = a_uv;')) throw new Error('bc7-webgl.js missing v_uv = a_uv;');
  if (bc7Src.includes('image/webp')) throw new Error('bc7-webgl.js still uses lossy image/webp!');
  console.log('OK bc7-webgl.js orientation (v_uv = a_uv) and lossless PNG output verified');

  const viRegex = /[À-ÖØ-öø-ỹĂăĐđĨĩŨũƠơƯưẠ-ỹ]/u;
  const filesToCheck = [
    'public/index.html',
    'public/js/app.js',
    'public/js/memorypack.js',
    'public/js/bc7-webgl.js',
    'public/css/infalsus.css',
    'server.js',
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (viRegex.test(lines[i])) {
        throw new Error(`Vietnamese characters found in ${rel}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }
  console.log('OK 100% English check passed (0 Vietnamese characters in public/ and server.js)');

  // Header branding check
  const indexHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  if (!indexHtml.includes('IN FALSUS <span>SAVE EDITOR</span>')) {
    throw new Error('Header missing IN FALSUS <span>SAVE EDITOR</span>');
  }
  if (indexHtml.includes('LOWIRO // MINDSCAPE TERMINAL') || /SAVE ARCHITECT/i.test(indexHtml)) {
    throw new Error('Old eyebrow line or SAVE ARCHITECT text still present in index.html');
  }
  console.log('OK header branding updated to IN FALSUS SAVE EDITOR (eyebrow removed)');

  // 5. Lossless 0-byte-diff round-trip
  const mp = await import(pathToFileURL(path.join(ROOT, 'public', 'js', 'memorypack.js')).href);
  const origBuf = fs.readFileSync(ORIG_SAVE);
  if (origBuf.length !== 234849) throw new Error(`Expected orig 234849 bytes, got ${origBuf.length}`);

  const save = mp.parseSave(new Uint8Array(origBuf));
  const roundTrip = Buffer.from(mp.serializeSave(save));
  if (Buffer.compare(origBuf, roundTrip) !== 0) {
    let firstDiff = -1;
    let diffCount = 0;
    const minL = Math.min(origBuf.length, roundTrip.length);
    for (let i = 0; i < minL; i++) {
      if (origBuf[i] !== roundTrip[i]) {
        if (firstDiff < 0) firstDiff = i;
        diffCount++;
      }
    }
    throw new Error(
      `Round-trip NOT lossless! origLen=${origBuf.length}, rtLen=${roundTrip.length}, diffCount=${diffCount}, firstDiff=${firstDiff}`
    );
  }
  console.log(`OK lossless round-trip: 0 byte differences (${roundTrip.length} bytes)`);

  // 6. Dive Records auto-sync, song toggle, per-Act helpers + full unlockAllEverything verification
  const origSummary = mp.computeSaveSummary(save, gd);
  if (origSummary.unlockedSongsStory !== 91 || origSummary.unlockedSongsArcade !== 75) {
    throw new Error(
      `Expected orig Story/Dive songs 91/75, got ${origSummary.unlockedSongsStory}/${origSummary.unlockedSongsArcade}`
    );
  }
  const singleStorySong = gd.songs.find((s) => s.unlockStoryIds.length === 1 && !s.isDive && s.base === 'alterededge');
  if (!singleStorySong) throw new Error('Could not locate alterededge test song');
  mp.setSongStoryUnlocked(save, gd, singleStorySong.id, false);
  const toggledOff = mp.computeSaveSummary(save, gd);
  if (toggledOff.unlockedSongsStory !== 90 || toggledOff.unlockedSongsArcade !== 74) {
    throw new Error(`Expected toggled-off 90/74, got ${toggledOff.unlockedSongsStory}/${toggledOff.unlockedSongsArcade}`);
  }
  mp.setSongStoryUnlocked(save, gd, singleStorySong.id, true);
  const toggledOn = mp.computeSaveSummary(save, gd);
  if (toggledOn.unlockedSongsStory !== 91 || toggledOn.unlockedSongsArcade !== 75) {
    throw new Error(`Expected toggled-on 91/75, got ${toggledOn.unlockedSongsStory}/${toggledOn.unlockedSongsArcade}`);
  }
  mp.unlockDiveBossSongs(save, gd);
  const afterDiveBoss = mp.computeSaveSummary(save, gd);
  if (afterDiveBoss.unlockedSongsArcade !== 91) {
    throw new Error(`Expected 91 Dive songs after unlockDiveBossSongs, got ${afterDiveBoss.unlockedSongsArcade}`);
  }
  console.log('OK Dive Records auto-sync (75/91 -> toggle 74 -> restore 75 -> boss unlock 91/91)');

  const origGrRaw = Buffer.from(save.gameResults.raw);
  mp.unlockStoriesByAct(save, gd, 'act-1', true);
  mp.clearEncountersByAct(save, gd, 'act-1');
  const midSummary = mp.computeSaveSummary(save, gd);
  if (midSummary.readStories < 51) throw new Error(`Expected >=51 read stories after Act I unlock, got ${midSummary.readStories}`);
  if (midSummary.clearedEncounters < encActCounts['act-1']) {
    throw new Error(`Expected >=${encActCounts['act-1']} cleared encounters after Act I clear, got ${midSummary.clearedEncounters}`);
  }
  mp.setStoryRead(save, gd.stories[0].id, false);
  mp.setStoryRead(save, gd.stories[0].id, true);

  mp.unlockAllEverything(save, gd);
  mp.boostIotas(save, gd, { potency: 120, count: 50, unlockAll40: true });
  mp.boostAllCards(save, { power: 9999, fortitude: 9999, makeSR: true });

  const modifiedBytes = mp.serializeSave(save);
  const reparsed = mp.parseSave(modifiedBytes);
  const summary = mp.computeSaveSummary(reparsed, gd);
  console.log('OK unlockAllEverything summary:', summary);

  if (summary.readStories !== 236) throw new Error(`Expected 236 read stories, got ${summary.readStories}`);
  if (summary.unlockedSongsStory !== 91 || summary.unlockedSongsArcade !== 91) {
    throw new Error(`Expected 91/91 unlocked songs, got ${summary.unlockedSongsStory}/${summary.unlockedSongsArcade}`);
  }
  if (summary.clearedEncounters !== 76) {
    throw new Error(`Expected 76 cleared encounters, got ${summary.clearedEncounters}`);
  }
  if (summary.completedChals !== summary.totalChals) {
    throw new Error(`Expected all mastery completed, got ${summary.completedChals}/${summary.totalChals}`);
  }
  if (summary.discovered100 !== 42) {
    throw new Error(`Expected 42 100%-discovered recipes, got ${summary.discovered100}`);
  }
  if (summary.arcadeCurrency !== 500) {
    throw new Error(`Expected 500 arcade currency, got ${summary.arcadeCurrency}`);
  }
  if (Buffer.compare(origGrRaw, Buffer.from(reparsed.gameResults.raw)) !== 0) {
    throw new Error('GameResults raw bytes changed!');
  }
  if (reparsed.gameResults.highscoresSummary.length !== 88 || reparsed.gameResults.historyCount !== 121) {
    throw new Error('GameResults counts changed!');
  }
  console.log('OK GameResults B50 bytes 100% preserved (88 highscores, 121 history)');

  // 7. Ephemeral HTTP server probe
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    for (const p of [
      '/',
      '/api/gamedata',
      '/assets/fonts/Supreme-Bold.otf',
      '/api/texture?key=char/Nia_UIcharacterillust',
      '/api/texture?key=release/if-gamedata/assets/cardart/4-2-n.mat',
      '/api/texture?key=release/if-gamedata/songs/bethere.png',
    ]) {
      const r = await httpGet(port, p);
      if (r.status !== 200 || r.body.length === 0) {
        throw new Error(`HTTP probe failed for ${p}: status=${r.status}, len=${r.body.length}`);
      }
      if (p.includes('Nia_UIcharacterillust')) {
        if (r.headers['x-tex-format'] !== '12' || r.headers['x-tex-aspect'] !== '6500/8186' || r.headers['x-tex-trim'] !== '1') {
          throw new Error(`Bad Nia headers: ${JSON.stringify(r.headers)}`);
        }
      }
      if (p.includes('4-2-n.mat')) {
        if (r.headers['x-tex-aspect'] !== '19/30') {
          throw new Error(`Bad card aspect header: ${JSON.stringify(r.headers)}`);
        }
      }
      console.log(`OK HTTP ${r.status} ${p}: ${r.body.length} bytes (aspect=${r.headers['x-tex-aspect'] || '-'}, trim=${r.headers['x-tex-trim'] || '-'})`);
    }
  } finally {
    server.close();
  }

  console.log('\nALL VERIFICATION TESTS PASSED!');
})().catch((err) => {
  console.error('VERIFY FAILED:', err);
  process.exit(1);
});
