import {
  parseSave,
  serializeSave,
  parseCardItem,
  parseIotaItem,
  computeSkills,
  computeSaveSummary,
  maxCharacterSkills,
  resetCharacterSkills,
  maxAllSkills,
  resetAllSkills,
  adjustSkillLevel,
  setRecipeChallenge,
  unlockAllMastery,
  unlockAllRecipeDiscovery,
  unlockAllSongs,
  setSongStoryUnlocked,
  unlockDiveBossSongs,
  setSongArcadeState,
  setArcadeCurrency,
  unlockAllStory,
  setStoryRead,
  unlockStoriesByAct,
  clearEncountersByAct,
  clearAllEncounters,
  setEncounterCleared,
  completeAllTutorials,
  boostIotas,
  updateCardStats,
  boostAllCards,
  unlockAllEverything,
  INTERFERENCE_LABELS,
  COLOR_NAMES,
} from './memorypack.js';
import { bindLazyTexture } from './bc7-webgl.js';

const CHAR_COLORS = ['#ff5874', '#52a9ff', '#ffd15c', '#c573ff', '#45f0b6'];
const POV_COLORS = {
  Nia: '#ff5874',
  Mei: '#52a9ff',
  Ayame: '#ffd15c',
  Iris: '#c573ff',
  Story: '#45f0b6',
  Ensemble: '#9ef3ff',
  Shared: '#8fb4cc',
};
const IOTA_HEX_COLORS = {
  1: '#ff5874', // Red
  2: '#ffd15c', // Yellow
  3: '#45f0b6', // Green
  4: '#52a9ff', // Blue
  5: '#c573ff', // Purple
};
const DIFF_LABELS = { 1: 'EVO', 2: 'MIN', 4: 'ULT', 8: 'FBD' };

const CHAR_SKILL_LABELS = [
  'Infusion (Max Iota Tier)',
  'Synesthesia',
  'Expanded Iota Limit',
  'Out of Bounds Tolerance',
  'Overlap Tolerance',
  'Disconnection Tolerance',
  'Augment Resolve',
];
const GLOBAL_SKILL_LABELS = [
  'Discovery Boost',
  'Intuition Boost',
  'Card Inventory Expansion',
  'Iota Retrieval Boost',
  'Iota Stack Boost',
  'Iota Potency Boost',
  'Iota Potency Maximization',
];

const REWARD_LABELS = {
  2: 'Infusion',
  3: 'Synesthesia',
  4: 'Iota Limit',
  5: 'OOB Tol.',
  6: 'Overlap Tol.',
  7: 'Disconn. Tol.',
  8: 'Discovery',
  9: 'Intuition',
  10: 'Card Inv.',
  11: 'Iota Retr.',
  12: 'Iota Stack',
  13: 'Iota Potency',
  14: 'Potency Max',
  15: 'Augment Res.',
};

const state = {
  gameData: null,
  save: null,
  origBytes: null,
  origSummary: null,
  sourcePath: null,
  sourceName: 'savestate_V6.sav',
  localSaves: [],
  isPublicWeb: false,
  gameRunning: false,
  dirtyCount: 0,
  dirtyKeys: new Set(),
  selectedChar: 0,
  activeTab: 'characters',
  packFilter: 'all',
  songSearch: '',
  storyActFilter: 'all',
  storyView: 'both',
  storyStatusFilter: 'all',
  storySearch: '',
  recipeCharFilter: 'all',
  recipeActFilter: 'all',
  recipeSearch: '',
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function toast(msg, kind = 'info') {
  const box = $('#toast-container');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function markDirty(delta = 1, key = null) {
  if (key && state.dirtyKeys.has(key)) {
    renderTelemetry();
    return;
  }
  if (key) state.dirtyKeys.add(key);
  state.dirtyCount += delta;
  const badge = $('#dirty-badge');
  const dlBadge = $('#download-dirty-badge');
  if (state.dirtyCount > 0) {
    if (badge) {
      badge.textContent = state.dirtyCount;
      badge.classList.toggle('hidden', state.isPublicWeb);
    }
    if (dlBadge) {
      dlBadge.textContent = state.dirtyCount;
      dlBadge.classList.toggle('hidden', !state.isPublicWeb);
    }
  } else {
    if (badge) badge.classList.add('hidden');
    if (dlBadge) dlBadge.classList.add('hidden');
  }
  renderTelemetry();
}

function resetDirty() {
  state.dirtyCount = 0;
  state.dirtyKeys.clear();
  const badge = $('#dirty-badge');
  const dlBadge = $('#download-dirty-badge');
  if (badge) badge.classList.add('hidden');
  if (dlBadge) dlBadge.classList.add('hidden');
}

function applyHostingModeUI() {
  const pub = state.isPublicWeb;
  $('#btn-load-local')?.classList.toggle('hidden', pub);
  $('#btn-write-local')?.classList.toggle('hidden', pub);
  $('#btn-welcome-load-local')?.classList.toggle('hidden', pub);

  const lblOpen = $('#lbl-open-file');
  const lblWOpen = $('#lbl-welcome-open-file');
  if (lblOpen) {
    lblOpen.classList.toggle('hud-btn-ghost', !pub);
    lblOpen.classList.toggle('hud-btn-cyan', pub);
  }
  if (lblWOpen) {
    lblWOpen.classList.toggle('hud-btn-ghost', !pub);
    lblWOpen.classList.toggle('hud-btn-cyan', pub);
  }
  const btnDl = $('#btn-download');
  if (btnDl) {
    btnDl.classList.toggle('hud-btn-mint', !pub);
    btnDl.classList.toggle('hud-btn-primary', pub);
  }
}

function setSaveLoadedUI(loaded) {
  $('#empty-state').classList.toggle('hidden', loaded);
  $('#telemetry-strip').classList.toggle('hidden', !loaded);
  $('#hud-nav').classList.toggle('hidden', !loaded);
  $('#btn-max-all').disabled = !loaded;
  $('#btn-download').disabled = !loaded;
  $('#btn-write-local').disabled = !loaded || !state.sourcePath;
  if (loaded) {
    const pill = $('#save-status-pill');
    pill.classList.add('loaded');
    pill.classList.toggle('warning', state.gameRunning);
    $('#save-status-text').textContent = state.gameRunning
      ? `${state.sourceName} (Game Running)`
      : `${state.sourceName} (${(state.origBytes.length / 1024).toFixed(1)} KB)`;
    switchTab(state.activeTab);
  }
}

function switchTab(tab) {
  state.activeTab = tab;
  $$('.nav-tab').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
  if (!state.save) return;
  $$('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tab}`);
  });
  renderActiveTab();
}

function renderActiveTab() {
  if (!state.save || !state.gameData) return;
  renderTelemetry();
  switch (state.activeTab) {
    case 'characters':
      renderCharactersTab();
      break;
    case 'songs':
      renderSongsTab();
      break;
    case 'story':
      renderStoryTab();
      break;
    case 'recipes':
      renderRecipesTab();
      break;
    case 'inventory':
      renderInventoryTab();
      break;
  }
}

function renderTelemetry() {
  if (!state.save || !state.gameData) return;
  const s = computeSaveSummary(state.save, state.gameData);
  $('#tel-mastery').textContent = `${s.completedChals} / ${s.totalChals}`;
  $('#tel-discovery').textContent = `${s.discovered100} / ${s.totalRecipes}`;
  $('#tel-songs-story').textContent = `${s.unlockedSongsStory} / ${s.totalSongs}`;
  $('#tel-songs-arcade').textContent = `${s.unlockedSongsArcade} / ${s.totalSongs}`;
  $('#tel-stories').textContent = `${s.readStories} / ${s.totalStories}`;
  $('#tel-encounters').textContent = `${s.clearedEncounters} / ${s.totalEncounters}`;
  $('#tel-inv').textContent = `${s.cardsCount} / ${s.iotasCount}`;
  $('#tel-currency').textContent = `${s.arcadeCurrency} / 500`;
}

// ---------- TAB 1: CHARACTERS ----------
function renderCharactersTab() {
  const { characters, maxGlobalSkills } = state.gameData;
  const { charSkills, globalSkills } = computeSkills(state.save, state.gameData);

  const grid = $('#character-cards');
  grid.innerHTML = '';
  for (const ch of characters) {
    const cur = charSkills[ch.id];
    const sumCur = cur.reduce((a, b) => a + b, 0);
    const sumMax = ch.maxSkills.reduce((a, b) => a + b, 0);
    const pct = sumMax > 0 ? Math.round((sumCur / sumMax) * 100) : 100;

    const card = document.createElement('div');
    card.className = `char-card ${state.selectedChar === ch.id ? 'selected' : ''}`;
    card.style.setProperty('--char-accent', CHAR_COLORS[ch.id]);
    card.innerHTML = `
      <div class="char-art-wrap">
        <img alt="${escapeHtml(ch.name)}" />
        <div class="char-art-overlay"></div>
      </div>
      <div class="char-card-body">
        <div class="char-name-row">
          <span class="char-name">${escapeHtml(ch.name.toUpperCase())}</span>
          <span class="char-total-lv">LV ${sumCur} / ${sumMax}</span>
        </div>
        <div class="char-mini-bar">
          <div class="char-mini-fill" style="width:${pct}%"></div>
        </div>
      </div>
    `;
    bindLazyTexture(card.querySelector('img'), ch.artKey, { immediate: true });
    card.addEventListener('click', () => {
      state.selectedChar = ch.id;
      renderCharactersTab();
    });
    grid.appendChild(card);
  }

  const selCh = characters[state.selectedChar];
  $('#selected-char-title').textContent = `Character Skills — ${selCh.name}`;
  const badge = $('#selected-char-badge');
  badge.textContent = selCh.name.toUpperCase();
  badge.style.borderColor = CHAR_COLORS[selCh.id];
  badge.style.color = CHAR_COLORS[selCh.id];

  renderSkillRows(
    $('#char-skills-list'),
    CHAR_SKILL_LABELS,
    charSkills[selCh.id],
    selCh.baseSkills,
    selCh.maxSkills,
    false,
    selCh.id
  );
  renderSkillRows(
    $('#global-skills-list'),
    GLOBAL_SKILL_LABELS,
    globalSkills,
    [0, 0, 0, 0, 0, 0, 0],
    maxGlobalSkills,
    true,
    0
  );
}

function renderSkillRows(container, labels, curVals, baseVals, maxVals, isGlobal, charIdx) {
  container.innerHTML = '';
  for (let i = 0; i < labels.length; i++) {
    const cur = curVals[i];
    const base = baseVals[i];
    const max = maxVals[i];
    const row = document.createElement('div');
    row.className = 'skill-row';
    const pipCount = Math.min(20, Math.max(1, max - base));
    const filledCount =
      max > base ? Math.round(((cur - base) / (max - base)) * pipCount) : 1;
    const maxed = cur >= max;

    let pipsHtml = '';
    for (let p = 0; p < pipCount; p++) {
      pipsHtml += `<div class="pip ${p < filledCount ? 'filled' : ''} ${maxed && p < filledCount ? 'maxed' : ''}"></div>`;
    }

    row.innerHTML = `
      <div class="skill-top">
        <span class="skill-name">${escapeHtml(labels[i])}</span>
        <div class="skill-controls">
          <button class="pip-btn" data-d="-1" ${cur <= base ? 'disabled' : ''}>−</button>
          <span class="skill-val ${maxed ? 'at-max' : ''}">${cur} / ${max}</span>
          <button class="pip-btn" data-d="1" ${cur >= max ? 'disabled' : ''}>+</button>
        </div>
      </div>
      <div class="pip-track">${pipsHtml}</div>
    `;
    row.querySelectorAll('.pip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.d);
        const changed = adjustSkillLevel(state.save, state.gameData, isGlobal, charIdx, i, delta);
        if (changed) {
          markDirty();
          renderCharactersTab();
        }
      });
    });
    container.appendChild(row);
  }
}

// ---------- TAB 2: SONGS & ARCADE ----------
function renderSongsTab() {
  $('#arcade-currency-range').value = state.save.arcade.currency;
  $('#arcade-currency-num').value = state.save.arcade.currency;

  const packBar = $('#pack-filters');
  if (packBar.children.length === 0) {
    const allBtn = document.createElement('button');
    allBtn.className = `filter-chip ${state.packFilter === 'all' ? 'active' : ''}`;
    allBtn.dataset.pack = 'all';
    allBtn.textContent = `All (${state.gameData.songs.length})`;
    packBar.appendChild(allBtn);

    const diveBtn = document.createElement('button');
    diveBtn.className = `filter-chip ${state.packFilter === 'dive' ? 'active' : ''}`;
    diveBtn.dataset.pack = 'dive';
    diveBtn.textContent = `Dive Bosses (${state.gameData.songs.filter((s) => s.isDive).length})`;
    packBar.appendChild(diveBtn);

    for (const pk of state.gameData.packs) {
      const btn = document.createElement('button');
      btn.className = `filter-chip ${state.packFilter === String(pk.id) ? 'active' : ''}`;
      btn.dataset.pack = String(pk.id);
      btn.textContent = pk.name;
      packBar.appendChild(btn);
    }

    packBar.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      state.packFilter = btn.dataset.pack;
      $$('#pack-filters .filter-chip').forEach((b) => b.classList.toggle('active', b === btn));
      renderSongsList();
    });
  }
  renderSongsList();
}

function renderSongsList() {
  const storyMap = new Map(state.save.storyState.stories.map((s) => [s.keyStoryId, s]));
  const arcMap = new Map(state.save.arcade.songStates.map((s) => [s.songId, s]));
  const hsBest = new Map();
  for (const hs of state.save.gameResults.highscoresSummary) {
    const cur = hsBest.get(hs.songId);
    if (!cur || BigInt(hs.score) > BigInt(cur.score)) hsBest.set(hs.songId, hs);
  }

  const q = state.songSearch.trim().toLowerCase();
  const filtered = state.gameData.songs.filter((s) => {
    if (state.packFilter === 'dive' && !s.isDive) return false;
    else if (state.packFilter !== 'all' && state.packFilter !== 'dive') {
      const pk = state.gameData.packs.find((p) => String(p.id) === state.packFilter);
      if (!pk || !pk.songIds.includes(s.id)) return false;
    }
    if (q && !s.title.toLowerCase().includes(q) && !s.artist.toLowerCase().includes(q) && !s.base.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  const grid = $('#songs-grid');
  grid.innerHTML = '';
  for (const song of filtered) {
    const storyUnlocked =
      song.unlockStoryIds.length === 0 ||
      song.unlockStoryIds.some((sid) => {
        const st = storyMap.get(sid);
        return st && st.isRead === 1;
      });
    const arcSt = arcMap.get(song.id);
    const interf = arcSt ? arcSt.interferenceLevel : -1;
    const best = hsBest.get(song.id);

    const card = document.createElement('div');
    card.className = 'song-card';
    const chartsHtml = song.charts
      .map((c) => `<span class="diff-pill diff-${c.diff}">${DIFF_LABELS[c.diff] || c.diff} ${c.level}</span>`)
      .join('');
    const optsHtml = Object.entries(INTERFERENCE_LABELS)
      .map(([val, lbl]) => `<option value="${val}" ${Number(val) === interf ? 'selected' : ''}>${lbl}</option>`)
      .join('');

    const canToggleStory = song.unlockStoryIds.length > 0;
    const isDlc = song.packId >= 7;
    const unlockBtnHtml = canToggleStory
      ? `<button type="button" class="song-unlock-btn ${storyUnlocked ? 'is-unlocked' : 'is-locked'}" title="Click to toggle Story unlock state">${storyUnlocked ? 'UNLOCKED' : 'LOCKED'}</button>`
      : isDlc
        ? `<button type="button" class="song-unlock-btn is-default" title="DLC track — owned/unlocked separately via Steam DLC">DLC</button>`
        : `<button type="button" class="song-unlock-btn is-default" title="Starter track — always unlocked in-game">DEFAULT · UNLOCKED</button>`;

    const diveControlHtml = isDlc
      ? ''
      : song.isDive
        ? `<select class="song-interf-select" title="Dive Records Boss Interference Level">${optsHtml}</select>`
        : `<span class="dive-sync-pill ${storyUnlocked ? 'is-unlocked' : 'is-locked'}" title="Non-boss tracks unlock automatically in Dive Records alongside Story Mode">${storyUnlocked ? 'Dive: Unlocked' : 'Dive: Locked'}</span>`;

    card.innerHTML = `
      <div class="song-jacket">${song.hasJacket ? '<img alt="" />' : ''}</div>
      <div class="song-meta">
        <div>
          <div class="song-title" title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</div>
          <div class="song-artist">${escapeHtml(song.artist || song.base)}${song.isDive ? ' · DIVE BOSS' : ''}</div>
          <div class="song-charts">${chartsHtml}</div>
        </div>
        <div class="song-bottom">
          ${unlockBtnHtml}
          ${best ? `<span class="muted" style="font-size:10px">${(Number(best.score) / 1e6).toFixed(2)}M</span>` : ''}
          ${diveControlHtml}
        </div>
      </div>
    `;
    const img = card.querySelector('img');
    if (img) bindLazyTexture(img, song.jacketKey);
    const unlockBtn = card.querySelector('.song-unlock-btn');
    if (unlockBtn) {
      unlockBtn.addEventListener('click', () => {
        if (!canToggleStory) {
          toast(
            `${song.title} is a ${song.packId >= 7 ? 'DLC' : 'starter'} track and is always unlocked by default in-game.`,
            'info'
          );
          return;
        }
        setSongStoryUnlocked(state.save, state.gameData, song.id, !storyUnlocked);
        markDirty();
        renderSongsList();
      });
    }
    const interfSel = card.querySelector('select');
    if (interfSel) {
      interfSel.addEventListener('change', (e) => {
        setSongArcadeState(state.save, song.id, Number(e.target.value));
        markDirty();
      });
    }
    grid.appendChild(card);
  }
}

// ---------- TAB 3: STORY & ENCOUNTERS (BY ACT) ----------
function renderStoryTab() {
  const s = computeSaveSummary(state.save, state.gameData);
  $('#story-prog-text').textContent = `${s.readStories} / ${s.totalStories}`;
  $('#story-prog-fill').style.width = `${(s.readStories / Math.max(1, s.totalStories)) * 100}%`;
  $('#enc-prog-text').textContent = `${s.clearedEncounters} / ${s.totalEncounters}`;
  $('#enc-prog-fill').style.width = `${(s.clearedEncounters / Math.max(1, s.totalEncounters)) * 100}%`;
  $('#toggle-fast-forward').checked = state.save.general.block[75] === 1;

  const actBar = $('#story-act-filters');
  if (actBar.children.length === 0) {
    const allBtn = document.createElement('button');
    allBtn.className = `filter-chip ${state.storyActFilter === 'all' ? 'active' : ''}`;
    allBtn.dataset.act = 'all';
    allBtn.textContent = 'All Acts';
    actBar.appendChild(allBtn);

    for (const act of state.gameData.acts || []) {
      const btn = document.createElement('button');
      btn.className = `filter-chip ${state.storyActFilter === act.id ? 'active' : ''}`;
      btn.dataset.act = act.id;
      btn.textContent = `${act.label} · ${act.title}`;
      actBar.appendChild(btn);
    }

    actBar.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      state.storyActFilter = btn.dataset.act;
      $$('#story-act-filters .filter-chip').forEach((b) => b.classList.toggle('active', b === btn));
      renderStoryActs();
    });
  }

  renderStoryActs();
}

function renderStoryActs() {
  const storyMap = new Map(state.save.storyState.stories.map((s) => [s.keyStoryId, s]));
  const clearedSet = new Set();
  for (const raw of state.save.encounterResults.results.items) {
    const v = new DataView(raw.buffer, raw.byteOffset, 72);
    if (v.getInt32(64, true) === 1) clearedSet.add(v.getInt32(0, true));
  }

  const q = state.storySearch.trim().toLowerCase();
  const acts = state.gameData.acts || [];
  const allStories = state.gameData.stories || [];
  const allEncs = state.gameData.encounters || [];
  const container = $('#story-acts-container');
  container.innerHTML = '';

  const visibleActs =
    state.storyActFilter === 'all'
      ? acts
      : acts.filter((a) => a.id === state.storyActFilter);

  let renderedAny = false;

  for (const act of visibleActs) {
    const actStories = allStories.filter((st) => st.act === act.id);
    const actEncs = allEncs.filter((enc) => enc.act === act.id);
    const readInAct = actStories.filter((st) => storyMap.get(st.id)?.isRead === 1).length;
    const clearedInAct = actEncs.filter((enc) => clearedSet.has(enc.id)).length;

    const filteredStories =
      state.storyView === 'encounters'
        ? []
        : actStories.filter((st) => {
            const isRead = storyMap.get(st.id)?.isRead === 1;
            if (state.storyStatusFilter === 'completed' && !isRead) return false;
            if (state.storyStatusFilter === 'incomplete' && isRead) return false;
            if (q) {
              const unlockText = st.unlocks.map((u) => u.label).join(' ').toLowerCase();
              const reqText = st.requiredEncounters.join(' ').toLowerCase();
              if (
                !st.code.toLowerCase().includes(q) &&
                !st.title.toLowerCase().includes(q) &&
                !st.pov.toLowerCase().includes(q) &&
                !unlockText.includes(q) &&
                !reqText.includes(q)
              ) {
                return false;
              }
            }
            return true;
          });

    const filteredEncs =
      state.storyView === 'stories'
        ? []
        : actEncs.filter((enc) => {
            const isClr = clearedSet.has(enc.id);
            if (state.storyStatusFilter === 'completed' && !isClr) return false;
            if (state.storyStatusFilter === 'incomplete' && isClr) return false;
            if (q) {
              if (
                !enc.code.toLowerCase().includes(q) &&
                !enc.title.toLowerCase().includes(q) &&
                !enc.opponent.toLowerCase().includes(q) &&
                !enc.slug.toLowerCase().includes(q)
              ) {
                return false;
              }
            }
            return true;
          });

    if (filteredStories.length === 0 && filteredEncs.length === 0) continue;
    renderedAny = true;

    const sec = document.createElement('section');
    sec.className = 'act-section hud-panel';
    sec.innerHTML = `
      <div class="act-header">
        <div class="act-title-cluster">
          <span class="badge badge-cyan act-badge">${escapeHtml(act.label.toUpperCase())}</span>
          <div>
            <h3 class="act-title">${escapeHtml(act.title)}</h3>
            <div class="act-meta">${escapeHtml(act.dateSpan)} · Stories: <strong>${readInAct}/${actStories.length}</strong>${actEncs.length ? ` · Encounters: <strong>${clearedInAct}/${actEncs.length}</strong>` : ''}</div>
          </div>
        </div>
        <div class="act-actions">
          <button class="hud-btn hud-btn-gold btn-act-unlock-stories" data-act="${act.id}">★ Unlock ${escapeHtml(act.label)} Stories</button>
          ${actEncs.length ? `<button class="hud-btn hud-btn-cyan btn-act-clear-encs" data-act="${act.id}">✓ Clear ${escapeHtml(act.label)} Encounters</button>` : ''}
        </div>
      </div>
    `;

    sec.querySelector('.btn-act-unlock-stories').addEventListener('click', () => {
      const n = unlockStoriesByAct(state.save, state.gameData, act.id, true);
      markDirty();
      renderStoryTab();
      toast(`Marked ${act.label} story episodes read (${n} updated).`, 'success');
    });

    const clearBtn = sec.querySelector('.btn-act-clear-encs');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        const n = clearEncountersByAct(state.save, state.gameData, act.id);
        markDirty();
        renderStoryTab();
        toast(`Cleared ${act.label} encounters (${n} updated).`, 'success');
      });
    }

    if (filteredStories.length > 0) {
      const sh = document.createElement('div');
      sh.className = 'act-subhead';
      sh.innerHTML = `<span>STORY EPISODES</span><span class="muted">${filteredStories.length} shown</span>`;
      sec.appendChild(sh);

      const sGrid = document.createElement('div');
      sGrid.className = 'stories-grid';
      for (const st of filteredStories) {
        const isRead = storyMap.get(st.id)?.isRead === 1;
        const povColor = POV_COLORS[st.pov] || '#9ef3ff';
        const rewardTags = st.unlocks
          .map((u) => {
            const sym = u.kind === 'song' ? '♪' : u.kind === 'recipe' ? '◈' : '⚔';
            return `<span class="reward-tag reward-${u.kind}">${sym} ${escapeHtml(u.label)}</span>`;
          })
          .join('');
        const gateTags = st.requiredEncounters
          .map((code) => `<span class="reward-tag reward-gate">Gate: ${escapeHtml(code)}</span>`)
          .join('');

        const card = document.createElement('div');
        card.className = `story-node-card ${isRead ? 'read' : ''}`;
        card.innerHTML = `
          <div class="story-node-top">
            <span class="story-code">${escapeHtml(st.code)}</span>
            <span class="pov-pill" style="--pov-col:${povColor}">${escapeHtml(st.pov)}</span>
            ${st.isMemory ? '<span class="badge badge-gold">MEMORY</span>' : ''}
            <button class="story-toggle ${isRead ? 'read' : ''}">${isRead ? 'READ' : 'MARK READ'}</button>
          </div>
          <div class="story-node-title">${escapeHtml(st.title)}</div>
          ${rewardTags || gateTags ? `<div class="story-rewards">${rewardTags}${gateTags}</div>` : ''}
        `;
        card.querySelector('button').addEventListener('click', () => {
          setStoryRead(state.save, st.id, !isRead);
          markDirty();
          renderStoryTab();
        });
        sGrid.appendChild(card);
      }
      sec.appendChild(sGrid);
    }

    if (filteredEncs.length > 0) {
      const eh = document.createElement('div');
      eh.className = 'act-subhead';
      eh.innerHTML = `<span>PLAYABLE ENCOUNTERS</span><span class="muted">${filteredEncs.length} shown</span>`;
      sec.appendChild(eh);

      const eGrid = document.createElement('div');
      eGrid.className = 'enc-grid';
      for (const enc of filteredEncs) {
        const isClr = clearedSet.has(enc.id);
        const kindBadge =
          enc.kind === 'story'
            ? '<span class="badge badge-gold">CLASH</span>'
            : '<span class="badge badge-cyan">BATTLE</span>';
        const el = document.createElement('div');
        el.className = `enc-card ${isClr ? 'cleared' : ''}`;
        el.innerHTML = `
          <div class="enc-body">
            <div class="enc-top-row">
              <span class="story-code">${escapeHtml(enc.code)}</span>
              ${kindBadge}
            </div>
            <div class="enc-title">${escapeHtml(enc.title)}</div>
            <div class="enc-sub">${enc.opponent ? `vs ${escapeHtml(enc.opponent)} · ` : ''}Rating ${enc.difficultyRating}</div>
          </div>
          <button class="enc-toggle ${isClr ? 'cleared' : ''}">${isClr ? 'CLEARED' : 'MARK CLEAR'}</button>
        `;
        el.querySelector('button').addEventListener('click', () => {
          setEncounterCleared(state.save, enc.id, !isClr);
          markDirty();
          renderStoryTab();
        });
        eGrid.appendChild(el);
      }
      sec.appendChild(eGrid);
    }

    container.appendChild(sec);
  }

  if (!renderedAny) {
    container.innerHTML = `<div class="hud-panel empty-filter-msg">No story episodes or encounters match the current filters.</div>`;
  }
}

// ---------- TAB 4: RECIPES & MASTERY ----------
function renderRecipesTab() {
  const charBar = $('#recipe-char-filters');
  if (charBar.children.length === 0) {
    const allBtn = document.createElement('button');
    allBtn.className = 'filter-chip active';
    allBtn.dataset.char = 'all';
    allBtn.textContent = `All (${state.gameData.recipes.length})`;
    charBar.appendChild(allBtn);

    for (const ch of state.gameData.characters) {
      const btn = document.createElement('button');
      btn.className = 'filter-chip';
      btn.dataset.char = String(ch.id);
      btn.textContent = ch.name;
      charBar.appendChild(btn);
    }
    charBar.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      state.recipeCharFilter = btn.dataset.char;
      $$('#recipe-char-filters .filter-chip').forEach((b) => b.classList.toggle('active', b === btn));
      renderRecipesList();
    });
  }

  const actBar = $('#recipe-act-filters');
  if (actBar.children.length === 0) {
    const allBtn = document.createElement('button');
    allBtn.className = 'filter-chip active';
    allBtn.dataset.act = 'all';
    allBtn.textContent = 'All Acts';
    actBar.appendChild(allBtn);

    for (const act of state.gameData.acts || []) {
      const btn = document.createElement('button');
      btn.className = 'filter-chip';
      btn.dataset.act = act.id;
      btn.textContent = act.label;
      actBar.appendChild(btn);
    }
    actBar.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      state.recipeActFilter = btn.dataset.act;
      $$('#recipe-act-filters .filter-chip').forEach((b) => b.classList.toggle('active', b === btn));
      renderRecipesList();
    });
  }

  renderRecipesList();
}

function renderRecipesList() {
  const recMap = new Map(state.save.recipeState.recipes.map((r) => [r.recId, r]));
  const q = state.recipeSearch.trim().toLowerCase();
  const filtered = state.gameData.recipes.filter((r) => {
    if (state.recipeCharFilter !== 'all' && String(r.character) !== state.recipeCharFilter) return false;
    if (state.recipeActFilter !== 'all' && r.act !== state.recipeActFilter) return false;
    if (
      q &&
      !r.title.toLowerCase().includes(q) &&
      !r.idStr.toLowerCase().includes(q) &&
      !(r.actLabel || '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const grid = $('#recipes-grid');
  grid.innerHTML = '';
  for (const spec of filtered) {
    const rec = recMap.get(spec.id);
    const flags = rec ? rec.challengeCompleteFlags : 0;
    const revSafeCnt = rec && rec.revealedSafeHexes ? rec.revealedSafeHexes.length / 8 : 0;
    const totalSafe = spec.safeHexes.length || 1;
    const discPct = Math.min(100, Math.round((revSafeCnt / totalSafe) * 100));
    const ch = state.gameData.characters[spec.character];

    const card = document.createElement('div');
    card.className = 'recipe-card';

    let chalsHtml = '';
    for (let ci = 0; ci < spec.chalAmt; ci++) {
      const done = (flags & (1 << (ci & 31))) !== 0;
      const rews = spec.rewards
        .filter((rw) => rw.ci === ci)
        .map((rw) => `${REWARD_LABELS[rw.rt] || 'RT' + rw.rt} +${rw.amt}`)
        .join(', ');
      chalsHtml += `
        <label class="chal-check">
          <input type="checkbox" data-rec="${spec.id}" data-ci="${ci}" ${done ? 'checked' : ''} />
          <span>Challenge ${ci + 1}</span>
          <span class="chal-rew">${escapeHtml(rews)}</span>
        </label>
      `;
    }

    card.innerHTML = `
      <div class="recipe-head">
        <div class="recipe-art">${spec.hasArt ? '<img alt="" />' : ''}</div>
        <div class="recipe-info">
          <div class="recipe-code">${escapeHtml(spec.actLabel || '')} · ${escapeHtml(spec.idStr)} · ${escapeHtml(ch ? ch.name : '')} · T${spec.tier}${spec.isSR ? ' · SR' : ''}</div>
          <div class="recipe-title" title="${escapeHtml(spec.title)}">${escapeHtml(spec.title)}</div>
          <div class="recipe-stats-mini">Discovery: <strong>${discPct}%</strong> · Bonus POW ${rec ? rec.basePower : 0} / FORT ${rec ? rec.baseFortitude : 0}</div>
          <div class="prog-bar" style="height:6px"><div class="prog-fill ${discPct >= 100 ? 'fill-gold' : 'fill-cyan'}" style="width:${discPct}%"></div></div>
        </div>
      </div>
      <div class="recipe-chals">${chalsHtml}</div>
    `;
    const img = card.querySelector('img');
    if (img) bindLazyTexture(img, spec.cardArtKey);
    card.querySelectorAll('input[type="checkbox"]').forEach((chk) => {
      chk.addEventListener('change', () => {
        setRecipeChallenge(state.save, state.gameData, Number(chk.dataset.rec), Number(chk.dataset.ci), chk.checked);
        markDirty();
      });
    });
    grid.appendChild(card);
  }
}

// ---------- TAB 5: INVENTORY & SYSTEM ----------
function renderInventoryTab() {
  $('#iota-count-badge').textContent = `${state.save.iotaInventory.allIota.items.length} stacks`;
  $('#toggle-assist-mode').checked = state.save.general.assistMode === 1;
  $('#toggle-arcade-mode').checked = state.save.general.arcadeMode === 1;
  $('#toggle-sys-ff').checked = state.save.general.block[75] === 1;
  $('#select-active-char').value = String(state.save.general.selectedCharacter);

  const ownedByBase = new Map();
  for (const raw of state.save.iotaInventory.allIota.items) {
    const it = parseIotaItem(raw);
    const cur = ownedByBase.get(it.iotaId) || { maxPot: 0, totalCnt: 0 };
    if (it.potency > cur.maxPot) cur.maxPot = it.potency;
    cur.totalCnt += it.count;
    ownedByBase.set(it.iotaId, cur);
  }
  const matrix = $('#iota-matrix');
  matrix.innerHTML = '';
  for (const def of state.gameData.iotas) {
    const own = ownedByBase.get(def.id);
    const colHex = IOTA_HEX_COLORS[def.color] || '#9ef3ff';
    const el = document.createElement('div');
    el.className = `iota-cell ${own ? 'owned' : ''}`;
    el.style.setProperty('--iota-col', colHex);
    el.innerHTML = `
      <div class="iota-cell-code">${escapeHtml(def.idStr)}</div>
      <div class="iota-cell-meta">T${def.tier} · Sz ${def.size}</div>
      <div class="iota-cell-meta">${own ? `×${own.totalCnt} · Pot ${own.maxPot}` : 'Not owned'}</div>
    `;
    matrix.appendChild(el);
  }

  const cGrid = $('#cards-grid');
  cGrid.innerHTML = '';
  state.save.cardInventory.allCards.items.forEach((raw, idx) => {
    const c = parseCardItem(raw);
    const meta = state.gameData.cardNames[String(c.cardBaseId)];
    const el = document.createElement('div');
    el.className = 'inv-card-item';
    el.innerHTML = `
      <div class="inv-card-art">${meta && meta.artKey ? '<img alt="" />' : ''}</div>
      <div class="inv-card-body">
        <div class="inv-card-title" title="${escapeHtml(meta ? meta.title : 'Card #' + c.cardBaseId)}">${escapeHtml(meta ? meta.title : 'Card #' + c.cardBaseId)}</div>
        <div class="muted" style="font-size:10px">${COLOR_NAMES[c.colorType] || 'C' + c.colorType} · T${c.tierIndex}${c.isSR ? ' · ★ SR' : ''}</div>
        <div class="inv-card-inputs">
          <label>POW<input type="number" data-f="pow" value="${Math.round(c.basePower)}" /></label>
          <label>FORT<input type="number" data-f="fort" value="${Math.round(c.baseFortitude)}" /></label>
          <label style="flex-direction:row;align-items:center;gap:3px;margin-top:12px"><input type="checkbox" data-f="sr" ${c.isSR ? 'checked' : ''} style="width:14px;height:14px" />SR</label>
        </div>
      </div>
    `;
    const img = el.querySelector('img');
    if (img && meta && meta.artKey) bindLazyTexture(img, meta.artKey);
    el.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('change', () => {
        const f = inp.dataset.f;
        if (f === 'pow') updateCardStats(state.save, idx, { basePower: Number(inp.value) });
        if (f === 'fort') updateCardStats(state.save, idx, { baseFortitude: Number(inp.value) });
        if (f === 'sr') updateCardStats(state.save, idx, { isSR: inp.checked });
        markDirty(1, `card-${idx}-${f}`);
      });
    });
    cGrid.appendChild(el);
  });
}

// ---------- SAVE IO ----------
function loadSaveBuffer(bytes, name, localPath = null) {
  try {
    const parsed = parseSave(bytes);
    state.origBytes = bytes;
    state.save = parsed;
    state.origSummary = computeSaveSummary(parsed, state.gameData);
    state.sourceName = name;
    state.sourcePath = localPath;
    state.selectedChar = parsed.general.selectedCharacter < 5 ? parsed.general.selectedCharacter : 0;
    resetDirty();
    setSaveLoadedUI(true);
    toast(`Loaded ${name} successfully.`, 'success');
  } catch (err) {
    console.error(err);
    toast(`Failed to parse save file: ${err.message}`, 'error');
  }
}

async function fetchLocalSaves() {
  try {
    const resp = await fetch('/api/local-saves');
    if (!resp.ok) throw new Error('static');
    const data = await resp.json();
    state.isPublicWeb = false;
    applyHostingModeUI();
    state.localSaves = data.saves || [];
    state.gameRunning = !!data.gameRunning;
    const list = $('#local-saves-list');
    list.innerHTML = '';
    if (state.localSaves.length === 0) {
      list.innerHTML = `<div class="muted" style="font-size:12px">No .sav file detected automatically — drag &amp; drop a file manually.</div>`;
    } else {
      for (const s of state.localSaves) {
        const el = document.createElement('div');
        el.className = 'local-save-item';
        el.innerHTML = `
          <div>
            <strong>${escapeHtml(s.fileName)}</strong> (Steam ID: ${escapeHtml(s.steamId)})
            <div class="muted">${(s.size / 1024).toFixed(1)} KB · ${s.hasBackup ? 'Backup .bak exists' : 'No .bak backup yet'}</div>
          </div>
          <span class="badge ${state.gameRunning ? 'badge-red' : 'badge-mint'}">${state.gameRunning ? 'GAME RUNNING' : 'READY'}</span>
        `;
        list.appendChild(el);
      }
    }
  } catch {
    state.isPublicWeb = true;
    applyHostingModeUI();
    const list = $('#local-saves-list');
    if (list) {
      list.innerHTML = `
        <div class="local-save-item save-path-helper">
          <div>
            <strong>Windows / Steam Save Folder</strong>
            <div class="muted"><code>%USERPROFILE%\\AppData\\LocalLow\\lowiro\\infalsus\\{SteamID}\\release\\</code></div>
          </div>
          <button type="button" id="btn-copy-save-path" class="hud-btn hud-btn-ghost">Copy Folder Path</button>
        </div>
      `;
      const copyBtn = $('#btn-copy-save-path');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          const savePath = '%USERPROFILE%\\AppData\\LocalLow\\lowiro\\infalsus';
          try {
            await navigator.clipboard.writeText(savePath);
            toast('Copied save folder path! Paste it into your File Explorer address bar.', 'success');
          } catch {
            toast('Save path: ' + savePath, 'info');
          }
        });
      }
    }
  }
}

async function loadFromLocalDefault() {
  await fetchLocalSaves();
  if (state.localSaves.length === 0) {
    toast('No local save file found. Please browse for a .sav file manually.', 'warn');
    return;
  }
  const target = state.localSaves[0];
  try {
    const resp = await fetch(`/api/local-save?path=${encodeURIComponent(target.path)}`);
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ error: 'HTTP ' + resp.status }));
      throw new Error(err.error);
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    loadSaveBuffer(bytes, target.fileName, target.path);
  } catch (err) {
    toast(`Could not load local save: ${err.message}`, 'error');
  }
}

function downloadSave() {
  if (!state.save) return;
  try {
    const out = serializeSave(state.save);
    const blob = new Blob([out], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = state.sourceName || 'savestate_V6.sav';
    a.click();
    URL.revokeObjectURL(url);
    if (state.isPublicWeb) resetDirty();
    toast(`Exported ${a.download} (${out.length.toLocaleString()} bytes).`, 'success');
  } catch (err) {
    toast(`Export failed: ${err.message}`, 'error');
  }
}

async function writeLocalSave() {
  if (!state.save || !state.sourcePath) return;
  try {
    const out = serializeSave(state.save);
    const resp = await fetch(`/api/local-save?path=${encodeURIComponent(state.sourcePath)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: out,
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Write failed');
    resetDirty();
    state.origBytes = out;
    toast(`Saved directly to game folder (${data.size.toLocaleString()} bytes) with .bak backup.`, 'success');
  } catch (err) {
    toast(`Failed to write save file: ${err.message}`, 'error');
  }
}

// ---------- INIT ----------
async function init() {
  try {
    let resp = await fetch('/api/gamedata').catch(() => null);
    if (!resp || !resp.ok) {
      resp = await fetch('/assets/gamedata.json');
    }
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    state.gameData = await resp.json();
    if (state.gameData.backgrounds && state.gameData.backgrounds.workshop) {
      bindLazyTexture($('#bg-layer'), state.gameData.backgrounds.workshop, { immediate: true });
    }
  } catch (err) {
    toast(`Failed to load game data: ${err.message}`, 'error');
  }

  await fetchLocalSaves();

  // Tabs
  $$('.nav-tab').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  // File load buttons
  $('#btn-load-local').addEventListener('click', loadFromLocalDefault);
  $('#btn-welcome-load-local').addEventListener('click', loadFromLocalDefault);
  ['#file-input', '#file-input-welcome'].forEach((sel) => {
    $(sel).addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const bytes = new Uint8Array(await f.arrayBuffer());
      loadSaveBuffer(bytes, f.name, null);
      e.target.value = '';
    });
  });

  // Drag and drop anywhere
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    $('#drop-overlay').classList.remove('hidden');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) $('#drop-overlay').classList.add('hidden');
  });
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    $('#drop-overlay').classList.add('hidden');
    const f = e.dataTransfer.files[0];
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    loadSaveBuffer(bytes, f.name, null);
  });

  // Header actions
  $('#btn-download').addEventListener('click', downloadSave);
  $('#btn-write-local').addEventListener('click', writeLocalSave);
  $('#btn-max-all').addEventListener('click', () => {
    unlockAllEverything(state.save, state.gameData);
    markDirty();
    renderActiveTab();
    toast('Maxed all skills and unlocked 91 songs, 236 stories, 76 encounters, 42 masteries & 100% discovery!', 'success');
  });

  // Character tab actions
  $('#btn-char-max-selected').addEventListener('click', () => {
    maxCharacterSkills(state.save, state.gameData, state.selectedChar);
    markDirty();
    renderCharactersTab();
    toast(`Maxed all skills for ${state.gameData.characters[state.selectedChar].name}.`, 'success');
  });
  $('#btn-char-max-all').addEventListener('click', () => {
    maxAllSkills(state.save, state.gameData);
    markDirty();
    renderCharactersTab();
    toast('Maxed all 5 characters and Global Skills.', 'success');
  });
  $('#btn-char-reset-all').addEventListener('click', () => {
    resetAllSkills(state.save, state.gameData);
    markDirty();
    renderCharactersTab();
    toast('Reset all skills to base levels.', 'warn');
  });

  // Songs tab actions
  const syncCurr = (val) => {
    const prev = state.save.arcade.currency;
    setArcadeCurrency(state.save, Number(val));
    $('#arcade-currency-range').value = state.save.arcade.currency;
    $('#arcade-currency-num').value = state.save.arcade.currency;
    if (state.save.arcade.currency !== prev) {
      markDirty(1, 'arcade-currency');
    } else {
      renderTelemetry();
    }
  };
  $('#arcade-currency-range').addEventListener('input', (e) => syncCurr(e.target.value));
  $('#arcade-currency-num').addEventListener('change', (e) => syncCurr(e.target.value));
  $('#btn-unlock-dive-bosses').addEventListener('click', () => {
    unlockDiveBossSongs(state.save, state.gameData);
    markDirty();
    renderSongsTab();
    toast('Unlocked all 16 Dive Record boss songs with 0% interference.', 'success');
  });
  $('#btn-unlock-all-songs').addEventListener('click', () => {
    unlockAllSongs(state.save, state.gameData);
    markDirty();
    renderSongsTab();
    toast('Unlocked all 91 songs (Story & Dive Records / Arcade).', 'success');
  });
  $('#song-search').addEventListener('input', (e) => {
    state.songSearch = e.target.value;
    renderSongsList();
  });

  // Story tab actions
  $('#btn-unlock-all-story').addEventListener('click', () => {
    unlockAllStory(state.save, state.gameData);
    markDirty();
    renderStoryTab();
    toast('Unlocked all 236 story episodes and enabled fast-forward skipping.', 'success');
  });
  $('#btn-clear-all-encounters').addEventListener('click', () => {
    clearAllEncounters(state.save, state.gameData);
    markDirty();
    renderStoryTab();
    toast(`Cleared all ${state.gameData.encounters.length} playable encounters.`, 'success');
  });
  $('#toggle-fast-forward').addEventListener('change', (e) => {
    state.save.general.block[75] = e.target.checked ? 1 : 0;
    markDirty();
  });
  $$('[data-story-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.storyView = btn.dataset.storyView;
      $$('[data-story-view]').forEach((b) => b.classList.toggle('active', b === btn));
      renderStoryActs();
    });
  });
  $$('[data-story-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.storyStatusFilter = btn.dataset.storyStatus;
      $$('[data-story-status]').forEach((b) => b.classList.toggle('active', b === btn));
      renderStoryActs();
    });
  });
  $('#story-search').addEventListener('input', (e) => {
    state.storySearch = e.target.value;
    renderStoryActs();
  });

  // Recipes tab actions
  $('#btn-unlock-all-mastery').addEventListener('click', () => {
    unlockAllMastery(state.save, state.gameData);
    markDirty();
    renderRecipesList();
    toast('Completed all Mastery Challenges across 42 blueprints.', 'success');
  });
  $('#btn-unlock-all-discovery').addEventListener('click', () => {
    unlockAllRecipeDiscovery(state.save, state.gameData);
    markDirty();
    renderRecipesList();
    toast('Revealed 100% hex discovery, bonus areas, and islands for all 42 blueprints.', 'success');
  });
  $('#recipe-search').addEventListener('input', (e) => {
    state.recipeSearch = e.target.value;
    renderRecipesList();
  });

  // Inventory & system tab actions
  $('#iota-pot-range').addEventListener('input', (e) => {
    $('#iota-pot-val').textContent = e.target.value;
  });
  $('#btn-boost-iotas').addEventListener('click', () => {
    const potency = Number($('#iota-pot-range').value);
    const count = Number($('#iota-cnt-input').value);
    const n = boostIotas(state.save, state.gameData, { potency, count, unlockAll40: false });
    markDirty();
    renderInventoryTab();
    toast(`Boosted ${n} iota stacks (Potency >= ${potency}, Count >= ${count}).`, 'success');
  });
  $('#btn-unlock-all-iotas').addEventListener('click', () => {
    const potency = Number($('#iota-pot-range').value);
    const count = Number($('#iota-cnt-input').value);
    const n = boostIotas(state.save, state.gameData, { potency, count, unlockAll40: true });
    markDirty();
    renderInventoryTab();
    toast(`Unlocked all 40 iota types (${n} sorted, deduplicated stacks).`, 'success');
  });
  $('#toggle-assist-mode').addEventListener('change', (e) => {
    state.save.general.assistMode = e.target.checked ? 1 : 0;
    markDirty();
  });
  $('#toggle-arcade-mode').addEventListener('change', (e) => {
    state.save.general.arcadeMode = e.target.checked ? 1 : 0;
    markDirty();
  });
  $('#toggle-sys-ff').addEventListener('change', (e) => {
    state.save.general.block[75] = e.target.checked ? 1 : 0;
    markDirty();
  });
  $('#select-active-char').addEventListener('change', (e) => {
    state.save.general.selectedCharacter = Number(e.target.value);
    markDirty();
  });
  $('#btn-complete-tutorials').addEventListener('click', () => {
    completeAllTutorials(state.save);
    markDirty();
    renderInventoryTab();
    toast('Completed all tutorial flags and grants.', 'success');
  });
  $('#btn-max-all-cards').addEventListener('click', () => {
    const power = Number($('#card-boost-pow').value) || 9999;
    const fortitude = Number($('#card-boost-fort').value) || 9999;
    const n = boostAllCards(state.save, { power, fortitude, makeSR: false });
    markDirty();
    renderInventoryTab();
    toast(`Boosted stats to at least ${power}/${fortitude} across ${n} cards.`, 'success');
  });
  $('#btn-sr-all-cards').addEventListener('click', () => {
    const n = boostAllCards(state.save, { power: null, fortitude: null, makeSR: true });
    markDirty();
    renderInventoryTab();
    toast(`Upgraded all ${n} memory cards to SR.`, 'success');
  });
}

init();
