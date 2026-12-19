/**
 * The Battle Cats - Web Edition & Room-Code Multiplayer Client (app.js)
 * Renders 100% authentic PONOS .imgcut + .mamodel + .maanim 2D skeletal animations,
 * official UI atlases (img001_tw, img002_tw, nyankoCastle_*, 000_a, battle_soul_000),
 * 4-digit Room Code matchmaking, and In-Browser Custom Character Studio.
 */

const SCREEN_W = 1280;
const SCREEN_H = 720;
const GROUND_Y = 500;
const BATTLE_WORLD_SCALE = 0.4 * (720.0 / 640.0); // 0.45 px/DU (native 0x5cf65c + 0x990658 1138x640 -> 720p uniform 9/8)
const UNIT_RENDER_SCALE = 720.0 / 640.0;          // 1.125 (native 0x338cf4 + 0x33f0d8 uniform 9/8 scale for .mamodel)
const CASTLE_NATIVE_SCALE = 1.27;                 // Native 0x4ae8dc..0x4aea14 Cat Castle multiplier (1.27x)
const BATTLE_MAX_ZOOM_2ROW = 0.8897;              // Native 0x4ba6d4 2-row deck initial/max camera zoom (8897/10000)
let battleZoom = BATTLE_MAX_ZOOM_2ROW;

function getBattleZoomBounds(stageLen) {
  const len = Math.max(800, stageLen || 3200);
  // Native 0x8b296c..0x8b2984: min_zoom = (960000 // (stage_len * 4) + 1) / 100
  const minZoom = Math.min(BATTLE_MAX_ZOOM_2ROW, Math.floor(960000 / (len * 4) + 1) / 100);
  return { minZoom, maxZoom: BATTLE_MAX_ZOOM_2ROW };
}
const TEAM_CAT = 0;   // Right Castle (P1 Host)
const TEAM_ENEMY = 1; // Left Castle (P2 Guest)

// Global App State
let RIGS = {};
let BASE_CATS = [];
let CUSTOM_UNITS = [];
let BUILTIN_UNIT = null;
let SELECTED_DECK = [];
let IMAGES = {};

let currentRoomCode = "";
let playerToken = "";
let myTeam = TEAM_CAT;
let roomState = null;
let eventSource = null;
let pollTimer = null;

// Camera & UI State
let cameraX = 320;
let isDraggingCam = false;
let dragStartX = 0;
let dragStartCamX = 0;
let manualCameraHold = 0;
let activeRow = 0; // 0 = slots 0..4, 1 = slots 5..9
let clientTick = 0;
let previewFrame = 0;
let selectedRarityFilter = "ALL";
let rosterSearchQuery = "";
let onlyTalentedFilter = false;
const selectedTraitFilters = new Set();
const selectedAbilityFilters = new Set();
let cpuAutoBattleEnabled = false;
let cpuAutoBattleTimer = null;
let STAGE_BGS = [
  { id: "bg000", name: "經典草原 (世界篇)", sky_hex: "#8bdbfe" },
];
let CANNON_TYPES = [
  { id: "normal", name: "普通貓咪砲 (擊退＋全體波動)", short: "普通砲" },
  { id: "slow", name: "緩速砲 (大範圍緩速 4 秒)", short: "緩速砲" },
  { id: "iron_wall", name: "鐵壁砲 (召喚鋼鐵盾護陣)", short: "鐵壁砲" },
  { id: "thunderbolt", name: "雷射砲 (落雷暫停 2.5 秒)", short: "雷射砲" },
  { id: "waterblast", name: "水砲 (對鋼鐵敵 30% 最大HP)", short: "水砲" },
  { id: "holyblast", name: "天使砲 (掘出不死＋凍結＋15%最大HP)", short: "天使砲" },
  { id: "breakerblast", name: "破盾砲 (破宇宙盾／惡魔盾＋強擊退)", short: "破盾砲" },
  { id: "curseblast", name: "詛咒砲 (大範圍詛咒封印特性)", short: "詛咒砲" },
];
let selectedStageBg = "bg000";
let selectedStageLength = 5200;
let selectedCannonType = "normal";
let selectedCannonLevel = 30;
let selectedCastleStyle = { foundation: "00", decoration: "00" };
let selectedPvpTraitMode = "all_traits";
let selectedPvpRuleset = "max";
let selectedBgmTrack = "snd034.ogg";
let CASTLE_PARTS_CATALOG = { foundations: [], decorations: [] };
let PVP_RULESETS = [];
let PVP_TRAIT_MODES = [];
let BGM_TRACKS = [];
let activeDeckPresetSlot = 0;
let DECK_PRESET_SLOTS = [null, null, null];
let CAT_LEVEL_OVERRIDES = {};
try {
  const sBg = localStorage.getItem("bc_stage_bg_v1"); if (sBg) selectedStageBg = sBg;
  const sLen = parseInt(localStorage.getItem("bc_stage_len_v1") || "", 10); if (sLen >= 3000) selectedStageLength = sLen;
  const sCan = localStorage.getItem("bc_cannon_type_v1"); if (sCan) selectedCannonType = sCan;
  const sCanLv = parseInt(localStorage.getItem("bc_cannon_lv_v1") || "", 10); if (sCanLv >= 1 && sCanLv <= 30) selectedCannonLevel = sCanLv;
  const sCs = localStorage.getItem("bc_castle_style_v1");
  if (sCs) {
    const parsedCs = JSON.parse(sCs);
    if (parsedCs && typeof parsedCs === "object") {
      selectedCastleStyle = {
        foundation: String(parsedCs.foundation || "00").padStart(2, "0"),
        decoration: String(parsedCs.decoration || "00").padStart(2, "0"),
      };
    }
  }
  const sTm = localStorage.getItem("bc_pvp_trait_mode_v1"); if (sTm) selectedPvpTraitMode = sTm;
  const sRs = localStorage.getItem("bc_pvp_ruleset_v1"); if (sRs) selectedPvpRuleset = sRs;
  const sBgm = localStorage.getItem("bc_bgm_track_v1"); if (sBgm) selectedBgmTrack = sBgm;
  const sDp = localStorage.getItem("bc_deck_presets_v1");
  if (sDp) {
    const parsed = JSON.parse(sDp);
    if (parsed && Array.isArray(parsed.slots)) {
      DECK_PRESET_SLOTS = parsed.slots.slice(0, 3);
      while (DECK_PRESET_SLOTS.length < 3) DECK_PRESET_SLOTS.push(null);
      activeDeckPresetSlot = Math.max(0, Math.min(2, Number(parsed.activeSlot) || 0));
    }
  }
  const sLvs = localStorage.getItem("bc_cat_levels_v1");
  if (sLvs) {
    const parsed = JSON.parse(sLvs);
    if (parsed && typeof parsed === "object") CAT_LEVEL_OVERRIDES = parsed;
  }
} catch (_) {}
let selectedCatLevel = 30;
let inspectedItem = null;
let formationPreviewAnim = "walk";
const PENDING_RIGS = new Set();

// Per-unit disabled talent indices & per-talent levels: { unitKey: { idx: lv } }
let TALENT_OVERRIDES = {};
let TALENT_LEVELS = {};
let CAT_TALENT_ORBS = {};
let TALENT_ORBS_CATALOG = { effects: [], traits: [], grades: ["S", "A", "B"] };
const DEFAULT_BASE_LEVELS = {
  castle_hp: 30,
  cannon_power: 30,
  cannon_range: 30,
  cannon_charge: 30,
  worker_cat: 30,
  wallet: 30,
  research: 30,
  accounting: 30,
};
const DEFAULT_TREASURES = {
  eoc_chapters: 3.0,
  itf_chapters: 3.0,
  trait_fruits: { red: true, floating: true, black: true, angel: true, alien: true, zombie: true },
};
let BASE_LEVEL_CFG = { ...DEFAULT_BASE_LEVELS };
let TREASURE_CFG = {
  eoc_chapters: DEFAULT_TREASURES.eoc_chapters,
  itf_chapters: DEFAULT_TREASURES.itf_chapters,
  trait_fruits: { ...DEFAULT_TREASURES.trait_fruits },
};
const CAT_FORMS_CACHE = new Map(); // uid -> [serialized form objects]
const FORM_CAT_BY_KEY = new Map(); // formKey -> raw serialized cat spec
let COMBO_CATALOG = [];
let comboCatalogOpen = false;
let comboCatalogQuery = "";
let dragDeckSlotIdx = -1;
try {
  const savedOv = localStorage.getItem("bc_talent_overrides_v1");
  if (savedOv) {
    const parsed = JSON.parse(savedOv);
    if (parsed && typeof parsed === "object") TALENT_OVERRIDES = parsed;
  }
  const savedTl = localStorage.getItem("bc_talent_levels_v1");
  if (savedTl) {
    const parsedTl = JSON.parse(savedTl);
    if (parsedTl && typeof parsedTl === "object") TALENT_LEVELS = parsedTl;
  }
  const savedOrbs = localStorage.getItem("bc_talent_orbs_v1");
  if (savedOrbs) {
    const parsedO = JSON.parse(savedOrbs);
    if (parsedO && typeof parsedO === "object") CAT_TALENT_ORBS = parsedO;
  }
  const savedBp = localStorage.getItem("bc_base_progression_v1");
  if (savedBp) {
    const parsedBp = JSON.parse(savedBp);
    if (parsedBp && parsedBp.base_levels && typeof parsedBp.base_levels === "object") {
      Object.keys(DEFAULT_BASE_LEVELS).forEach(k => {
        const v = Number(parsedBp.base_levels[k]);
        if (!Number.isNaN(v)) BASE_LEVEL_CFG[k] = Math.max(1, Math.min(30, Math.round(v)));
      });
    }
    if (parsedBp && parsedBp.treasures && typeof parsedBp.treasures === "object") {
      const tr = parsedBp.treasures;
      if (tr.eoc_chapters !== undefined) TREASURE_CFG.eoc_chapters = Math.max(0, Math.min(3, Number(tr.eoc_chapters) || 0));
      if (tr.itf_chapters !== undefined) TREASURE_CFG.itf_chapters = Math.max(0, Math.min(3, Number(tr.itf_chapters) || 0));
      if (tr.trait_fruits && typeof tr.trait_fruits === "object") {
        Object.keys(DEFAULT_TREASURES.trait_fruits).forEach(fk => {
          if (fk in tr.trait_fruits) TREASURE_CFG.trait_fruits[fk] = !!tr.trait_fruits[fk];
        });
      }
    }
  }
} catch (_) {}

function saveTalentOrbs() {
  try {
    localStorage.setItem("bc_talent_orbs_v1", JSON.stringify(CAT_TALENT_ORBS));
  } catch (_) {}
}

function syncOrbsIfInRoom() {
  if (currentRoomCode && roomState) {
    sendRoomAction("UPDATE_ORBS", CAT_TALENT_ORBS);
  }
}

function saveTalentOverrides() {
  try {
    localStorage.setItem("bc_talent_overrides_v1", JSON.stringify(TALENT_OVERRIDES));
  } catch (_) {}
}

function saveTalentLevels() {
  try {
    localStorage.setItem("bc_talent_levels_v1", JSON.stringify(TALENT_LEVELS));
  } catch (_) {}
}

function saveBaseProgression() {
  try {
    localStorage.setItem("bc_base_progression_v1", JSON.stringify({
      base_levels: BASE_LEVEL_CFG,
      treasures: TREASURE_CFG,
    }));
  } catch (_) {}
}

function syncBaseProgressionIfInRoom() {
  if (currentRoomCode && roomState) {
    sendRoomAction("UPDATE_BASE_CONFIG", {
      base_levels: BASE_LEVEL_CFG,
      treasures: TREASURE_CFG,
    });
  }
}

function renderBaseProgressionUI() {
  const idMap = {
    bpCastleHp: BASE_LEVEL_CFG.castle_hp,
    bpCannonPower: BASE_LEVEL_CFG.cannon_power,
    bpCannonRange: BASE_LEVEL_CFG.cannon_range,
    bpCannonCharge: BASE_LEVEL_CFG.cannon_charge,
    bpWorkerCat: BASE_LEVEL_CFG.worker_cat,
    bpWallet: BASE_LEVEL_CFG.wallet,
    bpResearch: BASE_LEVEL_CFG.research,
    bpAccounting: BASE_LEVEL_CFG.accounting,
  };
  Object.entries(idMap).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.value = String(val);
  });
  const eocEl = document.getElementById("bpEocCh");
  if (eocEl) eocEl.value = String(Math.round(TREASURE_CFG.eoc_chapters));
  const itfEl = document.getElementById("bpItfCh");
  if (itfEl) itfEl.value = String(Math.round(TREASURE_CFG.itf_chapters));
  Object.keys(DEFAULT_TREASURES.trait_fruits).forEach(fk => {
    const cb = document.getElementById(`bpFruit_${fk}`);
    if (cb) cb.checked = !!TREASURE_CFG.trait_fruits[fk];
  });
  const badge = document.getElementById("bpSummaryBadge");
  if (badge) {
    const avgBase = Math.round(
      Object.values(BASE_LEVEL_CFG).reduce((a, b) => a + b, 0) / Object.keys(BASE_LEVEL_CFG).length
    );
    const fruitCount = Object.values(TREASURE_CFG.trait_fruits).filter(Boolean).length;
    badge.textContent = `主堡均 Lv.${avgBase}/30 · 世界${Math.round(TREASURE_CFG.eoc_chapters)}章 · 未來${Math.round(TREASURE_CFG.itf_chapters)}章 · 屬性寶${fruitCount}/6`;
  }
}

function onBaseProgressionChange() {
  const clamp = (id, fb) => {
    const el = document.getElementById(id);
    const v = el ? parseInt(el.value, 10) : fb;
    return Number.isNaN(v) ? fb : Math.max(1, Math.min(30, v));
  };
  BASE_LEVEL_CFG = {
    castle_hp: clamp("bpCastleHp", 30),
    cannon_power: clamp("bpCannonPower", 30),
    cannon_range: clamp("bpCannonRange", 30),
    cannon_charge: clamp("bpCannonCharge", 30),
    worker_cat: clamp("bpWorkerCat", 30),
    wallet: clamp("bpWallet", 30),
    research: clamp("bpResearch", 30),
    accounting: clamp("bpAccounting", 30),
  };
  const eocEl = document.getElementById("bpEocCh");
  const itfEl = document.getElementById("bpItfCh");
  const fruits = {};
  Object.keys(DEFAULT_TREASURES.trait_fruits).forEach(fk => {
    const cb = document.getElementById(`bpFruit_${fk}`);
    fruits[fk] = cb ? !!cb.checked : true;
  });
  TREASURE_CFG = {
    eoc_chapters: eocEl ? Math.max(0, Math.min(3, Number(eocEl.value) || 0)) : 3,
    itf_chapters: itfEl ? Math.max(0, Math.min(3, Number(itfEl.value) || 0)) : 3,
    trait_fruits: fruits,
  };
  saveBaseProgression();
  renderBaseProgressionUI();
  syncBaseProgressionIfInRoom();
}

function applyBasePreset(preset) {
  const lv = preset === "low" ? 10 : preset === "mid" ? 20 : 30;
  Object.keys(DEFAULT_BASE_LEVELS).forEach(k => { BASE_LEVEL_CFG[k] = lv; });
  if (preset === "low") {
    TREASURE_CFG = {
      eoc_chapters: 0,
      itf_chapters: 0,
      trait_fruits: { red: false, floating: false, black: false, angel: false, alien: false, zombie: false },
    };
  } else if (preset === "mid") {
    TREASURE_CFG = {
      eoc_chapters: 2,
      itf_chapters: 2,
      trait_fruits: { red: true, floating: true, black: true, angel: true, alien: true, zombie: true },
    };
  } else {
    TREASURE_CFG = {
      eoc_chapters: 3,
      itf_chapters: 3,
      trait_fruits: { red: true, floating: true, black: true, angel: true, alien: true, zombie: true },
    };
  }
  saveBaseProgression();
  renderBaseProgressionUI();
  syncBaseProgressionIfInRoom();
  showToast(`已套用「${preset === "low" ? "無寶 Lv.10" : preset === "mid" ? "中手 Lv.20" : "全滿 MAX"}」主堡與寶物配置`);
}

function getDisabledTalentSet(unitKey) {
  const arr = TALENT_OVERRIDES[unitKey];
  return new Set(Array.isArray(arr) ? arr.map(Number) : []);
}

function getUnitTalentLevel(unitKey, talentObj) {
  const idx = Number(talentObj.idx);
  const maxLv = Math.max(1, Number(talentObj.max_lv || 1));
  const perUnit = TALENT_LEVELS[unitKey];
  if (perUnit && typeof perUnit === "object" && Object.prototype.hasOwnProperty.call(perUnit, String(idx))) {
    return Math.max(0, Math.min(maxLv, parseInt(perUnit[String(idx)], 10) || 0));
  }
  if (getDisabledTalentSet(unitKey).has(idx)) return 0;
  return maxLv;
}

function _refreshAfterTalentChange(unitKey) {
  saveTalentOverrides();
  saveTalentLevels();
  renderDeckSelector();
  const updated = resolveSelectableByKey(unitKey);
  if (updated) inspectCat(updated);
  if (currentRoomCode) {
    sendRoomAction("UPDATE_TALENTS", TALENT_OVERRIDES);
    sendRoomAction("UPDATE_TALENT_LEVELS", TALENT_LEVELS);
  }
}

function toggleUnitTalent(unitKey, talentIdx, enabled) {
  const idx = Number(talentIdx);
  const raw = FORM_CAT_BY_KEY.get(unitKey) || BASE_CATS.find(c => c.key === unitKey);
  const tObj = raw && Array.isArray(raw.talents) ? raw.talents.find(x => Number(x.idx) === idx) : null;
  const maxLv = Math.max(1, Number(tObj?.max_lv || 1));
  const dis = getDisabledTalentSet(unitKey);
  if (enabled) {
    dis.delete(idx);
    if (!TALENT_LEVELS[unitKey] || typeof TALENT_LEVELS[unitKey] !== "object") TALENT_LEVELS[unitKey] = {};
    if (!TALENT_LEVELS[unitKey][String(idx)] || Number(TALENT_LEVELS[unitKey][String(idx)]) <= 0) {
      TALENT_LEVELS[unitKey][String(idx)] = maxLv;
    }
  } else {
    dis.add(idx);
    if (!TALENT_LEVELS[unitKey] || typeof TALENT_LEVELS[unitKey] !== "object") TALENT_LEVELS[unitKey] = {};
    TALENT_LEVELS[unitKey][String(idx)] = 0;
  }
  if (dis.size === 0) delete TALENT_OVERRIDES[unitKey];
  else TALENT_OVERRIDES[unitKey] = Array.from(dis).sort((a, b) => a - b);
  _refreshAfterTalentChange(unitKey);
}

function adjustUnitTalentLevel(unitKey, talentIdx, deltaOrExact, isExact = false) {
  const idx = Number(talentIdx);
  const raw = FORM_CAT_BY_KEY.get(unitKey) || BASE_CATS.find(c => c.key === unitKey);
  const tObj = raw && Array.isArray(raw.talents) ? raw.talents.find(x => Number(x.idx) === idx) : null;
  if (!tObj) return;
  const maxLv = Math.max(1, Number(tObj.max_lv || 1));
  const curLv = getUnitTalentLevel(unitKey, tObj);
  const nextLv = Math.max(0, Math.min(maxLv, isExact ? parseInt(deltaOrExact, 10) || 0 : curLv + Number(deltaOrExact)));
  if (!TALENT_LEVELS[unitKey] || typeof TALENT_LEVELS[unitKey] !== "object") TALENT_LEVELS[unitKey] = {};
  TALENT_LEVELS[unitKey][String(idx)] = nextLv;
  const dis = getDisabledTalentSet(unitKey);
  if (nextLv <= 0) dis.add(idx);
  else dis.delete(idx);
  if (dis.size === 0) delete TALENT_OVERRIDES[unitKey];
  else TALENT_OVERRIDES[unitKey] = Array.from(dis).sort((a, b) => a - b);
  _refreshAfterTalentChange(unitKey);
}

function setAllUnitTalents(unitKey, enableAll) {
  const raw = FORM_CAT_BY_KEY.get(unitKey) || BASE_CATS.find(c => c.key === unitKey);
  if (!raw || !Array.isArray(raw.talents) || raw.talents.length === 0) return;
  if (enableAll) {
    delete TALENT_OVERRIDES[unitKey];
    delete TALENT_LEVELS[unitKey];
  } else {
    TALENT_OVERRIDES[unitKey] = raw.talents.map(t => Number(t.idx));
    const lvMap = {};
    raw.talents.forEach(t => { lvMap[String(t.idx)] = 0; });
    TALENT_LEVELS[unitKey] = lvMap;
  }
  _refreshAfterTalentChange(unitKey);
  showToast(enableAll ? `已開啟「${raw.name}」全部本能！` : `已關閉「${raw.name}」全部本能！`);
}

function onOnlyTalentedChange(checked) {
  onlyTalentedFilter = !!checked;
  renderDeckSelector();
}

let _lastComboDeckKey = "";
let _cachedActiveCombos = [];

function formatComboEffectSummary(c) {
  const ek = c.effect_key || "";
  const mag = Number(c.magnitude || 0);
  if (ek === "initial_money") return `+${mag} 元`;
  if (ek === "worker_level") return `錢包 +${mag} 等`;
  if (ek === "cooldown_reduction") return `CD -${(mag / 30).toFixed(2)}s`;
  if (mag > 0 && mag <= 3) return `+${Math.round(mag * 100)}%`;
  return "";
}

async function toggleComboCatalog() {
  comboCatalogOpen = !comboCatalogOpen;
  if (comboCatalogOpen && COMBO_CATALOG.length === 0) {
    try {
      const res = await fetch("/api/combos/catalog");
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.combos)) COMBO_CATALOG = data.combos;
    } catch (_) {}
  }
  renderActiveCombosUI();
}

function applyComboFromCatalog(comboId) {
  const rule = COMBO_CATALOG.find(c => c.combo_id === comboId);
  if (!rule || !Array.isArray(rule.units)) return;
  const reqKeys = rule.units.map(u => u.key);
  const reqIds = new Set(rule.units.map(u => u.id));
  const rest = SELECTED_DECK.filter(k => {
    const item = FORM_CAT_BY_KEY.get(k) || BASE_CATS.find(c => c.key === k);
    return !item || !reqIds.has(item.id);
  });
  const missingKeys = reqKeys.filter(k => !BASE_CATS.some(c => c.key === k) && !FORM_CAT_BY_KEY.has(k));
  if (missingKeys.length > 0) {
    fetch(`/api/cat_forms?keys=${encodeURIComponent(missingKeys.join(","))}`)
      .then(r => r.json())
      .then(d => {
        if (d && Array.isArray(d.forms)) {
          d.forms.forEach(f => FORM_CAT_BY_KEY.set(f.key, f));
        }
        renderDeckSelector();
      }).catch(() => {});
  }
  SELECTED_DECK = [...reqKeys, ...rest].slice(0, 10);
  _lastComboDeckKey = "";
  renderDeckSelector();
  syncDeckIfInRoom();
  showToast(`已套用聯組「${rule.name} [${rule.size}]」至上排 1～5 格！`);
}

function renderActiveCombosUI() {
  const bar = document.getElementById("activeCombosBar");
  if (!bar) return;
  const combos = _cachedActiveCombos;
  const bookIcon = renderImg015Icon([641, 237, 97, 59], 22, "貓咪聯組");
  const badgesHtml = combos.length === 0
    ? `<span style="color:#8ea1c4;font-size:11px;">上排 1～5 格尚未湊齊貓咪聯組</span>`
    : combos.map(c => {
        const val = formatComboEffectSummary(c);
        return `<span style="display:inline-block;background:rgba(245,185,21,0.18);border:1px solid rgba(251,191,36,0.65);color:#ffe066;font-size:11px;font-weight:800;padding:2px 8px;border-radius:6px;">${c.name} [${c.size}] ${val ? `(${val})` : ""}</span>`;
      }).join("");
  const toggleBtn = `<button type="button" class="preset-btn" style="padding:2px 9px;font-size:11px;border-color:#fbbf24;color:#fde68a;" onclick="toggleComboCatalog()">${comboCatalogOpen ? "收起聯組圖鑑" : "聯組圖鑑一鍵套用"}</button>`;

  let drawerHtml = "";
  if (comboCatalogOpen) {
    const q = comboCatalogQuery.trim().toLowerCase();
    const list = COMBO_CATALOG.filter(c => !q || `${c.name} ${c.units.map(u => u.name).join(" ")}`.toLowerCase().includes(q)).slice(0, 40);
    drawerHtml = `
      <div class="combo-catalog-drawer">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
          <strong style="font-size:12px;color:#fbbf24;">官方聯組圖鑑（共 ${COMBO_CATALOG.length} 組，點擊套用至上排第 1～5 格）</strong>
          <input type="text" placeholder="搜尋聯組或貓咪名稱..." value="${comboCatalogQuery.replace(/"/g, "&quot;")}" oninput="comboCatalogQuery=this.value;renderActiveCombosUI();" style="width:190px;padding:3px 8px;font-size:11px;" />
        </div>
        ${list.map(c => `
          <div class="combo-cat-row">
            <div>
              <span style="color:#ffe066;font-weight:800;">${c.name} [${c.size}]</span>
              <span style="color:#93c5fd;margin-left:6px;">${formatComboEffectSummary(c)}</span>
              <div style="color:#94a3b8;font-size:10px;">需要：${c.units.map(u => u.name).join(" ＋ ")}</div>
            </div>
            <button type="button" class="preset-btn" style="flex:0 0 auto;padding:3px 9px;font-size:11px;" onclick="applyComboFromCatalog(${c.combo_id})">套用</button>
          </div>
        `).join("")}
      </div>`;
  }
  bar.innerHTML = `<div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center;">${bookIcon}${badgesHtml}${toggleBtn}</div>${drawerHtml}`;
}

async function refreshActiveCombos() {
  const bar = document.getElementById("activeCombosBar");
  if (!bar) return;
  const key = SELECTED_DECK.slice(0, 10).join(",");
  if (key === _lastComboDeckKey) return;
  _lastComboDeckKey = key;
  try {
    const res = await fetch("/api/check_combos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deck: SELECTED_DECK.slice(0, 10) }),
    });
    const data = await res.json();
    _cachedActiveCombos = (data && data.combos) || [];
    renderActiveCombosUI();
  } catch (_) {}
}

// Official PONOS img015.png (1024x1178) sprite-cut helpers
function renderImg015Icon(rect, heightPx = 20, title = "") {
  if (!rect) return "";
  const [x, y, w, h] = rect;
  const scale = heightPx / h;
  const widthPx = Math.round(w * scale);
  const bgW = (1024 * scale).toFixed(2);
  const bgH = (1178 * scale).toFixed(2);
  const posX = (-x * scale).toFixed(2);
  const posY = (-y * scale).toFixed(2);
  const tAttr = title ? ` title="${String(title).replace(/"/g, "&quot;")}"` : "";
  return `<span class="bc-icon"${tAttr} style="width:${widthPx}px;height:${heightPx}px;background-size:${bgW}px ${bgH}px;background-position:${posX}px ${posY}px;"></span>`;
}

const IMG015_TRAIT_CUTS = {
  red: { rect: [654, 902, 51, 51], label: "紅色敵人" },
  floating: { rect: [707, 902, 51, 51], label: "飄浮敵人" },
  black: { rect: [760, 902, 51, 51], label: "黑色敵人" },
  metal: { rect: [813, 902, 51, 51], label: "鋼鐵敵人" },
  angel: { rect: [866, 919, 51, 51], label: "天使" },
  alien: { rect: [919, 902, 51, 51], label: "異星戰士" },
  zombie: { rect: [654, 955, 51, 51], label: "不死生物" },
  relic: { rect: [707, 955, 51, 51], label: "古代種" },
  aku: { rect: [760, 955, 51, 51], label: "惡魔" },
  traitless: { rect: [813, 955, 51, 51], label: "無屬性" },
};

const IMG015_ABILITY_CUTS = {
  area: [701, 108, 51, 51],
  single: [813, 589, 51, 51],
  ld: [707, 536, 51, 51],
  weaken: [648, 2, 51, 51],
  freeze: [754, 2, 51, 51],
  slow: [913, 55, 51, 51],
  kb: [807, 2, 51, 51],
  strengthen: [860, 2, 51, 51],
  survive: [860, 55, 51, 51],
  base_destroyer: [913, 2, 51, 51],
  crit: [966, 2, 51, 51],
  savage: [919, 642, 51, 51],
  wave: [966, 55, 51, 51],
  mini_wave: [919, 972, 51, 51],
  wave_blocker: [972, 536, 51, 51],
  surge: [760, 589, 51, 51],
  mini_surge: [815, 743, 51, 51],
  explosion: [484, 789, 51, 51],
  strong: [701, 2, 51, 51],
  massive: [123, 684, 40, 40],
  resistant: [123, 726, 40, 40],
  zombie_killer: [410, 856, 51, 51],
  barrier_break: [165, 536, 51, 51],
  shield_pierce: [145, 589, 51, 51],
  extra_money: [807, 55, 51, 51],
  wave_immune: [654, 536, 51, 51],
  weaken_immune: [760, 536, 51, 51],
  freeze_immune: [813, 536, 51, 51],
  kb_immune: [866, 536, 51, 51],
  slow_immune: [919, 536, 51, 51],
  surge_immune: [654, 589, 51, 51],
  explosion_immune: [107, 1011, 51, 51],
  colossus: [54, 1011, 51, 51],
  behemoth: [486, 939, 40, 40],
  sage: [218, 536, 51, 51],
};

function saveDeckPresetSlots() {
  try {
    DECK_PRESET_SLOTS[activeDeckPresetSlot] = [...SELECTED_DECK];
    localStorage.setItem("bc_deck_presets_v1", JSON.stringify({
      activeSlot: activeDeckPresetSlot,
      slots: DECK_PRESET_SLOTS,
    }));
  } catch (_) {}
}

function updateDeckPresetTabsUI() {
  const wrap = document.getElementById("deckPresetTabs");
  if (!wrap) return;
  Array.from(wrap.querySelectorAll(".deck-preset-tab")).forEach((btn, idx) => {
    btn.classList.toggle("active", idx === activeDeckPresetSlot);
  });
}

async function hydrateDeckForms(deckKeys) {
  if (!Array.isArray(deckKeys) || deckKeys.length === 0) return;
  const missing = deckKeys.filter(k => k && typeof k === "string" && k.startsWith("cat_") && !FORM_CAT_BY_KEY.has(k));
  if (missing.length === 0) return;
  try {
    const fRes = await fetch(`/api/cat_forms?keys=${encodeURIComponent(missing.join(","))}`);
    const fData = await fRes.json();
    if (fData && Array.isArray(fData.forms)) {
      fData.forms.forEach(f => FORM_CAT_BY_KEY.set(f.key, f));
    }
  } catch (_) {}
}

async function switchDeckPresetSlot(slotIdx) {
  const nextSlot = Math.max(0, Math.min(2, Number(slotIdx) || 0));
  if (nextSlot === activeDeckPresetSlot) return;
  saveDeckPresetSlots();
  activeDeckPresetSlot = nextSlot;
  const saved = DECK_PRESET_SLOTS[activeDeckPresetSlot];
  if (Array.isArray(saved) && saved.length > 0) {
    SELECTED_DECK = saved.slice(0, 10);
  } else {
    DECK_PRESET_SLOTS[activeDeckPresetSlot] = [...SELECTED_DECK];
  }
  await hydrateDeckForms(SELECTED_DECK);
  saveDeckPresetSlots();
  updateDeckPresetTabsUI();
  _lastComboDeckKey = "";
  renderDeckSelector();
  syncDeckIfInRoom();
  showToast(`已切換至「編隊 ${activeDeckPresetSlot + 1}」！`);
}

function setSelectedCannon(ctype) {
  selectedCannonType = ctype || "normal";
  try { localStorage.setItem("bc_cannon_type_v1", selectedCannonType); } catch (_) {}
  ["hostCannonSelect", "joinCannonSelect", "formationCannonSelect"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.value !== selectedCannonType) el.value = selectedCannonType;
  });
  if (currentRoomCode) {
    sendRoomAction("UPDATE_CANNON", selectedCannonType);
  }
  const cObj = CANNON_TYPES.find(c => c.id === selectedCannonType);
  if (cObj) showToast(`已裝備貓咪砲：${cObj.short || cObj.name}`);
}

function saveCastleStyle() {
  try { localStorage.setItem("bc_castle_style_v1", JSON.stringify(selectedCastleStyle)); } catch (_) {}
}

function syncCastleStyleSelects() {
  ["hostCastleFoundationSelect", "joinCastleFoundationSelect", "formationCastleFoundationSelect"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.value !== selectedCastleStyle.foundation) el.value = selectedCastleStyle.foundation;
  });
  ["hostCastleDecorationSelect", "joinCastleDecorationSelect", "formationCastleDecorationSelect"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.value !== selectedCastleStyle.decoration) el.value = selectedCastleStyle.decoration;
  });
}

function setSelectedCastlePart(part, code) {
  if (part !== "foundation" && part !== "decoration") return;
  selectedCastleStyle[part] = String(code || "00").padStart(2, "0");
  saveCastleStyle();
  syncCastleStyleSelects();
  if (currentRoomCode) {
    sendRoomAction("UPDATE_CASTLE_STYLE", { ...selectedCastleStyle });
  }
  showToast(`已更新主堡${part === "foundation" ? "土台" : "裝飾"}外觀 #${selectedCastleStyle[part]}`);
}

function setSelectedCannonLevel(lv) {
  selectedCannonLevel = Math.max(1, Math.min(30, parseInt(lv, 10) || 30));
  try { localStorage.setItem("bc_cannon_lv_v1", String(selectedCannonLevel)); } catch (_) {}
}

function onPvpSettingChange() {
  const tmEl = document.getElementById("pvpTraitModeSelect");
  const rsEl = document.getElementById("pvpRulesetSelect");
  if (tmEl && tmEl.value) selectedPvpTraitMode = tmEl.value;
  if (rsEl && rsEl.value) selectedPvpRuleset = rsEl.value;
  try {
    localStorage.setItem("bc_pvp_trait_mode_v1", selectedPvpTraitMode);
    localStorage.setItem("bc_pvp_ruleset_v1", selectedPvpRuleset);
  } catch (_) {}
}

function changeBattleBgm(trackId) {
  selectedBgmTrack = trackId || "snd034.ogg";
  try { localStorage.setItem("bc_bgm_track_v1", selectedBgmTrack); } catch (_) {}
  if (currentRoomCode && (!roomState || !roomState.game_over)) {
    AUDIO.playBGM("battle");
  }
  const meta = BGM_TRACKS.find(t => t.id === selectedBgmTrack);
  if (meta) showToast(`已切換戰鬥音樂：${meta.name}`);
}

function onStageSettingChange() {
  const bgEl = document.getElementById("stageBgSelect");
  const lenEl = document.getElementById("stageLengthSelect");
  if (bgEl && bgEl.value) selectedStageBg = bgEl.value;
  if (lenEl && lenEl.value) selectedStageLength = parseInt(lenEl.value, 10) || 5200;
  try {
    localStorage.setItem("bc_stage_bg_v1", selectedStageBg);
    localStorage.setItem("bc_stage_len_v1", String(selectedStageLength));
  } catch (_) {}
  const bBgEl = document.getElementById("battleBgSelect");
  if (bBgEl && bBgEl.value !== selectedStageBg) bBgEl.value = selectedStageBg;
}

function changeBattleBackground(bgId) {
  if (!bgId) return;
  selectedStageBg = bgId;
  try { localStorage.setItem("bc_stage_bg_v1", bgId); } catch (_) {}
  const sBgEl = document.getElementById("stageBgSelect");
  if (sBgEl) sBgEl.value = bgId;
  loadImage(`bg_${bgId}`, `/assets/${bgId}.png`);
  if (roomState) roomState.stage_bg = bgId;
  if (currentRoomCode) {
    sendRoomAction("UPDATE_STAGE", { stage_bg: bgId });
  }
  const meta = STAGE_BGS.find(b => b.id === bgId);
  if (meta) showToast(`戰場背景切換為：${meta.name}`);
}

function saveCatLevelOverrides() {
  try {
    localStorage.setItem("bc_cat_levels_v1", JSON.stringify(CAT_LEVEL_OVERRIDES));
  } catch (_) {}
}

function getEffectiveUnitLevel(rawCat) {
  if (!rawCat || rawCat.custom) return 1;
  const maxLv = rawCat.max_level || 50;
  const ov = CAT_LEVEL_OVERRIDES[rawCat.key];
  if (typeof ov === "number" && Number.isFinite(ov) && ov >= 1) {
    return Math.max(1, Math.min(Math.max(50, maxLv), Math.round(ov)));
  }
  return maxLv;
}

function adjustCatLevel(unitKey, modeOrDelta) {
  const raw = FORM_CAT_BY_KEY.get(unitKey) || BASE_CATS.find(c => c.key === unitKey);
  if (!raw) return;
  const maxLv = raw.max_level || 50;
  const cap = Math.max(50, maxLv);
  const curLv = getEffectiveUnitLevel(raw);
  let nextLv = curLv;
  if (modeOrDelta === "MAX") {
    delete CAT_LEVEL_OVERRIDES[unitKey];
    nextLv = maxLv;
  } else if (modeOrDelta === "LV50") {
    nextLv = Math.min(cap, 50);
    CAT_LEVEL_OVERRIDES[unitKey] = nextLv;
  } else if (modeOrDelta === "LV30") {
    nextLv = Math.min(cap, 30);
    CAT_LEVEL_OVERRIDES[unitKey] = nextLv;
  } else {
    nextLv = Math.max(1, Math.min(cap, curLv + Number(modeOrDelta || 0)));
    if (nextLv === maxLv) delete CAT_LEVEL_OVERRIDES[unitKey];
    else CAT_LEVEL_OVERRIDES[unitKey] = nextLv;
  }
  saveCatLevelOverrides();
  renderDeckSelector();
  const updated = resolveSelectableByKey(unitKey);
  if (updated) inspectCat(updated);
  if (currentRoomCode) {
    sendRoomAction("UPDATE_CAT_LEVELS", CAT_LEVEL_OVERRIDES);
  }
  showToast(`已調整「${raw.name}」等級為 Lv.${nextLv}`);
}

const ABILITY_FILTER_DEFS = [
  { id: "wave", label: "波動", cut: "wave", test: ab => ab.wave_prob > 0 },
  { id: "surge", label: "烈波", cut: "surge", test: ab => ab.surge_prob > 0 },
  { id: "explosion", label: "爆波", cut: "explosion", test: ab => ab.explosion_prob > 0 },
  { id: "crit", label: "暴擊", cut: "crit", test: ab => ab.crit_prob > 0 },
  { id: "savage", label: "渾身", cut: "savage", test: ab => ab.savage_blow_prob > 0 },
  { id: "freeze", label: "暫停", cut: "freeze", test: ab => ab.freeze_prob > 0 },
  { id: "slow", label: "緩速", cut: "slow", test: ab => ab.slow_prob > 0 },
  { id: "kb", label: "擊退", cut: "kb", test: ab => ab.kb_prob > 0 },
  { id: "ld", label: "遠方", cut: "ld", test: ab => !!(ab.ld_start && ab.ld_range) },
  { id: "barrier", label: "破盾", cut: "barrier_break", test: ab => ab.barrier_break_prob > 0 || ab.shield_pierce_prob > 0 },
  { id: "wave_blocker", label: "滅波", cut: "wave_blocker", test: ab => !!ab.wave_blocker },
  { id: "zk", label: "終結不死", cut: "zombie_killer", test: ab => !!ab.zombie_killer },
];

function toggleTraitFilter(tr) {
  if (selectedTraitFilters.has(tr)) selectedTraitFilters.delete(tr);
  else selectedTraitFilters.add(tr);
  renderDeckSelector();
}

function toggleAbilityFilter(abId) {
  if (selectedAbilityFilters.has(abId)) selectedAbilityFilters.delete(abId);
  else selectedAbilityFilters.add(abId);
  renderDeckSelector();
}

function clearTraitAbilityFilters() {
  selectedTraitFilters.clear();
  selectedAbilityFilters.clear();
  renderDeckSelector();
}

function renderTraitAbilityFilterBar() {
  const bar = document.getElementById("traitAbilityFilterBar");
  if (!bar) return;
  const traitHtml = Object.entries(IMG015_TRAIT_CUTS).map(([tr, info]) => {
    const active = selectedTraitFilters.has(tr);
    return `<button type="button" class="ta-chip ${active ? "active" : ""}" onclick="toggleTraitFilter('${tr}')" title="篩選目標屬性：${info.label}">${renderImg015Icon(info.rect, 17, info.label)}</button>`;
  }).join("");
  const abHtml = ABILITY_FILTER_DEFS.map(def => {
    const active = selectedAbilityFilters.has(def.id);
    const rect = IMG015_ABILITY_CUTS[def.cut];
    return `<button type="button" class="ta-chip ${active ? "active" : ""}" onclick="toggleAbilityFilter('${def.id}')">${rect ? renderImg015Icon(rect, 17, def.label) : ""}<span>${def.label}</span></button>`;
  }).join("");
  const hasAny = selectedTraitFilters.size > 0 || selectedAbilityFilters.size > 0;
  const clearHtml = hasAny
    ? `<button type="button" class="ta-chip" style="border-color:#dc2626;color:#fca5a5;" onclick="clearTraitAbilityFilters()">清除篩選</button>`
    : "";
  bar.innerHTML = `<span style="font-size:11px;font-weight:900;color:#fbbf24;margin-right:2px;">圖鑑篩選：</span>${traitHtml}<span style="color:#6b491c;">|</span>${abHtml}${clearHtml}`;
}

function exportProfileJson() {
  saveDeckPresetSlots();
  const payload = {
    version: 2,
    decks: DECK_PRESET_SLOTS,
    activeSlot: activeDeckPresetSlot,
    catLevels: CAT_LEVEL_OVERRIDES,
    talents: TALENT_OVERRIDES,
    talentLevels: TALENT_LEVELS,
    talentOrbs: CAT_TALENT_ORBS,
    baseLevels: BASE_LEVEL_CFG,
    treasures: TREASURE_CFG,
    cannon: selectedCannonType,
    cannonLevel: selectedCannonLevel,
    castleStyle: selectedCastleStyle,
    pvpTraitMode: selectedPvpTraitMode,
    pvpRuleset: selectedPvpRuleset,
    bgmTrack: selectedBgmTrack,
    stageBg: selectedStageBg,
    stageLength: selectedStageLength,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "battle_cats_pvp_profile.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("已匯出個人 PvP 編隊與練度設定檔！");
}

function importProfileJson(inputEl) {
  const file = inputEl && inputEl.files && inputEl.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(String(reader.result || "{}"));
      if (Array.isArray(data.decks)) {
        DECK_PRESET_SLOTS = data.decks.slice(0, 3);
        while (DECK_PRESET_SLOTS.length < 3) DECK_PRESET_SLOTS.push(null);
        activeDeckPresetSlot = Math.max(0, Math.min(2, Number(data.activeSlot) || 0));
        if (Array.isArray(DECK_PRESET_SLOTS[activeDeckPresetSlot]) && DECK_PRESET_SLOTS[activeDeckPresetSlot].length > 0) {
          SELECTED_DECK = DECK_PRESET_SLOTS[activeDeckPresetSlot].slice(0, 10);
        }
        saveDeckPresetSlots();
        updateDeckPresetTabsUI();
      }
      await hydrateDeckForms(SELECTED_DECK);
      if (data.catLevels && typeof data.catLevels === "object") {
        CAT_LEVEL_OVERRIDES = data.catLevels;
        saveCatLevelOverrides();
      }
      if (data.talents && typeof data.talents === "object") {
        TALENT_OVERRIDES = data.talents;
        saveTalentOverrides();
      }
      if (data.talentLevels && typeof data.talentLevels === "object") {
        TALENT_LEVELS = data.talentLevels;
        saveTalentLevels();
      }
      if (data.talentOrbs && typeof data.talentOrbs === "object") {
        CAT_TALENT_ORBS = data.talentOrbs;
        saveTalentOrbs();
      }
      if (data.baseLevels && typeof data.baseLevels === "object") {
        Object.keys(DEFAULT_BASE_LEVELS).forEach(k => {
          const v = Number(data.baseLevels[k]);
          if (!Number.isNaN(v)) BASE_LEVEL_CFG[k] = Math.max(1, Math.min(30, Math.round(v)));
        });
      }
      if (data.treasures && typeof data.treasures === "object") {
        const tr = data.treasures;
        if (tr.eoc_chapters !== undefined) TREASURE_CFG.eoc_chapters = Math.max(0, Math.min(3, Number(tr.eoc_chapters) || 0));
        if (tr.itf_chapters !== undefined) TREASURE_CFG.itf_chapters = Math.max(0, Math.min(3, Number(tr.itf_chapters) || 0));
        if (tr.trait_fruits && typeof tr.trait_fruits === "object") {
          Object.keys(DEFAULT_TREASURES.trait_fruits).forEach(fk => {
            if (fk in tr.trait_fruits) TREASURE_CFG.trait_fruits[fk] = !!tr.trait_fruits[fk];
          });
        }
      }
      saveBaseProgression();
      renderBaseProgressionUI();
      if (typeof data.cannon === "string") setSelectedCannon(data.cannon);
      if (typeof data.cannonLevel === "number") {
        setSelectedCannonLevel(data.cannonLevel);
        const clEl = document.getElementById("hostCannonLevelSelect");
        if (clEl) clEl.value = String(selectedCannonLevel);
      }
      if (data.castleStyle && typeof data.castleStyle === "object") {
        selectedCastleStyle = {
          foundation: String(data.castleStyle.foundation || "00").padStart(2, "0"),
          decoration: String(data.castleStyle.decoration || "00").padStart(2, "0"),
        };
        saveCastleStyle();
        syncCastleStyleSelects();
      }
      if (typeof data.pvpTraitMode === "string") {
        selectedPvpTraitMode = data.pvpTraitMode;
        const tmEl = document.getElementById("pvpTraitModeSelect");
        if (tmEl) tmEl.value = selectedPvpTraitMode;
      }
      if (typeof data.pvpRuleset === "string") {
        selectedPvpRuleset = data.pvpRuleset;
        const rsEl = document.getElementById("pvpRulesetSelect");
        if (rsEl) rsEl.value = selectedPvpRuleset;
      }
      if (typeof data.stageBg === "string") {
        selectedStageBg = data.stageBg;
        const sBg = document.getElementById("stageBgSelect");
        if (sBg) sBg.value = data.stageBg;
      }
      if (typeof data.stageLength === "number") {
        selectedStageLength = data.stageLength;
        const sLen = document.getElementById("stageLengthSelect");
        if (sLen) sLen.value = String(data.stageLength);
      }
      _lastComboDeckKey = "";
      renderDeckSelector();
      syncDeckIfInRoom();
      if (currentRoomCode) {
        sendRoomAction("UPDATE_TALENTS", TALENT_OVERRIDES);
        sendRoomAction("UPDATE_TALENT_LEVELS", TALENT_LEVELS);
        sendRoomAction("UPDATE_CAT_LEVELS", CAT_LEVEL_OVERRIDES);
        sendRoomAction("UPDATE_CASTLE_STYLE", { ...selectedCastleStyle });
        sendRoomAction("UPDATE_ORBS", CAT_TALENT_ORBS);
        sendRoomAction("UPDATE_BASE_CONFIG", { base_levels: BASE_LEVEL_CFG, treasures: TREASURE_CFG });
      }
      showToast("已成功匯入個人 PvP 設定檔！");
    } catch (err) {
      showToast("匯入失敗：JSON 格式錯誤");
    } finally {
      inputEl.value = "";
    }
  };
  reader.readAsText(file);
}

function toggleCpuAutoBattle() {
  cpuAutoBattleEnabled = !cpuAutoBattleEnabled;
  const btn = document.getElementById("cpuAutoBattleBtn");
  if (btn) {
    btn.textContent = cpuAutoBattleEnabled ? "貓咪電腦：開" : "貓咪電腦：關";
    btn.style.background = cpuAutoBattleEnabled ? "#b45309" : "";
    btn.style.color = cpuAutoBattleEnabled ? "#fef08a" : "";
    btn.style.borderColor = cpuAutoBattleEnabled ? "#facc15" : "";
  }
  if (cpuAutoBattleTimer) {
    clearInterval(cpuAutoBattleTimer);
    cpuAutoBattleTimer = null;
  }
  if (cpuAutoBattleEnabled) {
    cpuAutoBattleTimer = setInterval(runCpuAutoBattleStep, 450);
    showToast("已開啟貓咪電腦（自動出兵／升級錢包／放砲）！");
  } else {
    showToast("已關閉貓咪電腦，恢復純手動操作。");
  }
}

function runCpuAutoBattleStep() {
  if (!cpuAutoBattleEnabled || !currentRoomCode || !roomState || roomState.status !== "PLAYING" || roomState.game_over) return;
  const myHud = roomState.teams && roomState.teams[String(myTeam)];
  if (!myHud) return;
  if (myHud.cannon_charge >= myHud.cannon_max) {
    sendRoomAction("FIRE_CANNON");
    return;
  }
  if (myHud.worker_cost && myHud.money >= myHud.worker_cost && myHud.worker_lv < 8) {
    sendRoomAction("UPGRADE_WORKER");
    return;
  }
  const cards = Array.isArray(myHud.cards) ? myHud.cards : [];
  const ready = cards.filter(c => c.cd <= 0 && myHud.money >= c.cost);
  if (ready.length > 0) {
    // Prefer meatshield or highest affordable card slightly randomly for balanced pressure
    const pick = ready[Math.floor(Math.random() * ready.length)];
    sendRoomAction("SPAWN_UNIT", pick.slot);
  }
}

function ensureRigLoaded(rigCode) {
  if (!rigCode || RIGS[rigCode] || PENDING_RIGS.has(rigCode)) return;
  ensureRigsLoaded([rigCode]);
}

function ensureRigsLoaded(codes) {
  const missing = [];
  for (const c of codes) {
    if (c && !RIGS[c] && !PENDING_RIGS.has(c)) {
      PENDING_RIGS.add(c);
      missing.push(c);
    }
  }
  if (missing.length === 0) return;
  fetch(`/api/rig?codes=${encodeURIComponent(missing.join(","))}`)
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      if (data && data.rigs) {
        Object.entries(data.rigs).forEach(([code, rig]) => {
          RIGS[code] = rig;
          if (rig && rig.png) loadImage(`rig_${rig.code}`, rig.png);
        });
      }
    })
    .catch(() => {})
    .finally(() => {
      missing.forEach(c => PENDING_RIGS.delete(c));
    });
}

function onRosterSearchChange(val) {
  rosterSearchQuery = (val || "").trim().toLowerCase();
  renderDeckSelector();
}

// Active Visual FX on Client Canvas
let fxHitSparks = [];
let fxDeathSouls = [];
let fxDust = [];
let castleShake = { 0: 0, 1: 0 };
let fxCannonBeams = [];
let fxFloatingTexts = [];
let fxWaves = [];
let fxSurges = [];
let fxExplosions = [];
let fxWaveBlocks = [];
let fxBossShockwaves = [];
let fxToxic = [];
let fxCurse = [];
let fxWarp = [];
let fxShieldShatters = [];
let fxSavageBlows = [];
let fxZombieKills = [];
let fxDodges = [];
let fxConjures = [];
let fxSniperShots = [];
let fxSlowBursts = [];
let fxBurrows = [];

function toggleBattleSniper() {
  if (!currentRoomCode) return;
  sendRoomAction("TOGGLE_SNIPER");
}
let cameraShake = { timer: 0, intensity: 0, dx: 0, dy: 0 };
let unitVisualState = new Map();

// Authentic Audio Player with Zero-Allocation Audio Pooling, Per-Cannon SFX & Volume Control
const AUDIO = {
  enabled: true,
  volume: (() => {
    try {
      const v = parseFloat(localStorage.getItem("bc_audio_vol_v1"));
      return (!isNaN(v) && v >= 0 && v <= 1) ? v : 0.55;
    } catch (_) { return 0.55; }
  })(),
  pools: {},
  poolIdx: {},
  lastPlayTime: {},
  bgm: null,
  syncVolumeUI() {
    const sl = document.getElementById("volumeSlider");
    if (sl) sl.value = String(Math.round(this.volume * 100));
    const mb = document.getElementById("muteToggleBtn");
    if (mb) mb.textContent = (!this.enabled || this.volume <= 0) ? "🔇" : "🔊";
  },
  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.volume > 0 && !this.enabled) this.enabled = true;
    try { localStorage.setItem("bc_audio_vol_v1", String(this.volume)); } catch (_) {}
    Object.values(this.pools).forEach(arr => arr.forEach(a => { a.volume = this.volume; }));
    if (this.bgm) {
      this.bgm.volume = this.volume * 0.62;
      if (this.enabled && this.volume > 0 && currentRoomCode && roomState && roomState.status === "PLAYING") {
        this.bgm.play().catch(() => {});
      }
    }
    this.syncVolumeUI();
  },
  toggleMute() {
    this.enabled = !this.enabled;
    if (!this.enabled) {
      this.stopBGM();
    } else if (currentRoomCode && roomState && roomState.status === "PLAYING") {
      this.playBGM("battle");
    }
    this.syncVolumeUI();
  },
  playSFX(name) {
    if (!this.enabled || this.volume <= 0) return;
    const now = performance.now();
    if (name === "hit" && this.lastPlayTime[name] && (now - this.lastPlayTime[name] < 50)) {
      return;
    }
    this.lastPlayTime[name] = now;
    try {
      const fileMap = {
        deploy: "/audio/snd168.wav",
        hit: "/audio/snd169.wav",
        crit: "/audio/snd170.wav",
        critical: "/audio/snd170.wav",
        knockback: "/audio/snd139.wav",
        cannon_fire: "/audio/snd065.wav",
        cannon_normal: "/audio/snd065.wav",
        cannon_slow: "/audio/snd190.wav",
        cannon_iron_wall: "/audio/snd191.wav",
        cannon_thunderbolt: "/audio/snd194.wav",
        cannon_waterblast: "/audio/snd192.wav",
        cannon_holyblast: "/audio/snd170.wav",
        cannon_breakerblast: "/audio/snd189.wav",
        cannon_curseblast: "/audio/snd191.wav",
        wallet_up: "/audio/snd188.wav",
        click: "/audio/snd167.wav",
        victory: "/audio/snd170.wav",
        defeat: "/audio/snd139.wav",
        death: "/audio/snd139.wav",
        boss_shockwave: "/audio/snd137.wav",
        boss_death: "/audio/snd189.wav",
        thunderbolt: "/audio/snd194.wav",
        shield_break: "/audio/snd188.wav",
        barrier_break: "/audio/snd188.wav",
        castle_hit: "/audio/snd137.wav"
      };
      const src = fileMap[name] || (name.startsWith("cannon_") ? "/audio/snd065.wav" : null);
      if (!src) return;
      if (!this.pools[name]) {
        this.pools[name] = [];
        this.poolIdx[name] = 0;
        const poolSize = (name === "hit" || name === "click") ? 6 : 3;
        for (let i = 0; i < poolSize; i++) {
          const a = new Audio(src);
          a.volume = this.volume;
          this.pools[name].push(a);
        }
      }
      const pool = this.pools[name];
      const idx = this.poolIdx[name];
      this.poolIdx[name] = (idx + 1) % pool.length;
      const sound = pool[idx];
      sound.volume = this.volume;
      sound.currentTime = 0;
      sound.play().catch(() => {});
    } catch (_) {}
  },
  playBGM(track = "battle") {
    if (!this.enabled || this.volume <= 0) return;
    try {
      let trackFile = "/audio/snd034.ogg";
      if (track === "lobby") trackFile = "/audio/snd000.ogg";
      else if (track === "boss") trackFile = "/audio/snd062.ogg";
      else if (track === "battle") trackFile = `/audio/${selectedBgmTrack || "snd034.ogg"}`;
      else if (track.endsWith(".ogg")) trackFile = `/audio/${track}`;
      if (!this.bgm) {
        this.bgm = new Audio(trackFile);
        this.bgm.loop = true;
        this.bgm.volume = this.volume * 0.62;
      } else {
        this.bgm.volume = this.volume * 0.62;
        if (this.bgm.src && !this.bgm.src.endsWith(trackFile)) {
          this.bgm.pause();
          this.bgm.src = trackFile;
        }
      }
      this.bgm.play().catch(() => {});
    } catch (_) {}
  },
  stopBGM() {
    if (this.bgm) {
      try { this.bgm.pause(); } catch (_) {}
    }
  }
};

function sendQuickChat(text) {
  const clean = String(text || "").trim();
  if (!clean || !currentRoomCode) return;
  const pName = document.getElementById("hostPlayerName")?.value.trim() || "觀眾";
  sendRoomAction("CHAT", { text: clean, sender: myTeam < 0 ? pName : undefined });
}

// Preload Official Textures
const CORE_TEXTURES = {
  bg000: "/assets/bg000.png",
  img001: "/assets/img001_tw.png",
  img002: "/assets/img002_tw.png",
  fc000: "/assets/fc000.png",
  ec000: "/assets/ec000_tw.png",
  castle_turret: "/assets/nyankoCastle_000_00.png",
  castle_beam: "/assets/nyankoCastle_001_00_00.png",
  cannon_slow: "/assets/nyankoCastle_001_01_00.png",
  castle_plaque: "/assets/nyankoCastle_002_00.png",
  castle_base: "/assets/nyankoCastle_003_00.png",
  hit_a: "/assets/000_a.png",
  soul: "/assets/battle_soul_000.png",
};
for (let i = 0; i < 9; i++) {
  CORE_TEXTURES[`uni_${i}`] = `/assets/uni00${i}_f00.png`;
}

function loadImage(key, url) {
  if (IMAGES[key]) return IMAGES[key];
  const img = new Image();
  img.src = url;
  IMAGES[key] = img;
  return img;
}

function showToast(msg) {
  const box = document.getElementById("toastBox");
  box.textContent = msg;
  box.style.display = "block";
  clearTimeout(box._timer);
  box._timer = setTimeout(() => {
    box.style.display = "none";
  }, 3200);
}

function setPlayerName(value) {
  ["hostPlayerName", "joinPlayerName", "formationPlayerName"].forEach(id => {
    document.getElementById(id).value = value;
  });
  renderDeckSelector();
}

function deckForPlayer(playerName) {
  if (!BUILTIN_UNIT || playerName === BUILTIN_UNIT.player_name || !SELECTED_DECK.includes(BUILTIN_UNIT.key)) {
    return SELECTED_DECK;
  }
  return SELECTED_DECK.filter(key => key !== BUILTIN_UNIT.key);
}

function unitIconUrl(item) {
  return item.portrait || (item.icon ? `/assets/${item.icon}.png` : "");
}

function drawPortrait(ctx, url, centerX, bottomY, maxWidth, maxHeight) {
  const img = loadImage(url, url);
  if (!img.complete || !img.naturalWidth) return false;
  const ratio = Math.min(maxWidth / img.naturalWidth, maxHeight / img.naturalHeight);
  const width = img.naturalWidth * ratio;
  const height = img.naturalHeight * ratio;
  ctx.drawImage(img, centerX - width / 2, bottomY - height, width, height);
  return true;
}

function drawAnimatedPortrait(ctx, url, animName, frame, centerX, bottomY, maxWidth, maxHeight, flipH = false) {
  const img = loadImage(url, url);
  if (!img.complete || !img.naturalWidth) return false;
  const ratio = Math.min(maxWidth / img.naturalWidth, maxHeight / img.naturalHeight);
  const width = img.naturalWidth * ratio;
  const height = img.naturalHeight * ratio;

  let offX = 0;
  let offY = 0;
  let rot = 0;
  let sx = 1.0;
  let sy = 1.0;
  let strikePower = 0.0;
  let charging = false;

  if (animName === "attack") {
    const cyc = ((frame % 3) + 3) % 3;
    if (cyc < 0.85) {
      offX = 7;
      rot = 0.18;
      sx = 0.92;
      sy = 1.08;
      charging = true;
    } else if (cyc < 2.25) {
      offX = -22;
      offY = -5;
      rot = -0.28;
      sx = 1.22;
      sy = 1.12;
      strikePower = 1.0;
    } else {
      offX = -8;
      rot = -0.08;
      sx = 1.05;
      sy = 0.96;
      strikePower = 0.35;
    }
  } else if (animName === "walk") {
    const t = frame * 0.38;
    offY = -Math.abs(Math.sin(t)) * 10;
    rot = Math.sin(t) * 0.09;
    sx = 1.0 + Math.cos(t * 2) * 0.045;
    sy = 1.0 - Math.cos(t * 2) * 0.045;
  } else if (animName === "kb") {
    rot = 0.36 + Math.sin(frame * 0.9) * 0.12;
    offX = 8 + Math.sin(frame * 2.1) * 4;
    offY = -4;
    sx = 0.94;
    sy = 1.06;
  } else {
    const t = frame * 0.16;
    sx = 1.0 - Math.sin(t) * 0.02;
    sy = 1.0 + Math.sin(t) * 0.035;
  }

  ctx.save();
  ctx.translate(centerX, bottomY);
  if (flipH) ctx.scale(-1, 1);
  ctx.translate(offX, offY);
  ctx.rotate(rot);
  ctx.scale(sx, sy);

  // Subtle ground shadow
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  ctx.beginPath();
  ctx.ellipse(0, -offY * 0.3, width * 0.38, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Character portrait anchored at bottom center
  ctx.drawImage(img, -width / 2, -height, width, height);

  // Eye charge glints during windup
  if (charging) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const eyeY = -height * 0.56;
    [-width * 0.14, width * 0.12].forEach(ex => {
      const grad = ctx.createRadialGradient(ex, eyeY, 1, ex, eyeY, 12);
      grad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
      grad.addColorStop(0.45, "rgba(255, 80, 120, 0.85)");
      grad.addColorStop(1, "rgba(255, 40, 80, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ex, eyeY, 12, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  // Twin eye laser beams + crescent shockwave slash on strike
  if (strikePower > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = strikePower;

    const eyeY = -height * 0.56;
    const beamTargetX = -width * 1.15;
    const beamTargetY = -height * 0.32;
    [-width * 0.14, width * 0.12].forEach(ex => {
      ctx.strokeStyle = "rgba(255, 45, 95, 0.85)";
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(ex, eyeY);
      ctx.lineTo(beamTargetX, beamTargetY);
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(ex, eyeY);
      ctx.lineTo(beamTargetX, beamTargetY);
      ctx.stroke();
    });

    ctx.strokeStyle = "rgba(255, 225, 90, 0.92)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(-width * 0.52, -height * 0.45, width * 0.58, Math.PI * 0.65, Math.PI * 1.35);
    ctx.stroke();

    ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-width * 0.62, -height * 0.45, width * 0.48, Math.PI * 0.72, Math.PI * 1.28);
    ctx.stroke();

    const grad = ctx.createRadialGradient(beamTargetX, beamTargetY, 2, beamTargetX, beamTargetY, 28);
    grad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    grad.addColorStop(0.4, "rgba(255, 210, 60, 0.75)");
    grad.addColorStop(1, "rgba(255, 60, 100, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(beamTargetX, beamTargetY, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  ctx.restore();
  return true;
}

function switchTab(tabName) {
  document.querySelectorAll(".view-section").forEach(el => el.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach(el => el.classList.remove("active"));
  document.getElementById(`view-${tabName}`).classList.add("active");
  if (tabName === "lobby") {
    document.getElementById("tabLobbyBtn").classList.add("active");
    refreshRoomList();
    if (!currentRoomCode) AUDIO.playBGM("lobby");
  } else if (tabName === "formation") {
    document.getElementById("tabFormationBtn").classList.add("active");
    renderDeckSelector();
    if (!currentRoomCode) AUDIO.playBGM("lobby");
  } else if (tabName === "battle") {
    document.getElementById("tabBattleBtn").classList.add("active");
    if (currentRoomCode && (!roomState || !roomState.game_over)) AUDIO.playBGM("battle");
  } else if (tabName === "studio") {
    document.getElementById("tabStudioBtn").classList.add("active");
    if (!currentRoomCode) AUDIO.playBGM("lobby");
  }
}

// ============================================================================
// 1. BOOTSTRAP & DECK / STUDIO MANAGEMENT
// ============================================================================

async function initApp() {
  Object.entries(CORE_TEXTURES).forEach(([k, u]) => loadImage(k, u));

  try {
    const res = await fetch("/api/bootstrap");
    const data = await res.json();
    RIGS = data.rigs || {};
    BASE_CATS = data.base_cats || [];
    BASE_CATS.forEach(c => FORM_CAT_BY_KEY.set(c.key, c));
    if (data.talent_orbs_catalog) TALENT_ORBS_CATALOG = data.talent_orbs_catalog;
    CUSTOM_UNITS = data.custom_units || [];
    BUILTIN_UNIT = data.builtin_unit || null;
    if (Array.isArray(data.stage_bgs) && data.stage_bgs.length > 0) STAGE_BGS = data.stage_bgs;
    if (Array.isArray(data.cannon_types) && data.cannon_types.length > 0) CANNON_TYPES = data.cannon_types;
    if (data.castle_parts_catalog) CASTLE_PARTS_CATALOG = data.castle_parts_catalog;
    if (Array.isArray(data.pvp_rulesets)) PVP_RULESETS = data.pvp_rulesets;
    if (Array.isArray(data.pvp_trait_modes)) PVP_TRAIT_MODES = data.pvp_trait_modes;
    if (Array.isArray(data.bgm_tracks)) BGM_TRACKS = data.bgm_tracks;
    ["stageBgSelect", "battleBgSelect"].forEach(id => {
      const sel = document.getElementById(id);
      if (sel) {
        sel.innerHTML = STAGE_BGS.map(b => `<option value="${b.id}">${b.name}</option>`).join("");
        sel.value = STAGE_BGS.some(b => b.id === selectedStageBg) ? selectedStageBg : STAGE_BGS[0].id;
      }
    });
    const lenSel = document.getElementById("stageLengthSelect");
    if (lenSel) lenSel.value = String(selectedStageLength || 5200);
    ["hostCannonSelect", "joinCannonSelect", "formationCannonSelect"].forEach(id => {
      const sel = document.getElementById(id);
      if (sel) {
        sel.innerHTML = CANNON_TYPES.map(c => `<option value="${c.id}">${id === "formationCannonSelect" ? (c.short || c.name) : c.name}</option>`).join("");
        sel.value = CANNON_TYPES.some(c => c.id === selectedCannonType) ? selectedCannonType : "normal";
      }
    });
    const fList = CASTLE_PARTS_CATALOG.foundations || [];
    const dList = CASTLE_PARTS_CATALOG.decorations || [];
    ["hostCastleFoundationSelect", "joinCastleFoundationSelect", "formationCastleFoundationSelect"].forEach(id => {
      const sel = document.getElementById(id);
      if (sel && fList.length > 0) {
        sel.innerHTML = fList.map(p => `<option value="${p.id}">${p.name}</option>`).join("");
        sel.value = fList.some(p => p.id === selectedCastleStyle.foundation) ? selectedCastleStyle.foundation : "00";
      }
    });
    ["hostCastleDecorationSelect", "joinCastleDecorationSelect", "formationCastleDecorationSelect"].forEach(id => {
      const sel = document.getElementById(id);
      if (sel && dList.length > 0) {
        sel.innerHTML = dList.map(p => `<option value="${p.id}">${p.name}</option>`).join("");
        sel.value = dList.some(p => p.id === selectedCastleStyle.decoration) ? selectedCastleStyle.decoration : "00";
      }
    });
    const clEl = document.getElementById("hostCannonLevelSelect");
    if (clEl) clEl.value = String(selectedCannonLevel || 30);
    const tmEl = document.getElementById("pvpTraitModeSelect");
    if (tmEl && PVP_TRAIT_MODES.length > 0) {
      tmEl.innerHTML = PVP_TRAIT_MODES.map(m => `<option value="${m.id}">${m.name}</option>`).join("");
      tmEl.value = PVP_TRAIT_MODES.some(m => m.id === selectedPvpTraitMode) ? selectedPvpTraitMode : "all_traits";
    }
    const rsEl = document.getElementById("pvpRulesetSelect");
    if (rsEl && PVP_RULESETS.length > 0) {
      rsEl.innerHTML = PVP_RULESETS.map(r => `<option value="${r.id}">${r.name}</option>`).join("");
      rsEl.value = PVP_RULESETS.some(r => r.id === selectedPvpRuleset) ? selectedPvpRuleset : "max";
    }
    const bgmEl = document.getElementById("battleBgmSelect");
    if (bgmEl && BGM_TRACKS.length > 0) {
      bgmEl.innerHTML = BGM_TRACKS.map(t => `<option value="${t.id}">${t.name}</option>`).join("");
      bgmEl.value = BGM_TRACKS.some(t => t.id === selectedBgmTrack) ? selectedBgmTrack : BGM_TRACKS[0].id;
    }
    if (selectedStageBg) loadImage(`bg_${selectedStageBg}`, `/assets/${selectedStageBg}.png`);

    // Preload only essential FX + starter deck sprite sheets & current deck icons (avoid flooding 779 icon requests on remote links!)
    Object.values(RIGS).forEach(r => {
      if (r && r.png) loadImage(`rig_${r.code}`, r.png);
    });

    // Populate Studio Rig Selector with all 38 official cat rigs + enemy rigs
    const cuRigEl = document.getElementById("cuRig");
    if (cuRigEl && BASE_CATS.length > 0) {
      const existingValues = new Set(Array.from(cuRigEl.options).map(o => o.value));
      BASE_CATS.forEach(c => {
        if (c.rig && !existingValues.has(c.rig)) {
          const opt = document.createElement("option");
          opt.value = c.rig;
          opt.textContent = `${c.rig} - ${c.name} (${c.rarity_label})`;
          cuRigEl.appendChild(opt);
          existingValues.add(c.rig);
        }
      });
    }

    const port = window.location.port || "8080";
    const shareUrl = data.public_url || `http://${data.lan_ip || window.location.hostname}:${port}`;
    const urlEl = document.getElementById("shareUrlBox");
    if (urlEl) urlEl.textContent = shareUrl;

    // Update dynamic roster title with total restored official final-form count
    const titleEl = document.getElementById("rosterPanelTitle");
    if (titleEl) {
      titleEl.textContent = `開戰前配隊選角（涵蓋 6 大稀有度 ${BASE_CATS.length} 隻最終進化型官方貓咪 ＋ 自製角色）`;
    }

    // Initialize balanced multi-rarity 10-slot default deck (Final-form Meatshields + EX/Rare/SR/Uber/Legend)
    const defaultKeys = [
      "cat_000_s", "cat_001_s", "cat_018_s", "cat_037_s", "cat_041_s",
      "cat_032_s", "cat_031_s", "cat_024_s", "cat_025_s", "cat_455_s",
    ];
    const savedSlot = DECK_PRESET_SLOTS[activeDeckPresetSlot];
    if (Array.isArray(savedSlot) && savedSlot.length > 0) {
      SELECTED_DECK = savedSlot.slice(0, 10);
    } else {
      SELECTED_DECK = [];
      defaultKeys.forEach(k => {
        if (BASE_CATS.some(c => c.key === k) && SELECTED_DECK.length < 10) {
          SELECTED_DECK.push(k);
        }
      });
      BASE_CATS.forEach(c => {
        if (!SELECTED_DECK.includes(c.key) && SELECTED_DECK.length < 10) {
          SELECTED_DECK.push(c.key);
        }
      });
      DECK_PRESET_SLOTS[activeDeckPresetSlot] = [...SELECTED_DECK];
    }
    updateDeckPresetTabsUI();
    const unknownDeckKeys = SELECTED_DECK.filter(k => k && typeof k === "string" && k.startsWith("cat_") && !FORM_CAT_BY_KEY.has(k));
    if (unknownDeckKeys.length > 0) {
      try {
        const fRes = await fetch(`/api/cat_forms?keys=${encodeURIComponent(unknownDeckKeys.join(","))}`);
        const fData = await fRes.json();
        if (fData && Array.isArray(fData.forms)) {
          fData.forms.forEach(f => FORM_CAT_BY_KEY.set(f.key, f));
        }
      } catch (_) {}
    }
    const catByKey = new Map([...BASE_CATS.map(c => [c.key, c]), ...Array.from(FORM_CAT_BY_KEY.entries())]);
    SELECTED_DECK.forEach(k => {
      const c = catByKey.get(k);
      if (c && c.icon) loadImage(`icon_${c.icon}`, unitIconUrl(c));
    });

    renderBaseProgressionUI();
    renderDeckSelector();
    renderCustomUnitLibrary();
    renderRoomListUI(data.rooms || []);

    // Check URL hash or query for ?room=XXXX
    const urlParams = new URLSearchParams(window.location.search);
    const autoRoom = urlParams.get("room");
    const forceTeam = urlParams.get("team");
    if (autoRoom) {
      document.getElementById("joinRoomCodeInput").value = autoRoom;
      if (forceTeam !== null) {
        const stRes = await fetch(`/api/room/state?room=${encodeURIComponent(autoRoom)}`);
        if (stRes.ok) {
          const stData = await stRes.json();
          enterBattleRoom(autoRoom, parseInt(forceTeam, 10) || TEAM_CAT, stData);
        }
      } else {
        await joinRoomByCode();
      }
    }
  } catch (err) {
    console.error("Bootstrap error:", err);
  }

  AUDIO.syncVolumeUI();
  setupBattleControls();
  requestAnimationFrame(renderLoop);
  if (new URLSearchParams(window.location.search).get("oneshot") !== "1") {
    setInterval(refreshRoomList, 4000);
  }
}

function getLevelScaleFactor(level = selectedCatLevel, brackets = null) {
  const lv = Math.max(1, parseInt(level, 10) || 1);
  if (lv === 1) return 1.0;
  const b = Array.isArray(brackets) && brackets.length > 0 ? brackets : [20, 20, 20, 20, 20, 20, 10, 10, 10, 10];
  let totalPct = 100;
  for (let i = 1; i < lv; i++) {
    const idx = Math.min(b.length - 1, Math.floor(i / 10));
    totalPct += b[idx];
  }
  return totalPct / 100.0;
}

function computeScaledStat(baseVal, level = selectedCatLevel, brackets = null) {
  const lv = Math.max(1, parseInt(level, 10) || 1);
  const base = parseInt(baseVal, 10) || 0;
  if (lv === 1) return Math.max(1, base);
  const b = Array.isArray(brackets) && brackets.length > 0 ? brackets : [20, 20, 20, 20, 20, 20, 10, 10, 10, 10];
  let totalX100 = base * 100;
  for (let i = 1; i < lv; i++) {
    const idx = Math.min(b.length - 1, Math.floor(i / 10));
    totalX100 += base * b[idx];
  }
  return Math.max(1, Math.floor((totalX100 + 50) / 100));
}

function changeCatLevel(val) {
  selectedCatLevel = Math.max(1, Math.min(50, parseInt(val, 10) || 1));
  renderDeckSelector();
  if (inspectedItem) {
    const allItems = getAllSelectableUnits();
    const updated = allItems.find(x => x.key === inspectedItem.key);
    if (updated) inspectCat(updated);
  }
  if (currentRoomCode) {
    sendRoomAction("SET_LEVEL", selectedCatLevel);
  }
  const mult = getLevelScaleFactor(selectedCatLevel).toFixed(1);
  showToast(`已切換貓咪等級為 Lv.${selectedCatLevel} (unitlevel.csv ${mult}x 官方成長公式)`);
}

function formatMaxLevelLabel(item) {
  if (item.custom) return "Lv.MAX";
  const maxLv = item.max_level || 50;
  const effLv = item.effective_level || maxLv;
  if (effLv !== maxLv) return `Lv.${effLv}`;
  const baseLv = item.max_base_level || maxLv;
  const plusLv = item.max_plus_level || 0;
  return plusLv > 0 ? `Lv.${baseLv}+${plusLv}` : `Lv.${baseLv}`;
}

function resolveClientTalentVals(t, level) {
  const mx = Array.isArray(t.max_vals) ? t.max_vals : [0, 0, 0, 0];
  const mn = Array.isArray(t.min_vals) ? t.min_vals : mx;
  const maxLv = Math.max(1, Number(t.max_lv || 1));
  const lv = Math.max(0, Math.min(maxLv, Number(level || 0)));
  if (lv <= 0) return [0, 0, 0, 0];
  if (maxLv <= 1 || lv >= maxLv) return mx.slice(0, 4).map(Number);
  const out = [];
  for (let i = 0; i < 4; i++) {
    const lo = Number(mn[i] || 0);
    const hi = Number(mx[i] || 0);
    if (lo === hi) out.push(hi);
    else out.push(lo + Math.trunc(((hi - lo) * (lv - 1)) / (maxLv - 1)));
  }
  return out;
}

function formatClientTalentSummary(aid, vals, fallbackSummary) {
  const m1 = Number(vals[0] || 0);
  const m2 = Number(vals[1] || 0);
  if (aid === 32) return `HP +${m1}%`;
  if (aid === 31) return `攻擊力 +${m1}%`;
  if (aid === 25) return `生產費用 -${m1}`;
  if (aid === 26) return `再產生縮短 ${((m1 * 2) / 30).toFixed(2)}秒`;
  if (aid === 27) return `移動速度 +${m1}`;
  if (aid === 61) return `攻擊間隔 -${m1}F`;
  if (aid === 1) return `降攻 ${m1}% (${(m2 / 30).toFixed(1)}秒)`;
  if (aid === 2) return `暫停 ${m1}% (${(m2 / 30).toFixed(1)}秒)`;
  if (aid === 3) return `緩速 ${m1}% (${(m2 / 30).toFixed(1)}秒)`;
  if (aid === 8) return `擊退 ${m1}%`;
  if (aid === 10) return `HP≤${m1 < 100 ? 100 - m1 : m1}% 攻+${m2}%`;
  if (aid === 11) return `死前存活 ${m1}%`;
  if (aid === 13) return `暴擊 +${m1}%`;
  if (aid === 15) return `破盾 ${m1}%`;
  if (aid === 17) return `Lv.${Math.max(1, m2)} 波動 ${m1}%`;
  if (aid === 50) return `渾身一擊 ${m1}% (${m2 || 200}%)`;
  if (aid === 51) return `迴避攻擊 ${m1}% (${(m2 / 30).toFixed(1)}秒)`;
  if (aid === 56) return `Lv.${Math.max(1, m2)} 烈波 ${m1}%`;
  if (aid === 58) return `破惡魔盾 ${m1}%`;
  if (aid === 60) return `詛咒 ${m1}% (${(m2 / 30).toFixed(1)}秒)`;
  if (aid === 62) return `Lv.${Math.max(1, m2)} 小波動 ${m1}%`;
  if (aid === 65) return `Lv.${Math.max(1, m2)} 小烈波 ${m1}%`;
  if (aid === 67) return `爆波 ${m1}%`;
  if (aid === 69) return `鋼鐵殺手 ${m1}%`;
  return fallbackSummary || "";
}

function applyTalentsToClientItem(item) {
  const talents = item.talents;
  if (item.form === "f" || item.form === "c" || !Array.isArray(talents) || talents.length === 0) {
    return { ...item, cost: Math.max(15, Math.round(item.cost * 1.5)), enabled_talent_count: 0 };
  }
  const effLv = item.effective_level || item.max_level || 50;
  const ab = { ...(item.abilities || {}) };
  const targetTraits = [...(item.target_traits || [])];
  const hits = (item.attack_hits || []).map(h => ({ ...h }));
  const traitMap = {
    33: "red", 34: "floating", 35: "black", 36: "metal", 37: "angel",
    38: "alien", 39: "zombie", 40: "relic", 41: "traitless", 57: "aku",
  };
  let hpBonusPct = 0;
  let atkBonusPct = 0;
  let cost = item.cost;
  let cdFrames = item.cd_frames;
  let speed = item.speed;
  let tba = item.tba;
  let enabledCount = 0;

  for (const t of talents) {
    const lv = getUnitTalentLevel(item.key, t);
    if (lv <= 0) continue;
    if (t.is_ultra && effLv < 60) continue;
    enabledCount++;
    const aid = Number(t.ability_id || 0);
    const mv = resolveClientTalentVals(t, lv);
    const m1 = mv[0] || 0, m2 = mv[1] || 0, m3 = mv[2] || 0, m4 = mv[3] || 0;
    if (aid === 32) hpBonusPct += m1;
    else if (aid === 31) atkBonusPct += m1;
    else if (aid === 25) cost = Math.max(10, cost - m1);
    else if (aid === 26) cdFrames = Math.max(60, cdFrames - m1 * 2);
    else if (aid === 27) speed = Math.max(1, speed + m1);
    else if (aid === 61) tba = Math.max(0, tba - m1);
    else if (traitMap[aid]) { if (!targetTraits.includes(traitMap[aid])) targetTraits.push(traitMap[aid]); }
    else if (aid === 1) { ab.weaken_prob = Math.min(100, (ab.weaken_prob || 0) + m1); ab.weaken_dur = (ab.weaken_dur || 0) + m2; }
    else if (aid === 2) { ab.freeze_prob = Math.min(100, (ab.freeze_prob || 0) + m1); ab.freeze_dur = (ab.freeze_dur || 0) + m2; }
    else if (aid === 3) { ab.slow_prob = Math.min(100, (ab.slow_prob || 0) + m1); ab.slow_dur = (ab.slow_dur || 0) + m2; }
    else if (aid === 5) ab.strong = true;
    else if (aid === 6) ab.resistant = true;
    else if (aid === 7) ab.massive_damage = true;
    else if (aid === 8) ab.kb_prob = Math.min(100, (ab.kb_prob || 0) + m1);
    else if (aid === 10) {
      if (m1 > 0 && !ab.strengthen_hp_pct) ab.strengthen_hp_pct = m1 < 100 ? (100 - m1) : m1;
      ab.strengthen_boost_pct = (ab.strengthen_boost_pct || 0) + m2;
    }
    else if (aid === 11) ab.survive_prob = Math.min(100, (ab.survive_prob || 0) + m1);
    else if (aid === 13) ab.crit_prob = Math.min(100, (ab.crit_prob || 0) + m1);
    else if (aid === 14) ab.zombie_killer = true;
    else if (aid === 15) ab.barrier_break_prob = Math.min(100, (ab.barrier_break_prob || 0) + m1);
    else if (aid === 16) ab.extra_money = true;
    else if (aid === 17) { ab.wave_prob = Math.min(100, (ab.wave_prob || 0) + m1); ab.wave_lvl = Math.max(ab.wave_lvl || 0, Math.max(1, m2)); }
    else if (aid === 29) ab.curse_immune = true;
    else if (aid === 44) ab.weaken_immune = true;
    else if (aid === 45) ab.freeze_immune = true;
    else if (aid === 46) ab.slow_immune = true;
    else if (aid === 47) ab.kb_immune = true;
    else if (aid === 48) ab.wave_immune = true;
    else if (aid === 49) { ab.warp_immune = true; ab.warp_blocker = true; }
    else if (aid === 50) { ab.savage_blow_prob = Math.min(100, (ab.savage_blow_prob || 0) + m1); ab.savage_blow_boost = Math.max(ab.savage_blow_boost || 0, m2 || 200); }
    else if (aid === 51) { ab.dodge_prob = Math.min(100, (ab.dodge_prob || 0) + m1); ab.dodge_dur = Math.max(ab.dodge_dur || 0, m2 || 30); }
    else if (aid === 53) ab.toxic_immune = true;
    else if (aid === 55) ab.surge_immune = true;
    else if (aid === 56 || aid === 65) {
      ab.surge_prob = Math.min(100, (ab.surge_prob || 0) + m1);
      ab.surge_lvl = Math.max(ab.surge_lvl || 0, Math.max(1, m2));
      if (aid === 65) ab.mini_surge = true;
    }
    else if (aid === 58) ab.shield_pierce_prob = Math.min(100, (ab.shield_pierce_prob || 0) + m1);
    else if (aid === 59) ab.soul_strike = true;
    else if (aid === 60) { ab.curse_prob = Math.min(100, (ab.curse_prob || 0) + m1); ab.curse_dur = (ab.curse_dur || 0) + m2; }
    else if (aid === 62) { ab.wave_prob = Math.min(100, (ab.wave_prob || 0) + m1); ab.wave_lvl = Math.max(ab.wave_lvl || 0, Math.max(1, m2)); ab.mini_wave = true; }
    else if (aid === 63) ab.colossus_slayer = true;
    else if (aid === 64) ab.behemoth_slayer = true;
    else if (aid === 66) ab.sage_slayer = true;
    else if (aid === 67) { ab.explosion_prob = Math.min(100, (ab.explosion_prob || 0) + m1); if (m2 > 0) ab.explosion_start = Math.floor(m2 / 4); }
    else if (aid === 68) ab.explosion_immune = true;
    else if (aid === 69) ab.metal_killer_pct = Math.max(ab.metal_killer_pct || 0, m1 || 5);
  }

  let hp = item.hp;
  let ap = item.ap;
  if (hpBonusPct > 0) hp = Math.max(1, Math.floor((hp * (100 + hpBonusPct)) / 100));
  if (atkBonusPct > 0) {
    if (hits.length > 0) {
      hits.forEach(h => { h.damage = Math.max(1, Math.floor((h.damage * (100 + atkBonusPct)) / 100)); });
      ap = hits.reduce((acc, h) => acc + h.damage, 0);
    } else {
      ap = Math.max(1, Math.floor((ap * (100 + atkBonusPct)) / 100));
    }
  }
  return {
    ...item,
    hp,
    ap,
    cost: Math.max(15, Math.round(cost * 1.5)),
    cd_frames: cdFrames,
    speed,
    tba,
    attack_hits: hits,
    abilities: ab,
    target_traits: targetTraits,
    enabled_talent_count: enabledCount,
  };
}

function buildScaledCatItem(c) {
  const brackets = c.level_brackets || null;
  const maxLv = c.max_level || 50;
  const effLv = getEffectiveUnitLevel(c);
  const rawHits = Array.isArray(c.attack_hits) ? c.attack_hits : [];
  const scaledHits = rawHits.map(h => ({
    ...h,
    damage: computeScaledStat(h.damage || 1, effLv, brackets),
  }));
  const scaledAp = (effLv === maxLv && c.max_ap) ? c.max_ap : (scaledHits.length > 0
    ? scaledHits.reduce((acc, h) => acc + h.damage, 0)
    : computeScaledStat(c.ap || 100, effLv, brackets));
  const scaledHp = (effLv === maxLv && c.max_hp) ? c.max_hp : computeScaledStat(c.hp || 1000, effLv, brackets);
  const baseItem = {
    key: c.key,
    id: c.id,
    name: c.name,
    cost: c.cost,
    base_hp: c.hp || 1000,
    base_ap: c.ap || 100,
    hp: scaledHp,
    ap: scaledAp,
    effective_level: effLv,
    max_level: maxLv,
    max_base_level: c.max_base_level || maxLv,
    max_plus_level: c.max_plus_level || 0,
    form: c.form || "s",
    form_label: c.form_label || "三階",
    available_forms: Array.isArray(c.available_forms) ? c.available_forms : [c.key],
    attack_hits: scaledHits,
    range: c.range || 140,
    speed: c.speed || 10,
    kb_count: c.kb_count || 3,
    foreswing: c.foreswing || 10,
    tba: c.tba || 30,
    cd_frames: c.cd_frames || 60,
    is_area: !!c.is_area,
    rig: c.rig || "000_s",
    icon: c.icon || "uni000_s00",
    rarity: c.rarity || "normal",
    rarity_label: c.rarity_label || "基本",
    scale: c.scale || UNIT_RENDER_SCALE,
    traits: c.traits || [],
    target_traits: c.target_traits || [],
    abilities: c.abilities || {},
    talents: Array.isArray(c.talents) ? c.talents : [],
    desc: c.desc || "",
    custom: false,
  };
  let out = (Array.isArray(baseItem.talents) && baseItem.talents.length > 0)
    ? applyTalentsToClientItem(baseItem)
    : { ...baseItem, cost: Math.max(15, Math.round(baseItem.cost * 1.5)) };
  const orb = getCatTalentOrb(c);
  if (orb && orb.effect === "cost_down") {
    const pct = { S: 0.90, A: 0.93, B: 0.95 }[String(orb.grade || "S").toUpperCase()] || 0.95;
    out.cost = Math.max(15, Math.round(out.cost * pct));
  }
  return out;
}

function getCatTalentOrb(itemOrSpec) {
  if (!itemOrSpec) return null;
  const k = String(itemOrSpec.key || "");
  const uid = itemOrSpec.id !== undefined ? String(itemOrSpec.id) : "";
  return CAT_TALENT_ORBS[k] || (uid ? CAT_TALENT_ORBS[uid] : null) || null;
}

function resolveSelectableByKey(key) {
  if (FORM_CAT_BY_KEY.has(key)) {
    return buildScaledCatItem(FORM_CAT_BY_KEY.get(key));
  }
  return getAllSelectableUnits().find(u => u.key === key) || null;
}

function getAllSelectableUnits() {
  const builtin = BUILTIN_UNIT;
  const canSelectBuiltin = builtin && document.getElementById("formationPlayerName").value.trim() === builtin.player_name;
  return [
    ...(canSelectBuiltin ? [{
      key: builtin.key,
      name: builtin.name,
      cost: builtin.cost,
      base_hp: builtin.hp,
      base_ap: builtin.attack_power,
      hp: builtin.hp,
      ap: builtin.attack_power,
      range: builtin.attack_range,
      speed: builtin.speed,
      kb_count: builtin.knockback_count,
      foreswing: builtin.attack_windup,
      tba: builtin.attack_interval,
      cd_frames: builtin.cooldown_frames,
      is_area: builtin.target_type === "area",
      portrait: builtin.portrait,
      rarity: builtin.rarity,
      rarity_label: builtin.rarity_label,
      desc: "玩家名稱符合條件時可選用的內建角色。",
      custom: true,
    }] : []),
    ...BASE_CATS.map(c => buildScaledCatItem(c)),
    ...CUSTOM_UNITS.filter(cu => (cu.key || cu.id) !== builtin?.key).map(cu => ({
      key: cu.key || cu.id,
      name: cu.name,
      cost: cu.cost || 300,
      base_hp: cu.hp || 10000,
      base_ap: cu.ap || 2000,
      hp: cu.hp || 10000,
      ap: cu.ap || 2000,
      attack_hits: [],
      range: cu.range || 250,
      speed: cu.speed || 20,
      kb_count: cu.kb_count || 3,
      foreswing: cu.pre_atk_frames || 10,
      tba: cu.tba_frames || 20,
      cd_frames: cu.cd_frames || 60,
      is_area: cu.is_area_attack !== false,
      rig: cu.base_rig || "004_f",
      icon: "",
      rarity: "custom",
      rarity_label: "自製",
      scale: cu.scale || UNIT_RENDER_SCALE,
      traits: Array.isArray(cu.traits) && cu.traits.length > 0 ? cu.traits : ((cu.abilities && cu.abilities.is_metal) ? ["metal"] : ["traitless"]),
      target_traits: Array.isArray(cu.target_traits) ? cu.target_traits : [],
      abilities: cu.abilities || {},
      desc: "玩家於角色工坊自訂的專屬原創角色。",
      custom: true,
    })),
  ];
}

function getAbilityEntries(item) {
  const ab = item.abilities || {};
  const list = [];
  const push = (label, cutKey) => list.push({ label, rect: cutKey ? IMG015_ABILITY_CUTS[cutKey] : null });
  push(item.is_area ? "範圍攻擊" : "單體攻擊", item.is_area ? "area" : "single");
  if (Array.isArray(item.attack_hits) && item.attack_hits.length > 1) {
    push(`${item.attack_hits.length}段連擊`, null);
  }
  if (ab.ld_start && ab.ld_range) {
    const r1 = Math.min(ab.ld_start, ab.ld_start + ab.ld_range);
    const r2 = Math.max(ab.ld_start, ab.ld_start + ab.ld_range);
    push(`遠方 (${r1}~${r2})`, "ld");
  }
  if (ab.crit_prob > 0) push(`暴擊 ${ab.crit_prob}%`, "crit");
  if (ab.savage_blow_prob > 0) push(`渾身一擊 ${ab.savage_blow_prob}%`, "savage");
  if (ab.explosion_prob > 0) push(`爆波 ${ab.explosion_prob}%`, "explosion");
  if (ab.wave_prob > 0) push(`Lv.${ab.wave_lvl || 2} ${ab.mini_wave ? "小波動" : "波動"} ${ab.wave_prob}%`, ab.mini_wave ? "mini_wave" : "wave");
  if (ab.surge_prob > 0) push(`Lv.${ab.surge_lvl || 1} ${ab.mini_surge ? "小烈波" : "烈波"} ${ab.surge_prob}%`, ab.mini_surge ? "mini_surge" : "surge");
  if (ab.wave_blocker) push("波動消滅", "wave_blocker");
  if (ab.freeze_prob > 0) push(`暫停 ${ab.freeze_prob}%`, "freeze");
  if (ab.slow_prob > 0) push(`緩速 ${ab.slow_prob}%`, "slow");
  if (ab.kb_prob > 0) push(`擊退 ${ab.kb_prob}%`, "kb");
  if (ab.weaken_prob > 0) push(`降攻 ${ab.weaken_prob}%`, "weaken");
  if (ab.strengthen_hp_pct > 0) push(`HP≤${ab.strengthen_hp_pct}% 攻+${ab.strengthen_boost_pct}%`, "strengthen");
  if (ab.survive_prob > 0) push(`死前存活 ${ab.survive_prob}%`, "survive");
  if (ab.insane_damage) push("極度傷害 (5x)", "massive");
  else if (ab.massive_damage) push("超大傷害 (3x)", "massive");
  if (ab.insanely_tough) push("極度耐打 (1/6)", "resistant");
  else if (ab.resistant) push("很耐打 (1/4)", "resistant");
  if (ab.strong || ab.strong_against) push("善於攻擊", "strong");
  if (ab.base_destroyer) push("善於攻城", "base_destroyer");
  if (ab.extra_money) push("擊倒加倍金錢", "extra_money");
  if (ab.zombie_killer) push("終結不死", "zombie_killer");
  if (ab.barrier_break_prob > 0) push(`破盾 ${ab.barrier_break_prob}%`, "barrier_break");
  if (ab.shield_pierce_prob > 0) push(`破惡魔盾 ${ab.shield_pierce_prob}%`, "shield_pierce");
  if (ab.wave_immune) push("波動免疫", "wave_immune");
  if (ab.surge_immune) push("烈波免疫", "surge_immune");
  if (ab.explosion_immune) push("爆波免疫", "explosion_immune");
  if (ab.freeze_immune) push("暫停免疫", "freeze_immune");
  if (ab.slow_immune) push("緩速免疫", "slow_immune");
  if (ab.weaken_immune) push("降攻免疫", "weaken_immune");
  if (ab.kb_immune) push("擊退免疫", "kb_immune");
  if (ab.colossus_slayer) push("超生命體特效", "colossus");
  if (ab.behemoth_slayer) push("超獸特效", "behemoth");
  if (ab.sage_slayer) push("超賢者特效", "sage");
  return list;
}

function getAbilityTags(item) {
  return getAbilityEntries(item).map(e => e.label);
}

function syncDeckIfInRoom() {
  if (currentRoomCode && roomState) {
    const playerName = myTeam === TEAM_CAT ? roomState.host_name : roomState.guest_name;
    const deck = deckForPlayer(playerToken ? playerName : "");
    if (deck.length > 0) sendRoomAction("UPDATE_DECK", deck);
  }
}

function setFormationPreviewAnim(animName) {
  formationPreviewAnim = animName;
  previewFrame = 0;
  ["Walk", "Attack", "Idle", "Kb"].forEach(suffix => {
    const btn = document.getElementById(`animBtn${suffix}`);
    if (btn) {
      btn.style.background = suffix.toLowerCase() === animName ? "#2b426b" : "#1d283e";
      btn.style.color = suffix.toLowerCase() === animName ? "#ffcc33" : "#dce6f7";
    }
  });
}

function inspectCat(item) {
  if (!item) return;
  inspectedItem = item;
  previewFrame = 0;
  if (item.rig) ensureRigLoaded(item.rig);

  const badgeEl = document.getElementById("inspRarityBadge");
  if (badgeEl) {
    badgeEl.className = `rarity-badge rarity-${item.rarity}`;
    badgeEl.textContent = item.custom ? item.rarity_label : `${item.rarity_label}・${item.form_label || "三階"}`;
  }
  renderFormSwitcherForItem(item);
  const nameEl = document.getElementById("inspName");
  if (nameEl) nameEl.textContent = `${item.name} (${formatMaxLevelLabel(item)})`;

  const animationControls = document.getElementById("formationAnimationControls");
  if (animationControls) animationControls.style.display = "flex";

  let hitBreakdownHtml = "";
  if (Array.isArray(item.attack_hits) && item.attack_hits.length > 1) {
    const parts = item.attack_hits.map(h => h.damage.toLocaleString()).join(" + ");
    hitBreakdownHtml = `<div style="color:#ffd166;font-size:11px;">多段傷害拆解：<strong>${parts}</strong>（共 ${item.attack_hits.length} 段）</div>`;
  }

  const statsEl = document.getElementById("inspStats");
  if (statsEl) {
    statsEl.innerHTML = `
      <div>費用：<strong style="color:#ffe066;">${item.cost} 元</strong> ｜ 再產生：<strong>${(item.cd_frames / 30).toFixed(2)} 秒</strong> ｜ KB：<strong>${item.kb_count || 3}</strong></div>
      <div>體力 (HP)：<strong style="color:#7bed9f;">${item.hp.toLocaleString()}</strong> ｜ 總攻擊力 (AP)：<strong style="color:#ff9f43;">${item.ap.toLocaleString()}</strong></div>
      ${hitBreakdownHtml}
      <div>射程：<strong>${item.range} (${item.is_area ? "範圍攻擊" : "單體攻擊"})</strong> ｜ 跑速：<strong>${item.speed}</strong> ｜ 出手：<strong>${item.foreswing || 10}F</strong></div>
      ${item.portrait ? `<div>攻擊間隔：<strong>${item.tba}F</strong></div>` : ""}
    `;
  }
  const lvEl = document.getElementById("inspLevelTuner");
  if (lvEl) {
    if (item.custom) {
      lvEl.style.display = "none";
    } else {
      lvEl.style.display = "flex";
      const curLv = item.effective_level || item.max_level || 50;
      const isMax = curLv === (item.max_level || 50);
      lvEl.innerHTML = `
        <span style="font-size:12px;font-weight:900;color:#ffe066;">等級：Lv.${curLv}${isMax ? " (MAX)" : ""}</span>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button type="button" class="lv-btn muted" onclick="adjustCatLevel('${item.key}', -10)">-10</button>
          <button type="button" class="lv-btn muted" onclick="adjustCatLevel('${item.key}', -1)">-1</button>
          <button type="button" class="lv-btn muted" onclick="adjustCatLevel('${item.key}', 1)">+1</button>
          <button type="button" class="lv-btn muted" onclick="adjustCatLevel('${item.key}', 10)">+10</button>
          <button type="button" class="lv-btn" onclick="adjustCatLevel('${item.key}', 'LV30')">Lv.30</button>
          <button type="button" class="lv-btn" onclick="adjustCatLevel('${item.key}', 'LV50')">Lv.50</button>
          <button type="button" class="lv-btn" onclick="adjustCatLevel('${item.key}', 'MAX')">MAX</button>
        </div>`;
    }
  }
  const abEl = document.getElementById("inspAbilities");
  if (abEl) {
    const traitHtml = (item.target_traits || [])
      .map(tr => IMG015_TRAIT_CUTS[tr])
      .filter(Boolean)
      .map(t => `<span class="ability-tag" style="padding:2px 5px;" title="目標屬性：${t.label}">${renderImg015Icon(t.rect, 18, t.label)}<span>${t.label}</span></span>`)
      .join("");
    const abHtml = getAbilityEntries(item)
      .map(e => `<span class="ability-tag">${e.rect ? renderImg015Icon(e.rect, 18, e.label) : ""}<span>${e.label}</span></span>`)
      .join("");
    abEl.innerHTML = traitHtml + abHtml;
  }
  const descEl = document.getElementById("inspDesc");
  if (descEl) {
    descEl.textContent = item.desc ? item.desc.replace(/\|/g, " ") : "官方貓咪大戰爭正版授權數據角色。";
  }

  // Character Tuning Panel: Official PONOS Talents & Ultra Talents ON/OFF toggles
  const talEl = document.getElementById("inspTalentsBox");
  if (talEl) {
    const talents = Array.isArray(item.talents) ? item.talents : [];
    if (item.portrait) {
      talEl.innerHTML = "";
    } else if (talents.length === 0) {
      talEl.innerHTML = `<div style="font-size:12px;color:#6c7d99;padding:4px 0;">此角色目前在官方 v15.6.1 尚無開放本能。</div>`;
    } else {
      const enabledCnt = talents.filter(t => getUnitTalentLevel(item.key, t) > 0).length;
      const rowsHtml = talents.map(t => {
        const maxLv = Math.max(1, Number(t.max_lv || 1));
        const curLv = getUnitTalentLevel(item.key, t);
        const isOn = curLv > 0;
        const vals = isOn ? resolveClientTalentVals(t, curLv) : (t.max_vals || [0, 0, 0, 0]);
        const sumText = formatClientTalentSummary(Number(t.ability_id || 0), vals, t.summary);
        const ultraTag = t.is_ultra ? `<span style="background:#7c3aed;color:#fff;font-size:10px;padding:1px 5px;border-radius:4px;margin-right:4px;font-weight:800;">超本能</span>` : "";
        const stepperHtml = maxLv > 1 ? `
          <span style="display:inline-flex;align-items:center;gap:3px;margin-left:auto;" onclick="event.preventDefault();event.stopPropagation();">
            <button type="button" class="lv-btn muted" style="padding:1px 6px;font-size:11px;" onclick="adjustUnitTalentLevel('${item.key}', ${t.idx}, -1)">-</button>
            <span style="min-width:44px;text-align:center;font-size:11px;font-weight:700;color:${isOn ? "#ffe066" : "#64748b"};">Lv.${curLv}/${maxLv}</span>
            <button type="button" class="lv-btn muted" style="padding:1px 6px;font-size:11px;" onclick="adjustUnitTalentLevel('${item.key}', ${t.idx}, 1)">+</button>
          </span>` : `<span style="margin-left:auto;font-size:11px;color:${isOn ? "#7bed9f" : "#64748b"};">Lv.${curLv}/1</span>`;
        return `
          <label class="talent-toggle-row ${isOn ? "on" : "off"}" style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" ${isOn ? "checked" : ""} onchange="toggleUnitTalent('${item.key}', ${t.idx}, this.checked)" />
            <span class="talent-text" style="flex:1;">
              <span class="talent-title">${ultraTag}${t.name}</span>
              <span class="talent-sub">${sumText}</span>
            </span>
            ${stepperHtml}
          </label>
        `;
      }).join("");
      talEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:12px;font-weight:800;color:#ffd166;">本能等級選單（已開啟 ${enabledCnt}/${talents.length}）</span>
          <div style="display:flex;gap:4px;">
            <button type="button" class="preset-btn" style="padding:2px 8px;font-size:11px;" onclick="setAllUnitTalents('${item.key}', true)">全滿</button>
            <button type="button" class="preset-btn" style="padding:2px 8px;font-size:11px;" onclick="setAllUnitTalents('${item.key}', false)">全關</button>
          </div>
        </div>
        <div class="talent-list">${rowsHtml}</div>
      `;
    }
    if (!item.custom && !item.portrait) {
      talEl.innerHTML += renderTalentOrbBoxHtml(item);
    }
  }
}

function renderFormSwitcherForItem(item) {
  const swEl = document.getElementById("inspFormSwitcher");
  if (!swEl) return;
  const fKeys = (!item.custom && Array.isArray(item.available_forms)) ? item.available_forms : [];
  if (fKeys.length <= 1) {
    swEl.style.display = "none";
    swEl.innerHTML = "";
    return;
  }
  swEl.style.display = "flex";
  const uid = item.id;
  if (!CAT_FORMS_CACHE.has(uid)) {
    swEl.innerHTML = `<span style="font-size:11px;color:#94a3b8;">載入進化形態中...</span>`;
    fetch(`/api/cat_forms?id=${encodeURIComponent(uid)}`)
      .then(r => r.json())
      .then(d => {
        if (d && d.ok && Array.isArray(d.forms)) {
          CAT_FORMS_CACHE.set(uid, d.forms);
          d.forms.forEach(f => FORM_CAT_BY_KEY.set(f.key, f));
          if (inspectedItem && inspectedItem.id === uid) renderFormSwitcherForItem(inspectedItem);
        }
      }).catch(() => {});
    return;
  }
  const forms = CAT_FORMS_CACHE.get(uid) || [];
  swEl.innerHTML = forms.map(f => {
    const active = f.key === item.key ? " active" : "";
    return `<button type="button" class="form-switch-btn${active}" onclick="switchCatForm(${uid}, '${f.key}')">${f.form_label} (${f.name.slice(0, 6)})</button>`;
  }).join("");
}

function switchCatForm(uid, targetKey) {
  const forms = CAT_FORMS_CACHE.get(uid) || [];
  const rawSpec = forms.find(f => f.key === targetKey) || FORM_CAT_BY_KEY.get(targetKey);
  if (!rawSpec) return;
  // Replace any form of the same unit ID in SELECTED_DECK so user seamlessly evolves/devolves in-place
  const formSet = new Set(forms.map(f => f.key));
  let replaced = false;
  for (let i = 0; i < SELECTED_DECK.length; i++) {
    if (formSet.has(SELECTED_DECK[i])) {
      SELECTED_DECK[i] = targetKey;
      replaced = true;
    }
  }
  const scaled = buildScaledCatItem(rawSpec);
  inspectCat(scaled);
  if (replaced) {
    _lastComboDeckKey = "";
    renderDeckSelector();
    syncDeckIfInRoom();
  }
  showToast(`已切換為 ${rawSpec.form_label}：${rawSpec.name}`);
}

function renderTalentOrbBoxHtml(item) {
  const cur = getCatTalentOrb(item);
  const effOpts = (TALENT_ORBS_CATALOG.effects || []).map(e =>
    `<option value="${e.id}" ${cur && cur.effect === e.id ? "selected" : ""}>${e.name}</option>`
  ).join("");
  const trOpts = (TALENT_ORBS_CATALOG.traits || []).map(t =>
    `<option value="${t.id}" ${cur && cur.trait === t.id ? "selected" : ""}>${t.name}</option>`
  ).join("");
  const grOpts = (TALENT_ORBS_CATALOG.grades || ["S", "A", "B"]).map(g =>
    `<option value="${g}" ${cur && cur.grade === g ? "selected" : ""}>階級 ${g}</option>`
  ).join("");
  const uidKey = item.id !== undefined ? String(item.id) : item.key;
  const curBadge = cur
    ? `<span style="color:#c084fc;font-weight:800;">已裝備：${cur.grade} 級</span>`
    : `<span style="color:#64748b;">未裝備</span>`;
  return `
    <div class="orb-box">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
        <span style="font-size:12px;font-weight:800;color:#e9d5ff;">💎 本能玉裝備 (${curBadge})</span>
        ${cur ? `<button type="button" class="preset-btn" style="padding:1px 7px;font-size:10px;border-color:#c0392b;color:#fca5a5;" onclick="clearUnitOrb('${uidKey}')">卸下</button>` : ""}
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
        <select id="orbEffSel" style="flex:2;min-width:120px;padding:3px 6px;font-size:11px;">${effOpts}</select>
        <select id="orbTraitSel" style="flex:1;min-width:75px;padding:3px 6px;font-size:11px;">${trOpts}</select>
        <select id="orbGradeSel" style="width:70px;padding:3px 6px;font-size:11px;">${grOpts}</select>
        <button type="button" class="preset-btn" style="padding:3px 9px;font-size:11px;border-color:#a855f7;color:#e9d5ff;" onclick="equipUnitOrb('${uidKey}')">套用</button>
      </div>
    </div>`;
}

function equipUnitOrb(uidKey) {
  const eff = document.getElementById("orbEffSel")?.value || "atk_up";
  const trait = document.getElementById("orbTraitSel")?.value || "red";
  const grade = document.getElementById("orbGradeSel")?.value || "S";
  CAT_TALENT_ORBS[String(uidKey)] = { effect: eff, trait, grade };
  saveTalentOrbs();
  syncOrbsIfInRoom();
  renderDeckSelector();
  if (inspectedItem) inspectCat(resolveSelectableByKey(inspectedItem.key) || inspectedItem);
  showToast(`已裝備 ${grade} 級本能玉！`);
}

function clearUnitOrb(uidKey) {
  delete CAT_TALENT_ORBS[String(uidKey)];
  saveTalentOrbs();
  syncOrbsIfInRoom();
  renderDeckSelector();
  if (inspectedItem) inspectCat(resolveSelectableByKey(inspectedItem.key) || inspectedItem);
  showToast("已卸下本能玉");
}

function applyDeckPreset(mode) {
  const allItems = getAllSelectableUnits();
  const byKey = new Map(allItems.map(i => [i.key, i]));
  FORM_CAT_BY_KEY.forEach((rawSpec, fk) => {
    if (!byKey.has(fk)) byKey.set(fk, buildScaledCatItem(rawSpec));
  });
  let keys = [];
  if (mode === "balanced" || mode === "all_star") {
    keys = [
      "cat_000_s", "cat_001_s", "cat_018_s", "cat_037_s", "cat_041_s",
      "cat_032_s", "cat_031_s", "cat_024_s", "cat_025_s", "cat_455_s",
    ];
  } else if (mode === "normal_ex") {
    keys = [
      "cat_000_s", "cat_001_s", "cat_002_s", "cat_003_s", "cat_004_s",
      "cat_005_s", "cat_006_s", "cat_007_s", "cat_008_s", "cat_025_s",
    ];
  } else if (mode === "uber_legend") {
    keys = [
      "cat_000_s", "cat_001_s", "cat_196_u", "cat_417_u", "cat_044_s",
      "cat_733_s", "cat_059_u", "cat_073_u", "cat_448_s", "cat_455_s",
    ];
  } else if (mode === "rush") {
    keys = [
      "cat_000_s", "cat_004_s", "cat_018_s", "cat_021_s", "cat_036_s",
      "cat_024_s", "cat_025_s", "cat_044_s", "cat_075_u", "cat_455_s",
    ];
  }
  SELECTED_DECK = keys.filter(k => byKey.has(k)).slice(0, 10);
  renderDeckSelector();
  syncDeckIfInRoom();
  showToast("已套用推薦編隊並同步至房間！");
}

function sortDeckByCost() {
  const allItems = getAllSelectableUnits();
  const costMap = new Map(allItems.map(i => [i.key, i.cost]));
  FORM_CAT_BY_KEY.forEach((rawSpec, fk) => {
    if (!costMap.has(fk)) costMap.set(fk, buildScaledCatItem(rawSpec).cost);
  });
  SELECTED_DECK.sort((a, b) => (costMap.get(a) || 0) - (costMap.get(b) || 0));
  _lastComboDeckKey = "";
  renderDeckSelector();
  syncDeckIfInRoom();
  showToast("已依生產費用由低到高排序出陣編隊！");
}

function clearDeckSelection() {
  if (SELECTED_DECK.length > 1) {
    SELECTED_DECK = [SELECTED_DECK[0]];
    renderDeckSelector();
    syncDeckIfInRoom();
    showToast("已清空編隊（保留第 1 格基本角色）");
  }
}

function renderDeckSelector() {
  const allItems = getAllSelectableUnits();
  const byKey = new Map(allItems.map(i => [i.key, i]));
  if (BUILTIN_UNIT && !byKey.has(BUILTIN_UNIT.key)) {
    const allowedDeck = deckForPlayer("");
    if (allowedDeck !== SELECTED_DECK) {
      SELECTED_DECK = allowedDeck;
      if (SELECTED_DECK.length === 0 && allItems.length > 0) SELECTED_DECK.push(allItems[0].key);
    }
    if (selectedRarityFilter === "builtin") selectedRarityFilter = "ALL";
  }
  if ((!inspectedItem || !byKey.has(inspectedItem.key)) && allItems.length > 0) {
    inspectCat(byKey.get(SELECTED_DECK[0]) || allItems[0]);
  }

  // 1. Render 10-Slot 2-Row Visual Formation Tray (#formationTray10)
  const trayEl = document.getElementById("formationTray10");
  if (trayEl) {
    trayEl.innerHTML = "";
    const hotkeys = ["1", "2", "3", "4", "5", "Q", "W", "E", "R", "T"];
    for (let i = 0; i < 10; i++) {
      const k = SELECTED_DECK[i];
      const item = k ? byKey.get(k) : null;
      const slotDiv = document.createElement("div");
      slotDiv.ondragover = e => {
        if (dragDeckSlotIdx < 0) return;
        e.preventDefault();
        slotDiv.classList.add("drag-over");
      };
      slotDiv.ondragleave = () => slotDiv.classList.remove("drag-over");
      slotDiv.ondrop = e => {
        e.preventDefault();
        slotDiv.classList.remove("drag-over");
        if (dragDeckSlotIdx < 0 || dragDeckSlotIdx === i || dragDeckSlotIdx >= SELECTED_DECK.length) return;
        const moving = SELECTED_DECK[dragDeckSlotIdx];
        if (i < SELECTED_DECK.length) {
          SELECTED_DECK[dragDeckSlotIdx] = SELECTED_DECK[i];
          SELECTED_DECK[i] = moving;
        } else {
          SELECTED_DECK.splice(dragDeckSlotIdx, 1);
          SELECTED_DECK.push(moving);
        }
        dragDeckSlotIdx = -1;
        _lastComboDeckKey = "";
        renderDeckSelector();
        syncDeckIfInRoom();
      };

      if (item) {
        slotDiv.className = "formation-slot-card filled";
        slotDiv.draggable = true;
        slotDiv.ondragstart = e => {
          dragDeckSlotIdx = i;
          slotDiv.classList.add("dragging");
          if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
        };
        slotDiv.ondragend = () => {
          dragDeckSlotIdx = -1;
          slotDiv.classList.remove("dragging");
        };
        const iconUrl = unitIconUrl(item);
        const iconHtml = iconUrl
          ? `<img class="slot-icon-img${item.portrait ? " builtin-portrait" : ""}" src="${iconUrl}" alt="${item.name}">`
          : `<div style="height:48px;display:flex;align-items:center;justify-content:center;color:#ff9ff3;font-weight:900;font-size:13px;">★ 自製</div>`;
        slotDiv.innerHTML = `
          <span class="slot-hotkey">${hotkeys[i]}</span>
          <span class="slot-remove" title="移除此格角色">✕</span>
          ${iconHtml}
          <div class="slot-name"><span class="rarity-badge rarity-${item.rarity}" style="font-size:9px;padding:0 4px;margin-right:3px;">${item.rarity_label}</span>${item.name}</div>
          <div class="slot-cost">${item.cost} 元</div>
        `;
        const remEl = slotDiv.querySelector(".slot-remove");
        if (remEl) {
          remEl.onclick = ev => {
            ev.stopPropagation();
            if (SELECTED_DECK.length <= 1) {
              showToast("出陣牌組至少需保留 1 隻角色！");
              return;
            }
            SELECTED_DECK.splice(i, 1);
            renderDeckSelector();
            syncDeckIfInRoom();
          };
        }
        slotDiv.onclick = () => inspectCat(item);
      } else {
        slotDiv.className = "formation-slot-card";
        slotDiv.innerHTML = `
          <span class="slot-hotkey">${hotkeys[i]}</span>
          <div style="color:#657794;font-size:12px;font-weight:700;text-align:center;">空位 Slot ${i + 1}<br><span style="font-size:10px;color:#4a5a75;">拖曳或點擊下方加入</span></div>
        `;
      }
      trayEl.appendChild(slotDiv);
    }
  }

  // 2. Render Rarity Filter Tabs (#rarityTabsContainer)
  const tabsEl = document.getElementById("rarityTabsContainer");
  if (tabsEl) {
    const rarityDefs = [
      { id: "ALL", label: "全部角色" },
      { id: "normal", label: "基本" },
      { id: "ex", label: "EX" },
      { id: "rare", label: "稀有" },
      { id: "super_rare", label: "激稀有" },
      { id: "uber_rare", label: "超激稀有" },
      { id: "legend_rare", label: "傳說稀有" },
      { id: "builtin", label: "內建角色" },
      { id: "custom", label: "自製角色" },
    ];
    tabsEl.innerHTML = "";
    rarityDefs.forEach(rt => {
      const cnt = rt.id === "ALL" ? allItems.length : allItems.filter(x => x.rarity === rt.id).length;
      if ((rt.id === "custom" || rt.id === "builtin") && cnt === 0) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rarity-tab" + (selectedRarityFilter === rt.id ? " active" : "");
      btn.textContent = `${rt.label} (${cnt})`;
      btn.onclick = () => {
        selectedRarityFilter = rt.id;
        renderDeckSelector();
      };
      tabsEl.appendChild(btn);
    });
  }

  // 3. Render Filtered Multi-Rarity Cat Roster Grid (#deckChipsContainer)
  const container = document.getElementById("deckChipsContainer");
  if (container) {
    container.innerHTML = "";
    let filtered = selectedRarityFilter === "ALL"
      ? allItems
      : allItems.filter(x => x.rarity === selectedRarityFilter);

    renderTraitAbilityFilterBar();
    if (onlyTalentedFilter) {
      filtered = filtered.filter(item => Array.isArray(item.talents) && item.talents.length > 0);
    }
    if (selectedTraitFilters.size > 0) {
      filtered = filtered.filter(item => Array.isArray(item.target_traits) && Array.from(selectedTraitFilters).every(tr => item.target_traits.includes(tr)));
    }
    if (selectedAbilityFilters.size > 0) {
      filtered = filtered.filter(item => {
        const ab = item.abilities || {};
        return Array.from(selectedAbilityFilters).every(aid => {
          const def = ABILITY_FILTER_DEFS.find(d => d.id === aid);
          return def ? def.test(ab) : true;
        });
      });
    }

    if (rosterSearchQuery) {
      const q = rosterSearchQuery;
      filtered = filtered.filter(item => {
        const talNames = (item.talents || []).map(t => t.name).join(" ");
        const hay = `${item.name} ${item.key} ${item.rig} ${item.rarity_label} ${item.form_label || ""} ${talNames} ${getAbilityTags(item).join(" ")}`.toLowerCase();
        return hay.includes(q);
      });
    }

    filtered.forEach(item => {
      const card = document.createElement("div");
      const activeKeyForUnit = SELECTED_DECK.find(dk => {
        if (dk === item.key) return true;
        const spec = FORM_CAT_BY_KEY.get(dk);
        return spec && item.id !== undefined && spec.id === item.id;
      }) || "";
      const isSel = !!activeKeyForUnit;
      if (activeKeyForUnit && activeKeyForUnit !== item.key && FORM_CAT_BY_KEY.has(activeKeyForUnit)) {
        item = buildScaledCatItem(FORM_CAT_BY_KEY.get(activeKeyForUnit));
      }
      card.className = "unit-chip" + (isSel ? " selected" : "");
      const iconUrl = unitIconUrl(item);
      const iconHtml = iconUrl
        ? `<img loading="lazy" class="chip-icon${item.portrait ? " builtin-portrait" : ""}" src="${iconUrl}" alt="${item.name}">`
        : `<div class="chip-icon" style="display:flex;align-items:center;justify-content:center;color:#ff9ff3;font-weight:900;font-size:12px;">自製</div>`;
      const abTags = getAbilityTags(item).slice(0, 2).join("・");
      const lvStr = formatMaxLevelLabel(item);
      const formTag = item.custom ? "" : `<span style="font-size:10px;color:#ffd166;font-weight:800;">${item.form_label || ""}</span>`;
      const talCnt = Array.isArray(item.talents) ? item.talents.length : 0;
      const talTag = talCnt > 0 ? `<span style="font-size:9px;background:#1e3a2f;color:#7bed9f;border:1px solid #2e7d52;padding:0 4px;border-radius:4px;font-weight:800;">本能 ${item.enabled_talent_count ?? talCnt}/${talCnt}</span>` : "";
      card.innerHTML = `
        ${iconHtml}
        <div class="chip-info">
          <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
            <span class="rarity-badge rarity-${item.rarity}">${item.rarity_label}</span>
            ${formTag}
            ${talTag}
            <span class="chip-title">${item.name}</span>
          </div>
          <div class="chip-meta">費用 <strong style="color:#ffe066;">${item.cost}元</strong> ｜ ${lvStr} ｜ 射程 ${item.range}</div>
          <div class="chip-meta" style="color:#7bed9f;">HP ${item.hp.toLocaleString()} / AP ${item.ap.toLocaleString()}</div>
          <div class="chip-meta" style="color:#8ec5ff;font-size:10px;">${abTags}</div>
        </div>
      `;
      card.onclick = () => {
        inspectCat(item);
        const idx = SELECTED_DECK.indexOf(item.key);
        if (idx >= 0) {
          if (SELECTED_DECK.length > 1) {
            SELECTED_DECK.splice(idx, 1);
          } else {
            showToast("出陣牌組至少需保留 1 隻角色！");
          }
        } else {
          if (SELECTED_DECK.length >= 10) {
            showToast("牌組已滿 10 隻！請先點擊上方編隊格或已選角色取消勾選。");
            return;
          }
          SELECTED_DECK.push(item.key);
        }
        renderDeckSelector();
        syncDeckIfInRoom();
      };
      container.appendChild(card);
    });
  }

  const lbl = document.getElementById("deckCountLabel");
  if (lbl) lbl.textContent = `已選 ${SELECTED_DECK.length} / 10`;
  saveDeckPresetSlots();

  refreshActiveCombos();

  // Also update compact 10-slot summary strip on the clean Entry Hub tab (#lobbyDeckPreview)
  const summaryEl = document.getElementById("lobbyDeckPreview");
  if (summaryEl) {
    summaryEl.innerHTML = "";
    SELECTED_DECK.slice(0, 10).forEach(k => {
      const it = byKey.get(k);
      if (!it) return;
      const chip = document.createElement("div");
      chip.className = "lobby-deck-mini";
      chip.title = `${it.name} (${formatMaxLevelLabel(it)})`;
      const iconUrl = unitIconUrl(it);
      chip.innerHTML = iconUrl
        ? `<img class="${it.portrait ? "builtin-portrait" : ""}" src="${iconUrl}" alt="${it.name}"><span>${it.name}</span>`
        : `<div class="mini-custom">★</div><span>${it.name}</span>`;
      chip.onclick = () => {
        inspectCat(it);
        switchTab("formation");
      };
      summaryEl.appendChild(chip);
    });
  }
}

function renderFormationPreview() {
  const pCanvas = document.getElementById("formationPreviewCanvas");
  if (!pCanvas || !inspectedItem) return;
  const ctx = pCanvas.getContext("2d");
  ctx.clearRect(0, 0, pCanvas.width, pCanvas.height);

  // Subtle ground line
  ctx.strokeStyle = "rgba(255, 204, 51, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(20, 152);
  ctx.lineTo(pCanvas.width - 20, 152);
  ctx.stroke();

  if (inspectedItem.portrait) {
    const pFrame = formationPreviewAnim === "attack" ? previewFrame * 0.25 : previewFrame;
    drawAnimatedPortrait(ctx, inspectedItem.portrait, formationPreviewAnim, pFrame, pCanvas.width / 2, 150, 175, 130, false);
    return;
  }

  const rigCode = inspectedItem.rig || "000_f";
  const rigObj = RIGS[rigCode] || RIGS["000_f"];
  const isEnemyRig = rigObj ? !!rigObj.is_enemy : rigCode.includes("_e");
  const baseScale = inspectedItem.scale || UNIT_RENDER_SCALE;
  const previewScale = Math.min(0.95, baseScale * 0.72);
  renderSkeletalRig(ctx, rigCode, formationPreviewAnim, previewFrame, pCanvas.width * 0.52, 150, previewScale, isEnemyRig);
}

const CU_TRAIT_KEYS = ["red", "floating", "black", "metal", "angel", "alien", "zombie", "relic", "aku", "traitless"];
const CU_ABILITY_FLAGS = [
  "strong", "massive_damage", "insane_damage", "resistant", "insanely_tough",
  "base_destroyer", "zombie_killer", "extra_money", "wave_blocker", "surge_counter",
  "wave_immune", "surge_immune", "explosion_immune", "freeze_immune", "slow_immune",
  "kb_immune", "weaken_immune", "curse_immune", "warp_immune", "toxic_immune",
];

function setCuTargetTraits(checked) {
  CU_TRAIT_KEYS.forEach(tr => {
    const el = document.getElementById(`cuTarget_${tr}`);
    if (el) el.checked = !!checked;
  });
}

function renderCustomUnitLibrary() {
  const listEl = document.getElementById("customUnitLibraryList");
  if (!listEl) return;
  listEl.innerHTML = "";
  CUSTOM_UNITS.forEach(cu => {
    const row = document.createElement("div");
    row.className = "room-item";
    row.style.cursor = "pointer";
    row.innerHTML = `
      <div>
        <strong style="color:var(--gold-bright);">${cu.name}</strong>
        <span style="font-size:12px;color:#9fb1cc;margin-left:8px;">[${cu.base_rig || "004_f"}] HP:${cu.hp} AP:${cu.ap} 射程:${cu.range} 費用:${cu.cost}元</span>
      </div>
      <button type="button">載入編輯</button>
    `;
    row.onclick = () => {
      const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = String(val); };
      const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = !!val; };
      setVal("cuName", cu.name || "");
      setVal("cuId", cu.key || cu.id || "");
      setVal("cuRig", cu.base_rig || "004_f");
      setVal("cuScale", cu.scale || 0.7);
      setVal("cuArea", cu.is_area_attack !== false ? "true" : "false");
      setVal("cuHp", cu.hp || 10000);
      setVal("cuAp", cu.ap || 2000);
      setVal("cuRange", cu.range || 250);
      setVal("cuSpeed", cu.speed || 20);
      setVal("cuCost", cu.cost || 400);
      setVal("cuCd", cu.cd_frames || 60);
      setVal("cuKbCount", cu.kb_count || 3);
      setVal("cuPreAtk", cu.pre_atk_frames || 8);
      setVal("cuTba", cu.tba_frames ?? 20);
      const ab = cu.abilities || {};
      const ownTraits = Array.isArray(cu.traits) ? cu.traits : [];
      setChk("cuOwnMetal", ownTraits.includes("metal") || ab.is_metal);
      const tgtSet = new Set(Array.isArray(cu.target_traits) ? cu.target_traits : []);
      CU_TRAIT_KEYS.forEach(tr => setChk(`cuTarget_${tr}`, tgtSet.has(tr)));
      setVal("cuLdStart", ab.ld_start || 0);
      setVal("cuLdRange", ab.ld_range || 0);
      setVal("cuWaveProb", ab.wave_prob || 0);
      setVal("cuWaveLvl", ab.wave_lvl || 2);
      setChk("cuMiniWave", ab.mini_wave);
      setVal("cuSurgeProb", ab.surge_prob || 0);
      setVal("cuSurgeLvl", ab.surge_lvl || 1);
      setChk("cuMiniSurge", ab.mini_surge);
      setVal("cuSurgeStart", ab.surge_start || 200);
      setVal("cuSurgeRange", ab.surge_range || 200);
      setVal("cuExpProb", ab.explosion_prob || 0);
      setVal("cuExpStart", ab.explosion_start || 200);
      setVal("cuExpWidth", ab.explosion_width || 250);
      setVal("cuCritProb", ab.crit_prob || 0);
      setVal("cuSavageProb", ab.savage_blow_prob || 0);
      setVal("cuSavageBoost", ab.savage_blow_boost || 200);
      setVal("cuFreezeProb", ab.freeze_prob || 0);
      setVal("cuFreezeFrames", ab.freeze_dur ?? ab.freeze_frames ?? 60);
      setVal("cuSlowProb", ab.slow_prob || 0);
      setVal("cuSlowFrames", ab.slow_dur ?? ab.slow_frames ?? 60);
      setVal("cuKbProb", ab.kb_prob || 0);
      setVal("cuBarrierBreak", ab.barrier_break_prob || 0);
      setVal("cuShieldPierce", ab.shield_pierce_prob || 0);
      setVal("cuWeakenProb", ab.weaken_prob || 0);
      setVal("cuWeakenFrames", ab.weaken_dur ?? ab.weaken_frames ?? 90);
      setVal("cuWeakenPct", ab.weaken_pct ?? 50);
      setVal("cuCurseProb", ab.curse_prob || 0);
      setVal("cuCurseFrames", ab.curse_dur ?? ab.curse_frames ?? 90);
      setVal("cuStrHpPct", ab.strengthen_hp_pct || 0);
      setVal("cuStrBoostPct", ab.strengthen_boost_pct || 100);
      setVal("cuSurviveProb", ab.survive_prob || 0);
      CU_ABILITY_FLAGS.forEach(fk => setChk(`cuAb_${fk}`, ab[fk]));
    };
    listEl.appendChild(row);
  });
}

async function saveCustomUnit() {
  const num = (id, fb) => {
    const el = document.getElementById(id);
    const v = el ? parseInt(el.value, 10) : fb;
    return Number.isNaN(v) ? fb : v;
  };
  const chk = (id) => {
    const el = document.getElementById(id);
    return !!(el && el.checked);
  };
  const baseRig = document.getElementById("cuRig").value;
  const rigObj = RIGS[baseRig];
  const rigAtkMax = (rigObj && rigObj.anims && rigObj.anims.attack && rigObj.anims.attack.max_frame) || 24;
  const preAtkFrames = Math.max(1, num("cuPreAtk", Math.min(10, Math.max(2, rigAtkMax - 2))));
  const tbaFrames = Math.max(0, num("cuTba", 20));
  const kbCount = Math.max(1, num("cuKbCount", 3));
  const ownMetal = chk("cuOwnMetal");
  const targetTraits = CU_TRAIT_KEYS.filter(tr => chk(`cuTarget_${tr}`));
  const abilities = {
    is_metal: ownMetal,
    ld_start: num("cuLdStart", 0),
    ld_range: num("cuLdRange", 0),
    wave_prob: num("cuWaveProb", 0),
    wave_lvl: num("cuWaveLvl", 2),
    mini_wave: chk("cuMiniWave"),
    surge_prob: num("cuSurgeProb", 0),
    surge_lvl: num("cuSurgeLvl", 1),
    mini_surge: chk("cuMiniSurge"),
    surge_start: num("cuSurgeStart", 200),
    surge_range: num("cuSurgeRange", 200),
    explosion_prob: num("cuExpProb", 0),
    explosion_start: num("cuExpStart", 200),
    explosion_width: num("cuExpWidth", 250),
    crit_prob: num("cuCritProb", 0),
    savage_blow_prob: num("cuSavageProb", 0),
    savage_blow_boost: num("cuSavageBoost", 200),
    freeze_prob: num("cuFreezeProb", 0),
    freeze_frames: num("cuFreezeFrames", 60),
    freeze_dur: num("cuFreezeFrames", 60),
    slow_prob: num("cuSlowProb", 0),
    slow_frames: num("cuSlowFrames", 60),
    slow_dur: num("cuSlowFrames", 60),
    kb_prob: num("cuKbProb", 0),
    barrier_break_prob: num("cuBarrierBreak", 0),
    shield_pierce_prob: num("cuShieldPierce", 0),
    weaken_prob: num("cuWeakenProb", 0),
    weaken_frames: num("cuWeakenFrames", 90),
    weaken_dur: num("cuWeakenFrames", 90),
    weaken_pct: num("cuWeakenPct", 50),
    curse_prob: num("cuCurseProb", 0),
    curse_frames: num("cuCurseFrames", 90),
    curse_dur: num("cuCurseFrames", 90),
    strengthen_hp_pct: num("cuStrHpPct", 0),
    strengthen_boost_pct: num("cuStrBoostPct", 100),
    survive_prob: num("cuSurviveProb", 0),
  };
  CU_ABILITY_FLAGS.forEach(fk => { abilities[fk] = chk(`cuAb_${fk}`); });

  const spec = {
    id: document.getElementById("cuId").value.trim() || `custom_${Date.now()}`,
    name: document.getElementById("cuName").value.trim() || "自製英雄貓",
    base_rig: baseRig,
    scale: parseFloat(document.getElementById("cuScale").value) || UNIT_RENDER_SCALE,
    is_area_attack: document.getElementById("cuArea").value === "true",
    hp: Math.max(1, num("cuHp", 10000)),
    ap: Math.max(0, num("cuAp", 2000)),
    range: Math.max(10, num("cuRange", 260)),
    speed: Math.max(1, num("cuSpeed", 24)),
    cost: Math.max(1, num("cuCost", 400)),
    cd_frames: Math.max(60, num("cuCd", 60)),
    kb_count: kbCount,
    pre_atk_frames: preAtkFrames,
    tba_frames: tbaFrames,
    attack_anim_frames: Math.max(preAtkFrames + 2, rigAtkMax),
    traits: ownMetal ? ["metal"] : ["traitless"],
    target_traits: targetTraits,
    abilities,
  };

  try {
    const res = await fetch("/api/custom_unit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spec }),
    });
    const data = await res.json();
    if (data.ok) {
      CUSTOM_UNITS = data.custom_units || [];
      if (!SELECTED_DECK.includes(data.key)) {
        if (SELECTED_DECK.length >= 10) SELECTED_DECK.pop();
        SELECTED_DECK.push(data.key);
      }
      renderDeckSelector();
      renderCustomUnitLibrary();
      showToast(`已儲存自製角色「${spec.name}」並加入出陣牌組！`);
    } else {
      showToast(data.error || "儲存失敗");
    }
  } catch (err) {
    showToast("儲存發生錯誤: " + err.message);
  }
}

function updateStudioPreview() {
  previewFrame = 0;
}

// ============================================================================
// 2. ROOM CODE MATCHMAKING (CREATE / JOIN BY ROOM CODE)
// ============================================================================

async function refreshRoomList() {
  try {
    const res = await fetch("/api/room/list");
    const data = await res.json();
    renderRoomListUI(data.rooms || []);
    if (data.public_url) {
      const urlEl = document.getElementById("shareUrlBox");
      if (urlEl) urlEl.textContent = data.public_url;
    }
  } catch (_) {}
}

function renderRoomListUI(rooms) {
  const el = document.getElementById("activeRoomList");
  if (!el) return;
  if (!rooms || rooms.length === 0) {
    el.innerHTML = `<div style="color:#7788a3;font-size:13px;padding:6px 0;">目前尚無房間，請點擊右側「建立對戰房間」取得 4 位數房號！</div>`;
    return;
  }
  el.innerHTML = "";
  rooms.forEach(r => {
    const div = document.createElement("div");
    div.className = "room-item";
    const statusLabel = r.vs_ai
      ? "單人 vs AI 進行中"
      : r.status === "WAITING"
      ? "等待對手輸入房號加入..."
      : `對戰中 (${r.host_name} vs ${r.guest_name})`;
    div.innerHTML = `
      <div>
        <span class="code-pill">房號 ${r.room_code}</span>
        <span style="font-size:13px;color:#c5d4eb;margin-left:10px;">房主: ${r.host_name} ｜ ${statusLabel}</span>
      </div>
      <div style="display:flex;gap:6px;">
        <button onclick="joinRoomDirect('${r.room_code}')">加入此房號</button>
        <button style="background:#334155;color:#e2e8f0;border:1px solid #475569;" onclick="spectateRoom('${r.room_code}')">觀戰</button>
      </div>
    `;
    el.appendChild(div);
  });
}

async function createRoom(vsAi = false) {
  const playerName = document.getElementById("hostPlayerName").value.trim() || "P1 房主";
  const customCode = document.getElementById("customRoomCodeInput").value.trim();
  try {
    const res = await fetch("/api/room/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        player_name: playerName,
        room_code: customCode,
        vs_ai: vsAi,
        require_ready: !vsAi,
        deck: deckForPlayer(playerName),
        cat_level: selectedCatLevel,
        cat_levels: CAT_LEVEL_OVERRIDES,
        stage_bg: selectedStageBg,
        stage_length: selectedStageLength,
        rich_cat: !!(document.getElementById("richCatCheckbox") && document.getElementById("richCatCheckbox").checked),
        sniper_cat: !!(document.getElementById("sniperCatCheckbox") && document.getElementById("sniperCatCheckbox").checked),
        cannon_type: selectedCannonType,
        cannon_level: selectedCannonLevel,
        castle_style: { ...selectedCastleStyle },
        pvp_trait_mode: selectedPvpTraitMode,
        pvp_ruleset: selectedPvpRuleset,
        talent_overrides: TALENT_OVERRIDES,
        talent_levels: TALENT_LEVELS,
        talent_orbs: CAT_TALENT_ORBS,
        base_levels: BASE_LEVEL_CFG,
        treasures: TREASURE_CFG,
        custom_units: CUSTOM_UNITS,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      enterBattleRoom(data.room_code, TEAM_CAT, data.state, data.player_token);
      showToast(vsAi ? `已開啟單人 AI 練習房（房號 ${data.room_code}）！` : `房間建立成功！請把房號【${data.room_code}】告訴朋友！`);
    } else if (data && data.error) {
      showToast(data.error);
    }
  } catch (err) {
    showToast("建立房間失敗: " + err.message);
  }
}

async function joinRoomByCode() {
  const code = document.getElementById("joinRoomCodeInput").value.trim();
  if (!code) {
    showToast("請先輸入 4 位數房號！");
    return;
  }
  await joinRoomDirect(code);
}

async function joinRoomDirect(code) {
  const playerName = document.getElementById("joinPlayerName").value.trim() || "P2 挑戰者";
  try {
    const res = await fetch("/api/room/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        room_code: code,
        player_name: playerName,
        deck: deckForPlayer(playerName),
        cat_levels: CAT_LEVEL_OVERRIDES,
        cannon_type: selectedCannonType,
        castle_style: { ...selectedCastleStyle },
        talent_overrides: TALENT_OVERRIDES,
        talent_levels: TALENT_LEVELS,
        talent_orbs: CAT_TALENT_ORBS,
        base_levels: BASE_LEVEL_CFG,
        treasures: TREASURE_CFG,
        custom_units: CUSTOM_UNITS,
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || `找不到房號 ${code}`);
      return;
    }
    enterBattleRoom(data.room_code, TEAM_ENEMY, data.state, data.player_token);
    showToast(`成功加入房號【${data.room_code}】！你操作左側主堡 (P2)！`);
  } catch (err) {
    showToast("加入房間失敗: " + err.message);
  }
}

async function spectateRoom(code) {
  try {
    const res = await fetch("/api/room/spectate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room_code: code }),
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || `找不到房號 ${code}`);
      return;
    }
    enterBattleRoom(data.room_code, -1, data.state, "");
    showToast(`已進入房號【${data.room_code}】觀戰視角！`);
  } catch (err) {
    showToast("觀戰失敗: " + err.message);
  }
}

function enterBattleRoom(roomCode, team, initialState, token = "") {
  currentRoomCode = roomCode;
  playerToken = token;
  myTeam = team;
  roomState = initialState;
  fxHitSparks = [];
  fxDeathSouls = [];
  fxDust = [];
  castleShake = { 0: 0, 1: 0 };
  fxCannonBeams = [];
  fxFloatingTexts = [];
  fxWaves = [];
  fxSurges = [];
  fxExplosions = [];
  fxWaveBlocks = [];
  fxBossShockwaves = [];
  fxToxic = [];
  fxCurse = [];
  fxWarp = [];
  fxShieldShatters = [];
  fxSavageBlows = [];
  fxZombieKills = [];
  fxDodges = [];
  fxConjures = [];
  fxSniperShots = [];
  fxSlowBursts = [];
  fxBurrows = [];
  cameraShake = { timer: 0, intensity: 0, dx: 0, dy: 0 };

  // Position camera near our own castle initially at native 2-row 0.8897 zoom
  const stageLen = (initialState && initialState.length) || 5200;
  battleZoom = BATTLE_MAX_ZOOM_2ROW;
  const stageLenPx = stageLen * (BATTLE_WORLD_SCALE * battleZoom);
  cameraX = stageLenPx < SCREEN_W
    ? (stageLenPx - SCREEN_W) * 0.5
    : (team === TEAM_CAT ? Math.max(0, stageLenPx - SCREEN_W) : 0);

  // Pre-fetch all deck unit rigs so first deployment has zero loading blank frames
  const deckRigs = [];
  if (initialState && initialState.teams) {
    Object.values(initialState.teams).forEach(t => {
      if (t && Array.isArray(t.cards)) {
        t.cards.forEach(c => { if (c && c.rig) deckRigs.push(c.rig); });
      }
    });
  }
  if (deckRigs.length > 0) ensureRigsLoaded(deckRigs);

  document.getElementById("currentRoomCodeDisplay").textContent = roomCode;
  switchTab("battle");
  AUDIO.playBGM("battle");

  // Connect to SSE stream for 30 FPS updates with automatic polling fallback
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  if (new URLSearchParams(window.location.search).get("oneshot") === "1") {
    onReceiveRoomState(initialState);
    return;
  }

  const startPollFallback = () => {
    if (pollTimer || !currentRoomCode) return;
    let lastEvId = (roomState && roomState.last_event_id) || 0;
    pollTimer = setInterval(async () => {
      if (!currentRoomCode) {
        clearInterval(pollTimer);
        pollTimer = null;
        return;
      }
      try {
        const r = await fetch(`/api/room/state?room=${encodeURIComponent(currentRoomCode)}&since=${lastEvId}`);
        if (r.ok) {
          const st = await r.json();
          lastEvId = st.last_event_id || lastEvId;
          onReceiveRoomState(st);
        }
      } catch (_) {}
    }, 35);
  };

  try {
    eventSource = new EventSource(`/api/room/stream?room=${encodeURIComponent(roomCode)}`);
    eventSource.onmessage = ev => {
      try {
        const st = JSON.parse(ev.data);
        onReceiveRoomState(st);
      } catch (_) {}
    };
    eventSource.onerror = () => {
      if (eventSource && eventSource.readyState === EventSource.CLOSED) {
        eventSource = null;
        startPollFallback();
      }
    };
  } catch (e) {
    startPollFallback();
  }
}

function onReceiveRoomState(st) {
  roomState = st;
  if (st && st.stage_bg) {
    const bBg = document.getElementById("battleBgSelect");
    if (bBg && bBg.value !== st.stage_bg) bBg.value = st.stage_bg;
  }

  // Synchronize 60/120 FPS client-side unit visual interpolators
  const activeIds = new Set();
  const missingRigs = [];
  if (st && Array.isArray(st.units)) {
    st.units.forEach(u => {
      activeIds.add(u.id);
      if (!u.portrait && u.rig && !RIGS[u.rig]) missingRigs.push(u.rig);
      const isOneshot = new URLSearchParams(window.location.search).get("oneshot") === "1";
      let vis = unitVisualState.get(u.id);
      const atkId = u.atk_id || 0;
      if (!vis || vis.key !== u.key) {
        vis = {
          key: u.key,
          renderX: u.x,
          targetX: u.x,
          renderY: u.y || 0,
          targetY: u.y || 0,
          localAf: u.af,
          serverAf: u.af,
          anim: u.anim,
          atkId: atkId,
        };
        unitVisualState.set(u.id, vis);
      } else {
        vis.targetX = u.x;
        vis.targetY = u.y || 0;
        const prevServerAf = vis.serverAf !== undefined ? vis.serverAf : u.af;
        vis.serverAf = u.af;
        if (vis.anim !== u.anim || (u.anim === "attack" && vis.atkId !== atkId)) {
          vis.anim = u.anim;
          vis.atkId = atkId;
          vis.localAf = u.af;
        } else if (isOneshot) {
          vis.localAf = u.af;
        } else if (u.af < prevServerAf || (u.af - vis.localAf) > 1.5) {
          // Looping frame wrap (walk/idle/kb) or >1.5f lag catch-up; never snap backwards mid-attack
          vis.localAf = u.af;
        }
      }
    });
  }
  for (const k of unitVisualState.keys()) {
    if (!activeIds.has(k)) unitVisualState.delete(k);
  }
  if (missingRigs.length > 0) ensureRigsLoaded(missingRigs);

  const statusEl = document.getElementById("battleStatusText");
  if (statusEl) {
    const roleStr = myTeam < 0 ? "觀戰視角 (Spectator)" : (myTeam === TEAM_CAT ? "你操作：右側貓咪主堡 (P1)" : "你操作：左側主堡 (P2)");
    if (st.status === "WAITING") {
      statusEl.textContent = `等待朋友輸入房號【${st.room_code}】加入中... (${roleStr})`;
      statusEl.style.color = "#ffe680";
    } else if (st.status === "READY") {
      statusEl.textContent = `雙人就緒確認中：${st.host_name} vs ${st.guest_name} ｜ ${roleStr}`;
      statusEl.style.color = "#7dd3fc";
    } else if (st.status === "PLAYING") {
      statusEl.textContent = `${st.host_name} vs ${st.guest_name} ｜ ${roleStr}`;
      statusEl.style.color = "#82e0aa";
    } else if (st.status === "FINISHED") {
      const winText = myTeam < 0 ? (st.winner === TEAM_CAT ? `${st.host_name} 獲勝` : `${st.guest_name} 獲勝`) : (st.winner === myTeam ? "勝利 VICTORY!" : "敗北 DEFEAT!");
      statusEl.textContent = `對戰結束：${winText}（可點擊右側「重新開局」）`;
      statusEl.style.color = "#ffcc33";
    }
  }

  const sniperBtn = document.getElementById("sniperToggleBtn");
  if (sniperBtn && st.teams && st.teams[String(myTeam)]) {
    const sOn = !!st.teams[String(myTeam)].sniper_on;
    sniperBtn.textContent = sOn ? "狙擊手：開" : "狙擊手：關";
    sniperBtn.style.borderColor = sOn ? "#38bdf8" : "";
    sniperBtn.style.color = sOn ? "#7dd3fc" : "";
  }

  // Process newly arrived combat visual events
  if (Array.isArray(st.events)) {
    st.events.forEach(item => {
      const ev = item.ev;
      if (!ev) return;
      if (ev.type === "damage") {
        if (ev.target_is_castle) {
          castleShake[ev.team] = 6;
          if (fxDust.length < 10) {
            fxDust.push({ x: ev.x, y: GROUND_Y - 30, age: 0, maxLife: 12, isCastle: true });
          }
          AUDIO.playSFX("castle_hit");
        }
        // Authentic PONOS Battle Cats: NO floating damage text pops up on attack;
        // only the official 000_a.png hit spark and critical hit star appear.
        const rad = ev.radius || 20;
        const jy = (Math.random() - 0.5) * 8;
        const hitX = ev.target_is_castle
          ? (ev.team === TEAM_CAT ? ev.x - 35 : ev.x + 35)
          : (ev.team === TEAM_CAT ? ev.x - rad * 0.8 : ev.x + rad * 0.8);
        const targetY = Math.max(GROUND_Y - 120, GROUND_Y - rad - 6 + jy);
        if (fxHitSparks.length < 16) {
          fxHitSparks.push({
            x: hitX + (Math.random() - 0.5) * 6,
            y: targetY,
            isCrit: !!ev.is_crit,
            age: 0,
          });
        }
        if (ev.is_savage && fxSavageBlows.length < 12) {
          fxSavageBlows.push({
            x: hitX,
            y: targetY,
            age: 0,
            maxLife: 24,
          });
        }
        if (ev.is_crit) {
          AUDIO.playSFX("crit");
          cameraShake = { timer: 12, intensity: 6.0, dx: 0, dy: 0 };
        } else if (!ev.target_is_castle) {
          AUDIO.playSFX("hit");
        }
      } else if (ev.type === "knockback") {
        const rad = ev.radius || 20;
        const targetY = Math.max(GROUND_Y - 120, GROUND_Y - rad - 4);
        const sparkX = ev.team === TEAM_CAT ? ev.x - rad * 0.8 : ev.x + rad * 0.8;
        if (fxHitSparks.length < 16) {
          fxHitSparks.push({
            x: sparkX,
            y: targetY,
            isCrit: false,
            age: 0,
          });
        }
        if (fxDust.length < 10) {
          fxDust.push({
            x: sparkX,
            y: GROUND_Y - 4,
            age: 0,
            maxLife: 10,
            isCastle: false
          });
        }
        AUDIO.playSFX("knockback");
      } else if (ev.type === "death") {
        fxDeathSouls.push({
          x: ev.x,
          y: GROUND_Y - 30,
          age: 0,
        });
      } else if (ev.type === "cannon_beam") {
        fxCannonBeams.push({
          startX: ev.start_x,
          endX: ev.end_x,
          castleX: ev.castle_x || ev.start_x,
          team: ev.team || 0,
          cannonType: ev.cannon_type || "normal",
          age: 0,
          maxLife: 45,
        });
        AUDIO.playSFX(`cannon_${ev.cannon_type || "normal"}`);
      } else if (ev.type === "wave_proc" || ev.type === "wave_attack") {
        const dir = ev.direction || (ev.end_x !== undefined && ev.start_x !== undefined ? (ev.end_x < ev.start_x ? -1 : 1) : -1);
        fxWaves.push({
          startX: ev.start_x,
          dir: dir,
          lvl: ev.level || 2,
          team: ev.team || 0,
          isMini: !!ev.is_mini,
          seg0: ev.seg0 !== undefined ? ev.seg0 : 67.5,
          prog: ev.prog || 200,
          segFrames: ev.seg_frames || 3,
          age: 0,
        });
      } else if (ev.type === "surge") {
        const lvl = ev.level || 1;
        const delay = ev.delay !== undefined ? ev.delay : 15;
        const totalLife = ev.total_duration || (delay + (ev.duration || 20 * lvl) + 10);
        fxSurges.push({
          x: ev.x,
          team: ev.team || 0,
          lvl: lvl,
          isMini: !!ev.is_mini,
          isCounter: !!ev.is_counter,
          delay: delay,
          maxLife: totalLife,
          radius: 187.5,
          age: 0,
        });
      } else if (ev.type === "explosion") {
        fxExplosions.push({
          x: ev.x,
          team: ev.team || 0,
          delay: ev.delay !== undefined ? ev.delay : 15,
          maxLife: (ev.delay || 15) + (ev.duration || 65),
          age: 0,
        });
      } else if (ev.type === "wave_block" || ev.type === "warp_block") {
        fxWaveBlocks.push({
          x: ev.x,
          team: ev.team || 0,
          age: 0,
          maxLife: 20,
        });
      } else if (ev.type === "boss_shockwave") {
        fxBossShockwaves.push({
          x: ev.x,
          bossName: ev.boss_name || "Boss",
          age: 0,
          maxLife: 30,
        });
        cameraShake.timer = 20;
        cameraShake.intensity = 12;
        AUDIO.playBGM("boss");
        AUDIO.playSFX("boss_shockwave");
        showToast(`⚠️ 頭目來襲！【${ev.boss_name || "BOSS"}】登場！`);
      } else if (ev.type === "boss_death") {
        fxBossShockwaves.push({
          x: ev.x,
          bossName: `擊敗 ${ev.boss_name || "BOSS"}!`,
          age: 0,
          maxLife: 45,
        });
        cameraShake.timer = 30;
        cameraShake.intensity = 16;
        AUDIO.playSFX("boss_death");
        showToast(`🏆 擊敗首領【${ev.boss_name || "BOSS"}】！`, 3500);
      } else if (ev.type === "thunderbolt") {
        cameraShake.timer = 16;
        cameraShake.intensity = 10;
        AUDIO.playSFX("thunderbolt");
      } else if (ev.type === "iron_wall") {
        showToast("🛡️ 貓咪鐵壁砲已就位！");
        AUDIO.playSFX("deploy");
      } else if (ev.type === "toxic") {
        fxToxic.push({
          x: ev.x,
          age: 0,
          maxLife: 20,
        });
      } else if (ev.type === "curse") {
        fxCurse.push({
          x: ev.x,
          age: 0,
          maxLife: 25,
        });
      } else if (ev.type === "warp_enter" || ev.type === "warp_exit") {
        fxWarp.push({
          x: ev.x,
          isExit: ev.type === "warp_exit",
          age: 0,
          maxLife: 20,
        });
      } else if (ev.type === "shield_break" || ev.type === "shield_pierce" || ev.type === "shield_hit" || ev.type === "shield_regen") {
        fxShieldShatters.push({
          x: ev.x,
          kind: ev.type,
          team: ev.team || 0,
          color: "#d946ef",
          age: 0,
          maxLife: 24,
        });
        if (ev.type !== "shield_regen") AUDIO.playSFX("hit");
      } else if (ev.type === "barrier_break") {
        fxShieldShatters.push({
          x: ev.x,
          kind: "barrier_break",
          team: ev.team || 0,
          color: "#38bdf8",
          age: 0,
          maxLife: 24,
        });
        AUDIO.playSFX("hit");
      } else if (ev.type === "zombie_kill") {
        fxZombieKills.push({
          x: ev.x,
          team: ev.team || 0,
          age: 0,
          maxLife: 30,
        });
      } else if (ev.type === "dodge") {
        fxDodges.push({
          x: ev.x,
          team: ev.team || 0,
          age: 0,
          maxLife: 22,
        });
      } else if (ev.type === "conjure_spirit") {
        fxConjures.push({
          x: ev.x,
          team: ev.team || 0,
          age: 0,
          maxLife: 36,
        });
        AUDIO.playSFX("cannon_fire");
      } else if (ev.type === "sniper_shot") {
        fxSniperShots.push({
          fromX: ev.from_x,
          toX: ev.to_x,
          team: ev.team || 0,
          age: 0,
          maxLife: 18,
        });
        AUDIO.playSFX("hit");
      } else if (ev.type === "slow") {
        fxSlowBursts.push({
          x: ev.x,
          team: ev.team || 0,
          age: 0,
          maxLife: 18,
        });
      } else if (ev.type === "surge_counter") {
        fxDodges.push({
          x: ev.x,
          team: ev.team || 0,
          age: 0,
          maxLife: 24,
        });
        fxSurges.push({
          x: ev.x,
          team: ev.team || 0,
          lvl: 1,
          isMini: false,
          isCounter: true,
          delay: 4,
          maxLife: 20,
          radius: 90,
          age: 0,
        });
      } else if (ev.type === "burrow_down" || ev.type === "burrow_up" || ev.type === "corpse" || ev.type === "revive") {
        fxBurrows.push({
          x: ev.x,
          kind: ev.type,
          age: 0,
          maxLife: 22,
        });
      } else if (ev.type === "game_over") {
        AUDIO.stopBGM();
        if (ev.winner === myTeam) AUDIO.playSFX("victory");
        else AUDIO.playSFX("defeat");
      } else if (ev.type === "nyancombo_activate") {
        const combos = ev.combos || [];
        combos.forEach(c => {
          showToast(`🌟 聯組發動：${c.name} [${c.size}]`);
        });
      }
    });
  }
}

async function sendRoomAction(action, payload = null) {
  if (!currentRoomCode) return;
  try {
    const res = await fetch("/api/room/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        room_code: currentRoomCode,
        team: myTeam,
        player_token: playerToken,
        action,
        payload,
      }),
    });
    const data = await res.json();
    if (data && data.ok) {
      if (action === "SPAWN_UNIT") AUDIO.playSFX("deploy");
      else if (action === "UPGRADE_WORKER") AUDIO.playSFX("wallet_up");
      else if (action === "FIRE_CANNON") AUDIO.playSFX("cannon_fire");
      else AUDIO.playSFX("click");
    }
  } catch (_) {}
}

function triggerRematch() {
  sendRoomAction("REMATCH");
}

function changeBattleSpeed(val) {
  sendRoomAction("SET_SPEED", parseFloat(val) || 1.0);
  showToast(`已切換對戰速度為 ${val}x`);
}

function copyRoomCode() {
  if (!currentRoomCode) return;
  navigator.clipboard.writeText(currentRoomCode);
  showToast(`已複製房號：${currentRoomCode}`);
}

// ============================================================================
// 3. AUTHENTIC PONOS 2D SKELETAL ANIMATION EVALUATOR (.imgcut + .mamodel + .maanim)
// ============================================================================

function evalPolynomialEase(kfs, kfIdx, localFrame) {
  let high = kfIdx;
  let low = kfIdx;
  for (let j = kfIdx - 1; j >= 0; j--) {
    if (kfs[j][2] === 3) low = j;
    else break;
  }
  for (let j = kfIdx + 1; j < kfs.length; j++) {
    high = j;
    if (kfs[j][2] !== 3) break;
  }
  let sum = 0;
  const lf = Math.trunc(localFrame);
  for (let j = low; j <= high; j++) {
    let val = kfs[j][1] * 4096;
    for (let k = low; k <= high; k++) {
      if (k !== j) {
        const denom = kfs[j][0] - kfs[k][0];
        if (denom !== 0) {
          val = Math.trunc((val * (lf - kfs[k][0])) / denom);
        }
      }
    }
    sum += val;
  }
  return Math.trunc(sum / 4096);
}

function evalTrackValue(track, frame) {
  const kfs = track.kfs;
  if (!kfs || kfs.length === 0) return null;
  const intFrame = Math.floor(frame);
  const startF = kfs[0][0];
  const endF = kfs[kfs.length - 1][0];
  if (intFrame < startF) return null;

  const span = endF - startF;
  let localF = intFrame;
  if (intFrame < endF || span <= 0) {
    localF = intFrame;
  } else if (track.loop === -1) {
    localF = ((intFrame - startF) % span) + startF;
  } else if (track.loop >= 1) {
    if ((intFrame - startF) / span < track.loop) {
      localF = ((intFrame - startF) % span) + startF;
    } else {
      localF = endF;
    }
  } else {
    localF = endF;
  }

  if (startF === endF) return kfs[0][1];
  if (localF >= endF) return kfs[kfs.length - 1][1];

  for (let i = 0; i < kfs.length - 1; i++) {
    const kf1 = kfs[i];
    const kf2 = kfs[i + 1];
    if (kf1[0] <= localF && localF < kf2[0]) {
      const fSpan = kf2[0] - kf1[0];
      const easeMode = kf1[2];
      const easePower = kf1[3];
      if (fSpan <= 0 || easeMode === 1) return kf1[1];
      const t = (localF - kf1[0]) / fSpan;
      let rawVal;
      if (easeMode === 0) {
        return kf1[1] + Math.trunc(((kf2[1] - kf1[1]) * (localF - kf1[0])) / fSpan);
      } else if (easeMode === 2) {
        let factor;
        if (easePower >= 0) {
          factor = 1.0 - Math.sqrt(Math.max(0.0, 1.0 - Math.pow(t, easePower)));
        } else {
          factor = Math.sqrt(Math.max(0.0, 1.0 - Math.pow(1.0 - t, -easePower)));
        }
        rawVal = kf1[1] + factor * (kf2[1] - kf1[1]);
      } else if (easeMode === 3) {
        rawVal = evalPolynomialEase(kfs, i, localF);
      } else if (easeMode === 4) {
        const factor = (1.0 - Math.cos((t * Math.PI) / 2.0)) / 2.0;
        rawVal = kf1[1] + factor * (kf2[1] - kf1[1]);
      } else {
        rawVal = kf1[1] + t * (kf2[1] - kf1[1]);
      }
      return Math.trunc(rawVal);
    }
  }
  return kfs[kfs.length - 1][1];
}

function evaluateNativePose(rig, animName, intFrame, flipH = false) {
  const model = rig.model;
  const su = model.scale_unit || 1000;
  const au = model.angle_unit || 3600;
  const alu = model.alpha_unit || 1000;
  const rawParts = model.parts;
  const numParts = rawParts.length;

  // 1. Reset runtime delta channels and overrideable slots (libnative-lib.so 0x340a88..0x340ac0)
  const parts = new Array(numParts);
  for (let i = 0; i < numParts; i++) {
    const p = rawParts[i];
    parts[i] = {
      index: p[0],
      parent: p[1],
      unit: p[2],
      cut: p[3],
      z: p[4],
      baseX: p[5],
      baseY: p[6],
      basePx: p[7],
      basePy: p[8],
      baseSx: p[9],
      baseSy: p[10],
      baseRot: p[11],
      baseAlpha: p[12],
      glow: p[13],
      animX: 0,
      animY: 0,
      animPx: 0,
      animPy: 0,
      animSx: su,
      animSy: su,
      animRot: 0,
      animAlpha: alu,
      ownHFlip: false,
      ownVFlip: false,
    };
  }

  // 2. Apply tracks in file order with OVERWRITE semantics (0x340c84..0x340d90)
  const anim = (rig.anims && (rig.anims[animName] || rig.anims.walk)) || null;
  if (anim && anim.tracks) {
    for (let t = 0; t < anim.tracks.length; t++) {
      const tr = anim.tracks[t];
      const pid = tr.part;
      if (pid >= 0 && pid < numParts) {
        const val = evalTrackValue(tr, intFrame);
        if (val !== null) {
          const pt = parts[pid];
          switch (tr.mod) {
            case 0: pt.parent = val; break;
            case 1: pt.unit = val; break;
            case 2: pt.cut = val; break;
            case 3: pt.z = val; break;
            case 4: pt.animX = val; break;
            case 5: pt.animY = val; break;
            case 6: pt.animPx = val; break;
            case 7: pt.animPy = val; break;
            case 8: pt.animSx = val; pt.animSy = val; break;
            case 9: pt.animSx = val; break;
            case 10: pt.animSy = val; break;
            case 11: pt.animRot = val; break;
            case 12: pt.animAlpha = val; break;
            case 13: pt.ownHFlip = !!val; break;
            case 14: pt.ownVFlip = !!val; break;
          }
        }
      }
    }
  }

  // 3. Recursive parent-first evaluation matching 0x33f0d8..0x33f63c
  const states = new Array(numParts).fill(null);
  const visiting = new Set();

  function evalPart(idx) {
    if (states[idx]) return states[idx];
    const p = parts[idx];
    const pid = p.parent;
    const hasParent = pid >= 0 && pid < numParts && pid !== idx && !visiting.has(pid) && !visiting.has(idx);

    let ps = null;
    let realSx, realSy, realAlpha, effHFlip, effVFlip;

    if (hasParent) {
      visiting.add(idx);
      ps = evalPart(pid);
      visiting.delete(idx);

      realSx = Math.trunc(Math.trunc((p.baseSx * p.animSx * ps.realSx) / su) / su);
      realSy = Math.trunc(Math.trunc((p.baseSy * p.animSy * ps.realSy) / su) / su);
      realAlpha = Math.trunc(Math.trunc((p.baseAlpha * p.animAlpha * ps.realAlpha) / alu) / alu);
      effHFlip = (p.ownHFlip ? 1 : 0) ^ ps.effHFlip;
      effVFlip = (p.ownVFlip ? 1 : 0) ^ ps.effVFlip;
    } else {
      realSx = Math.trunc((p.baseSx * p.animSx) / su);
      if (flipH) realSx = -realSx;
      realSy = Math.trunc((p.baseSy * p.animSy) / su);
      realAlpha = Math.trunc((p.baseAlpha * p.animAlpha) / alu);
      effHFlip = p.ownHFlip ? 1 : 0;
      effVFlip = p.ownVFlip ? 1 : 0;
    }

    // 0x33f208..0x33f21c
    if (p.ownHFlip) realSx = -realSx;
    if (p.ownVFlip) realSy = -realSy;

    let m0, m1, m2, m3, m4, m5;
    if (ps) {
      const pm = ps.mat;
      m0 = pm[0]; m1 = pm[1]; m2 = pm[2];
      m3 = pm[3]; m4 = pm[4]; m5 = pm[5];
      const tx = Math.trunc((ps.realSx * (p.baseX + p.animX)) / su);
      const ty = Math.trunc((ps.realSy * (p.baseY + p.animY)) / su);
      m2 += m0 * tx + m1 * ty;
      m5 += m3 * tx + m4 * ty;
    } else {
      m0 = 1.0; m1 = 0.0; m2 = p.animX;
      m3 = 0.0; m4 = 1.0; m5 = p.animY;
    }

    // 0x33f58c..0x33f5d8: local rotation with flip_h and (effHFlip != effVFlip) negation
    const totalRot = p.baseRot + p.animRot;
    if (totalRot !== 0) {
      let deg = (totalRot * 360.0) / au;
      if (flipH) deg = -deg;
      if (effHFlip !== effVFlip) deg = -deg;
      const rad = (deg * Math.PI) / 180.0;
      const sinR = Math.sin(rad);
      const cosR = Math.cos(rad);
      const f0 = m0 * cosR + m1 * sinR;
      const f1 = m1 * cosR - m0 * sinR;
      const f3 = m3 * cosR + m4 * sinR;
      const f4 = m4 * cosR - m3 * sinR;
      m0 = f0; m1 = f1; m3 = f3; m4 = f4;
    }

    const st = {
      realSx,
      realSy,
      realAlpha,
      effHFlip,
      effVFlip,
      effPx: p.basePx + p.animPx,
      effPy: p.basePy + p.animPy,
      mat: [m0, m1, m2, m3, m4, m5],
    };
    states[idx] = st;
    return st;
  }

  for (let i = 0; i < numParts; i++) {
    evalPart(i);
  }

  // 4. ints[0] anchor subtraction (0x33f9e0)
  let anchorX = 0;
  let anchorY = 0;
  if (model.ints && model.ints.length > 0 && model.ints[0].length >= 4 && numParts > 0) {
    const row0 = model.ints[0];
    const apId = row0[0];
    if (apId >= 0 && apId < numParts) {
      const aps = states[apId];
      const lx = Math.trunc((aps.realSx * (row0[2] - aps.effPx)) / su);
      const ly = Math.trunc((aps.realSy * (row0[3] - aps.effPy)) / su);
      const am = aps.mat;
      anchorX = Math.trunc(am[2] + am[0] * lx + am[1] * ly);
      anchorY = Math.trunc(am[5] + am[3] * lx + am[4] * ly);
    }
  }

  return { parts, states, anchorX, anchorY, su, alu, numParts };
}

function renderSkeletalRig(ctx, rigCode, animName, frame, rootX, rootY, scale = UNIT_RENDER_SCALE, flipH = false) {
  let rig = RIGS[rigCode];
  if (!rig) {
    if (rigCode) ensureRigLoaded(rigCode);
    return;
  }
  const sheet = loadImage(`rig_${rig.code}`, rig.png);
  if (!sheet || !sheet.complete || sheet.naturalWidth === 0) return;

  const intFrame = Math.floor(frame);
  const pose = evaluateNativePose(rig, animName, intFrame, flipH);
  const { parts, states, anchorX, anchorY, su, alu, numParts } = pose;

  const order = new Array(numParts);
  for (let i = 0; i < numParts; i++) order[i] = i;
  order.sort((a, b) => parts[a].z - parts[b].z || a - b);

  // 4. Draw sorted parts with native signed affine matrix and ints[0] anchor offset
  ctx.save();
  ctx.translate(rootX, rootY);

  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    const p = parts[i];
    if (p.unit < 0 || p.cut < 0) continue;
    const cut = rig.cuts[p.cut];
    if (!cut || cut[2] <= 0 || cut[3] <= 0) continue;

    const st = states[i];
    const alpha = Math.max(0.0, Math.min(1.0, st.realAlpha / alu));
    if (alpha <= 0.01) continue;

    const sx = (st.realSx / su) * scale;
    const sy = (st.realSy / su) * scale;
    if (Math.abs(sx) < 1e-4 || Math.abs(sy) < 1e-4) continue;

    const m = st.mat;
    ctx.save();
    ctx.transform(
      m[0] * sx,
      m[3] * sx,
      m[1] * sy,
      m[4] * sy,
      (m[2] - anchorX) * scale,
      (m[5] - anchorY) * scale
    );
    ctx.globalAlpha = alpha;
    if (p.glow === 1 || p.glow === 2 || p.glow === 3 || p.glow === -1) {
      ctx.globalCompositeOperation = "lighter";
    }
    ctx.drawImage(
      sheet,
      cut[0],
      cut[1],
      cut[2],
      cut[3],
      -st.effPx,
      -st.effPy,
      cut[2],
      cut[3]
    );
    ctx.restore();
  }

  ctx.restore();
}

// ============================================================================
// 4. BATTLEFIELD & OFFICIAL UI RENDERER (1280x720)
// ============================================================================

function drawSubImage(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh, flipH = false) {
  if (!img || !img.complete || img.naturalWidth === 0) return;
  ctx.save();
  if (flipH) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

function renderBattleScene() {
  const canvas = document.getElementById("battleCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);

  const st = roomState;
  const stageLen = (st && st.length) || 5200;
  const { minZoom, maxZoom } = getBattleZoomBounds(stageLen);
  battleZoom = Math.max(minZoom, Math.min(maxZoom, battleZoom));
  const worldScale = BATTLE_WORLD_SCALE * battleZoom;
  const unitScale = UNIT_RENDER_SCALE * battleZoom;
  const stageLenPx = stageLen * worldScale;
  const minCamX = stageLenPx < SCREEN_W ? (stageLenPx - SCREEN_W) * 0.5 : -40;
  const maxCamX = stageLenPx < SCREEN_W ? (stageLenPx - SCREEN_W) * 0.5 : (stageLenPx - SCREEN_W) + 40;

  // Auto-follow frontline if player isn't manually dragging camera
  if (manualCameraHold > 0) {
    manualCameraHold--;
  } else if (st && st.units && st.units.length > 0 && !isDraggingCam) {
    const myUnits = st.units.filter(u => u.team === myTeam);
    if (myUnits.length > 0) {
      const leadX = myTeam === TEAM_CAT
        ? Math.min(...myUnits.map(u => u.x))
        : Math.max(...myUnits.map(u => u.x));
      const leadPx = leadX * worldScale;
      const targetCam = Math.max(minCamX, Math.min(maxCamX, leadPx - SCREEN_W * 0.5));
      cameraX += (targetCam - cameraX) * 0.08;
    }
  }
  cameraX = Math.max(minCamX, Math.min(maxCamX, cameraX));
  const worldToScreenX = wx => wx * worldScale - (cameraX + cameraShake.dx);

  // 1. Seamless Tiled Official PONOS Stage Background (supports selectable bg000..bg014)
  const bgId = (st && st.stage_bg) || selectedStageBg || "bg000";
  const bgMeta = STAGE_BGS.find(b => b.id === bgId);
  const bg = loadImage(`bg_${bgId}`, `/assets/${bgId}.png`);
  if (bg && bg.complete && bg.naturalWidth > 0) {
    const srcW = Math.min(768, Math.max(64, bg.naturalWidth - 2));
    const srcH = Math.min(510, Math.max(64, bg.naturalHeight - 2));
    const bgScale = (640.0 / srcH) * unitScale;
    const tileW = Math.round(srcW * bgScale);
    const tileH = Math.round(srcH * bgScale);
    const bgTopY = Math.round(GROUND_Y - (srcH * 0.8) * bgScale);
    if (bgTopY > 0) {
      ctx.fillStyle = (bgMeta && bgMeta.sky_hex) || "#72c0f9";
      ctx.fillRect(0, 0, SCREEN_W, bgTopY + 2);
    }
    const rawOff = Math.floor(cameraX * 0.7) % tileW;
    const offset = (rawOff + tileW) % tileW;
    for (let x = -offset - tileW; x < SCREEN_W + tileW; x += tileW) {
      ctx.drawImage(bg, 1, 1, srcW, srcH, x, bgTopY, tileW, tileH);
      if (bgTopY + tileH < SCREEN_H) {
        const stripY = Math.max(1, srcH - 60);
        ctx.drawImage(bg, 1, stripY, srcW, Math.min(55, srcH - stripY), x, bgTopY + tileH - 2, tileW, SCREEN_H - (bgTopY + tileH) + 2);
      }
    }
  } else {
    ctx.fillStyle = "#87ceeb";
    ctx.fillRect(0, 0, SCREEN_W, GROUND_Y);
    ctx.fillStyle = "#7ec850";
    ctx.fillRect(0, GROUND_Y, SCREEN_W, 44);
    ctx.fillStyle = "#916b46";
    ctx.fillRect(0, GROUND_Y + 44, SCREEN_W, SCREEN_H - GROUND_Y - 44);
  }

  // 2. Castles & Modular Cat Cannon Turret
  const team0 = st && st.teams && st.teams["0"];
  const team1 = st && st.teams && st.teams["1"];
  const rShake = castleShake[TEAM_CAT] > 0 ? (Math.random() - 0.5) * 8 : 0;
  const lShake = castleShake[TEAM_ENEMY] > 0 ? (Math.random() - 0.5) * 8 : 0;
  const rightCastleX = worldToScreenX((team0 && team0.castle_x) || stageLen - 700) + rShake;
  const leftCastleX = worldToScreenX((team1 && team1.castle_x) || 700) + lShake;

  const ratio1 = team1 ? Math.min(1, team1.cannon_charge / Math.max(1, team1.cannon_max)) : 0;
  const ratio0 = team0 ? Math.min(1, team0.cannon_charge / Math.max(1, team0.cannon_max)) : 0;
  const topY1 = drawModularCatCastle(ctx, leftCastleX, true, team1 ? team1.cannon_anim : 0, ratio1, unitScale, team1 ? team1.cannon_type : "normal", team1 ? team1.castle_style : null);
  const topY0 = drawModularCatCastle(ctx, rightCastleX, false, team0 ? team0.cannon_anim : 0, ratio0, unitScale, team0 ? team0.cannon_type : "normal", team0 ? team0.castle_style : null);

  // Official Castle HP Digits (img001_tw.png cuts, NO synthetic green health bar; skip when castle is off-screen)
  if (team1 && leftCastleX > -120 && leftCastleX < SCREEN_W + 120) {
    drawCastleHp(ctx, leftCastleX, Math.max(82, topY1 - 24), team1.castle_hp, team1.castle_max_hp);
  }
  if (team0 && rightCastleX > -120 && rightCastleX < SCREEN_W + 120) {
    drawCastleHp(ctx, rightCastleX, Math.max(82, topY0 - 24), team0.castle_hp, team0.castle_max_hp);
  }

  // 3. Cat Cannon Range Line & Icon on Battlefield when Local Player's Cannon is 100% Ready
  const myHud = st && st.teams && st.teams[myTeam < 0 ? "0" : String(myTeam)];
  if (myHud && myHud.cannon_charge >= myHud.cannon_max && IMAGES.img002 && IMAGES.img002.complete) {
    const cRange = (myHud && myHud.cannon_range) || (st && st.cannon_range) || 588.75;
    const rangeWorldX = myTeam === TEAM_CAT
      ? Math.max(0, myHud.castle_x - 67.5 - cRange)
      : Math.min(stageLen, myHud.castle_x + 67.5 + cRange);
    const rSx = worldToScreenX(rangeWorldX);
    drawSubImage(ctx, IMAGES.img002, 441, 260, 9, 98, rSx - 4 * battleZoom, GROUND_Y - 120 * battleZoom, 9 * battleZoom, 120 * battleZoom);
    drawSubImage(ctx, IMAGES.img002, 442, 421, 69, 85, rSx - 28 * battleZoom, GROUND_Y - 178 * battleZoom, 56 * battleZoom, 68 * battleZoom, myTeam === TEAM_ENEMY);
  }

  // 4. Units (Sorted by slot for authentic depth layering, using 60/120 FPS smooth interpolation
  //    and PONOS's native .mamodel shadow part without synthetic ellipse or shadow-lifting kbY)
  if (st && Array.isArray(st.units)) {
    const sortedUnits = [...st.units].sort((a, b) => a.slot - b.slot);
    sortedUnits.forEach(u => {
      const vis = unitVisualState.get(u.id);
      const drawWorldX = vis ? vis.renderX : u.x;
      const drawWorldY = vis ? vis.renderY : (u.y || 0);
      const drawAf = vis ? vis.localAf : u.af;
      // [REA-AUTHENTIC-ALIGNMENT: Removed synthetic +/- 48px offset; unit root aligns 1:1 with pos_x and hitboxes]
      const visualWorldX = drawWorldX;
      const sx = worldToScreenX(visualWorldX);
      if (sx < -240 || sx > SCREEN_W + 240) return;

      const zOff = (u.slot % 5) * 2 - 4;

      // 1. Starred Alien Warp
      if (u.warped) return;

      // 2. Zombie Burrow
      if (u.burrow) {
        ctx.save();
        ctx.fillStyle = "#5c3317";
        ctx.beginPath();
        ctx.ellipse(sx, GROUND_Y - 8 + zOff, 28, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#8b4513";
        ctx.beginPath();
        ctx.ellipse(sx, GROUND_Y - 10 + zOff, 22, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      // 3. Zombie Corpse
      if (u.corpse) {
        ctx.save();
        ctx.fillStyle = "#e5e5e5";
        ctx.beginPath();
        ctx.ellipse(sx, GROUND_Y - 6 + zOff, 20, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sx - 10, GROUND_Y - 8 + zOff, 4, 0, Math.PI * 2);
        ctx.arc(sx + 10, GROUND_Y - 8 + zOff, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(168, 85, 247, 0.4)";
        ctx.beginPath();
        ctx.arc(sx, GROUND_Y - 16 + zOff, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      const rigObj = RIGS[u.rig] || RIGS["000_f"];
      const isEnemyRig = rigObj ? !!rigObj.is_enemy : u.rig.includes("_e");
      const flipH = isEnemyRig ? u.team === TEAM_CAT : u.team === TEAM_ENEMY;
      // Authentic PONOS knockback: horizontal slide + native State 3/5/7 KB vertical bounce arc
      const drawY = GROUND_Y + 4 + zOff + drawWorldY * worldScale;
      const uScale = (u.scale ? (u.scale / UNIT_RENDER_SCALE) : 1.0) * unitScale;
      if (u.portrait) {
        drawAnimatedPortrait(ctx, u.portrait, u.anim, drawAf, sx, drawY, 85 * uScale, 110 * uScale, u.team === TEAM_ENEMY);
      } else {
        renderSkeletalRig(ctx, u.rig, u.anim, drawAf, sx, drawY, uScale, flipH);
      }

      const fxScale = unitScale * 0.65;
      const fxBodyY = GROUND_Y - 12 * battleZoom + zOff + drawWorldY * worldScale;
      const fxHeadY = GROUND_Y - 68 * battleZoom + zOff + drawWorldY * worldScale;

      // Starred Alien Barrier: Official PONOS skill_barrier skeletal aura (with fallback)
      if (!u.is_dying && u.barrier > 0) {
        if (RIGS["fx_skill_barrier"]) {
          renderSkeletalRig(ctx, "fx_skill_barrier", "during", clientTick, sx, fxBodyY, fxScale, flipH);
        } else {
          ctx.save();
          const pulse = 0.82 + 0.18 * Math.sin(clientTick * 0.35);
          const cy = GROUND_Y - 38 + zOff;
          const grad = ctx.createRadialGradient(sx, cy, 4, sx, cy, 30);
          grad.addColorStop(0, "rgba(56, 189, 248, 0.05)");
          grad.addColorStop(0.7, `rgba(56, 189, 248, ${0.22 * pulse})`);
          grad.addColorStop(1, `rgba(186, 230, 253, ${0.85 * pulse})`);
          ctx.fillStyle = grad;
          ctx.strokeStyle = `rgba(186, 230, 253, ${0.9 * pulse})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(sx, cy, 28, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // Authentic Aku Shield: Official PONOS skill_demonshield skeletal rig (with crest fallback)
      if (!u.is_dying && u.shield > 0) {
        if (RIGS["fx_skill_demonshield"]) {
          renderSkeletalRig(ctx, "fx_skill_demonshield", "idle", clientTick, sx, fxBodyY, fxScale, flipH);
        } else {
          ctx.save();
          const shX = u.team === TEAM_CAT ? sx + 12 : sx - 34;
          if (IMAGES.img002 && IMAGES.img002.complete) {
            const pulse = 0.85 + 0.15 * Math.sin(clientTick * 0.25);
            ctx.globalAlpha = 0.95 * pulse;
            drawSubImage(ctx, IMAGES.img002, 337, 532, 60, 67, shX, GROUND_Y - 62 + zOff, 36, 40);
          }
          ctx.restore();
        }
      }

      // Curse status (Official skill_curse rig above unit)
      if (!u.is_dying && u.curse > 0) {
        if (RIGS["fx_skill_curse"]) {
          renderSkeletalRig(ctx, "fx_skill_curse", "play", clientTick % 30, sx, fxHeadY, unitScale * 0.55, false);
        } else {
          ctx.save();
          ctx.fillStyle = "rgba(126, 34, 206, 0.9)";
          ctx.beginPath();
          ctx.arc(sx, GROUND_Y - 68 + zOff, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Strengthen active aura (Official skill_up rig)
      if (!u.is_dying && u.str_on && RIGS["fx_skill_up"]) {
        renderSkeletalRig(ctx, "fx_skill_up", "play", clientTick % 30, sx, fxHeadY, unitScale * 0.55, false);
      }

      // Weaken status (Official skill_down rig)
      if (!u.is_dying && u.wkn > 0 && RIGS["fx_skill_down"]) {
        renderSkeletalRig(ctx, "fx_skill_down", "play", clientTick % 30, sx, fxHeadY - 8 * battleZoom, unitScale * 0.55, false);
      }

      // Dodge active shimmer (Official skill_attack_invalid rig)
      if (!u.is_dying && u.ddg > 0 && RIGS["fx_skill_dodge"]) {
        renderSkeletalRig(ctx, "fx_skill_dodge", "play", clientTick % 20, sx, fxBodyY, fxScale, flipH);
      }

      // Freeze & Slow Status (Official skill_stop & skill_slow skeletal rigs with bg000 fallback)
      if (!u.is_dying && u.frz > 0) {
        if (RIGS["fx_skill_stop"]) {
          renderSkeletalRig(ctx, "fx_skill_stop", "play", clientTick % 30, sx, fxBodyY, fxScale, false);
        } else if (IMAGES.bg000 && IMAGES.bg000.complete) {
          const fCut = Math.floor(clientTick / 4) % 2 === 0 ? [933, 248, 60, 60] : [871, 248, 60, 60];
          drawSubImage(ctx, IMAGES.bg000, fCut[0], fCut[1], fCut[2], fCut[3], sx - 36, GROUND_Y - 68 + zOff, 72, 72);
        }
      } else if (!u.is_dying && u.slw > 0) {
        if (RIGS["fx_skill_slow"]) {
          renderSkeletalRig(ctx, "fx_skill_slow", "play", clientTick % 30, sx, fxHeadY, unitScale * 0.55, false);
        } else if (IMAGES.bg000 && IMAGES.bg000.complete) {
          drawSubImage(ctx, IMAGES.bg000, 772, 248, 45, 50, sx - 22, GROUND_Y - 76 + zOff, 45, 50);
        }
      }
    });
  }

  // 5. Combat FX (Wave Pillars, Cat Cannon Laser & Shockwave Pillars, Hit Sparks, Death Souls)
  renderCombatFX(ctx, worldToScreenX, worldScale, unitScale);

  // 6. Bottom Deploy Bar UI & Top Wallet HUD
  renderDeployBar(ctx, myHud);
  renderTopHud(ctx, st);
}

const CANNON_TYPE_TO_CASTLE_CODE = {
  normal: "00",
  slow: "01",
  iron_wall: "02",
  thunderbolt: "03",
  waterblast: "04",
  holyblast: "05",
  breakerblast: "06",
  curseblast: "07",
};

function drawModularCatCastle(ctx, sx, isLeftTeam, cannonAnim, cannonRatio = 0, unitScale = UNIT_RENDER_SCALE * battleZoom, cannonType = "normal", castleStyle = null) {
  const cCode = CANNON_TYPE_TO_CASTLE_CODE[cannonType] || "00";
  const fCode = (castleStyle && castleStyle.foundation) ? String(castleStyle.foundation).padStart(2, "0") : cCode;
  const dCode = (castleStyle && castleStyle.decoration) ? String(castleStyle.decoration).padStart(2, "0") : cCode;
  const baseCand = fCode === "00" ? IMAGES.castle_base : loadImage(`castle_base_${fCode}`, `/assets/nyankoCastle_003_${fCode}.png`);
  const turretCand = cCode === "00" ? IMAGES.castle_turret : loadImage(`castle_turret_${cCode}`, `/assets/nyankoCastle_000_${cCode}.png`);
  const plaqueCand = dCode === "00" ? IMAGES.castle_plaque : loadImage(`castle_plaque_${dCode}`, `/assets/nyankoCastle_002_${dCode}.png`);
  const baseImg = (baseCand && baseCand.complete && baseCand.naturalWidth > 0) ? baseCand : IMAGES.castle_base;
  const turretImg = (turretCand && turretCand.complete && turretCand.naturalWidth > 0) ? turretCand : IMAGES.castle_turret;
  const plaqueImg = (plaqueCand && plaqueCand.complete && plaqueCand.naturalWidth > 0) ? plaqueCand : IMAGES.castle_plaque;
  const beamImg = IMAGES.castle_beam;

  // Native 0x4ae8dc..0x4aea14: Cat Castle draws at 1.27x of uniform unitScale,
  // anchored so the castle's front wall sits right at castle.pos_x (sx) instead of sticking 200 DU into the battlefield.
  const cs = unitScale * CASTLE_NATIVE_SCALE;
  const cw = Math.round(128 * cs);
  const ch = Math.round(256 * cs);
  const bw = Math.round(128 * cs);
  const bh = Math.round(128 * cs);
  const csRel = cs / UNIT_RENDER_SCALE; // multiplier relative to legacy 1.125 coords
  const castleCenterX = isLeftTeam ? Math.round(sx - cw * 0.36) : Math.round(sx + cw * 0.36);
  const fcX = Math.round(castleCenterX - cw / 2);
  const fcY = GROUND_Y - ch;

  if (baseImg && baseImg.complete && turretImg && turretImg.complete) {
    let recoilX = 0;
    let liftOffset = 0;
    if (cannonAnim > 0) {
      // Authentic backward turret recoil when firing (kick back on frames 32..20, then recover)
      if (cannonAnim > 20) {
        const kick = Math.round(((cannonAnim - 20) / 12.0) * 6 * cs);
        recoilX = isLeftTeam ? -kick : kick;
      }
    } else if (cannonRatio >= 1.0) {
      liftOffset = Math.round(Math.sin(clientTick * 0.2) * 1.5);
    }

    // 1. Full Turret Head + Radar Dish (nyankoCastle_000_00.png is 128x256, aligned with fc000.png)
    drawSubImage(ctx, turretImg, 0, 0, 128, 256, fcX + recoilX, fcY + liftOffset, cw, ch, isLeftTeam);
    // 2. Full Lower Castle Base (nyankoCastle_003_00.png is 128x128 at GROUND_Y - bh)
    drawSubImage(ctx, baseImg, 0, 0, 128, 128, Math.round(castleCenterX - bw / 2), GROUND_Y - bh, bw, bh, isLeftTeam);
    // 3. Full Hanging Cat Paw Plaque (nyankoCastle_002_00.png is 128x128 at exact same origin GROUND_Y - bh)
    if (plaqueImg && plaqueImg.complete) {
      drawSubImage(ctx, plaqueImg, 0, 0, 128, 128, Math.round(castleCenterX - bw / 2), GROUND_Y - bh, bw, bh, isLeftTeam);
    }
    return fcY;
  } else if (IMAGES.fc000 && IMAGES.fc000.complete) {
    drawSubImage(ctx, IMAGES.fc000, 0, 0, 128, 256, fcX, fcY, cw, ch, isLeftTeam);
    return fcY;
  }
  return fcY;
}

function drawCastleHp(ctx, sx, y, hp, maxHp) {
  const hpStr = `${hp}/${maxHp}`;
  const im1 = IMAGES.img001;
  if (im1 && im1.complete && im1.naturalWidth > 0) {
    const charW = 15;
    const totalW = hpStr.length * charW;
    // Clamp horizontal position so HP digits are never clipped off the left/right screen edge
    let bx = Math.max(10, Math.min(SCREEN_W - totalW - 10, Math.round(sx - totalW / 2)));
    for (let i = 0; i < hpStr.length; i++) {
      const ch = hpStr[i];
      if (ch === "/") {
        // Official Castle HP '/' slash in img001_tw.imgcut cut 126: (474, 89, 14, 18)
        drawSubImage(ctx, im1, 474, 89, 14, 18, bx, y, 15, 20);
      } else {
        const d = ch.charCodeAt(0) - 48;
        if (d >= 0 && d <= 9) {
          drawSubImage(ctx, im1, 255 + d * 16, 89, 14, 18, bx, y, 15, 20);
        }
      }
      bx += charW;
    }
  } else {
    ctx.font = "900 16px Impact, Arial";
    ctx.textAlign = "center";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 3;
    ctx.strokeText(hpStr, sx, y + 16);
    ctx.fillStyle = "#fff";
    ctx.fillText(hpStr, sx, y + 16);
  }
}

function advanceClientFX30Fps() {
  for (let i = fxWaves.length - 1; i >= 0; i--) {
    fxWaves[i].age++;
    const segFrames = fxWaves[i].segFrames || 3;
    const maxLife = (fxWaves[i].lvl - 1) * segFrames + 14;
    if (fxWaves[i].age > maxLife) fxWaves.splice(i, 1);
  }
  for (let i = fxCannonBeams.length - 1; i >= 0; i--) {
    fxCannonBeams[i].age++;
    if (fxCannonBeams[i].age >= fxCannonBeams[i].maxLife) fxCannonBeams.splice(i, 1);
  }
  for (let i = fxHitSparks.length - 1; i >= 0; i--) {
    fxHitSparks[i].age++;
    if (fxHitSparks[i].age >= 11) fxHitSparks.splice(i, 1);
  }
  for (let i = fxDust.length - 1; i >= 0; i--) {
    fxDust[i].age++;
    if (fxDust[i].age >= fxDust[i].maxLife) fxDust.splice(i, 1);
  }
  if (castleShake[0] > 0) castleShake[0]--;
  if (castleShake[1] > 0) castleShake[1]--;
  for (let i = fxDeathSouls.length - 1; i >= 0; i--) {
    fxDeathSouls[i].age++;
    if (fxDeathSouls[i].age >= 45) fxDeathSouls.splice(i, 1);
  }
  for (let i = fxFloatingTexts.length - 1; i >= 0; i--) {
    fxFloatingTexts[i].age++;
    if (fxFloatingTexts[i].age >= 26) fxFloatingTexts.splice(i, 1);
  }
  for (let i = fxSurges.length - 1; i >= 0; i--) {
    fxSurges[i].age++;
    if (fxSurges[i].age >= fxSurges[i].maxLife) fxSurges.splice(i, 1);
  }
  for (let i = fxExplosions.length - 1; i >= 0; i--) {
    fxExplosions[i].age++;
    if (fxExplosions[i].age >= fxExplosions[i].maxLife) fxExplosions.splice(i, 1);
  }
  for (let i = fxWaveBlocks.length - 1; i >= 0; i--) {
    fxWaveBlocks[i].age++;
    if (fxWaveBlocks[i].age >= fxWaveBlocks[i].maxLife) fxWaveBlocks.splice(i, 1);
  }
  for (let i = fxBossShockwaves.length - 1; i >= 0; i--) {
    fxBossShockwaves[i].age++;
    if (fxBossShockwaves[i].age >= fxBossShockwaves[i].maxLife) fxBossShockwaves.splice(i, 1);
  }
  for (let i = fxToxic.length - 1; i >= 0; i--) {
    fxToxic[i].age++;
    if (fxToxic[i].age >= fxToxic[i].maxLife) fxToxic.splice(i, 1);
  }
  for (let i = fxCurse.length - 1; i >= 0; i--) {
    fxCurse[i].age++;
    if (fxCurse[i].age >= fxCurse[i].maxLife) fxCurse.splice(i, 1);
  }
  for (let i = fxWarp.length - 1; i >= 0; i--) {
    fxWarp[i].age++;
    if (fxWarp[i].age >= fxWarp[i].maxLife) fxWarp.splice(i, 1);
  }
  for (let i = fxShieldShatters.length - 1; i >= 0; i--) {
    fxShieldShatters[i].age++;
    if (fxShieldShatters[i].age >= fxShieldShatters[i].maxLife) fxShieldShatters.splice(i, 1);
  }
  for (let i = fxSavageBlows.length - 1; i >= 0; i--) {
    fxSavageBlows[i].age++;
    if (fxSavageBlows[i].age >= fxSavageBlows[i].maxLife) fxSavageBlows.splice(i, 1);
  }
  for (let i = fxZombieKills.length - 1; i >= 0; i--) {
    fxZombieKills[i].age++;
    if (fxZombieKills[i].age >= fxZombieKills[i].maxLife) fxZombieKills.splice(i, 1);
  }
  for (let i = fxDodges.length - 1; i >= 0; i--) {
    fxDodges[i].age++;
    if (fxDodges[i].age >= fxDodges[i].maxLife) fxDodges.splice(i, 1);
  }
  for (let i = fxConjures.length - 1; i >= 0; i--) {
    fxConjures[i].age++;
    if (fxConjures[i].age >= fxConjures[i].maxLife) fxConjures.splice(i, 1);
  }
  for (let i = fxSniperShots.length - 1; i >= 0; i--) {
    fxSniperShots[i].age++;
    if (fxSniperShots[i].age >= fxSniperShots[i].maxLife) fxSniperShots.splice(i, 1);
  }
  for (let i = fxSlowBursts.length - 1; i >= 0; i--) {
    fxSlowBursts[i].age++;
    if (fxSlowBursts[i].age >= fxSlowBursts[i].maxLife) fxSlowBursts.splice(i, 1);
  }
  for (let i = fxBurrows.length - 1; i >= 0; i--) {
    fxBurrows[i].age++;
    if (fxBurrows[i].age >= fxBurrows[i].maxLife) fxBurrows.splice(i, 1);
  }
  if (cameraShake.timer > 0) {
    cameraShake.timer--;
    const decay = cameraShake.timer / 20.0;
    cameraShake.dx = (Math.random() - 0.5) * 2 * cameraShake.intensity * decay;
    cameraShake.dy = (Math.random() - 0.5) * 2 * cameraShake.intensity * decay;
  } else {
    cameraShake.dx = 0;
    cameraShake.dy = 0;
  }
}

function renderCombatFX(ctx, worldToScreenX, worldScale = BATTLE_WORLD_SCALE, unitScale = UNIT_RENDER_SCALE) {
  const zScale = unitScale / UNIT_RENDER_SCALE;
  // 1. Wave & Mini-Wave Attack Pillars (Official PONOS skill_wave_attack / skill_smallwave_attack rigs)
  const blueWaveCuts = [
    [888, 83, 56, 80],
    [946, 83, 56, 80],
    [772, 165, 56, 80],
    [830, 165, 56, 80],
    [888, 165, 56, 80],
    [946, 165, 56, 80],
  ];
  const pinkWaveCuts = [
    [772, 1, 56, 80],
    [830, 1, 56, 80],
    [888, 1, 56, 80],
    [946, 1, 56, 80],
    [772, 83, 56, 80],
    [830, 83, 56, 80],
  ];
  for (let i = fxWaves.length - 1; i >= 0; i--) {
    const w = fxWaves[i];
    const rigCode = w.isMini
      ? (w.team === TEAM_ENEMY ? "fx_miniwave_e" : "fx_miniwave")
      : (w.team === TEAM_ENEMY ? "fx_wave_e" : "fx_wave");
    const hasOfficialRig = !!RIGS[rigCode];
    const waveCuts = w.team === TEAM_ENEMY ? pinkWaveCuts : blueWaveCuts;
    const segFrames = w.segFrames || 3;
    const seg0 = w.seg0 !== undefined ? w.seg0 : 67.5;
    const prog = w.prog || 200;
    for (let lv = 0; lv < w.lvl; lv++) {
      const trig = lv * segFrames;
      const localAge = w.age - trig;
      if (localAge >= 0 && localAge <= 12) {
        const px = worldToScreenX(w.startX + w.dir * (seg0 + lv * prog));
        if (px < -180 || px > SCREEN_W + 180) continue;
        if (hasOfficialRig) {
          renderSkeletalRig(ctx, rigCode, "play", localAge, px, GROUND_Y + 4 * zScale, unitScale, false);
        } else if (IMAGES.bg000 && IMAGES.bg000.complete) {
          const cIdx = Math.min(waveCuts.length - 1, Math.floor(localAge / 2));
          const wc = waveCuts[cIdx];
          drawSubImage(ctx, IMAGES.bg000, wc[0], wc[1], wc[2], wc[3], px - 45 * zScale, GROUND_Y - 132 * zScale, 90 * zScale, 138 * zScale, w.dir > 0);
        }
      }
    }
  }

  // 2. Official PONOS Cat Cannon & All 7 Ototo Foundation Skeletal Rigs (nyankoCastle_001_00..07)
  const pillarCuts = [
    [78, 156, 74, 41, 74, 41],
    [1, 1, 74, 111, 74, 111],
    [154, 23, 74, 131, 74, 131],
    [2, 114, 74, 131, 74, 131],
    [78, 23, 74, 131, 74, 131],
  ];
  const hasOfficialCannonRig = !!RIGS["fx_cannon_pillar"];
  for (let i = fxCannonBeams.length - 1; i >= 0; i--) {
    const cb = fxCannonBeams[i];
    const ctype = cb.cannonType || "normal";
    const sSx = worldToScreenX(cb.startX);
    const cSx = worldToScreenX(cb.castleX);
    const isLeft = cb.team === TEAM_ENEMY;
    const cs = unitScale * CASTLE_NATIVE_SCALE;
    const cw = Math.round(128 * cs);
    const castleCenterX = isLeft ? (cSx - cw * 0.36) : (cSx + cw * 0.36);
    const muzzleX = isLeft ? (castleCenterX + 38 * cs) : (castleCenterX - 38 * cs);
    const muzzleY = GROUND_Y - 128 * cs;

    // 2a0. Holyblast Cannon (Official nyankoCastle_001_05_00 holy beam + 05_01 purifying burst)
    if (ctype === "holyblast") {
      const distH = Math.abs(cb.endX - cb.startX);
      const dirH = cb.endX < cb.startX ? -1 : 1;
      const cntH = Math.max(1, Math.min(10, Math.round(distH / 145.0) + 1));
      for (let p = 0; p < cntH; p++) {
        const trig = Math.floor((p / Math.max(1, cntH - 1)) * 12);
        const lAge = cb.age - trig;
        const frac = cntH === 1 ? 0 : p / (cntH - 1);
        const psx = worldToScreenX(cb.startX + dirH * distH * frac);
        if (psx >= -200 && psx <= SCREEN_W + 200) {
          if (lAge >= 0 && lAge < 30 && RIGS["fx_cannon_holy"]) {
            renderSkeletalRig(ctx, "fx_cannon_holy", "play", lAge, psx, GROUND_Y + 4 * zScale, unitScale * 0.72, isLeft);
          }
          if (lAge >= 2 && lAge < 32 && RIGS["fx_cannon_holy_hit"]) {
            renderSkeletalRig(ctx, "fx_cannon_holy_hit", "play", lAge - 2, psx, GROUND_Y + 4 * zScale, unitScale * 0.72, isLeft);
          }
        }
      }
      continue;
    }

    // 2a. Thunderbolt Cannon (Official nyankoCastle_001_03_00 sky lightning + 03_01 ground shockwave)
    if (ctype === "thunderbolt") {
      if (cb.age <= 30 && RIGS["fx_cannon_thunder"]) {
        renderSkeletalRig(ctx, "fx_cannon_thunder", "play", cb.age, sSx, GROUND_Y + 4 * zScale, unitScale * 0.65, isLeft);
      }
      if (cb.age >= 3 && cb.age <= 25 && RIGS["fx_cannon_thunder_hit"]) {
        renderSkeletalRig(ctx, "fx_cannon_thunder_hit", "play", cb.age - 3, sSx, GROUND_Y + 4 * zScale, unitScale * 0.65, isLeft);
      }
      continue;
    }

    // 2b. Iron Wall Cannon (Official nyankoCastle_001_02_00 portal shield drop at endX)
    if (ctype === "iron_wall") {
      const eSx = worldToScreenX(cb.endX);
      if (cb.age <= 20 && RIGS["fx_cannon_iron"]) {
        renderSkeletalRig(ctx, "fx_cannon_iron", "play", cb.age, eSx, GROUND_Y - 30 * zScale, unitScale * 1.4, isLeft);
      }
      continue;
    }

    // 2c. Waterblast Cannon (Official nyankoCastle_001_04_00 sky column + sweeping 04_01 geysers)
    if (ctype === "waterblast") {
      if (cb.age <= 26 && RIGS["fx_cannon_water"]) {
        renderSkeletalRig(ctx, "fx_cannon_water", "play", cb.age, sSx, GROUND_Y + 6 * zScale, unitScale * 0.55, isLeft);
      }
      const distW = Math.abs(cb.endX - cb.startX);
      const dirW = cb.endX < cb.startX ? -1 : 1;
      const cntW = Math.max(1, Math.min(12, Math.round(distW / 120.0) + 1));
      for (let p = 0; p < cntW; p++) {
        const trig = 2 + Math.floor((p / Math.max(1, cntW - 1)) * 12);
        const lAge = cb.age - trig;
        if (lAge >= 0 && lAge < 30 && RIGS["fx_cannon_water_wave"]) {
          const frac = cntW === 1 ? 0 : p / (cntW - 1);
          const psx = worldToScreenX(cb.startX + dirW * distW * frac);
          if (psx >= -160 && psx <= SCREEN_W + 160) {
            renderSkeletalRig(ctx, "fx_cannon_water_wave", "play", lAge, psx, GROUND_Y + 8 * zScale, unitScale * 0.95, isLeft);
          }
        }
      }
      continue;
    }

    // 2d. Breakerblast Cannon (Official nyankoCastle_001_06_00 fireball + 06_01 sweeping fiery blasts)
    if (ctype === "breakerblast") {
      if (cb.age <= 32 && RIGS["fx_cannon_breaker"]) {
        renderSkeletalRig(ctx, "fx_cannon_breaker", "play", cb.age, muzzleX, muzzleY, unitScale * 0.8, isLeft);
      }
      const distB = Math.abs(cb.endX - cb.startX);
      const dirB = cb.endX < cb.startX ? -1 : 1;
      const cntB = Math.max(1, Math.min(8, Math.round(distB / 180.0) + 1));
      for (let p = 0; p < cntB; p++) {
        const trig = 2 + Math.floor((p / Math.max(1, cntB - 1)) * 12);
        const lAge = cb.age - trig;
        if (lAge >= 0 && lAge < 42 && RIGS["fx_cannon_breaker_blast"]) {
          const frac = cntB === 1 ? 0 : p / (cntB - 1);
          const psx = worldToScreenX(cb.startX + dirB * distB * frac);
          if (psx >= -200 && psx <= SCREEN_W + 200) {
            renderSkeletalRig(ctx, "fx_cannon_breaker_blast", "play", lAge, psx, GROUND_Y + 6 * zScale, unitScale * 0.85, isLeft);
          }
        }
      }
      continue;
    }

    // 2e. Curseblast Cannon (Official nyankoCastle_001_07_00 ghostly wisp sweep)
    if (ctype === "curseblast") {
      const distC = Math.abs(cb.endX - cb.startX);
      const dirC = cb.endX < cb.startX ? -1 : 1;
      const cntC = Math.max(1, Math.min(10, Math.round(distC / 145.0) + 1));
      for (let p = 0; p < cntC; p++) {
        const trig = Math.floor((p / Math.max(1, cntC - 1)) * 14);
        const lAge = cb.age - trig;
        if (lAge >= 0 && lAge < 45 && RIGS["fx_cannon_curse"]) {
          const frac = cntC === 1 ? 0 : p / (cntC - 1);
          const psx = worldToScreenX(cb.startX + dirC * distC * frac);
          if (psx >= -180 && psx <= SCREEN_W + 180) {
            renderSkeletalRig(ctx, "fx_cannon_curse", "play", lAge, psx, GROUND_Y + 6 * zScale, unitScale * 0.72, isLeft);
          }
        }
      }
      continue;
    }

    // 2f. Slow Beam & Normal Cat Cannon: Diagonal Beam + Muzzle Orb + Ground Splash + Sweep
    const isSlow = ctype === "slow" && IMAGES.cannon_slow && IMAGES.cannon_slow.complete;
    if (cb.age <= 14 && ((IMAGES.castle_beam && IMAGES.castle_beam.complete) || isSlow)) {
      const hitY = GROUND_Y - 6 * zScale;
      const dx = sSx - muzzleX;
      const dy = hitY - muzzleY;
      const beamLen = Math.max(16, Math.hypot(dx, dy));
      const beamAngle = Math.atan2(dy, dx);
      const beamFade = cb.age > 9 ? Math.max(0.0, 1.0 - (cb.age - 9) / 5.0) : 1.0;

      if (cb.age >= 1) {
        const beamGrow = Math.min(1.0, cb.age / 2.0);
        const beamH = (isSlow ? 26 : 16 + Math.sin(cb.age * 1.4) * 3) * cs;
        ctx.save();
        ctx.globalAlpha = beamFade;
        ctx.translate(muzzleX, muzzleY);
        ctx.rotate(beamAngle);
        if (isSlow) {
          ctx.drawImage(IMAGES.cannon_slow, 105, 1, 148, 39, 0, -beamH * 0.5, beamLen * beamGrow, beamH);
        } else {
          ctx.drawImage(IMAGES.castle_beam, 145, 249, 110, 6, 0, -beamH * 0.5, beamLen * beamGrow, beamH);
        }
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = beamFade;
        if (isSlow) {
          const spW = 102 * cs;
          const spH = 46 * cs;
          const slowCuts = [[105, 49], [1, 1], [1, 49]];
          const sc = slowCuts[Math.floor(cb.age / 2) % 3];
          drawSubImage(ctx, IMAGES.cannon_slow, sc[0], sc[1], 102, 46, sSx - spW * 0.5, GROUND_Y - spH + 6 * zScale, spW, spH, isLeft);
        } else {
          const spX = cb.age % 4 < 2 ? 77 : 132;
          const spW = 68 * cs;
          const spH = 26 * cs;
          drawSubImage(ctx, IMAGES.castle_beam, spX, 1, 53, 20, sSx - spW * 0.5, GROUND_Y - spH + 4 * zScale, spW, spH, isLeft);
        }
        ctx.restore();
      }

      const pulse = cb.age < 3 ? (0.55 + cb.age * 0.2) : (1.0 + Math.sin(cb.age * 1.5) * 0.12);
      ctx.save();
      ctx.globalAlpha = beamFade;
      if (isSlow) {
        const mHalf = 22 * cs * pulse;
        drawSubImage(ctx, IMAGES.cannon_slow, 209, 66, 27, 28, muzzleX - mHalf, muzzleY - mHalf, mHalf * 2, mHalf * 2);
      } else {
        const mHalf = 38 * cs * pulse;
        drawSubImage(ctx, IMAGES.castle_beam, 154, 157, 84, 84, muzzleX - mHalf, muzzleY - mHalf, mHalf * 2, mHalf * 2);
      }
      ctx.restore();
    }

    const dist = Math.abs(cb.endX - cb.startX);
    const dir = cb.endX < cb.startX ? -1 : 1;
    const count = Math.max(1, Math.min(15, Math.round(dist / 100.0) + 1));
    const pillarScale = unitScale * 1.55;
    for (let p = 0; p < count; p++) {
      const trig = 2 + Math.floor((p / Math.max(1, count - 1)) * 14);
      const lAge = cb.age - trig;
      if (lAge >= 0 && lAge < 10) {
        const frac = count === 1 ? 0 : p / (count - 1);
        const psx = worldToScreenX(cb.startX + dir * dist * frac);
        if (psx < -160 || psx > SCREEN_W + 160) continue;
        if (isSlow) {
          const spW = 90 * zScale;
          const spH = 42 * zScale;
          const slowCuts = [[105, 49], [1, 1], [1, 49]];
          const sc = slowCuts[Math.floor(lAge / 3) % 3];
          ctx.save();
          ctx.globalAlpha = Math.max(0.1, 1.0 - lAge / 10.0);
          drawSubImage(ctx, IMAGES.cannon_slow, sc[0], sc[1], 102, 46, psx - spW * 0.5, GROUND_Y - spH + 4 * zScale, spW, spH, isLeft);
          ctx.restore();
        } else if (hasOfficialCannonRig) {
          renderSkeletalRig(ctx, "fx_cannon_pillar", "play", lAge, psx, GROUND_Y + 6 * zScale, pillarScale, isLeft);
        } else if (IMAGES.castle_beam && IMAGES.castle_beam.complete) {
          const cIdx = Math.min(pillarCuts.length - 1, Math.floor(lAge / 2));
          const pc = pillarCuts[cIdx];
          const pw = pc[4] * pillarScale;
          const ph = pc[5] * pillarScale;
          drawSubImage(ctx, IMAGES.castle_beam, pc[0], pc[1], pc[2], pc[3], psx - pw / 2, GROUND_Y - ph + 6 * zScale, pw, ph);
        }
      }
    }
  }

  // 2.5 Dust Puffs (Feet knockback & Castle impacts)
  for (let i = fxDust.length - 1; i >= 0; i--) {
    const d = fxDust[i];
    const sx = worldToScreenX(d.x);
    const progress = d.age / d.maxLife;
    const alpha = Math.max(0, 1.0 - progress);
    if (d.isCastle) {
      ctx.save();
      ctx.fillStyle = `rgba(200, 190, 175, ${0.7 * alpha})`;
      for (let k = 0; k < 4; k++) {
        const cx = sx + (Math.sin(k + d.age) * 20);
        const cy = d.y - progress * 25 + k * 8;
        ctx.beginPath();
        ctx.arc(cx, cy, 5 + progress * 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      const r = 5 + progress * 14;
      ctx.save();
      ctx.fillStyle = `rgba(225, 220, 205, ${0.65 * alpha})`;
      ctx.beginPath();
      ctx.arc(sx - progress * 10, d.y - progress * 4, r, 0, Math.PI * 2);
      ctx.arc(sx + progress * 8, d.y - progress * 3, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 3. Hit Sparks & Critical Hit Stars (000_a.png)
  const hitCuts = [
    [1, 1, 55, 47],
    [1, 50, 55, 47],
    [1, 99, 55, 47],
    [1, 148, 55, 47],
    [1, 197, 55, 47],
  ];
  for (let i = fxHitSparks.length - 1; i >= 0; i--) {
    const hs = fxHitSparks[i];
    const sx = worldToScreenX(hs.x);
    if (IMAGES.hit_a && IMAGES.hit_a.complete) {
      const idx = Math.min(hitCuts.length - 1, Math.floor(hs.age / 2));
      const c = hitCuts[idx];
      drawSubImage(ctx, IMAGES.hit_a, c[0], c[1], c[2], c[3], sx - 33 * zScale, hs.y - 28 * zScale, 66 * zScale, 56 * zScale);
      if (hs.isCrit) {
        drawSubImage(ctx, IMAGES.hit_a, 58, 133, 50, 46, sx - 31 * zScale, hs.y - 38 * zScale, 62 * zScale, 58 * zScale);
      }
    }
  }

  // 4. Ascending Winged Halo Death Souls (battle_soul_000.png vertical cuts 1, 1 + i*58, 48, 56)
  const soulCuts = [
    [1, 1, 48, 56],
    [1, 59, 48, 56],
    [1, 117, 48, 56],
    [1, 175, 48, 56],
  ];
  for (let i = fxDeathSouls.length - 1; i >= 0; i--) {
    const ds = fxDeathSouls[i];
    const sx = worldToScreenX(ds.x) + Math.sin((ds.age * Math.PI) / 8.0) * 10 * zScale;
    const sy = ds.y - ds.age * 2.5 * zScale;
    if (IMAGES.soul && IMAGES.soul.complete) {
      const c = soulCuts[Math.floor(ds.age / 3) % 4];
      ctx.save();
      if (ds.age > 30) ctx.globalAlpha = Math.max(0, 1 - (ds.age - 30) / 15.0);
      drawSubImage(ctx, IMAGES.soul, c[0], c[1], c[2], c[3], sx - 29 * zScale, sy - 34 * zScale, 58 * zScale, 68 * zScale);
      ctx.restore();
    }
  }

  // 5. Surge & Mini-Surge Attack Pillars (Official PONOS skill_volcano / skill_smallvolcano 3-phase skeletal rigs)
  for (let i = fxSurges.length - 1; i >= 0; i--) {
    const s = fxSurges[i];
    const sx = worldToScreenX(s.x);
    if (sx < -260 || sx > SCREEN_W + 260) continue;
    const delay = s.delay || 15;
    const endDur = 10;
    const rigCode = s.isMini
      ? (s.team === TEAM_ENEMY ? "fx_minisurge_e" : "fx_minisurge")
      : (s.team === TEAM_ENEMY ? "fx_surge_e" : "fx_surge");
    if (RIGS[rigCode]) {
      let animName = "loop";
      let animFrame = 0;
      if (s.age < delay) {
        animName = "start";
        animFrame = s.age;
      } else if (s.age < s.maxLife - endDur) {
        animName = "loop";
        animFrame = s.age - delay;
      } else {
        animName = "end";
        animFrame = Math.max(0, s.age - (s.maxLife - endDur));
      }
      renderSkeletalRig(ctx, rigCode, animName, animFrame, sx, GROUND_Y + 4 * zScale, unitScale, false);
    }
  }

  // 5b. Explosion 3-Ring Blasts (Official PONOS skill_explosion / skill_explosion_e skeletal rigs)
  for (let i = fxExplosions.length - 1; i >= 0; i--) {
    const ex = fxExplosions[i];
    const sx = worldToScreenX(ex.x);
    if (sx < -320 || sx > SCREEN_W + 320) continue;
    const delay = ex.delay || 15;
    const rigCode = ex.team === TEAM_ENEMY ? "fx_explosion_e" : "fx_explosion";
    if (RIGS[rigCode]) {
      const expScale = unitScale;
      const offsetX = (ex.team === TEAM_ENEMY ? -30 : 30) * expScale;
      if (ex.age < delay) {
        const startFrame = Math.min(11, ex.age * (11.0 / Math.max(1, delay)));
        renderSkeletalRig(ctx, rigCode, "start", startFrame, sx + offsetX, GROUND_Y + 4 * zScale, expScale, false);
      } else if (ex.age < delay + 34) {
        const blastFrame = ex.age - delay;
        renderSkeletalRig(ctx, rigCode, "blast", blastFrame, sx + offsetX, GROUND_Y + 4 * zScale, expScale, false);
      }
    }
  }

  // 6. Wave & Warp Block Barrier Ripples (Official PONOS skill_wave_stop / skill_wave_stop_e skeletal rigs)
  for (let i = fxWaveBlocks.length - 1; i >= 0; i--) {
    const wb = fxWaveBlocks[i];
    const sx = worldToScreenX(wb.x);
    if (sx < -200 || sx > SCREEN_W + 200) continue;
    const rigCode = wb.team === TEAM_ENEMY ? "fx_wavestop_e" : "fx_wavestop";
    if (RIGS[rigCode]) {
      renderSkeletalRig(ctx, rigCode, "play", wb.age, sx, GROUND_Y - 40 * zScale, unitScale * 1.2, false);
    }
  }

  // 7. Boss Appearance Shockwaves (from 000_a.png cut 25 or circular fallback)
  for (let i = fxBossShockwaves.length - 1; i >= 0; i--) {
    const bs = fxBossShockwaves[i];
    const sx = worldToScreenX(bs.x);
    const prog = bs.age / bs.maxLife;
    const r = 40 + prog * 700;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - prog);
    if (IMAGES.hit_a && IMAGES.hit_a.complete) {
      drawSubImage(ctx, IMAGES.hit_a, 58, 1, 88, 88, sx - r, GROUND_Y - 30 - r * 0.4, r * 2, r * 0.8);
    } else {
      ctx.strokeStyle = "#fef08a";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(sx, GROUND_Y - 20, r, r * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 8. Toxic Splash (Official PONOS skill_percentage_attack skeletal rig)
  for (let i = fxToxic.length - 1; i >= 0; i--) {
    const tx = fxToxic[i];
    const sx = worldToScreenX(tx.x);
    if (sx < -220 || sx > SCREEN_W + 220) continue;
    if (RIGS["fx_skill_toxic"]) {
      renderSkeletalRig(ctx, "fx_skill_toxic", "play", tx.age, sx, GROUND_Y - 12 * zScale, unitScale * 0.72, false);
    }
  }

  // 9. Curse Proc Burst (Official PONOS skill_curse skeletal rig)
  for (let i = fxCurse.length - 1; i >= 0; i--) {
    const cx = fxCurse[i];
    const sx = worldToScreenX(cx.x);
    if (sx < -200 || sx > SCREEN_W + 200) continue;
    if (RIGS["fx_skill_curse"]) {
      renderSkeletalRig(ctx, "fx_skill_curse", "play", cx.age, sx, GROUND_Y - 36 * zScale, unitScale * 0.7, false);
    }
  }

  // 10. Starred Alien Warp Vortex (Official PONOS skill_warp skeletal rig)
  for (let i = fxWarp.length - 1; i >= 0; i--) {
    const wx = fxWarp[i];
    const sx = worldToScreenX(wx.x);
    if (sx < -220 || sx > SCREEN_W + 220) continue;
    if (RIGS["fx_skill_warp"]) {
      renderSkeletalRig(ctx, "fx_skill_warp", wx.isExit ? "exit" : "enter", wx.age, sx, GROUND_Y - 16 * zScale, unitScale * 0.72, false);
    }
  }

  // 11. Aku Shield & Alien Barrier Shatters / Hits / Revive (Official PONOS skill_barrier / skill_demonshield rigs)
  for (let i = fxShieldShatters.length - 1; i >= 0; i--) {
    const ss = fxShieldShatters[i];
    const sx = worldToScreenX(ss.x);
    if (sx < -220 || sx > SCREEN_W + 220) continue;
    const isBarrier = ss.kind === "barrier_break";
    const rigCode = isBarrier ? "fx_skill_barrier" : "fx_skill_demonshield";
    let animKey = "break";
    if (isBarrier) {
      animKey = ss.kind === "barrier_break" ? "break" : "destroy";
    } else if (ss.kind === "shield_hit") {
      animKey = "hit";
    } else if (ss.kind === "shield_regen") {
      animKey = "revive";
    } else if (ss.kind === "shield_break") {
      animKey = "destroy";
    } else {
      animKey = "break";
    }
    if (RIGS[rigCode]) {
      renderSkeletalRig(ctx, rigCode, animKey, ss.age, sx, GROUND_Y - 12 * zScale, unitScale * 0.7, ss.team === TEAM_ENEMY);
    }
  }

  // 12. Savage Blow Burst (Official PONOS skill_strong_attack skeletal rig)
  for (let i = fxSavageBlows.length - 1; i >= 0; i--) {
    const sb = fxSavageBlows[i];
    const sx = worldToScreenX(sb.x);
    if (sx < -240 || sx > SCREEN_W + 240) continue;
    if (RIGS["fx_skill_savage"]) {
      renderSkeletalRig(ctx, "fx_skill_savage", "play", sb.age, sx, sb.y || (GROUND_Y - 24 * zScale), unitScale * 0.75, false);
    }
  }

  // 13. Zombie Killer Seal Flash (Official PONOS skill_zombie_strong skeletal rig)
  for (let i = fxZombieKills.length - 1; i >= 0; i--) {
    const zk = fxZombieKills[i];
    const sx = worldToScreenX(zk.x);
    if (sx < -240 || sx > SCREEN_W + 240) continue;
    if (RIGS["fx_skill_zk"]) {
      renderSkeletalRig(ctx, "fx_skill_zk", "play", zk.age, sx, GROUND_Y - 20 * zScale, unitScale * 0.72, zk.team === TEAM_ENEMY);
    }
  }

  // 14. Trait Dodge / Attack Invalid Guard (Official PONOS skill_attack_invalid skeletal rig)
  for (let i = fxDodges.length - 1; i >= 0; i--) {
    const dg = fxDodges[i];
    const sx = worldToScreenX(dg.x);
    if (sx < -220 || sx > SCREEN_W + 220) continue;
    if (RIGS["fx_skill_dodge"]) {
      renderSkeletalRig(ctx, "fx_skill_dodge", "play", dg.age, sx, GROUND_Y - 16 * zScale, unitScale * 0.68, dg.team === TEAM_ENEMY);
    }
  }

  // 15. Conjure / Spirit Summon Burst (Official PONOS skill_demonsummon skeletal rig)
  for (let i = fxConjures.length - 1; i >= 0; i--) {
    const cj = fxConjures[i];
    const sx = worldToScreenX(cj.x);
    if (sx < -280 || sx > SCREEN_W + 280) continue;
    if (RIGS["fx_skill_conjure"]) {
      renderSkeletalRig(ctx, "fx_skill_conjure", "play", cj.age, sx, GROUND_Y + 2 * zScale, unitScale * 0.85, cj.team === TEAM_ENEMY);
    }
  }

  // 16. Sniper the Cat Shot Tracer + Crosshair Impact
  for (let i = fxSniperShots.length - 1; i >= 0; i--) {
    const sn = fxSniperShots[i];
    const fx = worldToScreenX(sn.fromX);
    const tx = worldToScreenX(sn.toX);
    const ty = GROUND_Y - 46 * zScale;
    const fy = GROUND_Y - 115 * zScale;
    const alpha = Math.max(0, 1 - sn.age / sn.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (sn.age <= 6) {
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    const cr = (14 + sn.age * 1.4) * zScale;
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(tx, ty, cr, 0, Math.PI * 2);
    ctx.moveTo(tx - cr * 1.35, ty);
    ctx.lineTo(tx + cr * 1.35, ty);
    ctx.moveTo(tx, ty - cr * 1.35);
    ctx.lineTo(tx, ty + cr * 1.35);
    ctx.stroke();
    ctx.restore();
  }

  // 17. Slow Blast Burst & Burrow/Revive Ground Effects
  for (let i = fxSlowBursts.length - 1; i >= 0; i--) {
    const sb = fxSlowBursts[i];
    const sx = worldToScreenX(sb.x);
    if (sx < -160 || sx > SCREEN_W + 160) continue;
    const prog = sb.age / sb.maxLife;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - prog);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, GROUND_Y - 28 * zScale, (12 + prog * 34) * zScale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  for (let i = fxBurrows.length - 1; i >= 0; i--) {
    const br = fxBurrows[i];
    const sx = worldToScreenX(br.x);
    if (sx < -160 || sx > SCREEN_W + 160) continue;
    const prog = br.age / br.maxLife;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - prog);
    ctx.fillStyle = br.kind === "revive" ? "rgba(168, 85, 247, 0.72)" : "rgba(139, 69, 19, 0.72)";
    ctx.beginPath();
    ctx.ellipse(sx, GROUND_Y - 6 * zScale, (18 + prog * 26) * zScale, (6 + prog * 8) * zScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawWorkerCostLeft(ctx, costVal, startX, y, isBright) {
  const im1 = IMAGES.img001;
  if (!im1 || !im1.complete || im1.naturalWidth === 0) return;
  const str = String(costVal);
  const s = UNIT_RENDER_SCALE; // 1.125 (640p -> 720p)
  const dw = Math.round(18 * s);
  const dh = Math.round(26 * s);
  const step = 15 * s; // native 0x4c1b8c..0x4c1d40: 18px glyph width with -3px kerning
  let curX = startX;
  for (let i = 0; i < str.length; i++) {
    const d = str.charCodeAt(i) - 48;
    if (d >= 0 && d <= 9) {
      if (isBright) {
        drawSubImage(ctx, im1, 41 + d * 20, 148, 18, 26, Math.round(curX), y, dw, dh);
      } else {
        drawSubImage(ctx, im1, 25 + d * 20, 176, 18, 26, Math.round(curX), y, dw, dh);
      }
      curX += step;
    }
  }
  const yw = Math.round(22 * s);
  if (isBright) {
    drawSubImage(ctx, im1, 1, 176, 22, 26, Math.round(curX), y, yw, dh);
  } else {
    drawSubImage(ctx, im1, 241, 148, 22, 26, Math.round(curX), y, yw, dh);
  }
}

function drawSmallCostDigits(ctx, costVal, rightX, y, isBright) {
  const im1 = IMAGES.img001;
  if (!im1 || !im1.complete || im1.naturalWidth === 0) return;
  const str = String(costVal);
  // Draw "元" on the right
  if (isBright) {
    drawSubImage(ctx, im1, 1, 176, 22, 26, rightX - 14, y, 14, 18);
  } else {
    drawSubImage(ctx, im1, 241, 148, 22, 26, rightX - 14, y, 14, 18);
  }
  let curX = rightX - 15;
  for (let i = str.length - 1; i >= 0; i--) {
    const d = str.charCodeAt(i) - 48;
    if (d >= 0 && d <= 9) {
      curX -= 12;
      if (isBright) {
        drawSubImage(ctx, im1, 41 + d * 20, 148, 18, 26, curX, y, 12, 18);
      } else {
        drawSubImage(ctx, im1, 25 + d * 20, 176, 18, 26, curX, y, 12, 18);
      }
    }
  }
}

function drawBigWalletDigits(ctx, curMoney, maxMoney, startX, y, alignRight = true) {
  const im1 = IMAGES.img001;
  if (!im1 || !im1.complete || im1.naturalWidth === 0) return;
  const digitCuts = {
    "0": [1, 1, 30, 42],
    "1": [33, 1, 30, 42],
    "2": [65, 1, 30, 42],
    "3": [97, 1, 30, 42],
    "4": [129, 1, 30, 42],
    "5": [161, 1, 30, 42],
    "6": [193, 1, 30, 42],
    "7": [225, 1, 30, 42],
    "8": [1, 45, 30, 42],
    "9": [33, 45, 30, 42],
    "/": [66, 45, 29, 42],
    unit: [102, 45, 30, 42],
  };

  const curStr = String(curMoney);
  const maxStr = String(maxMoney);
  if (alignRight) {
    let curX = startX;
    // '元'
    const uRec = digitCuts.unit;
    curX -= uRec[2];
    drawSubImage(ctx, im1, uRec[0], uRec[1], uRec[2], uRec[3], curX, y, uRec[2], uRec[3]);
    curX -= 4;
    for (let i = maxStr.length - 1; i >= 0; i--) {
      const rec = digitCuts[maxStr[i]];
      if (rec) {
        curX -= rec[2] + 2;
        drawSubImage(ctx, im1, rec[0], rec[1], rec[2], rec[3], curX, y, rec[2], rec[3]);
      }
    }
    const sRec = digitCuts["/"];
    curX -= sRec[2] + 4;
    drawSubImage(ctx, im1, sRec[0], sRec[1], sRec[2], sRec[3], curX, y, sRec[2], sRec[3]);
    for (let i = curStr.length - 1; i >= 0; i--) {
      const rec = digitCuts[curStr[i]];
      if (rec) {
        curX -= rec[2] + 2;
        drawSubImage(ctx, im1, rec[0], rec[1], rec[2], rec[3], curX, y, rec[2], rec[3]);
      }
    }
  } else {
    let lx = startX;
    for (let i = 0; i < curStr.length; i++) {
      const rec = digitCuts[curStr[i]];
      if (rec) {
        drawSubImage(ctx, im1, rec[0], rec[1], rec[2], rec[3], lx, y, rec[2], rec[3]);
        lx += rec[2] + 2;
      }
    }
    const sRec = digitCuts["/"];
    drawSubImage(ctx, im1, sRec[0], sRec[1], sRec[2], sRec[3], lx, y, sRec[2], sRec[3]);
    lx += sRec[2] + 4;
    for (let i = 0; i < maxStr.length; i++) {
      const rec = digitCuts[maxStr[i]];
      if (rec) {
        drawSubImage(ctx, im1, rec[0], rec[1], rec[2], rec[3], lx, y, rec[2], rec[3]);
        lx += rec[2] + 2;
      }
    }
    const uRec = digitCuts.unit;
    drawSubImage(ctx, im1, uRec[0], uRec[1], uRec[2], uRec[3], lx + 2, y, uRec[2], uRec[3]);
  }
}

function renderDeployBar(ctx, myHud) {
  if (!myHud) return;
  const im1 = IMAGES.img001;
  const im2 = IMAGES.img002;
  const blinkPhase = Math.floor(clientTick / 6) % 2 === 1;

  // 1. Left: Official Worker Cat Upgrade Button (native 0x4c1990 + img002[5,6,24] 194x121 at 1.125x)
  const wBtnX = 8;
  const wBtnY = 584;
  const wBtnW = Math.round(194 * UNIT_RENDER_SCALE); // 218
  const wBtnH = Math.round(121 * UNIT_RENDER_SCALE); // 136
  const wMax = myHud.worker_lv >= 8 || myHud.worker_cost === null || myHud.worker_cost <= 0;
  const wCan = !wMax && myHud.money >= myHud.worker_cost;
  if (im2 && im2.complete) {
    if (wCan) {
      drawSubImage(ctx, im2, blinkPhase ? 197 : 1, 1, 194, 121, wBtnX, wBtnY, wBtnW, wBtnH);
    } else if (wMax) {
      drawSubImage(ctx, im2, 1, 1, 194, 121, wBtnX, wBtnY, wBtnW, wBtnH);
    } else {
      drawSubImage(ctx, im2, 393, 1, 194, 121, wBtnX, wBtnY, wBtnW, wBtnH);
    }
  }
  if (im1 && im1.complete) {
    const useBrightLvl = wCan || wMax;
    const lvX = wBtnX + Math.round(4 * UNIT_RENDER_SCALE);  // 13
    const lvY = Math.round(510 * UNIT_RENDER_SCALE);         // 574
    const lvW = Math.round(68 * UNIT_RENDER_SCALE);          // 77
    const lvH = Math.round(27 * UNIT_RENDER_SCALE);          // 30
    const dgtX = wBtnX + Math.round(73 * UNIT_RENDER_SCALE); // 90
    const dgtW = Math.round(18 * UNIT_RENDER_SCALE);         // 20
    const lv = Math.min(8, Math.max(1, myHud.worker_lv));
    if (useBrightLvl) {
      drawSubImage(ctx, im1, 1, 89, 68, 27, lvX, lvY, lvW, lvH);
      drawSubImage(ctx, im1, 75 + lv * 20, 89, 18, 27, dgtX, lvY, dgtW, lvH);
    } else {
      drawSubImage(ctx, im1, 21, 118, 68, 27, lvX, lvY, lvW, lvH);
      if (lv === 8) {
        drawSubImage(ctx, im1, 1, 147, 18, 27, dgtX, lvY, dgtW, lvH);
      } else {
        drawSubImage(ctx, im1, 95 + lv * 20, 118, 18, 27, dgtX, lvY, dgtW, lvH);
      }
    }
    const costY = wBtnY + Math.round(92 * UNIT_RENDER_SCALE); // 688
    if (wMax) {
      drawSubImage(ctx, im1, 449, 45, 62, 26, lvX, costY, Math.round(62 * UNIT_RENDER_SCALE), Math.round(26 * UNIT_RENDER_SCALE));
    } else {
      drawWorkerCostLeft(ctx, myHud.worker_cost, lvX, costY, wCan);
    }
  }

  // 2. Center: Authentic PONOS 2-Row ("2段表示") 10-Card Formation Grid (5 columns x 2 rows)
  const cards = myHud.cards || [];
  const cw = 110;
  const ch = 82;
  const startX = 329;
  const stepX = 128;

  for (let row = 0; row < 2; row++) {
    const cy = row === 0 ? 528 : 620;
    for (let col = 0; col < 5; col++) {
      const slotIdx = row * 5 + col;
      const card = cards[slotIdx];
      const cx = startX + col * stepX;

      if (card) {
        const canBuy = myHud.money >= card.cost && card.cd <= 0;

        // IMPORTANT: Draw img002_tw cut 49 (134, 410, 126, 101) BEFORE the unit portrait
        // because cut 49 has a solid white center with a golden outer glow!
        if (canBuy && im2 && im2.complete) {
          drawSubImage(ctx, im2, 134, 410, 126, 101, cx - 7, cy - 7, cw + 14, ch + 14);
        }

        let drawnPortrait = card.portrait
          ? drawPortrait(ctx, card.portrait, cx + cw / 2, cy + ch, cw, ch)
          : false;
        if (!card.portrait && card.icon && !card.custom) {
          const iconImg = loadImage(`icon_${card.icon}`, `/assets/${card.icon}.png`);
          if (iconImg && iconImg.complete && iconImg.naturalWidth > 0) {
            drawSubImage(ctx, iconImg, 9, 21, 110, 85, cx, cy, cw, ch);
            drawnPortrait = true;
          }
        }
        if (!drawnPortrait) {
          const baseIdx = ["cat", "tank_cat", "axe_cat", "gross_cat", "cow_cat", "bird_cat", "fish_cat", "lizard_cat", "titan_cat"].indexOf(card.key);
          if (baseIdx >= 0 && IMAGES[`uni_${baseIdx}`] && IMAGES[`uni_${baseIdx}`].complete) {
            // Crop exact (9, 21, 110, 85) from 128x128 uni00*_f00.png to remove transparent padding
            drawSubImage(ctx, IMAGES[`uni_${baseIdx}`], 9, 21, 110, 85, cx, cy, cw, ch);
            drawnPortrait = true;
          } else if (card.rig && card.rig.includes("_")) {
            const numPart = parseInt(card.rig.split("_")[0], 10);
            const isCatRig = !card.rig.includes("_e");
            if (isCatRig && !isNaN(numPart) && numPart >= 0 && numPart < 9 && IMAGES[`uni_${numPart}`] && IMAGES[`uni_${numPart}`].complete) {
              drawSubImage(ctx, IMAGES[`uni_${numPart}`], 9, 21, 110, 85, cx, cy, cw, ch);
              drawnPortrait = true;
            }
          }
        }

        if (!drawnPortrait) {
          // Authentic PONOS-styled card frame for custom units using Boss/Enemy rigs (e.g. 018_e, 015_e)
          ctx.fillStyle = "#e6dec3";
          ctx.fillRect(cx, cy, cw, ch);
          ctx.strokeStyle = "#111111";
          ctx.lineWidth = 3;
          ctx.strokeRect(cx + 1.5, cy + 1.5, cw - 3, ch - 3);
          ctx.save();
          ctx.beginPath();
          ctx.rect(cx + 3, cy + 3, cw - 6, ch - 6);
          ctx.clip();
          const rigObj = RIGS[card.rig] || RIGS["000_f"];
          const isEnemyRig = rigObj ? !!rigObj.is_enemy : (card.rig || "").includes("_e");
          renderSkeletalRig(ctx, card.rig || "000_f", "idle", 0, cx + cw * 0.45, cy + ch - 8, 0.34, isEnemyRig);
          ctx.restore();
          // Golden price tag box in bottom-right matching uni00*_f00.png
          ctx.fillStyle = "#f5b915";
          ctx.fillRect(cx + cw - 56, cy + ch - 23, 53, 20);
          ctx.strokeStyle = "#111";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(cx + cw - 56, cy + ch - 23, 53, 20);
        }

        // Dim card when on cooldown, conjure locked, or insufficient money (skip dim if Conjure Spirit is ready!)
        if (card.conjure_ready) {
          ctx.save();
          ctx.strokeStyle = "#22d3ee";
          ctx.lineWidth = 3;
          ctx.strokeRect(cx + 1, cy + 1, cw - 2, ch - 2);
          ctx.fillStyle = "rgba(14, 116, 144, 0.90)";
          ctx.fillRect(cx + 4, cy + 4, cw - 8, 17);
          ctx.font = "900 11px Microsoft JhengHei, sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = "#e0f2fe";
          ctx.fillText("★ 召喚精靈", cx + cw / 2, cy + 16);
          ctx.restore();
        } else if (card.conjure_locked) {
          ctx.fillStyle = "rgba(0, 0, 0, 0.58)";
          ctx.fillRect(cx + 2, cy + 2, cw - 4, ch - 4);
          ctx.fillStyle = "rgba(30, 41, 59, 0.92)";
          ctx.fillRect(cx + 4, cy + 4, cw - 8, 16);
          ctx.font = "800 10px Microsoft JhengHei, sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = "#cbd5e1";
          ctx.fillText("場上限 1 隻", cx + cw / 2, cy + 15);
        } else if (!canBuy) {
          ctx.fillStyle = "rgba(0, 0, 0, 0.50)";
          ctx.fillRect(cx + 2, cy + 2, cw - 4, ch - 4);
        }

        if (card.custom) {
          ctx.fillStyle = "rgba(22, 16, 38, 0.86)";
          ctx.fillRect(cx + 3, cy + 3, cw - 6, 16);
          ctx.font = "700 11px Microsoft JhengHei, sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = "#ff9ff3";
          ctx.fillText(card.name.slice(0, 8), cx + cw / 2, cy + 14);
        }

        if (card.cd > 0) {
          const ratio = Math.max(0, Math.min(1, 1 - card.cd / Math.max(1, card.max_cd)));
          ctx.fillStyle = "#141820";
          ctx.fillRect(cx + 10, cy + ch / 2 - 6, cw - 20, 12);
          ctx.fillStyle = "#48dbfb";
          ctx.fillRect(cx + 12, cy + ch / 2 - 4, Math.round((cw - 24) * ratio), 8);
        }

        drawSmallCostDigits(ctx, card.cost, cx + cw - 5, cy + ch - 21, myHud.money >= card.cost);
      } else {
        // Empty Formation Slot (authentic dark translucent slot box)
        ctx.fillStyle = "rgba(18, 16, 14, 0.55)";
        ctx.fillRect(cx, cy, cw, ch);
        ctx.strokeStyle = "rgba(10, 10, 10, 0.85)";
        ctx.lineWidth = 3;
        ctx.strokeRect(cx + 1.5, cy + 1.5, cw - 3, ch - 3);
      }
    }
  }

  // 3. Right: Ototo Cat Cannon Type Badge + Official Cat Cannon Button (1096, 586, 168, 112)
  const cReady = myHud.cannon_charge >= myHud.cannon_max;
  const cRatioBadge = Math.max(0, Math.min(1, myHud.cannon_charge / Math.max(1, myHud.cannon_max)));
  const cTypeId = String(myHud.cannon_type || "normal");
  const cMeta = CANNON_TYPES.find(c => c.id === cTypeId) || CANNON_TYPES[0];
  const cannonPalette = {
    normal: { accent: "#fbbf24", glow: "rgba(251, 191, 36, 0.28)" },
    slow: { accent: "#38bdf8", glow: "rgba(56, 189, 248, 0.30)" },
    iron_wall: { accent: "#94a3b8", glow: "rgba(148, 163, 184, 0.32)" },
    thunderbolt: { accent: "#facc15", glow: "rgba(250, 204, 21, 0.32)" },
    waterblast: { accent: "#22d3ee", glow: "rgba(34, 211, 238, 0.32)" },
    holyblast: { accent: "#fde047", glow: "rgba(253, 224, 71, 0.34)" },
    breakerblast: { accent: "#fb923c", glow: "rgba(251, 146, 60, 0.32)" },
    curseblast: { accent: "#c084fc", glow: "rgba(192, 132, 252, 0.32)" },
  }[cTypeId] || { accent: "#fbbf24", glow: "rgba(251, 191, 36, 0.28)" };

  ctx.save();
  const bx = 1084, by = 546, bw = 182, bh = 32;
  ctx.fillStyle = "rgba(12, 16, 28, 0.88)";
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = cannonPalette.glow;
  ctx.fillRect(bx + 2, by + 2, Math.round((bw - 4) * cRatioBadge), bh - 4);
  ctx.strokeStyle = cReady ? cannonPalette.accent : "rgba(251, 191, 36, 0.55)";
  ctx.lineWidth = cReady ? 2 : 1.5;
  ctx.strokeRect(bx, by, bw, bh);
  // Emblem circle + Ototo cannon short name + charge status
  ctx.fillStyle = cannonPalette.accent;
  ctx.beginPath();
  ctx.arc(bx + 15, by + bh * 0.5, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.font = "900 13px Microsoft JhengHei, sans-serif";
  ctx.fillStyle = "#fff";
  ctx.textAlign = "left";
  ctx.fillText(cMeta ? cMeta.short : "普通砲", bx + 27, by + 21);
  ctx.font = "800 12px Microsoft JhengHei, sans-serif";
  ctx.textAlign = "right";
  ctx.fillStyle = cReady ? cannonPalette.accent : "#cbd5e1";
  ctx.fillText(cReady ? "READY!" : `${Math.floor(cRatioBadge * 100)}%`, bx + bw - 8, by + 21);
  ctx.restore();
  if (im2 && im2.complete) {
    if (cReady) {
      drawSubImage(ctx, im2, blinkPhase ? 197 : 1, 124, 194, 130, 1096, 586, 168, 112);
      drawSubImage(ctx, im2, blinkPhase ? 312 : 185, 260, 125, 55, 1124, 644, 112, 48);
    } else {
      drawSubImage(ctx, im2, 393, 124, 194, 130, 1096, 586, 168, 112);
      const cRatio = Math.max(0, Math.min(1, myHud.cannon_charge / Math.max(1, myHud.cannon_max)));
      if (cRatio > 0.01) {
        const srcH = Math.max(1, Math.round(130 * cRatio));
        const dstH = Math.max(1, Math.round(112 * cRatio));
        drawSubImage(ctx, im2, 1, 124 + (130 - srcH), 194, srcH, 1096, 586 + (112 - dstH), 168, dstH);
      }
    }
  }
}

function team0CastleX(st, stageLen) {
  return (st.teams && st.teams["0"] && st.teams["0"].castle_x) || (stageLen - 700);
}
function team1CastleX(st, stageLen) {
  return (st.teams && st.teams["1"] && st.teams["1"].castle_x) || 700;
}

function renderTopHud(ctx, st) {
  if (!st || !st.teams) return;
  const isSpec = myTeam < 0;
  const myHud = st.teams[isSpec ? "0" : String(myTeam)];
  const oppTeam = isSpec ? TEAM_ENEMY : (myTeam === TEAM_CAT ? TEAM_ENEMY : TEAM_CAT);
  const oppHud = st.teams[String(oppTeam)];

  // 1. Official Top-Left Pause Button (img002_tw.png 519, 256, 58, 58)
  if (IMAGES.img002 && IMAGES.img002.complete) {
    drawSubImage(ctx, IMAGES.img002, 519, 256, 58, 58, 16, 14, 58, 58);
  }

  // 2. Top-Right: Local Player's Authentic Gold Bitmap Wallet
  if (myHud) {
    drawBigWalletDigits(ctx, myHud.money, myHud.max_money, SCREEN_W - 18, 16, true);
  }

  // 3. Compact PvP Room & Opponent Status Pill next to Top-Left Pause Button
  const roleTag = isSpec ? "觀戰視角" : (myTeam === TEAM_CAT ? "P1 右側主堡" : "P2 左側主堡");
  const pillTxt = `【房號 ${st.room_code}】${roleTag} ｜ 對手錢包 Lv.${oppHud ? oppHud.worker_lv : 1} (${oppHud ? oppHud.money : 0}元)`;
  ctx.font = "700 13px Microsoft JhengHei, sans-serif";
  const tw = ctx.measureText(pillTxt).width;
  ctx.fillStyle = "rgba(18, 22, 32, 0.78)";
  ctx.fillRect(84, 22, tw + 20, 26);
  ctx.strokeStyle = "rgba(255, 204, 51, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(84, 22, tw + 20, 26);
  ctx.fillStyle = "#7bed9f";
  ctx.textAlign = "left";
  ctx.fillText(pillTxt, 94, 39);

  // 4. Top-Center Battlefield Frontline Minimap (x: 495..785, y: 18..46)
  const stageLen = st.length || 5200;
  const mmX = 495, mmY = 18, mmW = 290, mmH = 28;
  ctx.save();
  ctx.fillStyle = "rgba(10, 14, 24, 0.78)";
  ctx.fillRect(mmX, mmY, mmW, mmH);
  ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(mmX, mmY, mmW, mmH);
  // Ground line
  ctx.fillStyle = "rgba(126, 200, 80, 0.45)";
  ctx.fillRect(mmX + 2, mmY + mmH - 6, mmW - 4, 3);
  // Left & Right Castles
  const cLeftX = mmX + (((team1CastleX(st, stageLen)) / stageLen) * mmW);
  const cRightX = mmX + (((team0CastleX(st, stageLen)) / stageLen) * mmW);
  ctx.fillStyle = "#fb7185";
  ctx.fillRect(cLeftX - 3, mmY + 7, 6, 15);
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(cRightX - 3, mmY + 7, 6, 15);
  // Active Units on Battlefield
  if (Array.isArray(st.units)) {
    st.units.forEach(u => {
      const ux = mmX + Math.max(0, Math.min(1, u.x / stageLen)) * mmW;
      ctx.fillStyle = u.team === TEAM_CAT ? "#38bdf8" : "#fb7185";
      ctx.fillRect(ux - 1.5, mmY + mmH - 13, 3, 7);
    });
  }
  // Camera Viewport Frame
  const worldScale = BATTLE_WORLD_SCALE * battleZoom;
  const stagePx = stageLen * worldScale;
  if (stagePx > 0) {
    const viewStartFrac = Math.max(0, Math.min(1, cameraX / stagePx));
    const viewWidthFrac = Math.min(1, SCREEN_W / stagePx);
    const vx = mmX + viewStartFrac * mmW;
    const vw = Math.max(12, Math.min(mmW - (vx - mmX), viewWidthFrac * mmW));
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 1.8;
    ctx.strokeRect(vx, mmY + 2, vw, mmH - 4);
  }
  ctx.restore();

  // Live Room Chat / Emote Pills (Top-Left under Room Pill)
  if (Array.isArray(st.chat) && st.chat.length > 0) {
    const recentChat = st.chat.slice(-3);
    ctx.save();
    ctx.font = "700 12px Microsoft JhengHei, sans-serif";
    ctx.textAlign = "left";
    recentChat.forEach((msg, idx) => {
      const cy = 56 + idx * 24;
      const line = `${msg.sender || "玩家"}：${msg.text || ""}`;
      const lw = ctx.measureText(line).width;
      ctx.fillStyle = "rgba(10, 15, 28, 0.78)";
      ctx.fillRect(84, cy, lw + 18, 20);
      ctx.strokeStyle = msg.team === TEAM_CAT ? "rgba(56, 189, 248, 0.7)" : (msg.team === TEAM_ENEMY ? "rgba(251, 113, 133, 0.7)" : "rgba(251, 191, 36, 0.7)");
      ctx.lineWidth = 1.2;
      ctx.strokeRect(84, cy, lw + 18, 20);
      ctx.fillStyle = msg.team === TEAM_CAT ? "#7dd3fc" : (msg.team === TEAM_ENEMY ? "#fda4af" : "#fde68a");
      ctx.fillText(line, 93, cy + 14);
    });
    ctx.restore();
  }

  // Waiting / 2P Ready Check / Victory Banner Overlay on Canvas
  if (st.status === "READY") {
    const r0 = !!(st.ready && st.ready["0"]);
    const r1 = !!(st.ready && st.ready["1"]);
    const px = SCREEN_W / 2 - 270, py = 128, pw = 540, ph = 225;
    ctx.save();
    ctx.fillStyle = "rgba(10, 14, 26, 0.88)";
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 3;
    ctx.strokeRect(px, py, pw, ph);
    ctx.textAlign = "center";
    ctx.font = "900 24px Microsoft JhengHei, sans-serif";
    ctx.fillStyle = "#fbbf24";
    ctx.fillText(`房號 ${st.room_code} — 雙人對戰就緒確認`, SCREEN_W / 2, py + 42);
    ctx.font = "800 15px Microsoft JhengHei, sans-serif";
    ctx.fillStyle = r0 ? "#4ade80" : "#e2e8f0";
    ctx.fillText(`右側主堡 P1 (${st.host_name})：${r0 ? "✅ 已就緒" : "⏳ 準備中..."}`, SCREEN_W / 2, py + 84);
    ctx.fillStyle = r1 ? "#4ade80" : "#e2e8f0";
    ctx.fillText(`左側主堡 P2 (${st.guest_name})：${r1 ? "✅ 已就緒" : "⏳ 準備中..."}`, SCREEN_W / 2, py + 114);
    if (!isSpec) {
      const myReady = !!(st.ready && st.ready[String(myTeam)]);
      const bx = SCREEN_W / 2 - 115, by = py + 148, bw = 230, bh = 44;
      ctx.fillStyle = myReady ? "#334155" : "#d97706";
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = "#fff";
      ctx.font = "900 17px Microsoft JhengHei, sans-serif";
      ctx.fillText(myReady ? "取消準備 (等待對手)" : "✅ 準備完成 (READY)", SCREEN_W / 2, by + 28);
    } else {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 14px Microsoft JhengHei, sans-serif";
      ctx.fillText("觀戰中：等待雙方玩家點擊準備開始...", SCREEN_W / 2, py + 168);
    }
    ctx.restore();
  } else if (st.status === "WAITING") {
    ctx.fillStyle = "rgba(10, 14, 24, 0.72)";
    ctx.fillRect(SCREEN_W / 2 - 290, 160, 580, 130);
    ctx.strokeStyle = "#ffcc33";
    ctx.lineWidth = 3;
    ctx.strokeRect(SCREEN_W / 2 - 290, 160, 580, 130);
    ctx.textAlign = "center";
    ctx.font = "900 28px Microsoft JhengHei, sans-serif";
    ctx.fillStyle = "#ffcc33";
    ctx.fillText(`房間已建立！房號：${st.room_code}`, SCREEN_W / 2, 210);
    ctx.font = "700 16px Microsoft JhengHei, sans-serif";
    ctx.fillStyle = "#fff";
    ctx.fillText("請讓朋友打開此網頁並輸入上方 4 位數房號即可立即開戰！", SCREEN_W / 2, 255);
  } else if (st.game_over) {
    const px = SCREEN_W / 2 - 290;
    const py = 96;
    const pw = 580;
    const ph = 324;
    ctx.save();
    ctx.fillStyle = "rgba(10, 14, 26, 0.88)";
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = "#ffcc33";
    ctx.lineWidth = 3;
    ctx.strokeRect(px, py, pw, ph);
    ctx.strokeStyle = "rgba(255, 204, 51, 0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 6, py + 6, pw - 12, ph - 12);

    const isWin = isSpec ? (st.winner === TEAM_CAT) : (st.winner === myTeam);
    const totalSec = Math.max(0, Math.floor((st.frame || 0) / 30));
    const mmStr = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const ssStr = String(totalSec % 60).padStart(2, "0");

    ctx.textAlign = "center";
    ctx.font = "900 34px Microsoft JhengHei, sans-serif";
    ctx.fillStyle = isSpec ? "#fbbf24" : (isWin ? "#2ecc71" : "#ff4757");
    const bannerTitle = isSpec
      ? `${st.winner === TEAM_CAT ? (st.host_name || "P1") : (st.guest_name || "P2")} 勝利！`
      : (isWin ? "勝利 VICTORY!" : "敗北 DEFEAT!");
    ctx.fillText(bannerTitle, SCREEN_W / 2, py + 48);

    ctx.font = "700 13px Microsoft JhengHei, sans-serif";
    ctx.fillStyle = "#fde68a";
    ctx.fillText(`對戰時間 ${mmStr}:${ssStr} ｜ 戰績統計總覽`, SCREEN_W / 2, py + 72);

    const drawTeamStatBox = (hud, label, accent, bx) => {
      const stats = (hud && hud.stats) || { spawns: 0, damage: 0, kills: 0, mvp: null };
      const bw = 256, bh = 166, by = py + 88;
      ctx.fillStyle = "rgba(22, 28, 46, 0.85)";
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, bw, bh);

      ctx.textAlign = "left";
      ctx.font = "900 15px Microsoft JhengHei, sans-serif";
      ctx.fillStyle = accent;
      ctx.fillText(label, bx + 12, by + 24);

      ctx.font = "700 13px Microsoft JhengHei, sans-serif";
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText("出陣貓咪數", bx + 12, by + 50);
      ctx.fillText("擊倒單位數", bx + 12, by + 72);
      ctx.fillText("累積總傷害", bx + 12, by + 94);

      ctx.textAlign = "right";
      ctx.font = "800 14px Microsoft JhengHei, sans-serif";
      ctx.fillStyle = "#fff";
      ctx.fillText(`${Number(stats.spawns || 0).toLocaleString()} 體`, bx + bw - 12, by + 50);
      ctx.fillText(`${Number(stats.kills || 0).toLocaleString()} 體`, bx + bw - 12, by + 72);
      ctx.fillStyle = "#fde047";
      ctx.fillText(`${Number(stats.damage || 0).toLocaleString()}`, bx + bw - 12, by + 94);

      // MVP Section
      ctx.fillStyle = "rgba(251, 191, 36, 0.14)";
      ctx.fillRect(bx + 8, by + 106, bw - 16, 50);
      ctx.strokeStyle = "rgba(251, 191, 36, 0.45)";
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 8, by + 106, bw - 16, 50);
      const mvp = stats.mvp;
      if (mvp) {
        let iconDrawn = false;
        const mCard = (hud && Array.isArray(hud.cards) && hud.cards.find(c => c.key === mvp.key))
          || (Array.isArray(BASE_CATS) && BASE_CATS.find(c => c.key === mvp.key));
        if (mCard && mCard.icon && !mCard.custom) {
          const icImg = loadImage(`icon_${mCard.icon}`, `/assets/${mCard.icon}.png`);
          if (icImg && icImg.complete && icImg.naturalWidth > 0) {
            drawSubImage(ctx, icImg, 9, 21, 110, 85, bx + 14, by + 112, 48, 37);
            iconDrawn = true;
          }
        }
        const tx = iconDrawn ? bx + 68 : bx + 16;
        ctx.textAlign = "left";
        ctx.font = "900 12px Microsoft JhengHei, sans-serif";
        ctx.fillStyle = "#fbbf24";
        ctx.fillText(`MVP｜${String(mvp.name || "").slice(0, 11)}`, tx, by + 127);
        ctx.font = "700 12px Microsoft JhengHei, sans-serif";
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(`輸出 ${Number(mvp.damage || 0).toLocaleString()} (${mvp.spawns || 0}體)`, tx, by + 146);
      } else {
        ctx.textAlign = "center";
        ctx.font = "700 12px Microsoft JhengHei, sans-serif";
        ctx.fillStyle = "#94a3b8";
        ctx.fillText("MVP｜尚無出戰紀錄", bx + bw / 2, by + 135);
      }
    };

    const leftTag = isSpec ? "P1" : "我方";
    const rightTag = isSpec ? "P2" : "對手";
    const myName = ((isSpec || myTeam === TEAM_CAT) ? st.host_name : st.guest_name) || leftTag;
    const oppName = ((isSpec || myTeam === TEAM_CAT) ? st.guest_name : st.host_name) || rightTag;
    drawTeamStatBox(myHud, `${leftTag}：${String(myName).slice(0, 10)}`, "#38bdf8", px + 26);
    drawTeamStatBox(oppHud, `${rightTag}：${String(oppName).slice(0, 10)}`, "#fb7185", px + pw - 26 - 256);

    // One-Click Canvas Rematch Button (Hidden for Spectators)
    if (!isSpec) {
      const rbx = SCREEN_W / 2 - 115, rby = py + 266, rbw = 230, rbh = 42;
      const btnGrad = ctx.createLinearGradient(rbx, rby, rbx, rby + rbh);
      btnGrad.addColorStop(0, "#fbbf24");
      btnGrad.addColorStop(1, "#d97706");
      ctx.fillStyle = btnGrad;
      ctx.fillRect(rbx, rby, rbw, rbh);
      ctx.strokeStyle = "#fef3c7";
      ctx.lineWidth = 2;
      ctx.strokeRect(rbx, rby, rbw, rbh);
      ctx.textAlign = "center";
      ctx.font = "900 17px Microsoft JhengHei, sans-serif";
      ctx.fillStyle = "#111827";
      ctx.fillText("🔄 一鍵再戰 (REMATCH)", SCREEN_W / 2, rby + 27);
    } else {
      ctx.textAlign = "center";
      ctx.font = "700 14px Microsoft JhengHei, sans-serif";
      ctx.fillStyle = "#94a3b8";
      ctx.fillText("👁️ 觀戰模式（等待對戰雙方點擊再戰）", SCREEN_W / 2, py + 292);
    }
    ctx.restore();
  }
}

// ============================================================================
// 5. STUDIO PREVIEW & INPUT EVENT HANDLERS
// ============================================================================

function renderStudioPreview() {
  const pCanvas = document.getElementById("previewCanvas");
  if (!pCanvas) return;
  const ctx = pCanvas.getContext("2d");
  ctx.clearRect(0, 0, pCanvas.width, pCanvas.height);

  const rigCode = document.getElementById("cuRig").value || "004_f";
  const scale = parseFloat(document.getElementById("cuScale").value) || 0.75;
  const animName = document.getElementById("previewAnimSelect").value || "walk";

  renderSkeletalRig(ctx, rigCode, animName, previewFrame, 240, 235, scale, false);
}

function setupBattleControls() {
  const canvas = document.getElementById("battleCanvas");
  if (!canvas) return;

  function handleCanvasTap(mx, my, allowPanStart = true) {
    if (roomState && roomState.status === "READY" && myTeam >= 0 && mx >= (SCREEN_W / 2 - 115) && mx <= (SCREEN_W / 2 + 115) && my >= 276 && my <= 320) {
      sendRoomAction("TOGGLE_READY");
      return true;
    }
    if (roomState && roomState.game_over && myTeam >= 0 && mx >= (SCREEN_W / 2 - 115) && mx <= (SCREEN_W / 2 + 115) && my >= 362 && my <= 404) {
      triggerRematch();
      return true;
    }
    if (my >= 522) {
      if (myTeam < 0) return true;
      if (mx >= 8 && mx <= 226 && my >= 584 && my <= 720) {
        sendRoomAction("UPGRADE_WORKER");
      } else if (mx >= 1096 && mx <= 1264 && my >= 586 && my <= 698) {
        sendRoomAction("FIRE_CANNON");
      } else {
        const cw = 110;
        const ch = 82;
        const startX = 329;
        const stepX = 128;
        for (let row = 0; row < 2; row++) {
          const cy = row === 0 ? 528 : 620;
          for (let col = 0; col < 5; col++) {
            const cx = startX + col * stepX;
            if (mx >= cx && mx <= cx + cw && my >= cy && my <= cy + ch) {
              sendRoomAction("SPAWN_UNIT", row * 5 + col);
              return true;
            }
          }
        }
      }
      return true;
    } else if (mx >= 495 && mx <= 785 && my >= 18 && my <= 46 && roomState) {
      const stageLen = roomState.length || 5200;
      const worldScale = BATTLE_WORLD_SCALE * battleZoom;
      const frac = Math.max(0, Math.min(1, (mx - 495) / 290));
      cameraX = frac * (stageLen * worldScale) - SCREEN_W * 0.5;
      manualCameraHold = 150;
      return true;
    } else if (allowPanStart) {
      isDraggingCam = true;
      dragStartX = mx;
      dragStartCamX = cameraX;
      manualCameraHold = 120;
    }
    return false;
  }

  canvas.addEventListener("mousedown", e => {
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * SCREEN_W;
    const my = ((e.clientY - rect.top) / rect.height) * SCREEN_H;
    handleCanvasTap(mx, my, true);
  });

  let touchPinchDist = 0;
  let touchStartZoom = battleZoom;
  canvas.addEventListener("touchstart", e => {
    if (!e.touches || e.touches.length === 0) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    if (e.touches.length === 1) {
      const t = e.touches[0];
      const mx = ((t.clientX - rect.left) / rect.width) * SCREEN_W;
      const my = ((t.clientY - rect.top) / rect.height) * SCREEN_H;
      handleCanvasTap(mx, my, true);
    } else if (e.touches.length >= 2) {
      isDraggingCam = false;
      const t0 = e.touches[0], t1 = e.touches[1];
      touchPinchDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      touchStartZoom = battleZoom;
    }
  }, { passive: false });

  canvas.addEventListener("touchmove", e => {
    if (!e.touches || e.touches.length === 0) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    if (e.touches.length === 1 && isDraggingCam) {
      const mx = ((e.touches[0].clientX - rect.left) / rect.width) * SCREEN_W;
      cameraX = dragStartCamX - (mx - dragStartX) * 1.4;
      manualCameraHold = 120;
    } else if (e.touches.length >= 2 && roomState && touchPinchDist > 10) {
      const t0 = e.touches[0], t1 = e.touches[1];
      const newDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const scaleFactor = newDist / touchPinchDist;
      const stageLen = roomState.length || 3200;
      const { minZoom, maxZoom } = getBattleZoomBounds(stageLen);
      const oldWs = BATTLE_WORLD_SCALE * battleZoom;
      const centerWorldX = (cameraX + SCREEN_W * 0.5) / oldWs;
      battleZoom = Math.max(minZoom, Math.min(maxZoom, touchStartZoom * scaleFactor));
      const newWs = BATTLE_WORLD_SCALE * battleZoom;
      cameraX = centerWorldX * newWs - SCREEN_W * 0.5;
      manualCameraHold = 120;
    }
  }, { passive: false });

  canvas.addEventListener("touchend", () => {
    isDraggingCam = false;
    touchPinchDist = 0;
  });

  window.addEventListener("mousemove", e => {
    if (!isDraggingCam) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * SCREEN_W;
    cameraX = dragStartCamX - (mx - dragStartX) * 1.4;
    manualCameraHold = 120;
  });

  window.addEventListener("mouseup", () => {
    isDraggingCam = false;
  });

  canvas.addEventListener("wheel", e => {
    if (!roomState || e.deltaY === 0) return;
    e.preventDefault();
    const stageLen = roomState.length || 3200;
    const { minZoom, maxZoom } = getBattleZoomBounds(stageLen);
    const oldWorldScale = BATTLE_WORLD_SCALE * battleZoom;
    const centerWorldX = (cameraX + SCREEN_W * 0.5) / oldWorldScale;
    const step = e.deltaY > 0 ? -0.025 : 0.025;
    battleZoom = Math.max(minZoom, Math.min(maxZoom, battleZoom + step));
    const newWorldScale = BATTLE_WORLD_SCALE * battleZoom;
    cameraX = centerWorldX * newWorldScale - SCREEN_W * 0.5;
    manualCameraHold = 90;
  }, { passive: false });

  window.addEventListener("keydown", e => {
    if (document.activeElement && ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      return;
    }
    const row1Keys = ["1", "2", "3", "4", "5"];
    const row2NumKeys = ["6", "7", "8", "9", "0"];
    const row2LetKeys = ["q", "w", "e", "r", "t"];
    const kLower = e.key.toLowerCase();
    if (row1Keys.includes(e.key)) {
      sendRoomAction("SPAWN_UNIT", row1Keys.indexOf(e.key));
    } else if (row2NumKeys.includes(e.key)) {
      sendRoomAction("SPAWN_UNIT", 5 + row2NumKeys.indexOf(e.key));
    } else if (row2LetKeys.includes(kLower)) {
      sendRoomAction("SPAWN_UNIT", 5 + row2LetKeys.indexOf(kLower));
    } else if (kLower === "z") {
      sendRoomAction("UPGRADE_WORKER");
    } else if (e.key === " ") {
      e.preventDefault();
      sendRoomAction("FIRE_CANNON");
    } else if (e.key === "ArrowLeft" || kLower === "a") {
      cameraX -= 45;
      manualCameraHold = 90;
    } else if (e.key === "ArrowRight" || kLower === "d") {
      cameraX += 45;
      manualCameraHold = 90;
    }
  });
}

let lastTickTime = performance.now();
let lastRenderTime = performance.now();
const FRAME_MS_30FPS = 1000.0 / 30.0;

function renderLoop(now = performance.now()) {
  const dt = Math.min(0.1, Math.max(0.0, (now - lastRenderTime) / 1000.0));
  lastRenderTime = now;

  // Advance 60/120 FPS smooth unit positions & continuous animation clocks
  const speedMult = (roomState && roomState.speed_mult) || 1.0;
  const df = dt * 30.0 * speedMult;
  previewFrame += dt * 30.0;

  const isOneshot = new URLSearchParams(window.location.search).get("oneshot") === "1";
  if (!isOneshot && roomState && roomState.status === "PLAYING" && !roomState.game_over && Array.isArray(roomState.units)) {
    roomState.units.forEach(u => {
      const vis = unitVisualState.get(u.id);
      if (!vis) return;
      if (!(u.frz > 0 && u.anim !== "kb")) {
        const serverAf = vis.serverAf !== undefined ? vis.serverAf : u.af;
        let maxSubAf = serverAf + 0.95;
        if (u.anim === "attack") {
          const rigObj = RIGS[u.rig];
          const maxAtkF = (rigObj && rigObj.anims && rigObj.anims.attack && rigObj.anims.attack.max_frame) || 30;
          maxSubAf = Math.min(maxAtkF, maxSubAf);
        }
        vis.localAf = Math.min(maxSubAf, Math.max(serverAf, vis.localAf + df));
      }
      if (u.anim === "kb") {
        // Zero lag during knockback: follow server's exact horizontal & vertical bounce immediately
        vis.renderX = vis.targetX;
        vis.renderY = vis.targetY;
      } else {
        const errX = vis.targetX - vis.renderX;
        const followFactor = 1.0 - Math.exp(-35.0 * dt);
        vis.renderX += errX * followFactor;
        if (Math.abs(errX) > 120.0) {
          vis.renderX = vis.targetX;
        }
        vis.renderY = vis.targetY;
      }
    });
  }

  if (!lastTickTime || (now - lastTickTime) > 250) {
    lastTickTime = now;
  }
  const elapsed = now - lastTickTime;
  if (elapsed >= FRAME_MS_30FPS) {
    const ticks = Math.min(4, Math.floor(elapsed / FRAME_MS_30FPS));
    lastTickTime += ticks * FRAME_MS_30FPS;
    for (let t = 0; t < ticks; t++) {
      clientTick++;
      advanceClientFX30Fps();
    }
  }

  const formSec = document.getElementById("view-formation");
  if (formSec && formSec.classList.contains("active")) {
    renderFormationPreview();
  }
  const battleSec = document.getElementById("view-battle");
  if (battleSec && battleSec.classList.contains("active")) {
    renderBattleScene();
  }
  const studioSec = document.getElementById("view-studio");
  if (studioSec && studioSec.classList.contains("active")) {
    renderStudioPreview();
  }

  requestAnimationFrame(renderLoop);
}

window.addEventListener("DOMContentLoaded", initApp);
