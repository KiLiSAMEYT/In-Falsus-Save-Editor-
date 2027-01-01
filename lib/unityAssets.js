'use strict';

const fs = require('fs');
const path = require('path');

const GAME_DIR =
  process.env.INFALSUS_DIR ||
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\In Falsus';
const DATA_DIR = path.join(GAME_DIR, 'infalsus_Data');
const BUNDLES_DIR = path.join(DATA_DIR, 'StreamingAssets', 'aa', 'StandaloneWindows64');
const SHARED_ASSETS_0 = path.join(DATA_DIR, 'sharedassets0.assets');
const CACHE_DIR = path.join(__dirname, '..', 'cache');
const BUNDLE_INDEX_CACHE = path.join(CACHE_DIR, 'bundle-index.json');

const FONT_DEFS = {
  'Supreme-Medium.otf': { offset: 117028, length: 14064 },
  'Supreme-Bold.otf': { offset: 7175792, length: 14116 },
  'Supreme-Regular.otf': { offset: 7190004, length: 14128 },
};

const KNOWN_BUNDLES = {
  recipeSpec: '4475eefaaa1421447cfcff435f6c9438.bundle',
  rewardData: '9e8b333cf399a2a090d9e75d0b9279cb.bundle',
  packData: 'bed28311ab772917803b474d1391dfd9.bundle',
  storyDetails: '855ae3d97473b11f6a8250c44b7bfd42.bundle',
  encounterDetails: '7eb02676ef9b125cd1e80d7959fb5659.bundle',
  songData: 'e3b2450f017d7db0f80e1eda47fe41ff.bundle',
  dynamicStrings: 'c53448da420855e62fbf5441f9af6c61.bundle',
};

const ACTS = [
  { id: 'act-1', code: 'I', label: 'Act I', title: 'The First Lie', dateSpan: 'Aug 27 – Sep 5' },
  { id: 'act-2', code: 'II', label: 'Act II', title: 'A Past Best Untold', dateSpan: 'Sep 6 – Sep 26' },
  { id: 'act-2b', code: 'II.5', label: 'Act II.5', title: 'Every Moment', dateSpan: 'Sep 27 – Nov 2' },
  { id: 'act-3', code: 'III', label: 'Act III', title: "Heaven's Chains", dateSpan: 'Nov 3 – Nov 6' },
  { id: 'act-4', code: 'IV', label: 'Act IV', title: 'The Hand of Calamity', dateSpan: 'Nov 9 – Jan 6' },
  { id: 'act-4b', code: 'EP', label: 'Epilogue', title: 'Graduation', dateSpan: 'Jan 23 – Jun 20' },
];

const ACT_MAP = new Map(ACTS.map((a, i) => [a.id, { ...a, order: i }]));

const MONTH_SHORT = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TIME_SLOT_NAMES = [
  'Midnight',
  'Dawn',
  'Morning',
  'Midday',
  'Afternoon',
  'Evening',
  'Night',
  'Late Night',
  'Late Dusk',
];
const POV_MAP = {
  0: 'Nia',
  1: 'Mei',
  2: 'Ayame',
  3: 'Iris',
  4: 'Story',
  14: 'Ensemble',
};

function actFromPrefix(codeStr) {
  if (!codeStr) return 'act-1';
  if (codeStr.startsWith('4b-')) return 'act-4b';
  if (codeStr.startsWith('4-')) return 'act-4';
  if (codeStr.startsWith('3-')) return 'act-3';
  if (codeStr.startsWith('2b-')) return 'act-2b';
  if (codeStr.startsWith('2-')) return 'act-2';
  return 'act-1';
}

function cleanText(s) {
  return String(s || '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatOpponentTitle(opp) {
  const s = cleanText(opp);
  if (!s || s === '-') return '';
  if (s === '???') return 'Unknown (???)';
  return s
    .split(/\s+/)
    .map((w) => {
      if (w.length <= 2 && w === 'IO') return 'Io';
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(' ');
}

const CHAR_NAMES = ['Nia', 'Mei', 'Ayame', 'Iris', 'Story'];
const CHAR_ILLUST_SPECS = [
  { key: 'char/Nia_UIcharacterillust', bundle: 'dfb8daa750a6288097b3a33693edac9c.bundle', texName: 'Nia_UIcharacterillust' },
  { key: 'char/Mei_UIcharacterillust', bundle: '06fa174d89f09f1a77f945a147351209.bundle', texName: 'Mei_UIcharacterillust' },
  { key: 'char/Ayame_UIcharacterillust', bundle: '36a45a923d3fdbdd1cd12b6cf592d801.bundle', texName: 'Ayame_UIcharacterillust' },
  { key: 'char/Iris_UI_characterillust', bundle: '97652a59fa201f88cf76d9cebd47eeca.bundle', texName: 'Iris_UI_characterillust' },
  { key: 'char/Story_UIcharacterillust', bundle: 'f7c1bf44f65a554ed3c26d21505e979e.bundle', texName: 'Story_UIcharacterillust' },
];
const CHAR_ILLUST_BY_KEY = new Map(CHAR_ILLUST_SPECS.map((s) => [s.key, s]));

const BASE_CHAR_SKILLS = [
  [1, 0, 3, 0, 0, 0, 0], // Nia
  [1, 0, 2, 0, 0, 0, 0], // Mei
  [1, 0, 3, 0, 0, 0, 0], // Ayame
  [1, 0, 3, 0, 0, 0, 0], // Iris
  [1, 0, 8, 0, 1, 0, 0], // Story
];

const CHAR_SKILL_NAMES = [
  'Infusion',
  'Synesthesia',
  'ExpandedIotaLimit',
  'OutOfBoundsTolerance',
  'OverlapTolerance',
  'DisconnectionTolerance',
  'AugmentResolve',
];

const GLOBAL_SKILL_NAMES = [
  'DiscoveryBoost',
  'IntuitionBoost',
  'CardInventoryExpansion',
  'IotaRetrievalBoost',
  'IotaStackBoost',
  'IotaPotencyBoost',
  'IotaPotencyMaximization',
];

let cachedGameData = null;
let cachedBundleIndex = null;
const textureCache = new Map();
const MAX_TEXTURE_CACHE = 256;

function lz4Block(src, outLen) {
  const dst = Buffer.alloc(outLen);
  let s = 0;
  let d = 0;
  while (s < src.length && d < outLen) {
    const tok = src[s++];
    let lit = tok >> 4;
    if (lit === 15) {
      let b;
      do {
        b = src[s++];
        lit += b;
      } while (b === 255);
    }
    const copyLen = Math.min(lit, src.length - s, outLen - d);
    src.copy(dst, d, s, s + copyLen);
    s += lit;
    d += copyLen;
    if (s >= src.length || d >= outLen) break;
    if (s + 2 > src.length) break;
    const off = src.readUInt16LE(s);
    s += 2;
    let mat = (tok & 15) + 4;
    if ((tok & 15) === 15) {
      let b;
      do {
        b = src[s++];
        mat += b;
      } while (b === 255);
    }
    let mpos = d - off;
    if (mpos < 0) break;
    for (let i = 0; i < mat && d < outLen; i++) {
      dst[d++] = dst[mpos++];
    }
  }
  return dst;
}

function parseBundleHeader(b) {
  let pos = 0;
  const rs = () => {
    const e = b.indexOf(0, pos);
    pos = e + 1;
  };
  rs(); // signature UnityFS
  pos += 4; // format version
  rs(); // unity version
  rs(); // unity revision
  pos += 8; // totalSize
  const cInfo = b.readUInt32BE(pos);
  const uInfo = b.readUInt32BE(pos + 4);
  const flags = b.readUInt32BE(pos + 8);
  pos += 12;
  if (flags & 0x200) pos = (pos + 15) & ~15;
  const info =
    (flags & 0x3f) >= 2
      ? lz4Block(b.subarray(pos, pos + cInfo), uInfo)
      : b.subarray(pos, pos + cInfo);
  pos += cInfo;
  if (flags & 0x200) pos = (pos + 15) & ~15;
  let ip = 16;
  const bc = info.readUInt32BE(ip);
  ip += 4;
  const blocks = [];
  for (let i = 0; i < bc; i++) {
    blocks.push({
      u: info.readUInt32BE(ip),
      c: info.readUInt32BE(ip + 4),
      f: info.readUInt16BE(ip + 8),
    });
    ip += 10;
  }
  const nc = info.readUInt32BE(ip);
  ip += 4;
  const nodes = [];
  for (let i = 0; i < nc; i++) {
    const offset = Number(info.readBigInt64BE(ip));
    const size = Number(info.readBigInt64BE(ip + 8));
    const nodeFlags = info.readUInt32BE(ip + 16);
    ip += 20;
    const ne = info.indexOf(0, ip);
    const name = info.toString('utf8', ip, ne);
    ip = ne + 1;
    nodes.push({ offset, size, flags: nodeFlags, name });
  }
  return { blocks, nodes, dataStart: pos };
}

function decompBundle(filePath) {
  const b = fs.readFileSync(filePath);
  const { blocks, nodes, dataStart } = parseBundleHeader(b);
  let pos = dataStart;
  const full = Buffer.concat(
    blocks.map((bl) => {
      const c = b.subarray(pos, pos + bl.c);
      pos += bl.c;
      return (bl.f & 0x3f) >= 2 ? lz4Block(c, bl.u) : c;
    })
  );
  return { full, nodes };
}

function ensureFonts() {
  const outDir = path.join(CACHE_DIR, 'fonts');
  fs.mkdirSync(outDir, { recursive: true });
  const fd = fs.openSync(SHARED_ASSETS_0, 'r');
  try {
    for (const [name, def] of Object.entries(FONT_DEFS)) {
      const dst = path.join(outDir, name);
      if (fs.existsSync(dst) && fs.statSync(dst).size === def.length) continue;
      const buf = Buffer.alloc(def.length);
      fs.readSync(fd, buf, 0, def.length, def.offset);
      if (buf.subarray(0, 4).toString('ascii') !== 'OTTO') {
        throw new Error(`Font ${name} at offset ${def.offset} does not start with OTTO`);
      }
      fs.writeFileSync(dst, buf);
    }
  } finally {
    fs.closeSync(fd);
  }
  return outDir;
}

function getFontBuffer(fileName) {
  if (!FONT_DEFS[fileName]) return null;
  const outDir = ensureFonts();
  return fs.readFileSync(path.join(outDir, fileName));
}

function buildBundleIndex() {
  if (cachedBundleIndex) return cachedBundleIndex;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  if (fs.existsSync(BUNDLE_INDEX_CACHE)) {
    try {
      const data = JSON.parse(fs.readFileSync(BUNDLE_INDEX_CACHE, 'utf8'));
      if (data && Object.keys(data).length > 100) {
        cachedBundleIndex = data;
        return cachedBundleIndex;
      }
    } catch {
      // rebuild cache
    }
  }

  const index = {};
  const files = fs.readdirSync(BUNDLES_DIR);
  for (const f of files) {
    if (!f.endsWith('.bundle')) continue;
    const fp = path.join(BUNDLES_DIR, f);
    const fd = fs.openSync(fp, 'r');
    try {
      const hdr = Buffer.alloc(8192);
      const n = fs.readSync(fd, hdr, 0, 8192, 0);
      let p = 0;
      const rs = () => {
        p = hdr.indexOf(0, p) + 1;
      };
      rs();
      p += 4;
      rs();
      rs();
      p += 8;
      if (p + 12 > n) continue;
      const cInfo = hdr.readUInt32BE(p);
      const uInfo = hdr.readUInt32BE(p + 4);
      const flags = hdr.readUInt32BE(p + 8);
      p += 12;
      if (flags & 0x200) p = (p + 15) & ~15;
      if (p + cInfo > n) continue;
      const info =
        (flags & 0x3f) >= 2
          ? lz4Block(hdr.subarray(p, p + cInfo), uInfo)
          : hdr.subarray(p, p + cInfo);
      p += cInfo;
      if (flags & 0x200) p = (p + 15) & ~15;
      if (info.length < 30) continue;
      const u0 = info.readUInt32BE(20);
      const c0 = info.readUInt32BE(24);
      const f0 = info.readUInt16BE(28);
      const b0Comp = Buffer.alloc(c0);
      fs.readSync(fd, b0Comp, 0, c0, p);
      const b0 = (f0 & 0x3f) >= 2 ? lz4Block(b0Comp, u0) : b0Comp;
      const matches = b0.toString('latin1').match(/release\/[A-Za-z0-9_./-]+\.[a-zA-Z0-9]+/gi);
      if (matches) {
        for (const m of matches) {
          index[m] = f;
        }
      }
    } catch {
      // skip unreadable bundle
    } finally {
      fs.closeSync(fd);
    }
  }
  fs.writeFileSync(BUNDLE_INDEX_CACHE, JSON.stringify(index));
  cachedBundleIndex = index;
  return index;
}

function parseDynamicStrings() {
  const { full } = decompBundle(path.join(BUNDLES_DIR, KNOWN_BUNDLES.dynamicStrings));
  let o = full.indexOf(Buffer.from('1400000044796e616d6963537472696e674d617070696e67', 'hex')) + 24;
  const i32 = () => {
    const v = full.readInt32LE(o);
    o += 4;
    return v;
  };
  const str = () => {
    const l = i32();
    const s = full.toString('utf8', o, o + l);
    o += (l + 3) & ~3;
    return s;
  };

  const spec = [
    ['pack', false],
    ['encounter', false],
    ['story', true],
    ['songTitle', false],
    ['songArtist', false],
    ['recipe', false],
    ['iotaTitle', false],
    ['iotaDesc', false],
    ['traitName', false],
    ['traitDesc', false],
    ['cardName', false],
    ['cardIllust', false],
    ['jacketIllust', false],
    ['encOpponent', false],
  ];

  const tables = {};
  for (const [name, isStrId] of spec) {
    const nIds = i32();
    const ids = [];
    for (let i = 0; i < nIds; i++) ids.push(isStrId ? str() : i32());
    const nStrs = i32();
    const idStrs = [];
    for (let i = 0; i < nStrs; i++) idStrs.push(str());
    const nTxt = i32();
    const map = {};
    for (let i = 0; i < nTxt; i++) {
      const en = str();
      const jp = str();
      const kr = str();
      const tc = str();
      const sc = str();
      map[ids[i]] = { idStr: idStrs[i] || '', en, jp, kr, tc, sc };
    }
    tables[name] = map;
  }
  return tables;
}

function hexKey(q, r, s) {
  return `${q},${r},${s}`;
}

function parseRecipeSpec() {
  const { full: buf } = decompBundle(path.join(BUNDLES_DIR, KNOWN_BUNDLES.recipeSpec));
  let o = 8520;
  const i32 = () => {
    const v = buf.readInt32LE(o);
    o += 4;
    return v;
  };
  const i16a = () => {
    const v = buf.readInt16LE(o);
    o += 4;
    return v;
  };
  const u16a = () => {
    const v = buf.readUInt16LE(o);
    o += 4;
    return v;
  };
  const u8a = () => {
    const v = buf[o];
    o += 4;
    return v;
  };
  const str = () => {
    const l = i32();
    const s = buf.toString('utf8', o, o + l);
    o += (l + 3) & ~3;
    return s;
  };
  const readHexCell = () => {
    const col = i32();
    const q = i16a();
    const r = i16a();
    const s = i16a();
    i16a(); // unused
    return { col, q, r, s };
  };

  const nIota = i32();
  const iotas = [];
  for (let i = 0; i < nIota; i++) {
    const idStr = str();
    const id = u16a();
    const size = i32();
    const tier = i32();
    const color = u8a();
    const ns = i32();
    const segments = [];
    for (let k = 0; k < ns; k++) {
      const q = i16a();
      const r = i16a();
      const s = i16a();
      i16a();
      segments.push([q, r, s]);
    }
    if (idStr) {
      iotas.push({ id, idStr, size, tier, color, segments });
    }
  }

  const nRec = i32();
  const recipes = [];
  for (let i = 0; i < nRec; i++) {
    const id = u16a();
    const chrono = i32();
    const idStr = str();
    const isSR = u8a();
    const internalName = str();
    const character = u8a();
    const baseColor = u8a();
    const maxIota = i32();
    const tier = i32();

    const nAll = i32();
    const allSegMap = new Map();
    const allHexes = [];
    for (let k = 0; k < nAll; k++) {
      const c = readHexCell();
      allHexes.push(c);
      allSegMap.set(hexKey(c.q, c.r, c.s), c);
    }

    const nSafe = i32();
    const safeHexes = [];
    for (let k = 0; k < nSafe; k++) {
      const c = readHexCell();
      safeHexes.push([c.q, c.r, c.s]);
    }

    const nBonus = i32();
    const bonusAreaIds = [];
    const bonusHexList = [];
    let bp = 0;
    let bf = 0;
    let rs = 0;
    let re = 0;
    const traits = [];
    for (let b = 0; b < nBonus; b++) {
      const bid = str();
      bonusAreaIds.push(bid);
      const nc = i32();
      for (let k = 0; k < nc; k++) {
        const c = readHexCell();
        bonusHexList.push([c.q, c.r, c.s]);
      }
      const ne = i32();
      for (let e = 0; e < ne; e++) {
        str(); // effect id
        const et = i32();
        const np = i32();
        const ps = [];
        for (let p = 0; p < np; p++) {
          ps.push({ sv: str(), iv: i32(), isStr: u8a(), isInt: u8a() });
        }
        if (et === 3 && ps[0]) bp += ps[0].iv;
        else if (et === 4 && ps[0]) bf += ps[0].iv;
        else if (et === 8 && ps[0]) {
          rs += ps[0].iv;
          re += ps[1] ? ps[1].iv : 0;
        } else if (et === 2 && ps[0]) {
          traits.push(ps[0].iv);
        }
      }
    }

    const nIsl = i32();
    const islandAreaIds = [];
    const islandHexList = [];
    for (let s = 0; s < nIsl; s++) {
      const islId = i32();
      islandAreaIds.push(islId);
      const nc = i32();
      for (let k = 0; k < nc; k++) {
        const c = readHexCell();
        islandHexList.push([c.q, c.r, c.s]);
      }
    }

    const nChal = i32();
    const challenges = [];
    for (let c = 0; c < nChal; c++) {
      challenges.push({
        ci: i32(),
        type: i32(),
        cmp: i32(),
        target: i32(),
        v1: i32(),
        v2: i32(),
      });
    }

    const nRew = i32();
    const rewards = [];
    for (let r = 0; r < nRew; r++) {
      rewards.push({ ci: i32(), rt: i32(), amt: i32() });
    }

    const nSol = i32();
    for (let s = 0; s < nSol; s++) {
      o += 24;
      const nm = i32();
      o += nm * 4;
    }

    const chalAmt = i32();
    if (idStr) {
      // Compute fullRevealedHexes = safe + bonus + island + 1-ring neighbors in allSegMap
      const revMap = new Map();
      const seedList = [...safeHexes, ...bonusHexList, ...islandHexList];
      const dirs = [
        [1, -1, 0],
        [1, 0, -1],
        [0, 1, -1],
        [-1, 1, 0],
        [-1, 0, 1],
        [0, -1, 1],
      ];
      for (const [q, r, s] of seedList) {
        const k = hexKey(q, r, s);
        if (!revMap.has(k)) revMap.set(k, [q, r, s]);
        for (const [dq, dr, ds] of dirs) {
          const nk = hexKey(q + dq, r + dr, s + ds);
          if (!revMap.has(nk) && allSegMap.has(nk)) {
            revMap.set(nk, [q + dq, r + dr, s + ds]);
          }
        }
      }
      recipes.push({
        id,
        chrono,
        idStr,
        isSR: !!isSR,
        internalName,
        character,
        baseColor,
        maxIota,
        tier,
        safeHexes,
        fullRevealedHexes: Array.from(revMap.values()),
        bonusAreaIds,
        islandAreaIds,
        fullBonusStats: { bp, bf, rs, re, traits },
        challenges,
        chalAmt,
        rewards,
        cardArtKey: `release/if-gamedata/assets/cardart/${idStr}_small.mat`,
      });
    }
  }

  recipes.sort((a, b) => a.chrono - b.chrono);
  return { iotas, recipes };
}

function parseSongs() {
  const { full: sd } = decompBundle(path.join(BUNDLES_DIR, KNOWN_BUNDLES.songData));
  let o = sd.indexOf('007d2f885f0fd931ce7621030ff08311fb74f13b') + 40;
  const i32 = () => {
    const v = sd.readInt32LE(o);
    o += 4;
    return v;
  };
  const u16a = () => {
    const v = sd.readUInt16LE(o);
    o += 4;
    return v;
  };
  const u8a = () => {
    const v = sd[o];
    o += 4;
    return v;
  };
  const f32 = () => {
    const v = sd.readFloatLE(o);
    o += 4;
    return v;
  };
  const str = () => {
    const l = i32();
    const s = sd.toString('utf8', o, o + l);
    o += (l + 3) & ~3;
    return s;
  };

  const nSongs = i32();
  const songs = [];
  for (let i = 0; i < nSongs; i++) {
    const id = u16a();
    const base = str();
    const character = u8a();
    const nCharts = i32();
    const charts = [];
    for (let c = 0; c < nCharts; c++) {
      const cid = str();
      const avail = u8a();
      const diff = u8a();
      const nDes = i32();
      for (let d = 0; d < nDes; d++) str();
      str(); // jacketDesigner
      const rating = i32();
      const secInd = str();
      if (avail) charts.push({ cid, diff, rating, level: secInd });
    }
    f32(); // previewStart
    f32(); // previewEnd
    const nLoc = i32();
    for (let l = 0; l < nLoc; l++) str();
    str(); // artistOverride
    i32(); // bg
    const rewardStyle = i32();
    str(); // copyright
    const isDive = !!u8a();
    const diveIdx = i32();
    if (base) {
      songs.push({
        id,
        base,
        character,
        rewardStyle,
        isDive,
        diveIdx,
        charts,
        jacketKey: `release/if-gamedata/songs/${base}.png`,
        jacketSmallKey: `release/if-gamedata/songs/${base}_small.png`,
      });
    }
  }
  return songs;
}

function parsePacks() {
  const { full: pk } = decompBundle(path.join(BUNDLES_DIR, KNOWN_BUNDLES.packData));
  let o = pk.indexOf('007d2f88', pk.indexOf('PackData')) + 40;
  const nPk = pk.readInt32LE(o);
  o += 4;
  const packs = [];
  for (let i = 0; i < nPk; i++) {
    const id = pk.readUInt16LE(o);
    o += 4;
    const sl = pk.readInt32LE(o);
    o += 4;
    const slug = pk.toString('utf8', o, o + sl);
    o += (sl + 3) & ~3;
    const ns = pk.readInt32LE(o);
    o += 4;
    const songIds = [];
    for (let k = 0; k < ns; k++) {
      songIds.push(pk.readUInt16LE(o));
      o += 4;
    }
    const ul = pk.readInt32LE(o);
    o += 4;
    const url = pk.toString('utf8', o, o + ul);
    o += (ul + 3) & ~3;
    if (slug) packs.push({ id, slug, songIds, url });
  }
  return packs;
}

function parseRewards() {
  const { full: rew } = decompBundle(path.join(BUNDLES_DIR, KNOWN_BUNDLES.rewardData));
  let o = rew.indexOf('RewardData\0') + 12 + 44 + 44;
  const nRew = rew.readInt32LE(o);
  o += 4;
  const rewards = [];
  for (let i = 0; i < nRew; i++) {
    const storyId = rew.readUInt32LE(o);
    o += 4;
    const ns = rew.readInt32LE(o);
    o += 4;
    const songIds = [];
    for (let k = 0; k < ns; k++) {
      songIds.push(rew.readUInt16LE(o));
      o += 4;
    }
    const nr = rew.readInt32LE(o);
    o += 4;
    const recipeIds = [];
    for (let k = 0; k < nr; k++) {
      recipeIds.push(rew.readUInt16LE(o));
      o += 4;
    }
    const ne = rew.readInt32LE(o);
    o += 4;
    const encounterIds = [];
    for (let k = 0; k < ne; k++) {
      encounterIds.push(rew.readInt32LE(o));
      o += 4;
    }
    rewards.push({ storyId, songIds, recipeIds, encounterIds });
  }
  return rewards;
}

function parseStoryDetails() {
  const { full: st } = decompBundle(path.join(BUNDLES_DIR, KNOWN_BUNDLES.storyDetails));
  let o = st.indexOf('f4b46f795b0f4d8afcc981fe4e1d70d7ddb856a9') + 40;
  const nTex = st.readInt32LE(o);
  o += 4;
  for (let i = 0; i < nTex; i++) {
    const l = st.readInt32LE(o);
    o += 4 + ((l + 3) & ~3) + 8;
  }
  const nStory = st.readInt32LE(o);
  o += 4;
  const storyIds = [];
  for (let i = 0; i < nStory; i++) {
    storyIds.push(st.readUInt32LE(o));
    o += 12; // id(4) + introVid(4) + canShowClock(4)
  }
  const nUnlReq = st.readInt32LE(o);
  o += 4 + nUnlReq * 8;
  const nSongReq = st.readInt32LE(o);
  o += 4;
  for (let i = 0; i < nSongReq; i++) {
    o += 4;
    const sl = st.readInt32LE(o);
    o += 4 + ((sl + 3) & ~3) + 4;
  }
  const encounterRequirements = [];
  if (o + 4 <= st.length) {
    const nEncReq = st.readInt32LE(o);
    o += 4;
    if (nEncReq >= 0 && nEncReq < 500 && o + nEncReq * 8 <= st.length) {
      for (let i = 0; i < nEncReq; i++) {
        encounterRequirements.push({
          storyId: st.readUInt32LE(o),
          encounterId: st.readInt32LE(o + 4),
        });
        o += 8;
      }
    }
  }
  return { storyIds, encounterRequirements };
}

function parseEncounterDetails() {
  const { full: ed } = decompBundle(path.join(BUNDLES_DIR, KNOWN_BUNDLES.encounterDetails));
  const eo = ed.indexOf('007d2f885f0fd931ce7621030ff08311fb74f13b') + 40;
  const nEncDet = ed.readInt32LE(eo);
  let io = eo + 4 + nEncDet * 660;
  const nIds = ed.readInt32LE(io);
  io += 4;
  const encIdStrs = [];
  for (let i = 0; i < nIds; i++) {
    const l = ed.readInt32LE(io);
    io += 4;
    encIdStrs.push(ed.toString('utf8', io, io + l));
    io += (l + 3) & ~3;
  }

  const details = [];
  for (let i = 0; i < nEncDet; i++) {
    const base = eo + 4 + i * 660;
    const id = ed.readInt32LE(base);
    const battleType = ed.readInt32LE(base + 4);
    const chrono = ed.readInt32LE(base + 8);
    const difficultyRating = ed.readInt32LE(base + 652);
    const scenarioType = ed.readInt32LE(base + 656);
    const code = cleanText(encIdStrs[i]);
    if (id > 0 && code.length > 0) {
      details.push({
        id,
        code,
        battleType,
        chrono,
        difficultyRating,
        scenarioType,
      });
    }
  }
  return details;
}

function actFromStoryIndex(idx) {
  if (idx <= 50) return 'act-1';
  if (idx <= 98) return 'act-2';
  if (idx <= 134) return 'act-2b';
  if (idx <= 172) return 'act-3';
  if (idx <= 232) return 'act-4';
  return 'act-4b';
}

function getGameData() {
  if (cachedGameData) return cachedGameData;

  const bundleIndex = buildBundleIndex();
  const strings = parseDynamicStrings();
  const { iotas, recipes } = parseRecipeSpec();
  const rawSongs = parseSongs();
  const rawPacks = parsePacks();
  const rewards = parseRewards();
  const storyDetails = parseStoryDetails();
  const rawEncounters = parseEncounterDetails();

  // Merge strings onto packs
  const packs = rawPacks.map((pk) => {
    const st = strings.pack[pk.id];
    const name = cleanText(st ? st.en || st.idStr || pk.slug : pk.slug);
    return {
      ...pk,
      name,
      nameJp: cleanText(st ? st.jp : ''),
    };
  });

  const songPackMap = new Map();
  for (const pk of packs) {
    for (const sid of pk.songIds) {
      if (!songPackMap.has(sid)) songPackMap.set(sid, pk.id);
    }
  }

  // Find which storyIds unlock which songs/recipes/encounters
  const songUnlockStories = {};
  for (const rw of rewards) {
    for (const sid of rw.songIds) {
      if (!songUnlockStories[sid]) songUnlockStories[sid] = [];
      songUnlockStories[sid].push(rw.storyId);
    }
  }

  // Merge strings onto songs
  const TUTORIAL_TITLE_OVERRIDES = {
    tutorialevolong: 'Albedo (Tutorial — EVO Long)',
    tutorialevoshort: 'Albedo (Tutorial — EVO Short)',
    tutorialmin: 'Albedo (Tutorial — MIN)',
  };

  const songs = rawSongs.map((s) => {
    const titleObj = strings.songTitle[s.id];
    const artistObj = strings.songArtist[s.id];
    const jIllust = strings.jacketIllust[s.id];
    let title = cleanText((titleObj && titleObj.en) || s.base);
    if (s.base === 'tokonagi') {
      title = 'Tokonagi [▓]';
    } else if (TUTORIAL_TITLE_OVERRIDES[s.base]) {
      title = TUTORIAL_TITLE_OVERRIDES[s.base];
    }
    return {
      ...s,
      packId: songPackMap.get(s.id) || 1,
      title,
      titleJp: cleanText((titleObj && titleObj.jp) || ''),
      artist: cleanText((artistObj && artistObj.en) || ''),
      jacketIllustrator: cleanText((jIllust && jIllust.en) || ''),
      unlockStoryIds: songUnlockStories[s.id] || [],
      hasJacket: !!(bundleIndex[s.jacketKey] || bundleIndex[s.jacketSmallKey]),
      jacketKey: bundleIndex[s.jacketKey] ? s.jacketKey : s.jacketSmallKey,
    };
  });

  // Merge strings onto recipes
  const enrichedRecipes = recipes.map((r) => {
    const nameObj = strings.recipe[r.id];
    const illustObj = strings.cardIllust[r.id];
    const act = actFromPrefix(r.idStr);
    const actMeta = ACT_MAP.get(act);
    const fullKey = `release/if-gamedata/assets/cardart/${r.idStr}.mat`;
    const smallKey = `release/if-gamedata/assets/cardart/${r.idStr}_small.mat`;
    const chosenKey = bundleIndex[fullKey] ? fullKey : smallKey;
    return {
      ...r,
      act,
      actLabel: actMeta ? actMeta.label : 'Act I',
      cardArtKey: chosenKey,
      cardArtFullKey: fullKey,
      cardArtSmallKey: smallKey,
      title: cleanText((nameObj && nameObj.en) || '') || r.internalName || r.idStr,
      titleJp: cleanText((nameObj && nameObj.jp) || ''),
      illustrator: cleanText((illustObj && illustObj.en) || ''),
      hasArt: !!bundleIndex[chosenKey],
    };
  });

  // Build clean, playable encounter list from EncounterDetails.asset
  const BARE_ROLE_NOUNS = new Set(['officer', 'stranger', 'shopkeeper', 'student', 'thug', 'hacker', 'house', 'story']);
  const encounters = rawEncounters
    .map((det) => {
      const val = strings.encounter[det.id];
      const oppObj = strings.encOpponent[det.id];
      const rawOpp = cleanText(oppObj ? oppObj.en || oppObj.idStr : '');
      const opponent = formatOpponentTitle(rawOpp);
      const rawEn = cleanText(val ? val.en : '');
      const slug = cleanText(val ? val.idStr : '') || det.code;
      const kind = det.code.includes('-s-') ? 'story' : 'battle';

      let title;
      if (kind === 'story') {
        if (!rawEn || rawEn === det.code) {
          title = opponent ? `Story Clash — ${opponent}` : `Story Clash (${det.code})`;
        } else if (
          rawEn.toLowerCase() === rawOpp.toLowerCase() ||
          rawEn.toLowerCase() === opponent.toLowerCase() ||
          BARE_ROLE_NOUNS.has(rawEn.toLowerCase())
        ) {
          title = `Story Clash — ${rawEn}`;
        } else {
          title = rawEn;
        }
      } else {
        title = rawEn && rawEn !== det.code ? rawEn : `Mindscape Battle (${det.code})`;
      }

      const act = actFromPrefix(det.code);
      const actMeta = ACT_MAP.get(act);
      return {
        id: det.id,
        code: det.code,
        slug,
        kind,
        act,
        actLabel: actMeta ? actMeta.label : 'Act I',
        title,
        titleJp: cleanText(val ? val.jp : ''),
        opponent,
        difficultyRating: det.difficultyRating,
        chrono: det.chrono,
        scenarioType: det.scenarioType,
      };
    })
    .sort((a, b) => {
      const ao = ACT_MAP.get(a.act)?.order ?? 99;
      const bo = ACT_MAP.get(b.act)?.order ?? 99;
      if (ao !== bo) return ao - bo;
      if (a.kind !== b.kind) return a.kind === 'battle' ? -1 : 1;
      const an = Number((a.code.match(/(\d+)$/) || [0, 0])[1]);
      const bn = Number((b.code.match(/(\d+)$/) || [0, 0])[1]);
      if (an !== bn) return an - bn;
      return a.code.localeCompare(b.code);
    });

  // Decode all 236 StoryIdentifiers and categorize by Act
  const songById = new Map(songs.map((s) => [s.id, s]));
  const recById = new Map(enrichedRecipes.map((r) => [r.id, r]));
  const encById = new Map(encounters.map((e) => [e.id, e]));
  const rewByStory = new Map();
  for (const rw of rewards) {
    if (!rewByStory.has(rw.storyId)) rewByStory.set(rw.storyId, []);
    rewByStory.get(rw.storyId).push(rw);
  }
  const encReqByStory = new Map();
  for (const er of storyDetails.encounterRequirements) {
    if (!encReqByStory.has(er.storyId)) encReqByStory.set(er.storyId, []);
    const enc = encById.get(er.encounterId);
    if (enc) encReqByStory.get(er.storyId).push(enc.code);
  }

  const actCounters = new Map();
  const stories = storyDetails.storyIds.map((sid, idx) => {
    const year = (sid >>> 28) & 0xf;
    const month = (sid >>> 24) & 0xf;
    const day = (sid >>> 19) & 0x1f;
    const timeSlot = (sid >>> 15) & 0xf;
    const seq = (sid >>> 11) & 0xf;
    const povCode = (sid >>> 3) & 0xff;
    const isMemory = ((sid >>> 2) & 1) === 1;

    const act = actFromStoryIndex(idx);
    const actMeta = ACT_MAP.get(act);
    const nextNum = (actCounters.get(act) || 0) + 1;
    actCounters.set(act, nextNum);
    const code = `${actMeta.code}-${String(nextNum).padStart(2, '0')}`;

    const monthName = MONTH_SHORT[month] || `M${month}`;
    const dateLabel = year === 2 ? `Y2 ${monthName} ${day}` : `${monthName} ${day}`;
    const timeName = TIME_SLOT_NAMES[timeSlot] || `Slot ${timeSlot}`;
    const timeLabel = `${timeName} #${seq}`;
    const pov = POV_MAP[povCode] || 'Shared';
    const title = isMemory
      ? `${dateLabel} · ${timeLabel} — Memory Fragment (${pov})`
      : `${dateLabel} · ${timeLabel} — ${pov === 'Ensemble' ? 'Ensemble Scene' : `${pov}'s Perspective`}`;

    const unlocks = [];
    const rws = rewByStory.get(sid) || [];
    const seenUnlock = new Set();
    for (const rw of rws) {
      for (const songId of rw.songIds) {
        const song = songById.get(songId);
        const key = `song:${songId}`;
        if (song && !seenUnlock.has(key)) {
          seenUnlock.add(key);
          unlocks.push({ kind: 'song', label: song.title });
        }
      }
      for (const recId of rw.recipeIds) {
        const rec = recById.get(recId);
        const key = `recipe:${recId}`;
        if (rec && !seenUnlock.has(key)) {
          seenUnlock.add(key);
          unlocks.push({ kind: 'recipe', label: rec.title });
        }
      }
      for (const encId of rw.encounterIds) {
        const enc = encById.get(encId);
        const key = `enc:${encId}`;
        if (enc && !seenUnlock.has(key)) {
          seenUnlock.add(key);
          unlocks.push({ kind: 'encounter', label: `${enc.code} ${enc.title}` });
        }
      }
    }

    return {
      id: sid,
      index: idx,
      code,
      act,
      actLabel: actMeta.label,
      year,
      month,
      day,
      dateLabel,
      timeLabel,
      pov,
      isMemory,
      title,
      unlocks,
      requiredEncounters: encReqByStory.get(sid) || [],
    };
  });

  // Build trait lookup
  const traits = {};
  for (const [idStr, val] of Object.entries(strings.traitName)) {
    const desc = strings.traitDesc[idStr];
    traits[idStr] = {
      id: Number(idStr),
      name: cleanText(val.en || val.idStr),
      desc: desc ? cleanText(desc.en) : '',
    };
  }

  // Build card name lookup
  const cardNames = {};
  for (const [idStr, val] of Object.entries(strings.cardName)) {
    const rec = enrichedRecipes.find((r) => r.id === Number(idStr));
    cardNames[idStr] = {
      id: Number(idStr),
      title: cleanText(val.en || val.idStr || ''),
      artKey: rec ? rec.cardArtKey : null,
    };
  }

  // Compute exact max character & global skills
  const maxCharSkills = BASE_CHAR_SKILLS.map((a) => a.slice());
  const maxGlobalSkills = [0, 0, 0, 0, 0, 0, 0];
  for (const r of enrichedRecipes) {
    for (const rw of r.rewards) {
      if (rw.ci < 0 || rw.ci >= r.chalAmt) continue;
      if (rw.rt >= 2 && rw.rt <= 7 && r.character < 5) maxCharSkills[r.character][rw.rt - 2] += rw.amt;
      else if (rw.rt === 15 && r.character < 5) maxCharSkills[r.character][6] += rw.amt;
      else if (rw.rt >= 8 && rw.rt <= 14) maxGlobalSkills[rw.rt - 8] += rw.amt;
    }
  }

  const characters = CHAR_NAMES.map((name, idx) => ({
    id: idx,
    name,
    artKey: CHAR_ILLUST_SPECS[idx].key,
    baseSkills: BASE_CHAR_SKILLS[idx],
    maxSkills: maxCharSkills[idx],
  }));

  cachedGameData = {
    acts: ACTS,
    characters,
    charSkillNames: CHAR_SKILL_NAMES,
    globalSkillNames: GLOBAL_SKILL_NAMES,
    maxGlobalSkills,
    packs,
    songs,
    recipes: enrichedRecipes,
    iotas,
    encounters,
    stories,
    traits,
    cardNames,
    storyIds: storyDetails.storyIds,
    encounterRequirements: storyDetails.encounterRequirements,
    rewards,
    backgrounds: {
      workshop: 'release/sp-story/assets/bg/workshop.png',
      campusNight: 'release/sp-story/assets/bg/seiko_campus_alt_N.png',
    },
  };
  return cachedGameData;
}

function getMip0ByteSize(width, height, format) {
  const bw = Math.ceil(width / 4);
  const bh = Math.ceil(height / 4);
  switch (format) {
    case 25: // BC7
      return bw * bh * 16;
    case 12: // DXT5
      return bw * bh * 16;
    case 10: // DXT1
      return bw * bh * 8;
    case 4: // RGBA32
      return width * height * 4;
    case 3: // RGB24
      return width * height * 3;
    default:
      return 0;
  }
}

function getTexture(assetKey) {
  if (!assetKey || typeof assetKey !== 'string') return null;
  if (textureCache.has(assetKey)) {
    const hit = textureCache.get(assetKey);
    textureCache.delete(assetKey);
    textureCache.set(assetKey, hit);
    return hit;
  }

  const charSpec = CHAR_ILLUST_BY_KEY.get(assetKey);
  const index = buildBundleIndex();
  const bundleFile = charSpec ? charSpec.bundle : index[assetKey];
  if (!bundleFile) return null;

  const baseName = charSpec
    ? charSpec.texName
    : path.basename(assetKey).replace(/\.(png|mat|asset)$/i, '');
  const { full, nodes } = decompBundle(path.join(BUNDLES_DIR, bundleFile));
  const needle = Buffer.from(baseName, 'utf8');

  let found = null;
  let pos = 0;
  while ((pos = full.indexOf(needle, pos)) !== -1) {
    if (pos >= 4 && full.readInt32LE(pos - 4) === needle.length) {
      const a = pos + ((needle.length + 3) & ~3);
      if (a + 96 <= full.length) {
        const width = full.readInt32LE(a + 4);
        const height = full.readInt32LE(a + 8);
        const completeSize = full.readInt32LE(a + 12);
        const format = full.readInt32LE(a + 20);
        const mip0Size = getMip0ByteSize(width, height, format);
        if (
          width >= 16 &&
          width <= 4096 &&
          height >= 16 &&
          height <= 4096 &&
          completeSize > 0 &&
          mip0Size > 0 &&
          mip0Size <= completeSize
        ) {
          // Exact Unity 6 Texture2D layout:
          // a + 88: int32 imageDataSize (0 when streamed via .resS)
          // Case A (inline): pixel bytes start at a + 92
          // Case B (streamed): StreamingInfo at a + 92 (uint64 offset, uint32 size, string path)
          let rawData = null;
          const imgDataSize = full.readInt32LE(a + 88);
          if (imgDataSize === completeSize && a + 92 + mip0Size <= full.length) {
            rawData = full.subarray(a + 92, a + 92 + mip0Size);
          } else if (imgDataSize === 0 && a + 104 <= full.length && nodes.length > 1) {
            const streamOff = Number(full.readBigUInt64LE(a + 92));
            const streamSize = full.readUInt32LE(a + 100);
            const resNode = nodes.find((n) => n.name.endsWith('.resS'));
            if (
              resNode &&
              streamSize === completeSize &&
              streamOff >= 0 &&
              resNode.offset + streamOff + mip0Size <= full.length
            ) {
              rawData = full.subarray(
                resNode.offset + streamOff,
                resNode.offset + streamOff + mip0Size
              );
            }
          }
          if (rawData) {
            const aspect = charSpec
              ? '6500/8186'
              : assetKey.includes('/cardart/')
                ? '19/30'
                : '';
            found = {
              width,
              height,
              format,
              aspect,
              trimAlpha: !!charSpec,
              data: Buffer.from(rawData),
            };
            break;
          }
        }
      }
    }
    pos += needle.length;
  }

  if (found) {
    if (textureCache.size >= MAX_TEXTURE_CACHE) {
      const oldestKey = textureCache.keys().next().value;
      textureCache.delete(oldestKey);
    }
    textureCache.set(assetKey, found);
  }
  return found;
}

module.exports = {
  GAME_DIR,
  CHAR_NAMES,
  CHAR_SKILL_NAMES,
  GLOBAL_SKILL_NAMES,
  BASE_CHAR_SKILLS,
  ensureFonts,
  getFontBuffer,
  buildBundleIndex,
  getGameData,
  getTexture,
};
