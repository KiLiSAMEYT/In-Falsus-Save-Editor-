// Universal (Browser + Node.js) Lossless MemoryPack parser & serializer
// for In Falsus `SingleFileSaveDataV4` (`savestate_V6.sav`)

const textEncoder = new TextEncoder();
const textDecoderUtf8 = new TextDecoder('utf-8');
const textDecoderUtf16 = new TextDecoder('utf-16le');

export const BASE_CHAR_SKILLS = [
  [1, 0, 3, 0, 0, 0, 0], // Nia
  [1, 0, 2, 0, 0, 0, 0], // Mei
  [1, 0, 3, 0, 0, 0, 0], // Ayame
  [1, 0, 3, 0, 0, 0, 0], // Iris
  [1, 0, 8, 0, 1, 0, 0], // Story
];

export const INTERFERENCE_LABELS = {
  '-1': 'Dive: Locked',
  0: 'Dive: Unlocked (0%)',
  1: 'Interf: Very Low',
  2: 'Interf: Low',
  3: 'Interf: Medium',
  4: 'Interf: High',
  5: 'Interf: Very High',
  6: 'Interf: Highest',
};

export const COLOR_NAMES = ['None', 'Red', 'Yellow', 'Green', 'Blue', 'Purple', 'Empty'];

function concatUint8Arrays(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

class BinaryReader {
  constructor(bytes) {
    this.u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    this.view = new DataView(this.u8.buffer, this.u8.byteOffset, this.u8.byteLength);
    this.pos = 0;
  }
  readU8() {
    const v = this.u8[this.pos++];
    return v;
  }
  readU16() {
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  readI16() {
    const v = this.view.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }
  readI32() {
    const v = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }
  readU32() {
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  readI64() {
    const v = this.view.getBigInt64(this.pos, true);
    this.pos += 8;
    return v;
  }
  readU64() {
    const v = this.view.getBigUint64(this.pos, true);
    this.pos += 8;
    return v;
  }
  readBytes(len) {
    const slice = this.u8.slice(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }
  readStringRaw() {
    const h = this.readI32();
    if (h === -1) return { value: null, encoding: 'null' };
    if (h === 0) return { value: '', encoding: 'empty' };
    if (h > 0) {
      const bytes = this.readBytes(h * 2);
      return { value: textDecoderUtf16.decode(bytes), encoding: 'utf16' };
    }
    const nb = ~h;
    const charLen = this.readI32();
    const bytes = this.readBytes(nb);
    return { value: textDecoderUtf8.decode(bytes), encoding: 'utf8', charLen };
  }
  readUnorderedListVal(elemSize) {
    const hdr = this.readU8();
    if (hdr !== 0x02) throw new Error(`Expected UnorderedListVal hdr 0x02, got 0x${hdr.toString(16)} at ${this.pos - 1}`);
    const backingLen = this.readI32();
    const backingBytes = this.readBytes(backingLen * elemSize);
    const count = this.readI32();
    const items = [];
    for (let i = 0; i < count; i++) {
      items.push(backingBytes.slice(i * elemSize, (i + 1) * elemSize));
    }
    return { hdr, backingLen, backingBytes, elemSize, items };
  }
}

class BinaryWriter {
  constructor() {
    this.buf = new Uint8Array(65536);
    this.view = new DataView(this.buf.buffer);
    this.pos = 0;
  }
  ensure(extra) {
    if (this.pos + extra <= this.buf.length) return;
    let next = this.buf.length * 2;
    while (next < this.pos + extra) next *= 2;
    const nb = new Uint8Array(next);
    nb.set(this.buf.subarray(0, this.pos));
    this.buf = nb;
    this.view = new DataView(this.buf.buffer);
  }
  writeU8(v) {
    this.ensure(1);
    this.buf[this.pos++] = v & 0xff;
  }
  writeU16(v) {
    this.ensure(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
  }
  writeI16(v) {
    this.ensure(2);
    this.view.setInt16(this.pos, v, true);
    this.pos += 2;
  }
  writeI32(v) {
    this.ensure(4);
    this.view.setInt32(this.pos, v, true);
    this.pos += 4;
  }
  writeU32(v) {
    this.ensure(4);
    this.view.setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
  }
  writeI64(v) {
    this.ensure(8);
    this.view.setBigInt64(this.pos, BigInt(v), true);
    this.pos += 8;
  }
  writeU64(v) {
    this.ensure(8);
    this.view.setBigUint64(this.pos, BigInt(v), true);
    this.pos += 8;
  }
  writeBytes(bytes) {
    this.ensure(bytes.length);
    this.buf.set(bytes, this.pos);
    this.pos += bytes.length;
  }
  writeString(strOrObj) {
    if (strOrObj === null || strOrObj === undefined) {
      this.writeI32(-1);
      return;
    }
    const isObj = typeof strOrObj === 'object' && strOrObj !== null;
    const value = isObj ? strOrObj.value : strOrObj;
    const enc = isObj ? strOrObj.encoding : 'utf8';
    if (value === null || value === undefined) {
      this.writeI32(-1);
      return;
    }
    if (value.length === 0) {
      this.writeI32(0);
      return;
    }
    if (enc === 'utf16') {
      this.writeI32(value.length);
      this.ensure(value.length * 2);
      for (let i = 0; i < value.length; i++) {
        this.view.setUint16(this.pos, value.charCodeAt(i), true);
        this.pos += 2;
      }
      return;
    }
    const utf8 = textEncoder.encode(value);
    this.writeI32(~utf8.length);
    this.writeI32(value.length);
    this.writeBytes(utf8);
  }
  writeUnorderedListVal(list) {
    this.writeU8(0x02);
    const elemSize = list.elemSize;
    const count = list.items.length;
    let backingLen = list.backingLen || 8;
    while (backingLen < count) backingLen *= 2;

    const out = new Uint8Array(backingLen * elemSize);
    if (list.backingBytes && list.items.length <= list.backingLen) {
      // Preserve untouched tail slots for lossless 0-byte-diff round-trip
      out.set(list.backingBytes);
    }
    for (let i = 0; i < count; i++) {
      out.set(list.items[i], i * elemSize);
    }
    this.writeI32(backingLen);
    this.writeBytes(out);
    this.writeI32(count);
  }
  toUint8Array() {
    return this.buf.slice(0, this.pos);
  }
}

export function parseCardItem(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    cardId: v.getInt32(0, true),
    cardBaseId: v.getInt32(4, true),
    tierIndex: bytes[8],
    isSR: bytes[9],
    u1: bytes[10],
    u2: bytes[11],
    colorType: v.getInt32(12, true),
    basePower: v.getFloat64(16, true),
    baseFortitude: v.getFloat64(24, true),
    rangeStart: v.getInt32(32, true),
    rangeEnd: v.getInt32(36, true),
    traitSlotTypes: [v.getInt16(40, true), v.getInt16(42, true), v.getInt16(44, true)],
    traitIds: [v.getInt16(46, true), v.getInt16(48, true), v.getInt16(50, true)],
    timestamp: v.getBigUint64(52, true),
    raw: bytes,
  };
}

export function parseIotaItem(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const packed = v.getUint32(0, true);
  return {
    packed,
    iotaId: (packed >>> 12) & 0x3f,
    potency: (packed >>> 2) & 0x3ff,
    traitCountRaw: packed & 0x3,
    traitIds: [v.getInt16(4, true), v.getInt16(6, true), v.getInt16(8, true)],
    userData: v.getUint16(10, true),
    count: v.getUint16(12, true),
    unused: v.getUint16(14, true),
    raw: bytes,
  };
}

export function packIotaIdPotency(iotaId, potency, traitCountRaw = 3) {
  return (((iotaId & 0x3f) << 12) | ((potency & 0x3ff) << 2) | (traitCountRaw & 0x3)) >>> 0;
}

export function parseSave(inputBytes) {
  const r = new BinaryReader(inputBytes);
  const rootHdr = r.readU8();
  if (rootHdr !== 0x0a) {
    throw new Error(`Invalid savestate_V6.sav file (header=0x${rootHdr.toString(16)}, expected 0x0a)`);
  }

  // 0. CardInventory (0x03)
  const cardHdr = r.readU8();
  if (cardHdr !== 0x03) throw new Error(`CardInventory header 0x${cardHdr.toString(16)}`);
  const allCards = r.readUnorderedListVal(64);
  const deckLen = r.readI32();
  const decksRaw = deckLen >= 0 ? r.readBytes(deckLen * 24) : null;
  const lastUsedDeckIndex = r.readI32();

  // 1. IotaInventory (0x02)
  const iotaHdr = r.readU8();
  if (iotaHdr !== 0x02) throw new Error(`IotaInventory header 0x${iotaHdr.toString(16)}`);
  const allIota = r.readUnorderedListVal(16);
  const obsLen = r.readI32();
  const obsRaw = obsLen >= 0 ? r.readBytes(obsLen * 4) : null;

  // 2. GameResultsV4 (0x04) — read summary for UI & preserve exact raw slice for B50 integrity
  const grStart = r.pos;
  const grHdr = r.readU8();
  if (grHdr !== 0x04) throw new Error(`GameResultsV4 header 0x${grHdr.toString(16)}`);
  const hsCount = r.readI32();
  const highscoresSummary = [];
  for (let i = 0; i < hsCount; i++) {
    const khdr = r.readU8();
    if (khdr !== 0x03) throw new Error(`GameResultKey hdr 0x${khdr.toString(16)}`);
    const baseName = r.readStringRaw().value;
    const songId = r.readU16();
    const diff = r.readU8();
    const res = r.readBytes(96);
    const rv = new DataView(res.buffer, res.byteOffset, 96);
    highscoresSummary.push({
      baseName,
      songId,
      difficulty: diff,
      lamp: res[3],
      clearType: res[4],
      maxCombo: rv.getUint16(6, true),
      score: rv.getBigUint64(80, true).toString(),
    });
  }
  const histList = r.readUnorderedListVal(96);
  const historyCount = histList.items.length;
  const smHdr = r.readU8();
  if (smHdr !== 0x02) throw new Error(`songInfoMapping hdr 0x${smHdr.toString(16)}`);
  const smArr = r.readI32();
  for (let i = 0; i < smArr; i++) {
    const mh = r.readU8();
    if (mh === 0xff) continue;
    const mLen = r.readI32();
    for (let k = 0; k < mLen; k++) {
      r.readU8(); // 0x02
      r.readStringRaw();
      r.readU16();
    }
    r.readI32();
    r.readI32();
  }
  r.readI32(); // smCount
  r.readI64(); // updateId
  const grRaw = r.u8.slice(grStart, r.pos);

  // 3. EncounterResults (0x02)
  const encHdr = r.readU8();
  if (encHdr !== 0x02) throw new Error(`EncounterResults header 0x${encHdr.toString(16)}`);
  const encList = r.readUnorderedListVal(72);
  const encUpdateId = r.readI64();

  // 4. StoryStateV5 (0x02)
  const stHdr = r.readU8();
  if (stHdr !== 0x02) throw new Error(`StoryStateV5 header 0x${stHdr.toString(16)}`);
  const stCount = r.readI32();
  const stories = [];
  for (let i = 0; i < stCount; i++) {
    const keyStoryId = r.readU32();
    const storyId = r.readU32();
    const maxLineCountRead = r.readI32();
    const isRead = r.readU8();
    const hasPlayedSongChallenge = r.readU8();
    const hasAllowedFastForwardSkipping = r.readU8();
    const pad = r.readU8();
    const lastQuitLineCountRead = r.readI32();
    stories.push({
      keyStoryId,
      storyId,
      maxLineCountRead,
      isRead,
      hasPlayedSongChallenge,
      hasAllowedFastForwardSkipping,
      pad,
      lastQuitLineCountRead,
    });
  }
  const storyUpdateId = r.readI64();

  // 5. GeneralSaveStateV6 (0x13)
  const genHdr = r.readU8();
  if (genHdr !== 0x13) throw new Error(`GeneralSaveStateV6 header 0x${genHdr.toString(16)}`);
  const genSelectedCharacter = r.readU8();
  const genPkCount = r.readI32();
  const genPackMapRaw = genPkCount >= 0 ? r.readBytes(genPkCount * 4) : null;
  const genBlock = r.readBytes(76);
  const genChoiceCount = r.readI32();
  const genChoices = [];
  if (genChoiceCount >= 0) {
    for (let i = 0; i < genChoiceCount; i++) {
      genChoices.push({ key: r.readStringRaw(), val: r.readStringRaw() });
    }
  }
  const genVidCount = r.readI32();
  const genSeenVideos = [];
  if (genVidCount >= 0) {
    for (let i = 0; i < genVidCount; i++) genSeenVideos.push(r.readStringRaw());
  }
  const lastSelectedScenarioSongDifficulty = r.readU8();
  const assistMode = r.readU8();
  const lastSeenDLCNotificationSlug = r.readStringRaw();
  const arcadeMode = r.readU8();

  // 6. RecipeSaveStateV2 (0x02)
  const recHdr = r.readU8();
  if (recHdr !== 0x02) throw new Error(`RecipeSaveStateV2 header 0x${recHdr.toString(16)}`);
  const recCount = r.readI32();
  const recipes = [];
  for (let i = 0; i < recCount; i++) {
    const recId = r.readI32();
    const mhdr = r.readU8();
    if (mhdr !== 0x11) throw new Error(`RecipeSaveDataV2 hdr 0x${mhdr.toString(16)}`);
    const idStr = r.readStringRaw();
    const revHexCount = r.readI32();
    const revHexes = revHexCount >= 0 ? r.readBytes(revHexCount * 8) : null;
    const revSafeCount = r.readI32();
    const revSafeHexes = revSafeCount >= 0 ? r.readBytes(revSafeCount * 8) : null;
    const defaultRevealedSafeHexCount = r.readI32();
    const remSafeCount = r.readI32();
    const remSafeHexes = remSafeCount >= 0 ? r.readBytes(remSafeCount * 8) : null;
    const bSeenCount = r.readI32();
    const bonusAreasSeen = [];
    if (bSeenCount >= 0) {
      for (let k = 0; k < bSeenCount; k++) bonusAreasSeen.push(r.readStringRaw());
    }
    const bRevCount = r.readI32();
    const bonusAreasRevealed = [];
    if (bRevCount >= 0) {
      for (let k = 0; k < bRevCount; k++) bonusAreasRevealed.push(r.readStringRaw());
    }
    const basePower = r.readI32();
    const baseFortitude = r.readI32();
    const rangeStart = r.readI32();
    const rangeEnd = r.readI32();
    const trCount = r.readI32();
    const revealedTraits = [];
    if (trCount >= 0) {
      for (let k = 0; k < trCount; k++) revealedTraits.push(r.readU16());
    }
    const challengeCompleteFlags = r.readI32();
    const intuitionProgress = r.readI32();
    const seed = r.readI32();
    const hasEverCrafted = r.readU8();
    const islCount = r.readI32();
    const islandAreasRevealed = [];
    if (islCount >= 0) {
      for (let k = 0; k < islCount; k++) islandAreasRevealed.push(r.readI32());
    }
    recipes.push({
      recId,
      idStr,
      revealedHexes: revHexes,
      revHexNull: revHexCount < 0,
      revealedSafeHexes: revSafeHexes,
      revSafeNull: revSafeCount < 0,
      defaultRevealedSafeHexCount,
      remainingSafeHiddenHexes: remSafeHexes,
      remSafeNull: remSafeCount < 0,
      bonusAreasSeen,
      bSeenNull: bSeenCount < 0,
      bonusAreasRevealed,
      bRevNull: bRevCount < 0,
      basePower,
      baseFortitude,
      rangeStart,
      rangeEnd,
      revealedTraits,
      trNull: trCount < 0,
      challengeCompleteFlags,
      intuitionProgress,
      seed,
      hasEverCrafted,
      islandAreasRevealed,
      islNull: islCount < 0,
    });
  }
  const recipeUpdateId = r.readI64();

  // 7. LootDropState (0x02)
  const lootHdr = r.readU8();
  if (lootHdr !== 0x02) throw new Error(`LootDropState header 0x${lootHdr.toString(16)}`);
  const lootList = r.readUnorderedListVal(8);
  const lootUpdateId = r.readI64();

  // 8. GrantsSaveState (0x02)
  const grantsHdr = r.readU8();
  if (grantsHdr !== 0x02) throw new Error(`GrantsSaveState header 0x${grantsHdr.toString(16)}`);
  const grants = r.readU64();
  const grantsUpdateId = r.readI64();

  // 9. ArcadeModeSaveStateV2 (0x0a)
  const arcHdr = r.readU8();
  if (arcHdr !== 0x0a) throw new Error(`ArcadeModeSaveStateV2 header 0x${arcHdr.toString(16)}`);
  const arcadeCurrency = r.readU16();
  const arcSongCount = r.readI32();
  const arcadeSongStates = [];
  if (arcSongCount >= 0) {
    for (let i = 0; i < arcSongCount; i++) {
      const songId = r.readU16();
      const pad1 = r.readU16();
      const fails = r.readI32();
      const interferenceLevel = r.readI32();
      const clearState = r.readU32();
      const hasFirstPlayedAfterLocate = r.readU8();
      const pad2 = r.readBytes(3);
      arcadeSongStates.push({
        songId,
        pad1,
        fails,
        interferenceLevel,
        clearState,
        hasFirstPlayedAfterLocate,
        pad2,
      });
    }
  }
  const arcSelectedCharacter = r.readU8();
  const arcLastSelectedPackId = r.readU16();
  const arcLastSelectedDifficulty = r.readU8();
  const arcSort1 = r.readI32();
  const arcSort2 = r.readI32();
  const arcPkCount = r.readI32();
  const arcPackMapRaw = arcPkCount >= 0 ? r.readBytes(arcPkCount * 4) : null;
  const hasCompletedDiveRecordIntro = r.readU8();
  const lastSelectedDiveRecordSongId = r.readU16();

  if (r.pos !== r.u8.length) {
    throw new Error(`Trailing unparsed bytes: parsed ${r.pos} of ${r.u8.length}`);
  }

  return {
    cardInventory: { allCards, deckLen, decksRaw, lastUsedDeckIndex },
    iotaInventory: { allIota, obsLen, obsRaw },
    gameResults: { raw: grRaw, highscoresSummary, historyCount },
    encounterResults: { results: encList, updateId: encUpdateId },
    storyState: { stories, updateId: storyUpdateId },
    general: {
      selectedCharacter: genSelectedCharacter,
      packCount: genPkCount,
      packMapRaw: genPackMapRaw,
      block: genBlock,
      choices: genChoices,
      choicesNull: genChoiceCount < 0,
      seenVideos: genSeenVideos,
      seenVideosNull: genVidCount < 0,
      lastSelectedScenarioSongDifficulty,
      assistMode,
      lastSeenDLCNotificationSlug,
      arcadeMode,
    },
    recipeState: { recipes, updateId: recipeUpdateId },
    lootDropState: { dropStates: lootList, updateId: lootUpdateId },
    grantsState: { grants, updateId: grantsUpdateId },
    arcade: {
      currency: arcadeCurrency,
      songStates: arcadeSongStates,
      songStatesNull: arcSongCount < 0,
      selectedCharacter: arcSelectedCharacter,
      lastSelectedPackId: arcLastSelectedPackId,
      lastSelectedDifficulty: arcLastSelectedDifficulty,
      sort1: arcSort1,
      sort2: arcSort2,
      packCount: arcPkCount,
      packMapRaw: arcPackMapRaw,
      hasCompletedDiveRecordIntro,
      lastSelectedDiveRecordSongId,
    },
  };
}

export function serializeSave(save) {
  const w = new BinaryWriter();
  w.writeU8(0x0a); // SingleFileSaveDataV4

  // 0. CardInventory
  w.writeU8(0x03);
  w.writeUnorderedListVal(save.cardInventory.allCards);
  if (save.cardInventory.decksRaw === null) {
    w.writeI32(-1);
  } else {
    w.writeI32(save.cardInventory.decksRaw.length / 24);
    w.writeBytes(save.cardInventory.decksRaw);
  }
  w.writeI32(save.cardInventory.lastUsedDeckIndex);

  // 1. IotaInventory
  w.writeU8(0x02);
  w.writeUnorderedListVal(save.iotaInventory.allIota);
  if (save.iotaInventory.obsRaw === null) {
    w.writeI32(-1);
  } else {
    w.writeI32(save.iotaInventory.obsRaw.length / 4);
    w.writeBytes(save.iotaInventory.obsRaw);
  }

  // 2. GameResultsV4 (untouched raw bytes)
  w.writeBytes(save.gameResults.raw);

  // 3. EncounterResults
  w.writeU8(0x02);
  w.writeUnorderedListVal(save.encounterResults.results);
  w.writeI64(save.encounterResults.updateId);

  // 4. StoryStateV5
  w.writeU8(0x02);
  w.writeI32(save.storyState.stories.length);
  for (const s of save.storyState.stories) {
    w.writeU32(s.keyStoryId);
    w.writeU32(s.storyId);
    w.writeI32(s.maxLineCountRead);
    w.writeU8(s.isRead);
    w.writeU8(s.hasPlayedSongChallenge);
    w.writeU8(s.hasAllowedFastForwardSkipping);
    w.writeU8(s.pad || 0);
    w.writeI32(s.lastQuitLineCountRead);
  }
  w.writeI64(save.storyState.updateId);

  // 5. GeneralSaveStateV6
  const g = save.general;
  w.writeU8(0x13);
  w.writeU8(g.selectedCharacter);
  if (g.packMapRaw === null) {
    w.writeI32(-1);
  } else {
    w.writeI32(g.packMapRaw.length / 4);
    w.writeBytes(g.packMapRaw);
  }
  w.writeBytes(g.block);
  if (g.choicesNull) {
    w.writeI32(-1);
  } else {
    w.writeI32(g.choices.length);
    for (const c of g.choices) {
      w.writeString(c.key);
      w.writeString(c.val);
    }
  }
  if (g.seenVideosNull) {
    w.writeI32(-1);
  } else {
    w.writeI32(g.seenVideos.length);
    for (const v of g.seenVideos) w.writeString(v);
  }
  w.writeU8(g.lastSelectedScenarioSongDifficulty);
  w.writeU8(g.assistMode);
  w.writeString(g.lastSeenDLCNotificationSlug);
  w.writeU8(g.arcadeMode);

  // 6. RecipeSaveStateV2
  w.writeU8(0x02);
  w.writeI32(save.recipeState.recipes.length);
  for (const rec of save.recipeState.recipes) {
    w.writeI32(rec.recId);
    w.writeU8(0x11);
    w.writeString(rec.idStr);
    if (rec.revHexNull) {
      w.writeI32(-1);
    } else {
      w.writeI32(rec.revealedHexes.length / 8);
      w.writeBytes(rec.revealedHexes);
    }
    if (rec.revSafeNull) {
      w.writeI32(-1);
    } else {
      w.writeI32(rec.revealedSafeHexes.length / 8);
      w.writeBytes(rec.revealedSafeHexes);
    }
    w.writeI32(rec.defaultRevealedSafeHexCount);
    if (rec.remSafeNull) {
      w.writeI32(-1);
    } else {
      w.writeI32(rec.remainingSafeHiddenHexes.length / 8);
      w.writeBytes(rec.remainingSafeHiddenHexes);
    }
    if (rec.bSeenNull) {
      w.writeI32(-1);
    } else {
      w.writeI32(rec.bonusAreasSeen.length);
      for (const s of rec.bonusAreasSeen) w.writeString(s);
    }
    if (rec.bRevNull) {
      w.writeI32(-1);
    } else {
      w.writeI32(rec.bonusAreasRevealed.length);
      for (const s of rec.bonusAreasRevealed) w.writeString(s);
    }
    w.writeI32(rec.basePower);
    w.writeI32(rec.baseFortitude);
    w.writeI32(rec.rangeStart);
    w.writeI32(rec.rangeEnd);
    if (rec.trNull) {
      w.writeI32(-1);
    } else {
      w.writeI32(rec.revealedTraits.length);
      for (const t of rec.revealedTraits) w.writeU16(t);
    }
    w.writeI32(rec.challengeCompleteFlags);
    w.writeI32(rec.intuitionProgress);
    w.writeI32(rec.seed);
    w.writeU8(rec.hasEverCrafted);
    if (rec.islNull) {
      w.writeI32(-1);
    } else {
      w.writeI32(rec.islandAreasRevealed.length);
      for (const isl of rec.islandAreasRevealed) w.writeI32(isl);
    }
  }
  w.writeI64(save.recipeState.updateId);

  // 7. LootDropState
  w.writeU8(0x02);
  w.writeUnorderedListVal(save.lootDropState.dropStates);
  w.writeI64(save.lootDropState.updateId);

  // 8. GrantsSaveState
  w.writeU8(0x02);
  w.writeU64(save.grantsState.grants);
  w.writeI64(save.grantsState.updateId);

  // 9. ArcadeModeSaveStateV2
  const a = save.arcade;
  w.writeU8(0x0a);
  w.writeU16(a.currency);
  if (a.songStatesNull) {
    w.writeI32(-1);
  } else {
    w.writeI32(a.songStates.length);
    for (const st of a.songStates) {
      w.writeU16(st.songId);
      w.writeU16(st.pad1 || 0);
      w.writeI32(st.fails);
      w.writeI32(st.interferenceLevel);
      w.writeU32(st.clearState);
      w.writeU8(st.hasFirstPlayedAfterLocate);
      w.writeBytes(st.pad2 || new Uint8Array(3));
    }
  }
  w.writeU8(a.selectedCharacter);
  w.writeU16(a.lastSelectedPackId);
  w.writeU8(a.lastSelectedDifficulty);
  w.writeI32(a.sort1);
  w.writeI32(a.sort2);
  if (a.packMapRaw === null) {
    w.writeI32(-1);
  } else {
    w.writeI32(a.packMapRaw.length / 4);
    w.writeBytes(a.packMapRaw);
  }
  w.writeU8(a.hasCompletedDiveRecordIntro);
  w.writeU16(a.lastSelectedDiveRecordSongId);

  return w.toUint8Array();
}

// ---------- Helpers ----------

function encodeHexList(triples) {
  const buf = new Uint8Array(triples.length * 8);
  const v = new DataView(buf.buffer);
  for (let i = 0; i < triples.length; i++) {
    const [q, r, s] = triples[i];
    v.setInt16(i * 8, q, true);
    v.setInt16(i * 8 + 2, r, true);
    v.setInt16(i * 8 + 4, s, true);
    v.setUint16(i * 8 + 6, 0, true);
  }
  return buf;
}

function ensureRecipeEntry(save, spec) {
  let rec = save.recipeState.recipes.find((x) => x.recId === spec.id);
  if (!rec) {
    rec = {
      recId: spec.id,
      idStr: { value: spec.idStr, encoding: 'utf8' },
      revealedHexes: encodeHexList(spec.safeHexes),
      revHexNull: false,
      revealedSafeHexes: encodeHexList(spec.safeHexes),
      revSafeNull: false,
      defaultRevealedSafeHexCount: spec.safeHexes.length,
      remainingSafeHiddenHexes: new Uint8Array(0),
      remSafeNull: false,
      bonusAreasSeen: [],
      bSeenNull: false,
      bonusAreasRevealed: [],
      bRevNull: false,
      basePower: 0,
      baseFortitude: 0,
      rangeStart: 0,
      rangeEnd: 0,
      revealedTraits: [],
      trNull: false,
      challengeCompleteFlags: 0,
      intuitionProgress: 0,
      seed: 1,
      hasEverCrafted: 0,
      islandAreasRevealed: [],
      islNull: false,
    };
    save.recipeState.recipes.push(rec);
  }
  return rec;
}

export function computeSkills(save, gameData) {
  const charSkills = BASE_CHAR_SKILLS.map((arr) => arr.slice());
  const globalSkills = [0, 0, 0, 0, 0, 0, 0];
  const specMap = new Map(gameData.recipes.map((r) => [r.id, r]));

  for (const rec of save.recipeState.recipes) {
    const spec = specMap.get(rec.recId);
    if (!spec) continue;
    for (const rw of spec.rewards) {
      if (rw.ci < 0 || rw.ci >= spec.chalAmt) continue;
      if ((rec.challengeCompleteFlags & (1 << (rw.ci & 31))) === 0) continue;
      if (rw.rt >= 2 && rw.rt <= 7 && spec.character < 5) {
        charSkills[spec.character][rw.rt - 2] += rw.amt;
      } else if (rw.rt === 15 && spec.character < 5) {
        charSkills[spec.character][6] += rw.amt;
      } else if (rw.rt >= 8 && rw.rt <= 14) {
        globalSkills[rw.rt - 8] += rw.amt;
      }
    }
  }
  return { charSkills, globalSkills };
}

export function setRecipeChallenge(save, gameData, recId, ci, completed) {
  const spec = gameData.recipes.find((r) => r.id === recId);
  if (!spec) return false;
  const rec = ensureRecipeEntry(save, spec);
  const bit = 1 << (ci & 31);
  const next = completed ? rec.challengeCompleteFlags | bit : rec.challengeCompleteFlags & ~bit;
  if (next !== rec.challengeCompleteFlags) {
    rec.challengeCompleteFlags = next;
    save.recipeState.updateId += 1n;
    return true;
  }
  return false;
}

export function unlockAllMastery(save, gameData) {
  let changed = 0;
  for (const spec of gameData.recipes) {
    const rec = ensureRecipeEntry(save, spec);
    const mask = (1 << spec.chalAmt) - 1;
    const next = rec.challengeCompleteFlags | mask;
    if (next !== rec.challengeCompleteFlags) {
      rec.challengeCompleteFlags = next;
      changed++;
    }
  }
  if (changed > 0) save.recipeState.updateId += 1n;
  return changed;
}

export function maxCharacterSkills(save, gameData, charIdx) {
  let changed = 0;
  for (const spec of gameData.recipes) {
    if (spec.character !== charIdx) continue;
    const rec = ensureRecipeEntry(save, spec);
    const mask = (1 << spec.chalAmt) - 1;
    const next = rec.challengeCompleteFlags | mask;
    if (next !== rec.challengeCompleteFlags) {
      rec.challengeCompleteFlags = next;
      changed++;
    }
  }
  if (changed > 0) save.recipeState.updateId += 1n;
  return changed;
}

export function resetCharacterSkills(save, gameData, charIdx) {
  let changed = 0;
  for (const spec of gameData.recipes) {
    if (spec.character !== charIdx) continue;
    const rec = ensureRecipeEntry(save, spec);
    if (rec.challengeCompleteFlags !== 0) {
      rec.challengeCompleteFlags = 0;
      changed++;
    }
  }
  if (changed > 0) save.recipeState.updateId += 1n;
  return changed;
}

export function maxAllSkills(save, gameData) {
  return unlockAllMastery(save, gameData);
}

export function resetAllSkills(save, gameData) {
  let changed = 0;
  for (const rec of save.recipeState.recipes) {
    if (rec.challengeCompleteFlags !== 0) {
      rec.challengeCompleteFlags = 0;
      changed++;
    }
  }
  if (changed > 0) save.recipeState.updateId += 1n;
  return changed;
}

export function adjustSkillLevel(save, gameData, isGlobal, charIdx, skillIdx, delta) {
  const targetRt = isGlobal ? 8 + skillIdx : skillIdx === 6 ? 15 : 2 + skillIdx;
  let changed = 0;
  const specMap = new Map(gameData.recipes.map((r) => [r.id, r]));
  // Collect all (recipe, ci) granting this reward
  const candidates = [];
  for (const spec of gameData.recipes) {
    if (!isGlobal && spec.character !== charIdx) continue;
    const rec = ensureRecipeEntry(save, spec);
    const seen = new Set();
    for (const rw of spec.rewards) {
      if (rw.rt !== targetRt || rw.ci < 0 || rw.ci >= spec.chalAmt || seen.has(rw.ci)) continue;
      seen.add(rw.ci);
      const done = (rec.challengeCompleteFlags & (1 << (rw.ci & 31))) !== 0;
      candidates.push({ rec, ci: rw.ci, amt: rw.amt, done });
    }
  }

  if (delta > 0) {
    const todo = candidates.filter((c) => !c.done);
    if (todo.length > 0) {
      todo[0].rec.challengeCompleteFlags |= 1 << (todo[0].ci & 31);
      changed = 1;
    }
  } else if (delta < 0) {
    const doneList = candidates.filter((c) => c.done);
    if (doneList.length > 0) {
      const pick = doneList[doneList.length - 1];
      pick.rec.challengeCompleteFlags &= ~(1 << (pick.ci & 31));
      changed = 1;
    }
  }
  if (changed > 0) save.recipeState.updateId += 1n;
  return changed;
}

export function unlockAllRecipeDiscovery(save, gameData) {
  let changed = 0;
  for (const spec of gameData.recipes) {
    const rec = ensureRecipeEntry(save, spec);
    rec.revealedHexes = encodeHexList(spec.fullRevealedHexes);
    rec.revHexNull = false;
    rec.revealedSafeHexes = encodeHexList(spec.safeHexes);
    rec.revSafeNull = false;
    rec.defaultRevealedSafeHexCount = spec.safeHexes.length;
    rec.remainingSafeHiddenHexes = new Uint8Array(0);
    rec.remSafeNull = false;
    rec.bonusAreasSeen = spec.bonusAreaIds.map((id) => ({ value: id, encoding: 'utf8' }));
    rec.bSeenNull = false;
    rec.bonusAreasRevealed = spec.bonusAreaIds.map((id) => ({ value: id, encoding: 'utf8' }));
    rec.bRevNull = false;
    rec.basePower = spec.fullBonusStats.bp;
    rec.baseFortitude = spec.fullBonusStats.bf;
    rec.rangeStart = spec.fullBonusStats.rs;
    rec.rangeEnd = spec.fullBonusStats.re;
    rec.revealedTraits = spec.fullBonusStats.traits.slice();
    rec.trNull = false;
    rec.intuitionProgress = 0;
    rec.islandAreasRevealed = spec.islandAreaIds.slice();
    rec.islNull = false;
    changed++;
  }
  if (changed > 0) save.recipeState.updateId += 1n;
  return changed;
}

function ensureStoryEntry(save, storyId) {
  let st = save.storyState.stories.find((x) => x.keyStoryId === storyId);
  if (!st) {
    st = {
      keyStoryId: storyId,
      storyId,
      maxLineCountRead: 1,
      isRead: 1,
      hasPlayedSongChallenge: 1,
      hasAllowedFastForwardSkipping: 1,
      pad: 0,
      lastQuitLineCountRead: 0,
    };
    save.storyState.stories.push(st);
  }
  return st;
}

export function clearAllEncounters(save, gameData) {
  const existing = new Map();
  for (let i = 0; i < save.encounterResults.results.items.length; i++) {
    const raw = save.encounterResults.results.items[i];
    const v = new DataView(raw.buffer, raw.byteOffset, 72);
    existing.set(v.getInt32(0, true), i);
  }
  let changed = 0;
  for (const enc of gameData.encounters) {
    if (existing.has(enc.id)) {
      const idx = existing.get(enc.id);
      const raw = save.encounterResults.results.items[idx].slice();
      const v = new DataView(raw.buffer, raw.byteOffset, 72);
      if (v.getInt32(64, true) !== 1 || v.getInt32(68, true) !== 2) {
        v.setInt32(64, 1, true);
        v.setInt32(68, 2, true);
        save.encounterResults.results.items[idx] = raw;
        changed++;
      }
    } else {
      const raw = new Uint8Array(72);
      const v = new DataView(raw.buffer);
      v.setInt32(0, enc.id, true);
      v.setInt32(4, 0, true);
      v.setFloat64(8, 500.0, true);
      v.setFloat64(40, 1.0, true);
      v.setFloat64(48, 1.0, true);
      v.setUint16(56, 500, true);
      v.setUint16(58, 500, true);
      v.setInt32(64, 1, true); // success = true
      v.setInt32(68, 2, true); // successType = Real
      save.encounterResults.results.items.push(raw);
      changed++;
    }
  }
  if (changed > 0) save.encounterResults.updateId += 1n;
  return changed;
}

export function setEncounterCleared(save, encounterId, cleared) {
  const idx = save.encounterResults.results.items.findIndex((raw) => {
    const v = new DataView(raw.buffer, raw.byteOffset, 72);
    return v.getInt32(0, true) === encounterId;
  });
  if (idx >= 0) {
    const raw = save.encounterResults.results.items[idx].slice();
    const v = new DataView(raw.buffer, raw.byteOffset, 72);
    v.setInt32(64, cleared ? 1 : 0, true);
    v.setInt32(68, cleared ? 2 : 0, true);
    save.encounterResults.results.items[idx] = raw;
  } else if (cleared) {
    const raw = new Uint8Array(72);
    const v = new DataView(raw.buffer);
    v.setInt32(0, encounterId, true);
    v.setFloat64(8, 500.0, true);
    v.setFloat64(40, 1.0, true);
    v.setFloat64(48, 1.0, true);
    v.setUint16(56, 500, true);
    v.setUint16(58, 500, true);
    v.setInt32(64, 1, true);
    v.setInt32(68, 2, true);
    save.encounterResults.results.items.push(raw);
  }
  save.encounterResults.updateId += 1n;
}

export function setStoryRead(save, storyId, isRead) {
  if (isRead) {
    const st = ensureStoryEntry(save, storyId);
    st.maxLineCountRead = Math.max(st.maxLineCountRead, 1);
    st.isRead = 1;
    st.hasPlayedSongChallenge = 1;
    st.hasAllowedFastForwardSkipping = 1;
    save.storyState.updateId += 1n;
    return true;
  }
  const st = save.storyState.stories.find((x) => x.keyStoryId === storyId);
  if (st && (st.isRead !== 0 || st.hasPlayedSongChallenge !== 0)) {
    st.isRead = 0;
    st.hasPlayedSongChallenge = 0;
    save.storyState.updateId += 1n;
    return true;
  }
  return false;
}

export function unlockStoriesByAct(save, gameData, actId, markRead = true) {
  let changed = 0;
  const targets = (gameData.stories || []).filter((s) => s.act === actId);
  for (const s of targets) {
    if (markRead) {
      const st = ensureStoryEntry(save, s.id);
      if (
        st.isRead !== 1 ||
        st.hasPlayedSongChallenge !== 1 ||
        st.hasAllowedFastForwardSkipping !== 1
      ) {
        st.maxLineCountRead = Math.max(st.maxLineCountRead, 1);
        st.isRead = 1;
        st.hasPlayedSongChallenge = 1;
        st.hasAllowedFastForwardSkipping = 1;
        changed++;
      }
    } else {
      const st = save.storyState.stories.find((x) => x.keyStoryId === s.id);
      if (st && (st.isRead !== 0 || st.hasPlayedSongChallenge !== 0)) {
        st.isRead = 0;
        st.hasPlayedSongChallenge = 0;
        changed++;
      }
    }
  }
  if (markRead) save.general.block[75] = 1;
  if (changed > 0) save.storyState.updateId += 1n;
  return changed;
}

export function clearEncountersByAct(save, gameData, actId) {
  let changed = 0;
  const targets = (gameData.encounters || []).filter((e) => e.act === actId);
  const existing = new Map();
  for (let i = 0; i < save.encounterResults.results.items.length; i++) {
    const raw = save.encounterResults.results.items[i];
    const v = new DataView(raw.buffer, raw.byteOffset, 72);
    existing.set(v.getInt32(0, true), { idx: i, cleared: v.getInt32(64, true) === 1, type: v.getInt32(68, true) });
  }
  for (const enc of targets) {
    const cur = existing.get(enc.id);
    if (!cur || !cur.cleared || cur.type !== 2) {
      setEncounterCleared(save, enc.id, true);
      changed++;
    }
  }
  return changed;
}

export function unlockAllStory(save, gameData) {
  let changed = 0;
  for (const sid of gameData.storyIds) {
    const st = ensureStoryEntry(save, sid);
    if (
      st.isRead !== 1 ||
      st.hasPlayedSongChallenge !== 1 ||
      st.hasAllowedFastForwardSkipping !== 1
    ) {
      st.maxLineCountRead = Math.max(st.maxLineCountRead, 1);
      st.isRead = 1;
      st.hasPlayedSongChallenge = 1;
      st.hasAllowedFastForwardSkipping = 1;
      changed++;
    }
  }
  // Enable story fast forward globally (genBlock byte +75)
  save.general.block[75] = 1;
  // Also clear encounters so story progression gates open
  clearAllEncounters(save, gameData);
  if (changed > 0) save.storyState.updateId += 1n;
  return changed;
}

export function setSongStoryUnlocked(save, gameData, songId, unlocked) {
  const song = gameData.songs.find((s) => s.id === songId);
  if (!song || !song.unlockStoryIds || song.unlockStoryIds.length === 0) return false;
  for (const sid of song.unlockStoryIds) {
    setStoryRead(save, sid, unlocked);
  }
  return true;
}

export function unlockDiveBossSongs(save, gameData) {
  const diveSongs = gameData.songs.filter((s) => s.isDive);
  const map = new Map(save.arcade.songStates.map((s) => [s.songId, s]));
  for (const song of diveSongs) {
    let st = map.get(song.id);
    if (!st) {
      st = {
        songId: song.id,
        pad1: 0,
        fails: 0,
        interferenceLevel: 0,
        clearState: 0,
        hasFirstPlayedAfterLocate: 1,
        pad2: new Uint8Array(3),
      };
      save.arcade.songStates.push(st);
      map.set(song.id, st);
    } else if (st.interferenceLevel !== 0) {
      st.interferenceLevel = 0;
      st.hasFirstPlayedAfterLocate = 1;
    }
  }
  save.arcade.songStatesNull = false;
  save.arcade.songStates.sort((a, b) => a.songId - b.songId);
  save.arcade.hasCompletedDiveRecordIntro = 1;
  save.general.arcadeMode = 1;
  return diveSongs.length;
}

export function unlockAllSongs(save, gameData) {
  let changed = 0;
  // 1. Mark all song-rewarding StoryIdentifiers as read
  for (const rw of gameData.rewards) {
    if (rw.songIds.length === 0) continue;
    const st = ensureStoryEntry(save, rw.storyId);
    if (st.isRead !== 1 || st.hasPlayedSongChallenge !== 1) {
      st.maxLineCountRead = Math.max(st.maxLineCountRead, 1);
      st.isRead = 1;
      st.hasPlayedSongChallenge = 1;
      st.hasAllowedFastForwardSkipping = 1;
      changed++;
    }
  }
  if (changed > 0) save.storyState.updateId += 1n;

  // 2. Unlock all 16 Dive Record boss songs in ArcadeModeSaveStateV2 with InterferenceLevel.None = 0
  //    (The 75 non-Dive songs unlock automatically in Dive Records alongside Story Mode.)
  unlockDiveBossSongs(save, gameData);
  return gameData.songs.length;
}

export function setSongArcadeState(save, songId, interferenceLevel) {
  let st = save.arcade.songStates.find((s) => s.songId === songId);
  if (!st) {
    st = {
      songId,
      pad1: 0,
      fails: 0,
      interferenceLevel,
      clearState: 0,
      hasFirstPlayedAfterLocate: interferenceLevel >= 0 ? 1 : 0,
      pad2: new Uint8Array(3),
    };
    save.arcade.songStates.push(st);
    save.arcade.songStates.sort((a, b) => a.songId - b.songId);
  } else {
    st.interferenceLevel = interferenceLevel;
    if (interferenceLevel >= 0) st.hasFirstPlayedAfterLocate = 1;
  }
}

export function setArcadeCurrency(save, amount) {
  save.arcade.currency = Math.max(0, Math.min(500, Math.round(amount)));
}

export function completeAllTutorials(save) {
  // Set tutorial flags bytes +59..+74 in GeneralSaveStateV6.block
  // Flags 0..72 -> 73 bits (9 full bytes + bit 0 of 10th byte)
  for (let i = 59; i < 68; i++) save.general.block[i] = 0xff;
  save.general.block[68] = save.general.block[68] | 0x01;
  save.general.block[75] = 1; // enabledAnyStoryFastForwardSkipping
  save.grantsState.grants = save.grantsState.grants | 0x1fn;
  save.grantsState.updateId += 1n;
}

function normalizeAndSortIotas(items) {
  const dedup = new Map();
  for (const raw of items) {
    const k = Array.from(raw.subarray(0, 12))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const v = new DataView(raw.buffer, raw.byteOffset, 16);
    const cnt = v.getUint16(12, true);
    if (!dedup.has(k)) {
      dedup.set(k, raw.slice());
    } else {
      const existing = dedup.get(k);
      const ev = new DataView(existing.buffer, existing.byteOffset, 16);
      const sum = Math.min(65535, ev.getUint16(12, true) + cnt);
      ev.setUint16(12, sum, true);
    }
  }
  const merged = Array.from(dedup.values());
  merged.sort((a, b) => {
    const av = new DataView(a.buffer, a.byteOffset, 16).getUint32(0, true);
    const bv = new DataView(b.buffer, b.byteOffset, 16).getUint32(0, true);
    return av - bv;
  });
  return merged;
}

export function boostIotas(save, gameData, { potency = 120, count = 50, unlockAll40 = true } = {}) {
  const targetPot = Math.max(100, Math.min(999, Math.round(potency)));
  const targetCnt = Math.max(1, Math.min(999, Math.round(count)));

  // Boost existing iotas (skip special tutorial entries with potency > 200 unless targetPot > 200)
  const items = save.iotaInventory.allIota.items.map((raw) => {
    const copy = raw.slice();
    const v = new DataView(copy.buffer);
    const oldPacked = v.getUint32(0, true);
    const id = (oldPacked >>> 12) & 0x3f;
    const oldPot = (oldPacked >>> 2) & 0x3ff;
    const tcr = oldPacked & 0x3;
    const oldCnt = v.getUint16(12, true);
    if (oldPot <= 200 || targetPot > 200) {
      if (oldPot < targetPot) v.setUint32(0, packIotaIdPotency(id, targetPot, tcr), true);
    }
    if (oldCnt < targetCnt) v.setUint16(12, targetCnt, true);
    return copy;
  });

  if (unlockAll40) {
    for (const def of gameData.iotas) {
      const raw = new Uint8Array(16);
      const v = new DataView(raw.buffer);
      v.setUint32(0, packIotaIdPotency(def.id, targetPot, 3), true);
      v.setInt16(4, 0, true);
      v.setInt16(6, 0, true);
      v.setInt16(8, 0, true);
      v.setUint16(10, 0, true);
      v.setUint16(12, targetCnt, true);
      v.setUint16(14, 0, true);
      items.push(raw);
    }
  }

  save.iotaInventory.allIota.items = normalizeAndSortIotas(items);
  // Clear backingBytes so unused tail slots are zeroed cleanly
  save.iotaInventory.allIota.backingBytes = null;
  return save.iotaInventory.allIota.items.length;
}

export function updateCardStats(save, cardIndex, { basePower, baseFortitude, isSR }) {
  const raw = save.cardInventory.allCards.items[cardIndex].slice();
  const v = new DataView(raw.buffer);
  if (basePower !== undefined) v.setFloat64(16, Math.max(0, Number(basePower)), true);
  if (baseFortitude !== undefined) v.setFloat64(24, Math.max(0, Number(baseFortitude)), true);
  if (isSR !== undefined) raw[9] = isSR ? 1 : 0;
  save.cardInventory.allCards.items[cardIndex] = raw;
}

export function boostAllCards(save, { power = 9999, fortitude = 9999, makeSR = true } = {}) {
  for (let i = 0; i < save.cardInventory.allCards.items.length; i++) {
    const raw = save.cardInventory.allCards.items[i].slice();
    const v = new DataView(raw.buffer);
    if (power !== null) v.setFloat64(16, Math.max(v.getFloat64(16, true), power), true);
    if (fortitude !== null) v.setFloat64(24, Math.max(v.getFloat64(24, true), fortitude), true);
    if (makeSR) raw[9] = 1;
    save.cardInventory.allCards.items[i] = raw;
  }
  return save.cardInventory.allCards.items.length;
}

export function unlockAllEverything(save, gameData) {
  unlockAllMastery(save, gameData);
  unlockAllRecipeDiscovery(save, gameData);
  unlockAllStory(save, gameData);
  unlockAllSongs(save, gameData);
  setArcadeCurrency(save, 500);
  completeAllTutorials(save);
}

export function computeSaveSummary(save, gameData) {
  const storyMap = new Map(save.storyState.stories.map((s) => [s.keyStoryId, s]));
  const readStories = gameData.storyIds.filter((id) => {
    const s = storyMap.get(id);
    return s && s.isRead === 1;
  }).length;

  const arcMap = new Map(save.arcade.songStates.map((s) => [s.songId, s]));
  const isSongStoryUnlocked = (song) => {
    if (song.unlockStoryIds.length === 0) return true;
    return song.unlockStoryIds.some((sid) => {
      const s = storyMap.get(sid);
      return s && s.isRead === 1;
    });
  };
  const unlockedSongsStory = gameData.songs.filter(isSongStoryUnlocked).length;
  const unlockedSongsArcade = gameData.songs.filter((song) => {
    if (!song.isDive) return isSongStoryUnlocked(song);
    const st = arcMap.get(song.id);
    return st && st.interferenceLevel >= 0;
  }).length;

  let clearedEncounters = 0;
  const validEncIds = new Set(gameData.encounters.map((e) => e.id));
  for (const raw of save.encounterResults.results.items) {
    const v = new DataView(raw.buffer, raw.byteOffset, 72);
    if (validEncIds.has(v.getInt32(0, true)) && v.getInt32(64, true) === 1) {
      clearedEncounters++;
    }
  }

  let completedChals = 0;
  let totalChals = 0;
  let discovered100 = 0;
  const recMap = new Map(save.recipeState.recipes.map((r) => [r.recId, r]));
  for (const spec of gameData.recipes) {
    totalChals += spec.chalAmt;
    const rec = recMap.get(spec.id);
    if (!rec) continue;
    for (let ci = 0; ci < spec.chalAmt; ci++) {
      if ((rec.challengeCompleteFlags & (1 << (ci & 31))) !== 0) completedChals++;
    }
    if (
      rec.remainingSafeHiddenHexes &&
      rec.remainingSafeHiddenHexes.length === 0 &&
      rec.bonusAreasRevealed.length >= spec.bonusAreaIds.length
    ) {
      discovered100++;
    }
  }

  return {
    readStories,
    totalStories: gameData.storyIds.length,
    unlockedSongsStory,
    unlockedSongsArcade,
    totalSongs: gameData.songs.length,
    clearedEncounters,
    totalEncounters: gameData.encounters.length,
    completedChals,
    totalChals,
    discovered100,
    totalRecipes: gameData.recipes.length,
    cardsCount: save.cardInventory.allCards.items.length,
    iotasCount: save.iotaInventory.allIota.items.length,
    arcadeCurrency: save.arcade.currency,
  };
}
