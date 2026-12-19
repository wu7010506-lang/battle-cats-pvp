"""
Web Edition & Room-Code Multiplayer Server (`web_server.py`).
Turns The Battle Cats PvP + Custom Character Studio into a browser-accessible Web App
with 4-digit Room Code (`房號`) matchmaking:
- Open `http://<host>:8080` in any browser (PC, Mac, or mobile).
- Player 1 clicks "建立房間" (or types a custom 4-digit code like `1234`) -> gets a 4-digit Room Code (`房號`).
- Player 2 opens the website, enters the 4-digit Room Code (`房號`), and clicks "加入房間" -> instant PvP match!
- Also includes an in-browser Custom Character Creator ("自製角色工坊") that saves to `custom_units/*.json`
  and automatically syncs custom characters between players in the room.
- Renders 100% authentic PONOS `.imgcut` + `.mamodel` + `.maanim` 2D skeletal animations and official UI
  atlases directly on HTML5 `<canvas>`.
"""

import os
import sys
import json
import gzip
import time
import random
import socket
import secrets
import urllib.parse
import threading
import subprocess
import re
import ctypes
import shutil
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from typing import Dict, List, Any, Optional, Union

try:
    if os.name == "nt":
        ctypes.windll.winmm.timeBeginPeriod(1)
except Exception:
    pass

from .core.constants import TEAM_CAT, TEAM_ENEMY, SLOT_CASTLE, KNOCKBACK_FRAMES_DEFAULT, UNIT_RENDER_SCALE
from .core.unit_data import CAT_REGISTRY, ENEMY_REGISTRY, OFFICIAL_CAT_KEYS, FINAL_CAT_KEYS, CAT_FORMS_BY_ID
from .core.official_data_parser import compute_ponos_level_stat
from .core.custom_unit_loader import CustomUnitLoader
from .simulation.battle_sim import BattleSimulation, SimUnit
from .simulation.nyancombo import NyancomboManager
from .anim_engine.ponos_anim_player import PonosImgcut, PonosMamodel, PonosMaanim
from .network.pvp_net import get_local_ip


ASSET_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "official_extracted")
WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
ENEMY_186_DIR = ASSET_DIR

BUILTIN_PLAYER_NAME = "lingogoogol"
BUILTIN_UNIT_KEY = "builtin_lingogoogol"
BUILTIN_UNIT = {
    "key": BUILTIN_UNIT_KEY,
    "id": BUILTIN_UNIT_KEY,
    "name": "宇宙無敵大帥哥",
    "portrait": "/web/builtin_lingogoogol.png",
    "hp": 9_999_999_999,
    "attack_power": 9_999,
    "cost": 1,
    "attack_range": 1,
    "speed": 2,
    "attack_interval": 3,
    "attack_windup": 1,
    "attack_anim_len": 3,
    "cooldown_frames": 1,
    "knockback_count": 1,
    "target_type": "area",
    "rarity": "builtin",
    "rarity_label": "內建",
    "is_custom": True,
    "fixed_stats": True,
    "max_level": 1,
}
STAGE_BG_CATALOG = [
    {"id": "bg000", "name": "經典草原 (世界篇)", "sky_hex": "#8bdbfe"},
    {"id": "bg001", "name": "黃金夕陽 (黃昏曠野)", "sky_hex": "#fe945c"},
    {"id": "bg002", "name": "深藍夜空 (夜晚草原)", "sky_hex": "#1f2999"},
    {"id": "bg003", "name": "極地雪原", "sky_hex": "#64d0ff"},
    {"id": "bg004", "name": "撒哈拉沙漠", "sky_hex": "#4795df"},
    {"id": "bg005", "name": "蔚藍海灘", "sky_hex": "#8bdbfe"},
    {"id": "bg006", "name": "深幽洞窟", "sky_hex": "#000002"},
    {"id": "bg007", "name": "茂密森林", "sky_hex": "#365e37"},
    {"id": "bg008", "name": "紫夜古堡", "sky_hex": "#523157"},
    {"id": "bg009", "name": "黃金宮殿", "sky_hex": "#050303"},
    {"id": "bg010", "name": "漆黑深淵", "sky_hex": "#000000"},
    {"id": "bg011", "name": "灼熱火山斷崖", "sky_hex": "#100477"},
    {"id": "bg012", "name": "天界雲海", "sky_hex": "#0a62df"},
    {"id": "bg013", "name": "碧空雲原", "sky_hex": "#3fe5fa"},
    {"id": "bg014", "name": "星夜高架都市", "sky_hex": "#081a26"},
    {"id": "bg015", "name": "晴空海岸", "sky_hex": "#46ccf2"},
]
VALID_BG_IDS = {b["id"] for b in STAGE_BG_CATALOG}
CASTLE_PARTS_CATALOG = {
    "foundations": [
        {"id": "00", "name": "00 標準城堡土台 (無特殊減傷)"},
        {"id": "01", "name": "01 緩速石磚土台 (主堡減傷 15%)"},
        {"id": "02", "name": "02 鐵壁鋼板土台 (主堡減傷 15%)"},
        {"id": "03", "name": "03 雷電能源土台 (主堡減傷 15%)"},
        {"id": "04", "name": "04 水流珊瑚土台 (主堡減傷 15%)"},
        {"id": "05", "name": "05 天使聖石土台 (主堡減傷 15%)"},
        {"id": "06", "name": "06 爆碎岩壁土台 (主堡減傷 15%)"},
        {"id": "07", "name": "07 呪縛黑曜土台 (主堡減傷 15%)"},
    ],
    "decorations": [
        {"id": "00", "name": "00 標準貓掌裝飾 (無額外抗性)"},
        {"id": "01", "name": "01 緩速耐性旗幟 (緩速時間 -15%)"},
        {"id": "02", "name": "02 強固鐵壁徽章 (城堡體力 +10%)"},
        {"id": "03", "name": "03 暫停耐性避雷針 (暫停時間 -15%)"},
        {"id": "04", "name": "04 波動防護水紋 (波動傷害 -15%)"},
        {"id": "05", "name": "05 烈波防護聖環 (烈波傷害 -15%)"},
        {"id": "06", "name": "06 擊退耐性重錨 (擊退距離 -15%)"},
        {"id": "07", "name": "07 詛咒護符裝飾 (詛咒時間 -15%)"},
    ],
}
VALID_CASTLE_CODES = {f"{i:02d}" for i in range(8)}
CANNON_TO_CASTLE_CODE = {
    "normal": "00", "slow": "01", "iron_wall": "02", "thunderbolt": "03",
    "waterblast": "04", "holyblast": "05", "breakerblast": "06", "curseblast": "07",
}
PVP_RULESETS = [
    {"id": "max", "name": "原版最高等級 MAX + 全本能"},
    {"id": "fair_30", "name": "Lv.30 公平競技賽 (等級上限 Lv.30)"},
    {"id": "no_talents", "name": "純粹素質對戰 (禁用本能)"},
    {"id": "no_ubers", "name": "限稀有以下賽 (禁用超激與傳說稀有)"},
]
VALID_PVP_RULESETS = {r["id"] for r in PVP_RULESETS}
PVP_TRAIT_MODES = [
    {"id": "all_traits", "name": "PvP 全屬性互通 (特攻/控場/本能玉皆可對貓觸發・推薦)"},
    {"id": "authentic", "name": "原版預設屬性 (僅鋼鐵貓帶鋼鐵屬性)"},
]
VALID_PVP_TRAIT_MODES = {m["id"] for m in PVP_TRAIT_MODES}
BGM_TRACKS = [
    {"id": "snd034.ogg", "name": "經典戰鬥 BGM (世界篇)"},
    {"id": "snd062.ogg", "name": "激戰決戰 BGM (Boss 戰)"},
    {"id": "snd165.ogg", "name": "未來篇疾走 BGM"},
    {"id": "snd171.ogg", "name": "宇宙篇星際 BGM"},
    {"id": "snd177.ogg", "name": "傳說關卡史詩 BGM"},
    {"id": "snd182.ogg", "name": "魔界／真傳說激鬥 BGM"},
]
CANNON_TYPE_CATALOG = [
    {"id": "normal", "name": "普通貓咪砲 (擊退＋全體波動)", "short": "普通砲"},
    {"id": "slow", "name": "緩速砲 (大範圍緩速 4 秒)", "short": "緩速砲"},
    {"id": "iron_wall", "name": "鐵壁砲 (召喚鋼鐵盾護陣)", "short": "鐵壁砲"},
    {"id": "thunderbolt", "name": "雷射砲 (落雷暫停 2.5 秒)", "short": "雷射砲"},
    {"id": "waterblast", "name": "水砲 (對鋼鐵敵 30% 最大HP)", "short": "水砲"},
    {"id": "holyblast", "name": "天使砲 (掘出不死＋凍結＋15%最大HP)", "short": "天使砲"},
    {"id": "breakerblast", "name": "破盾砲 (破宇宙盾／惡魔盾＋強擊退)", "short": "破盾砲"},
    {"id": "curseblast", "name": "詛咒砲 (大範圍詛咒封印特性)", "short": "詛咒砲"},
]
VALID_CANNON_TYPES = {c["id"] for c in CANNON_TYPE_CATALOG}
STAGE_LENGTH_PRESETS = (3200, 4200, 5200, 6400)

TALENT_ORB_CATALOG = {
    "effects": [
        {"id": "atk_up", "name": "對屬性攻擊力提升 (B:+10% / A:+15% / S:+20%)"},
        {"id": "def_up", "name": "對屬性傷害減輕 (B:-10% / A:-15% / S:-20%)"},
        {"id": "strong_up", "name": "善於攻擊強化 (B:+10% / A:+15% / S:+20%)"},
        {"id": "massive_up", "name": "超大傷害強化 (B:+15% / A:+25% / S:+35%)"},
        {"id": "resistant_up", "name": "很耐打強化 (B:-10% / A:-15% / S:-20%)"},
        {"id": "cost_down", "name": "生產費用減免 (B:-5% / A:-7% / S:-10%)"},
        {"id": "death_surge", "name": "死亡烈波機率 (B:10% / A:15% / S:25%)"},
    ],
    "traits": [
        {"id": "red", "name": "紅色敵人"},
        {"id": "floating", "name": "飄浮敵人"},
        {"id": "black", "name": "黑色敵人"},
        {"id": "metal", "name": "鋼鐵敵人"},
        {"id": "angel", "name": "天使"},
        {"id": "alien", "name": "異星戰士"},
        {"id": "zombie", "name": "不死生物"},
        {"id": "relic", "name": "古代種"},
        {"id": "aku", "name": "惡魔"},
    ],
    "grades": ["S", "A", "B"],
}


def _serialize_cat_spec(k: str, sp: Dict[str, Any]) -> Dict[str, Any]:
    uid = int(sp.get("id", 0))
    max_lv = int(sp.get("max_level", 50))
    brackets = sp.get("level_brackets", [20, 20, 20, 20, 20, 20, 10, 10, 10, 10])
    hits = sp.get("attack_hits", [])
    max_hp = compute_ponos_level_stat(sp.get("hp", 100), max_lv, brackets)
    if hits:
        max_ap = sum(compute_ponos_level_stat(h.get("damage", 1), max_lv, brackets) for h in hits)
    else:
        max_ap = compute_ponos_level_stat(sp.get("attack_power", 20), max_lv, brackets)
    fm = str(sp.get("form", "s"))
    form_idx = {"f": 0, "c": 1, "s": 2, "u": 3}.get(fm, 2)
    return {
        "key": k,
        "id": uid,
        "name": sp.get("name", k),
        "desc": sp.get("description", ""),
        "cost": sp.get("cost", 50),
        "hp": sp.get("hp", 100),
        "ap": sp.get("attack_power", 20),
        "max_hp": max_hp,
        "max_ap": max_ap,
        "max_level": max_lv,
        "max_base_level": int(sp.get("max_base_level", max_lv)),
        "max_plus_level": int(sp.get("max_plus_level", 0)),
        "form": fm,
        "form_index": form_idx,
        "form_label": sp.get("form_label", "三階"),
        "available_forms": CAT_FORMS_BY_ID.get(uid, [k]),
        "attack_hits": hits,
        "range": sp.get("attack_range", 140),
        "speed": sp.get("speed", 10),
        "kb_count": sp.get("knockback_count", sp.get("kb_count", 3)),
        "level_brackets": brackets,
        "foreswing": sp.get("attack_windup", 10),
        "tba": sp.get("attack_interval", 30),
        "cd": sp.get("cooldown_frames", 60),
        "cd_frames": sp.get("cooldown_frames", 60),
        "target_type": sp.get("target_type", "single"),
        "is_area": sp.get("target_type", "single") == "area",
        "rig": sp.get("texture_code", "000_s"),
        "icon": sp.get("icon_code", "uni000_s00"),
        "rarity": str(sp.get("rarity", "normal")),
        "rarity_label": sp.get("rarity_label", "基本"),
        "scale": sp.get("render_scale", UNIT_RENDER_SCALE),
        "traits": sp.get("traits", []),
        "target_traits": sp.get("target_traits", []),
        "abilities": sp.get("abilities", {}),
        "talents": sp.get("talents", []),
        "custom": False,
    }

DEFAULT_PVP_DECK = (
    "cat_000_s", "cat_001_s", "cat_018_s", "cat_037_s", "cat_041_s",
    "cat_032_s", "cat_031_s", "cat_024_s", "cat_025_s", "cat_455_s",
)


def filter_room_deck(deck: Optional[List[Union[str, int]]], player_name: str) -> List[Union[str, int]]:
    if not isinstance(deck, list):
        return []
    return [
        key for key in deck[:10]
        if isinstance(key, (str, int)) and key != ""
        and (key != BUILTIN_UNIT_KEY or player_name == BUILTIN_PLAYER_NAME)
    ]


def resolve_room_deck(deck: List[Union[str, int]]) -> List[Any]:
    return [BUILTIN_UNIT if key == BUILTIN_UNIT_KEY else key for key in deck]


def normalize_castle_style(style: Any, fallback_cannon: str = "normal") -> Dict[str, str]:
    default_code = CANNON_TO_CASTLE_CODE.get(fallback_cannon, "00")
    if not isinstance(style, dict):
        return {"foundation": default_code, "decoration": default_code}
    f_code = str(style.get("foundation", default_code)).zfill(2)
    d_code = str(style.get("decoration", default_code)).zfill(2)
    return {
        "foundation": f_code if f_code in VALID_CASTLE_CODES else default_code,
        "decoration": d_code if d_code in VALID_CASTLE_CODES else default_code,
    }


DEFAULT_BASE_LEVELS = {
    "castle_hp": 30,
    "cannon_power": 30,
    "cannon_range": 10,
    "cannon_charge": 30,
    "worker_cat": 30,
    "wallet": 30,
    "research": 30,
    "accounting": 30,
}
DEFAULT_TREASURES = {
    "eoc_chapters": 3.0,
    "itf_chapters": 3.0,
    "trait_fruits": {"red": True, "floating": True, "black": True, "angel": True, "alien": True, "zombie": True},
}


def normalize_base_levels(raw: Any, cannon_level_fallback: Optional[int] = None) -> Dict[str, int]:
    out = dict(DEFAULT_BASE_LEVELS)
    if cannon_level_fallback is not None:
        out["cannon_power"] = max(1, min(30, int(cannon_level_fallback)))
    if isinstance(raw, dict):
        for k, default_v in DEFAULT_BASE_LEVELS.items():
            if k in raw and isinstance(raw[k], (int, float, str)):
                try:
                    max_cap = 10 if k == "cannon_range" else 30
                    out[k] = max(1, min(max_cap, int(raw[k])))
                except Exception:
                    out[k] = default_v
    return out


def normalize_treasures(raw: Any) -> Dict[str, Any]:
    out: Dict[str, Any] = {
        "eoc_chapters": float(DEFAULT_TREASURES["eoc_chapters"]),
        "itf_chapters": float(DEFAULT_TREASURES["itf_chapters"]),
        "trait_fruits": dict(DEFAULT_TREASURES["trait_fruits"]),
    }
    if isinstance(raw, dict):
        for ck in ("eoc_chapters", "itf_chapters"):
            if ck in raw:
                try:
                    out[ck] = max(0.0, min(3.0, round(float(raw[ck]), 2)))
                except Exception:
                    pass
        if isinstance(raw.get("trait_fruits"), dict):
            for tr in out["trait_fruits"]:
                if tr in raw["trait_fruits"]:
                    out["trait_fruits"][tr] = bool(raw["trait_fruits"][tr])
    return out


def normalize_talent_levels(raw: Any) -> Dict[str, Dict[int, int]]:
    out: Dict[str, Dict[int, int]] = {}
    if isinstance(raw, dict):
        for ukey, lv_map in raw.items():
            if isinstance(lv_map, dict):
                clean_inner: Dict[int, int] = {}
                for idx_k, lv_v in lv_map.items():
                    try:
                        clean_inner[int(idx_k)] = max(0, min(10, int(lv_v)))
                    except Exception:
                        pass
                if clean_inner:
                    out[str(ukey)] = clean_inner
    return out


def apply_ruleset_deck_filter(deck: List[Union[str, int]], ruleset: str) -> List[Union[str, int]]:
    if ruleset != "no_ubers":
        return list(deck)
    out = []
    for k in deck:
        sp = BUILTIN_UNIT if k == BUILTIN_UNIT_KEY else CAT_REGISTRY.get(k)
        if sp and sp.get("rarity") in ("uber_rare", "legend_rare", "builtin"):
            continue
        out.append(k)
    if not out:
        out = ["cat_000_s", "cat_001_s", "cat_018_s", "cat_037_s", "cat_041_s"]
    return out[:10]


def serialize_rig_to_dict(base_dir: str, code: str, url_prefix: str = "/assets/") -> Optional[Dict[str, Any]]:
    """Serializes a PONOS `.imgcut` + `.mamodel` + `.maanim` skeletal rig into compact JSON for HTML5 Canvas."""
    png_p = os.path.join(base_dir, f"{code}.png")
    cut_p = os.path.join(base_dir, f"{code}_tw.imgcut")
    if not os.path.isfile(cut_p):
        cut_p = os.path.join(base_dir, f"{code}.imgcut")
    model_p = os.path.join(base_dir, f"{code}.mamodel")
    if not (os.path.isfile(png_p) and os.path.isfile(cut_p) and os.path.isfile(model_p)):
        return None

    try:
        imgcut = PonosImgcut(cut_p)
        mamodel = PonosMamodel(model_p)
        cuts_list = []
        max_cut_id = max(imgcut.cuts.keys()) if imgcut.cuts else -1
        for cid in range(max_cut_id + 1):
            c = imgcut.cuts.get(cid)
            if c:
                cuts_list.append([c.x, c.y, c.w, c.h])
            else:
                cuts_list.append([0, 0, 0, 0])

        parts_list = []
        for p in mamodel.parts:
            parts_list.append([
                p.index, p.parent_id, p.unit_id, p.cut_id, p.z_depth,
                p.x, p.y, p.pivot_x, p.pivot_y, p.scale_x, p.scale_y,
                p.rotation, p.alpha, p.glow
            ])

        anims_dict = {}
        for anim_name, suffix in [("walk", "00"), ("idle", "01"), ("attack", "02"), ("kb", "03")]:
            ap = os.path.join(base_dir, f"{code}{suffix}.maanim")
            if os.path.isfile(ap):
                ma = PonosMaanim(ap)
                tracks = []
                for tr in ma.tracks:
                    kfs = [[kf.frame, kf.value, kf.ease_mode, kf.ease_power] for kf in tr.keyframes]
                    if kfs:
                        tracks.append({
                            "part": tr.part_id,
                            "mod": tr.mod_type,
                            "loop": tr.loop,
                            "kfs": kfs,
                        })
                anims_dict[anim_name] = {
                    "max_frame": ma.max_frame,
                    "tracks": tracks,
                }

        return {
            "code": code,
            "png": f"{url_prefix}{code}.png",
            "is_enemy": ("_e" in code.lower()),
            "cuts": cuts_list,
            "model": {
                "scale_unit": mamodel.scale_unit,
                "angle_unit": mamodel.angle_unit,
                "alpha_unit": mamodel.alpha_unit,
                "ints": mamodel.ints,
                "parts": parts_list,
            },
            "anims": anims_dict,
        }
    except Exception as e:
        print(f"[!] Failed to serialize rig {code}: {e}")
        return None


def serialize_skill_rig_to_dict(
    base_dir: str,
    code: str,
    model_file: str,
    cut_file: str,
    png_file: str,
    anim_files: Dict[str, str],
    url_prefix: str = "/assets/",
    strip_ints: bool = True,
) -> Optional[Dict[str, Any]]:
    """Serializes an official PONOS skill effect (.imgcut + .mamodel + .maanim) into JSON."""
    imgcut_p = os.path.join(base_dir, cut_file)
    mamodel_p = os.path.join(base_dir, model_file)
    png_p = os.path.join(base_dir, png_file)
    if not (os.path.isfile(imgcut_p) and os.path.isfile(mamodel_p) and os.path.isfile(png_p)):
        return None
    try:
        imgcut = PonosImgcut(imgcut_p)
        mamodel = PonosMamodel(mamodel_p)
        max_cid = max(imgcut.cuts.keys()) if imgcut.cuts else -1
        cuts_list = []
        for cid in range(max_cid + 1):
            c = imgcut.cuts.get(cid)
            cuts_list.append([c.x, c.y, c.w, c.h] if c else [0, 0, 0, 0])
        parts_list = [
            [
                p.index, p.parent_id, p.unit_id, p.cut_id, p.z_depth,
                p.x, p.y, p.pivot_x, p.pivot_y, p.scale_x, p.scale_y,
                p.rotation, p.alpha, p.glow,
            ]
            for p in mamodel.parts
        ]
        anims_dict = {}
        for anim_name, anim_fn in anim_files.items():
            mp = os.path.join(base_dir, anim_fn)
            if os.path.isfile(mp):
                ma = PonosMaanim(mp)
                tracks = []
                for tr in ma.tracks:
                    kfs = [[kf.frame, kf.value, kf.ease_mode, kf.ease_power] for kf in tr.keyframes]
                    if kfs:
                        tracks.append({"part": tr.part_id, "mod": tr.mod_type, "loop": tr.loop, "kfs": kfs})
                anims_dict[anim_name] = {"max_frame": ma.max_frame, "tracks": tracks}
        return {
            "code": code,
            "png": f"{url_prefix}{png_file}",
            "is_enemy": code.endswith("_e"),
            "cuts": cuts_list,
            "model": {
                "scale_unit": mamodel.scale_unit,
                "angle_unit": mamodel.angle_unit,
                "alpha_unit": mamodel.alpha_unit,
                "ints": [] if strip_ints else mamodel.ints,
                "parts": parts_list,
            },
            "anims": anims_dict,
        }
    except Exception as e:
        print(f"[!] Failed to serialize skill rig {code}: {e}")
        return None


class BattleRoom:
    """Represents an active Room identified by a Room Code (`房號`, e.g. '8492')."""

    def __init__(self, room_code: str, host_name: str = "P1 房主", vs_ai: bool = False, host_deck: Optional[List[str]] = None, cat_level: int = 30, host_talent_overrides: Optional[Dict[str, List[int]]] = None, stage_bg: str = "bg000", stage_length: int = 5200, host_cannon_type: str = "normal", host_cat_levels: Optional[Dict[str, int]] = None, rich_cat: bool = False, host_talent_orbs: Optional[Dict[str, Dict[str, Any]]] = None, sniper_cat: bool = False, require_ready: bool = False, pvp_trait_mode: str = "all_traits", pvp_ruleset: str = "max", cannon_level: int = 30, host_castle_style: Optional[Dict[str, str]] = None, host_talent_levels: Optional[Dict[str, Any]] = None, host_base_levels: Optional[Dict[str, Any]] = None, host_treasures: Optional[Dict[str, Any]] = None):
        self.room_code = room_code
        self.host_name = host_name
        self.guest_name = "AI 電腦對手" if vs_ai else ""
        self.host_token = secrets.token_urlsafe(24)
        self.guest_token = ""
        self.vs_ai = vs_ai
        self.cat_level = max(1, min(50, int(cat_level or 30)))
        self.created_at = time.time()
        self.last_active = time.time()
        self.lock = threading.Lock()
        self.frame_cond = threading.Condition(self.lock)

        self.pvp_trait_mode: str = pvp_trait_mode if pvp_trait_mode in VALID_PVP_TRAIT_MODES else "all_traits"
        self.pvp_ruleset: str = pvp_ruleset if pvp_ruleset in VALID_PVP_RULESETS else "max"
        self.cannon_level: int = max(1, min(30, int(cannon_level or 30)))
        self.p1_base_levels: Dict[str, int] = normalize_base_levels(host_base_levels, self.cannon_level if (not isinstance(host_base_levels, dict) or "cannon_power" not in host_base_levels) else None)
        self.p2_base_levels: Dict[str, int] = normalize_base_levels(None, self.cannon_level)
        self.p1_treasures: Dict[str, Any] = normalize_treasures(host_treasures)
        self.p2_treasures: Dict[str, Any] = normalize_treasures(None)
        self.p1_deck = filter_room_deck(host_deck, self.host_name) or list(DEFAULT_PVP_DECK)
        self.p2_deck = self._build_diverse_ai_deck(self.pvp_ruleset) if vs_ai else list(DEFAULT_PVP_DECK)
        self.p1_talent_overrides: Dict[str, List[int]] = dict(host_talent_overrides or {})
        self.p2_talent_overrides: Dict[str, List[int]] = {}
        self.p1_talent_levels: Dict[str, Dict[int, int]] = normalize_talent_levels(host_talent_levels)
        self.p2_talent_levels: Dict[str, Dict[int, int]] = {}
        self.stage_bg: str = stage_bg if stage_bg in VALID_BG_IDS else "bg000"
        self.stage_length: int = max(3000, min(7000, int(stage_length or 5200)))
        self.p1_cannon_type: str = host_cannon_type if host_cannon_type in VALID_CANNON_TYPES else "normal"
        self.p2_cannon_type: str = "normal"
        self.p1_castle_style: Dict[str, str] = normalize_castle_style(host_castle_style, self.p1_cannon_type)
        self.p2_castle_style: Dict[str, str] = normalize_castle_style(None, self.p2_cannon_type)
        self.p1_cat_levels: Dict[str, int] = {str(k): max(1, int(v)) for k, v in (host_cat_levels or {}).items() if isinstance(v, (int, float))}
        self.p2_cat_levels: Dict[str, int] = {}
        self.p1_talent_orbs: Dict[str, Dict[str, Any]] = {str(k): dict(v) for k, v in (host_talent_orbs or {}).items() if isinstance(v, dict)}
        self.p2_talent_orbs: Dict[str, Dict[str, Any]] = {}
        self.rich_cat: bool = bool(rich_cat)
        self.sniper_cat: bool = bool(sniper_cat)
        self.require_ready: bool = bool(require_ready)
        self.status = "PLAYING" if vs_ai else "WAITING"  # WAITING -> PLAYING -> FINISHED
        self.speed_mult: float = 1.0  # 1.0 = authentic 30 FPS speed (supports 0.5, 0.75, 1.0, 1.5, 2.0)
        self._frame_accum: float = 0.0
        self.sim: Optional[BattleSimulation] = None
        self.event_log_id = 0
        self.recent_events: List[Dict[str, Any]] = []  # each item: {"id": int, "frame": int, "ev": dict}
        self.ready_flags: Dict[int, bool] = {TEAM_CAT: False, TEAM_ENEMY: False}
        self.chat_seq = 0
        self.chat_log: List[Dict[str, Any]] = []
        self._reset_match_stats()

        if vs_ai:
            self._init_simulation()

    @staticmethod
    def _build_diverse_ai_deck(ruleset: str = "max") -> List[str]:
        """Builds a balanced, varied 10-cat final-form AI deck from all official cats."""
        meatshields = [k for k in FINAL_CAT_KEYS if CAT_REGISTRY[k].get("cost", 999) <= 200]
        mids = [k for k in FINAL_CAT_KEYS if 200 < CAT_REGISTRY[k].get("cost", 0) <= 1000 and CAT_REGISTRY[k].get("rarity") in ("normal", "ex", "rare", "super_rare")]
        ubers = [k for k in FINAL_CAT_KEYS if CAT_REGISTRY[k].get("rarity") == "uber_rare"]
        legends = [k for k in FINAL_CAT_KEYS if CAT_REGISTRY[k].get("rarity") == "legend_rare"]
        deck: List[str] = ["cat_000_s", "cat_001_s"]
        pools = ((meatshields, 2), (mids, 6)) if ruleset == "no_ubers" else ((meatshields, 1), (mids, 3), (ubers, 3), (legends, 1))
        for pool, cnt in pools:
            cands = [k for k in pool if k not in deck]
            random.shuffle(cands)
            deck.extend(cands[:cnt])
        return deck[:10]

    def _init_simulation(self):
        stg = {
            "name": f"房號 {self.room_code} 聯機對戰",
            "length": self.stage_length,
            "waves": [],
        }
        p1_eff_deck = apply_ruleset_deck_filter(self.p1_deck, self.pvp_ruleset)
        p2_eff_deck = apply_ruleset_deck_filter(self.p2_deck, self.pvp_ruleset)
        self.sim = BattleSimulation(
            stage_config=stg,
            deck=resolve_room_deck(p1_eff_deck),
            pvp_mode=True,
            p2_deck=resolve_room_deck(p2_eff_deck),
            treasures=self.p1_treasures,
            p2_treasures=self.p2_treasures,
            base_levels=dict(self.p1_base_levels),
            p2_base_levels=dict(self.p2_base_levels),
            cannon_types={TEAM_CAT: self.p1_cannon_type, TEAM_ENEMY: self.p2_cannon_type},
            pvp_trait_mode=self.pvp_trait_mode,
            castle_styles={TEAM_CAT: dict(self.p1_castle_style), TEAM_ENEMY: dict(self.p2_castle_style)},
            cannon_levels={TEAM_CAT: int(self.p1_base_levels.get("cannon_power", self.cannon_level)), TEAM_ENEMY: int(self.p2_base_levels.get("cannon_power", self.cannon_level))},
            rng_seed=int(time.time() * 1000) & 0x7FFFFFFF,
        )
        # Fixed authentic per-unit MAX level from unitbuy.csv (or fair_30 / no_talents ruleset)
        self.sim.deployer.cat_levels["__max__"] = True
        self.sim.p2_deployer.cat_levels["__max__"] = True
        self.sim.deployer.cat_levels.update(self.p1_cat_levels)
        self.sim.p2_deployer.cat_levels.update(self.p2_cat_levels)
        if self.pvp_ruleset == "fair_30":
            self.sim.deployer.level_cap = 30
            self.sim.p2_deployer.level_cap = 30
        elif self.pvp_ruleset == "no_talents":
            self.sim.deployer.talents_enabled = False
            self.sim.p2_deployer.talents_enabled = False
        self.sim.deployer.talent_overrides = dict(self.p1_talent_overrides)
        self.sim.p2_deployer.talent_overrides = dict(self.p2_talent_overrides)
        self.sim.deployer.talent_levels = {k: dict(v) for k, v in self.p1_talent_levels.items()}
        self.sim.p2_deployer.talent_levels = {k: dict(v) for k, v in self.p2_talent_levels.items()}
        self.sim.deployer.talent_orbs = dict(self.p1_talent_orbs)
        self.sim.p2_deployer.talent_orbs = dict(self.p2_talent_orbs)
        if hasattr(self.sim, "recalculate_team_bonuses"):
            self.sim.recalculate_team_bonuses(TEAM_CAT)
            self.sim.recalculate_team_bonuses(TEAM_ENEMY)
        if self.rich_cat:
            # Rich Cat (土豪貓): start both sides at Worker Cat Lv.8 (+ preserve Initial Money Nyancombos!)
            for w in (self.sim.wallet, self.sim.p2_wallet):
                w.level = 8
                w._update_level_stats()
                w.add_money(500)
        else:
            # Standard authentic starting wallet (100 base + Initial Money Nyancombos)
            self.sim.wallet.add_money(100)
            self.sim.p2_wallet.add_money(100)
        if self.sniper_cat:
            self.sim.sniper_enabled[TEAM_CAT] = True
            self.sim.sniper_enabled[TEAM_ENEMY] = True
        self._reset_match_stats()
        self._frame_accum = 0.0
        self.status = "PLAYING"

    def _reset_match_stats(self):
        self.match_stats: Dict[int, Dict[str, Any]] = {
            TEAM_CAT: {"spawns": 0, "damage": 0, "kills": 0, "unit_stats": {}},
            TEAM_ENEMY: {"spawns": 0, "damage": 0, "kills": 0, "unit_stats": {}},
        }

    def _record_match_event(self, ev: Dict[str, Any]):
        etype = ev.get("type")
        if etype == "spawn":
            t = ev.get("team")
            if t in (TEAM_CAT, TEAM_ENEMY):
                rec = self.match_stats[t]
                rec["spawns"] += 1
                ukey = str(ev.get("key") or ev.get("name") or "unit")
                uname = str(ev.get("name") or ukey)
                u_entry = rec["unit_stats"].get(ukey)
                if u_entry is None:
                    u_entry = {"key": ukey, "name": uname, "spawns": 0, "damage": 0}
                    rec["unit_stats"][ukey] = u_entry
                u_entry["spawns"] += 1
        elif etype == "damage":
            atk_team = ev.get("attacker_team")
            if atk_team not in (TEAM_CAT, TEAM_ENEMY):
                tgt_team = ev.get("team")
                if tgt_team in (TEAM_CAT, TEAM_ENEMY):
                    atk_team = 1 - tgt_team
            if atk_team in (TEAM_CAT, TEAM_ENEMY):
                dmg = max(0, int(ev.get("damage", 0)))
                rec = self.match_stats[atk_team]
                rec["damage"] += dmg
                ukey = str(ev.get("attacker_key") or "")
                uname = str(ev.get("attacker_name") or "")
                if ukey and ukey != "__cannon__" and uname:
                    u_entry = rec["unit_stats"].get(ukey)
                    if u_entry is None:
                        u_entry = {"key": ukey, "name": uname, "spawns": 0, "damage": 0}
                        rec["unit_stats"][ukey] = u_entry
                    u_entry["damage"] += dmg
        elif etype == "death":
            tgt_team = ev.get("team")
            if tgt_team in (TEAM_CAT, TEAM_ENEMY):
                self.match_stats[1 - tgt_team]["kills"] += 1

    def join_guest(self, guest_name: str = "P2 挑戰者", guest_deck: Optional[List[str]] = None, guest_talent_overrides: Optional[Dict[str, List[int]]] = None, guest_cannon_type: str = "normal", guest_cat_levels: Optional[Dict[str, int]] = None, guest_talent_orbs: Optional[Dict[str, Dict[str, Any]]] = None, guest_castle_style: Optional[Dict[str, str]] = None, guest_talent_levels: Optional[Dict[str, Any]] = None, guest_base_levels: Optional[Dict[str, Any]] = None, guest_treasures: Optional[Dict[str, Any]] = None) -> Optional[str]:
        with self.lock:
            if not self.vs_ai and bool(self.guest_token):
                return None
            self.guest_name = guest_name or "P2 挑戰者"
            self.guest_token = secrets.token_urlsafe(24)
            self.p2_deck = filter_room_deck(guest_deck or self.p2_deck, self.guest_name) or list(DEFAULT_PVP_DECK)
            if isinstance(guest_talent_overrides, dict):
                self.p2_talent_overrides = dict(guest_talent_overrides)
            if isinstance(guest_talent_levels, dict):
                self.p2_talent_levels = normalize_talent_levels(guest_talent_levels)
            self.p2_cannon_type = guest_cannon_type if guest_cannon_type in VALID_CANNON_TYPES else "normal"
            self.p2_castle_style = normalize_castle_style(guest_castle_style, self.p2_cannon_type)
            if isinstance(guest_base_levels, dict):
                self.p2_base_levels = normalize_base_levels(guest_base_levels)
            else:
                self.p2_base_levels = normalize_base_levels(None, self.cannon_level)
            if isinstance(guest_treasures, dict):
                self.p2_treasures = normalize_treasures(guest_treasures)
            if isinstance(guest_cat_levels, dict):
                self.p2_cat_levels = {str(k): max(1, int(v)) for k, v in guest_cat_levels.items() if isinstance(v, (int, float))}
            if isinstance(guest_talent_orbs, dict):
                self.p2_talent_orbs = {str(k): dict(v) for k, v in guest_talent_orbs.items() if isinstance(v, dict)}
            self.vs_ai = False
            self._init_simulation()
            self.ready_flags = {TEAM_CAT: not self.require_ready, TEAM_ENEMY: not self.require_ready}
            self.status = "READY" if self.require_ready else "PLAYING"
            self.last_active = time.time()
            self.frame_cond.notify_all()
            return self.guest_token

    def apply_action(self, team: int, action: str, payload: Any = None, player_token: str = "") -> bool:
        with self.lock:
            self.last_active = time.time()
            raw_team = int(team)
            if action == "CHAT":
                text = ""
                sender = "觀眾" if raw_team < 0 else (self.host_name if raw_team == TEAM_CAT else self.guest_name)
                if isinstance(payload, dict):
                    text = str(payload.get("text", "")).strip()
                    if payload.get("sender") and raw_team < 0:
                        sender = str(payload.get("sender")).strip()[:16] or "觀眾"
                elif isinstance(payload, str):
                    text = payload.strip()
                text = text[:60]
                if not text:
                    return False
                self.chat_seq += 1
                self.chat_log.append({
                    "id": self.chat_seq,
                    "team": raw_team,
                    "sender": sender or "玩家",
                    "text": text,
                })
                if len(self.chat_log) > 20:
                    self.chat_log = self.chat_log[-20:]
                self.frame_cond.notify_all()
                return True
            if raw_team < 0:
                return False  # Spectators cannot control units, wallet, cannon, or settings
            team_id = TEAM_CAT if raw_team == TEAM_CAT else TEAM_ENEMY
            player_name, token, deck = (
                (self.host_name, self.host_token, self.p1_deck)
                if team_id == TEAM_CAT else (self.guest_name, self.guest_token, self.p2_deck)
            )
            if not token or player_token != token:
                return False
            can_use_builtin = player_name == BUILTIN_PLAYER_NAME and player_token == token
            if action == "TOGGLE_READY":
                self.ready_flags[team_id] = not self.ready_flags.get(team_id, False)
                if self.status == "READY" and self.ready_flags.get(TEAM_CAT) and self.ready_flags.get(TEAM_ENEMY):
                    self.status = "PLAYING"
                self.frame_cond.notify_all()
                return True
            if action == "REMATCH":
                if self.vs_ai:
                    self.p2_deck = self._build_diverse_ai_deck(self.pvp_ruleset)
                self._init_simulation()
                if not self.vs_ai and self.require_ready:
                    self.ready_flags = {TEAM_CAT: (team_id == TEAM_CAT), TEAM_ENEMY: (team_id == TEAM_ENEMY)}
                    self.status = "READY"
                self.frame_cond.notify_all()
                return True
            if action == "UPDATE_DECK":
                if isinstance(payload, list) and len(payload) > 0:
                    if not can_use_builtin and (BUILTIN_UNIT_KEY in payload or BUILTIN_UNIT_KEY in deck):
                        return False
                    clean_deck = filter_room_deck(payload, player_name)
                    if not clean_deck:
                        return False
                    if team_id == TEAM_CAT:
                        self.p1_deck = clean_deck
                    else:
                        self.p2_deck = clean_deck
                    if self.sim is not None and team_id in self.sim.deployers:
                        eff_deck = apply_ruleset_deck_filter(clean_deck, self.pvp_ruleset)
                        self.sim.deployers[team_id].set_deck(resolve_room_deck(eff_deck))
                        if hasattr(self.sim, "recalculate_team_bonuses"):
                            self.sim.recalculate_team_bonuses(team_id)
                    self.frame_cond.notify_all()
                    return True
                return False
            if action == "UPDATE_TALENTS":
                if isinstance(payload, dict):
                    clean_ov = {str(k): [int(i) for i in v] for k, v in payload.items() if isinstance(v, list)}
                    if team_id == TEAM_CAT:
                        self.p1_talent_overrides = clean_ov
                    else:
                        self.p2_talent_overrides = clean_ov
                    if self.sim is not None and team_id in self.sim.deployers:
                        self.sim.deployers[team_id].talent_overrides = dict(clean_ov)
                        if hasattr(self.sim, "recalculate_team_bonuses"):
                            self.sim.recalculate_team_bonuses(team_id)
                    self.frame_cond.notify_all()
                    return True
                return False
            if action == "UPDATE_TALENT_LEVELS":
                if isinstance(payload, dict):
                    clean_tlv = normalize_talent_levels(payload)
                    if team_id == TEAM_CAT:
                        self.p1_talent_levels = clean_tlv
                    else:
                        self.p2_talent_levels = clean_tlv
                    if self.sim is not None and team_id in self.sim.deployers:
                        self.sim.deployers[team_id].talent_levels = {k: dict(v) for k, v in clean_tlv.items()}
                        if hasattr(self.sim, "recalculate_team_bonuses"):
                            self.sim.recalculate_team_bonuses(team_id)
                    self.frame_cond.notify_all()
                    return True
                return False
            if action == "UPDATE_BASE_CONFIG":
                if isinstance(payload, dict):
                    if isinstance(payload.get("base_levels"), dict):
                        norm_b = normalize_base_levels(payload["base_levels"])
                        if team_id == TEAM_CAT:
                            self.p1_base_levels = norm_b
                        else:
                            self.p2_base_levels = norm_b
                    if isinstance(payload.get("treasures"), dict):
                        norm_t = normalize_treasures(payload["treasures"])
                        if team_id == TEAM_CAT:
                            self.p1_treasures = norm_t
                        else:
                            self.p2_treasures = norm_t
                    if self.status in ("WAITING", "READY") and self.sim is not None:
                        prev_status = self.status
                        prev_ready = dict(self.ready_flags)
                        self._init_simulation()
                        self.status = prev_status
                        self.ready_flags = prev_ready
                    self.frame_cond.notify_all()
                    return True
                return False
            if action == "SET_SPEED":
                try:
                    val = float(payload)
                    if val in (0.5, 0.75, 1.0, 1.5, 2.0):
                        self.speed_mult = val
                        self.frame_cond.notify_all()
                        return True
                except Exception:
                    pass
                return False
            if action == "SET_LEVEL":
                # Web PvP locks all official units to their authentic per-unit MAX level
                if self.sim is not None:
                    self.sim.deployer.cat_levels["__max__"] = True
                    self.sim.p2_deployer.cat_levels["__max__"] = True
                self.frame_cond.notify_all()
                return True
            if action == "UPDATE_CANNON":
                ctype = str(payload or "normal").strip()
                if ctype in VALID_CANNON_TYPES:
                    if team_id == TEAM_CAT:
                        self.p1_cannon_type = ctype
                    else:
                        self.p2_cannon_type = ctype
                    if self.sim is not None:
                        self.sim.cannon_types[team_id] = ctype
                        if hasattr(self.sim, "recalculate_team_bonuses"):
                            self.sim.recalculate_team_bonuses(team_id)
                    self.frame_cond.notify_all()
                    return True
                return False
            if action == "UPDATE_CASTLE_STYLE":
                if isinstance(payload, dict):
                    fallback_c = self.p1_cannon_type if team_id == TEAM_CAT else self.p2_cannon_type
                    norm_style = normalize_castle_style(payload, fallback_c)
                    if team_id == TEAM_CAT:
                        self.p1_castle_style = norm_style
                    else:
                        self.p2_castle_style = norm_style
                    if self.sim is not None and hasattr(self.sim, "castle_styles"):
                        self.sim.castle_styles[team_id] = dict(norm_style)
                    self.frame_cond.notify_all()
                    return True
                return False
            if action == "UPDATE_CAT_LEVELS":
                if isinstance(payload, dict):
                    clean_lvs = {str(k): max(1, int(v)) for k, v in payload.items() if isinstance(v, (int, float))}
                    if team_id == TEAM_CAT:
                        self.p1_cat_levels = clean_lvs
                    else:
                        self.p2_cat_levels = clean_lvs
                    if self.sim is not None and team_id in self.sim.deployers:
                        d_lvs = {"__max__": True}
                        d_lvs.update(clean_lvs)
                        self.sim.deployers[team_id].cat_levels = d_lvs
                    self.frame_cond.notify_all()
                    return True
                return False
            if action == "UPDATE_ORBS":
                if isinstance(payload, dict):
                    clean_orbs = {str(k): dict(v) for k, v in payload.items() if isinstance(v, dict) and v.get("effect")}
                    if team_id == TEAM_CAT:
                        self.p1_talent_orbs = clean_orbs
                    else:
                        self.p2_talent_orbs = clean_orbs
                    if self.sim is not None and team_id in self.sim.deployers:
                        self.sim.deployers[team_id].talent_orbs = dict(clean_orbs)
                    self.frame_cond.notify_all()
                    return True
                return False
            if action == "UPDATE_STAGE":
                if isinstance(payload, dict):
                    changed_len = False
                    bg_id = payload.get("stage_bg")
                    if isinstance(bg_id, str) and bg_id in VALID_BG_IDS:
                        self.stage_bg = bg_id
                    if "stage_length" in payload:
                        try:
                            new_len = max(3000, min(7000, int(payload["stage_length"])))
                            if new_len != self.stage_length:
                                self.stage_length = new_len
                                changed_len = True
                        except Exception:
                            pass
                    if changed_len and payload.get("restart"):
                        self._init_simulation()
                    self.frame_cond.notify_all()
                    return True
                return False
            if self.sim is None or self.sim.game_over or self.status != "PLAYING":
                return False
            res = False
            if action == "SPAWN_UNIT":
                slot_idx = int(payload)
                if 0 <= slot_idx < len(deck) and deck[slot_idx] == BUILTIN_UNIT_KEY and not can_use_builtin:
                    return False
                res = self.sim.deploy_unit(team_id, slot_idx)
            elif action == "UPGRADE_WORKER":
                res = self.sim.wallets[team_id].upgrade_worker()
            elif action == "FIRE_CANNON":
                res = self.sim.fire_cannon(team_id)
            elif action == "TOGGLE_SNIPER":
                cur = bool(self.sim.sniper_enabled.get(team_id, False))
                self.sim.sniper_enabled[team_id] = not cur
                res = True
            elif action == "SPAWN_CUSTOM":
                if isinstance(payload, str) and payload != BUILTIN_UNIT_KEY:
                    res = self.sim.spawn_custom_unit(payload, team=team_id) is not None
            if res:
                self.frame_cond.notify_all()
            return res

    def _serialize_team_stats(self, t_id: int) -> Dict[str, Any]:
        rec = self.match_stats.get(t_id, {})
        unit_stats = rec.get("unit_stats", {})
        mvp = None
        if unit_stats:
            top = max(unit_stats.values(), key=lambda x: (x["damage"], x["spawns"]))
            if top["damage"] > 0 or top["spawns"] > 0:
                mvp = dict(top)
        return {
            "spawns": int(rec.get("spawns", 0)),
            "damage": int(rec.get("damage", 0)),
            "kills": int(rec.get("kills", 0)),
            "mvp": mvp,
        }

    def _update_ai(self):
        """Tactical Battle Cats PvP AI with frontline distance and threat assessment."""
        w2 = self.sim.p2_wallet
        d2 = self.sim.deployers[TEAM_ENEMY]
        my_castle_x = self.sim.get_castle(TEAM_ENEMY).pos_x  # 120

        # 1. Frontline threat assessment
        opp_units = [u for u in self.sim.units[TEAM_CAT] if u is not None and u.is_alive and not getattr(u, 'is_burrowing', False)]
        closest_opp_x = min([u.pos_x for u in opp_units]) if opp_units else self.sim.battlefield_length
        threat_dist = closest_opp_x - my_castle_x  # Distance of closest enemy from our castle (120)

        # 2. Strategic Cat Cannon: fire when charged and enemies are within range
        if self.sim.is_cannon_ready(TEAM_ENEMY):
            c_range = self.sim.cannon_ranges.get(TEAM_ENEMY, self.sim.cannon_range)
            enemies_in_cannon_range = [u for u in opp_units if u.pos_x <= (my_castle_x + c_range)]
            if enemies_in_cannon_range:
                # Fire if enemies threaten castle (< 700 DU), or cluster >= 2, or every 120 frames
                if threat_dist < 700 or len(enemies_in_cannon_range) >= 2 or self.sim.current_frame % 120 == 0:
                    self.sim.fire_cannon(TEAM_ENEMY)

        # 3. Worker Cat Economy investment: upgrade if frontline is safe or economy is strong
        if w2.level < 8 and w2.upgrade_cost is not None and w2.money >= w2.upgrade_cost:
            if threat_dist > 1000 or w2.money > (w2.upgrade_cost + 400):
                if self.sim.current_frame % 30 == 0:
                    w2.upgrade_worker()

        # 4. Tactical Deployment: Meatshields vs Heavy Attackers
        # Evaluates every 10 frames (~0.33s reaction window)
        if self.sim.current_frame % 10 == 0:
            affordable = [i for i in range(len(d2.deck_keys)) if d2.can_deploy(i, w2.money, has_free_slot=True)]
            if affordable:
                slot_costs = {i: (d2.get_slot_info(i) or {}).get("cost", 100) for i in affordable}
                meatshields = [i for i in affordable if slot_costs[i] <= 150]
                attackers = [i for i in affordable if slot_costs[i] > 150]

                if threat_dist < 800 and meatshields:
                    # Under pressure: prioritize cheap meatshield frontline
                    self.sim.deploy_unit(TEAM_ENEMY, random.choice(meatshields))
                elif attackers and (w2.money > 800 or threat_dist >= 800):
                    # Safe / well-funded: deploy highest-cost heavy attacker
                    attackers.sort(key=lambda i: slot_costs[i], reverse=True)
                    self.sim.deploy_unit(TEAM_ENEMY, attackers[0])
                elif meatshields:
                    self.sim.deploy_unit(TEAM_ENEMY, random.choice(meatshields))
                else:
                    self.sim.deploy_unit(TEAM_ENEMY, random.choice(affordable))

    def step_frame(self):
        with self.lock:
            if self.status != "PLAYING" or self.sim is None or self.sim.game_over:
                return
            self._frame_accum += self.speed_mult
            steps_to_run = int(self._frame_accum)
            if steps_to_run <= 0:
                return
            self._frame_accum -= steps_to_run

            for _ in range(steps_to_run):
                if self.sim.game_over:
                    break
                # If vs_ai, let AI control Team 1 (Left Castle) with frontline threat assessment
                if self.vs_ai:
                    self._update_ai()

                self.sim.step()
                evs = self.sim.consume_visual_events()
                for ev in evs:
                    self._record_match_event(ev)
                    self.event_log_id += 1
                    self.recent_events.append({
                        "id": self.event_log_id,
                        "frame": self.sim.current_frame,
                        "ev": ev,
                    })
            if len(self.recent_events) > 120:
                self.recent_events = self.recent_events[-120:]
            if self.sim.game_over:
                self.status = "FINISHED"
            self.frame_cond.notify_all()

    def serialize_state(self, since_event_id: int = 0) -> Dict[str, Any]:
        with self.lock:
            if self.sim is None:
                return {
                    "room_code": self.room_code,
                    "status": self.status,
                    "host_name": self.host_name,
                    "guest_name": self.guest_name,
                    "vs_ai": self.vs_ai,
                    "frame": 0,
                }

            sim = self.sim
            units_out = []
            for team_id in (TEAM_CAT, TEAM_ENEMY):
                for slot_idx in range(1, len(sim.units[team_id])):
                    u = sim.units[team_id][slot_idx]
                    if u is not None and (u.is_alive or getattr(u, "is_dying", False) or getattr(u, "is_corpse", False)):
                        # Determine rig code & anim state
                        rig_code = u.texture_code or u.spec.get("texture_code", "")
                        if not rig_code:
                            if team_id == TEAM_CAT:
                                cid = u.spec.get("id", 0)
                                rig_code = f"{int(cid):03d}_f" if isinstance(cid, int) else "000_f"
                            else:
                                eid = u.spec.get("enemy_code", 0)
                                rig_code = f"{int(eid):03d}_e" if isinstance(eid, int) else "000_e"

                        if getattr(u, "is_corpse", False):
                            anim_state = "corpse"
                        elif getattr(u, "is_burrowing", False):
                            anim_state = "burrow"
                        elif getattr(u, "is_warped", False):
                            anim_state = "warp"
                        elif u.is_in_knockback():
                            anim_state = "kb"
                        elif u.is_in_attack_anim():
                            anim_state = "attack"
                        elif not u.is_moving:
                            anim_state = "idle"
                        else:
                            anim_state = "walk"

                        units_out.append({
                            "id": f"{team_id}_{slot_idx}",
                            "team": team_id,
                            "slot": slot_idx,
                            "key": u.key,
                            "name": u.name,
                            "rig": rig_code,
                            "x": round(u.pos_x, 1),
                            "y": round(float(getattr(u, "kb_y", 0.0)), 1),
                            "hp": int(u.hp),
                            "max_hp": int(u.max_hp),
                            "anim": anim_state,
                            "af": round(float(getattr(u, "anim_frame", sim.current_frame)), 1),
                            "atk_id": int(getattr(u, "attack_cycle_id", 0)),
                            "spd": float(u.speed),
                            "kb_t": int(u.knockback_timer),
                            "kb_total": int(getattr(u, "kb_total_frames", 24)),
                            "frz": int(u.freeze_timer),
                            "slw": int(u.slow_timer),
                            "scale": float(u.spec.get("render_scale", UNIT_RENDER_SCALE)),
                            "tint": u.spec.get("tint_rgb"),
                            "custom": bool(u.spec.get("is_custom", False)),
                            "is_dying": bool(getattr(u, "is_dying", False)),
                            "burrow": bool(getattr(u, "is_burrowing", False)),
                            "corpse": bool(getattr(u, "is_corpse", False)),
                            "warped": bool(getattr(u, "is_warped", False)),
                            "shield": int(getattr(u, "aku_shield", 0)),
                            "barrier": int(getattr(u, "barrier", 0)),
                            "curse": int(getattr(u, "curse_timer", 0)),
                            "wkn": int(getattr(u, "weaken_timer", 0)),
                            "ddg": int(getattr(u, "dodge_timer", 0)),
                            "str_on": bool(
                                u.abilities.get("strengthen_hp_pct", 0) > 0
                                and u.hp > 0
                                and u.hp * 100 <= u.max_hp * u.abilities.get("strengthen_hp_pct", 0)
                                and int(getattr(u, "curse_timer", 0)) <= 0
                            ),
                        })
                        if u.spec.get("portrait"):
                            units_out[-1]["portrait"] = u.spec["portrait"]

            def serialize_team_hud(t_id: int) -> Dict[str, Any]:
                w = sim.wallets[t_id]
                d = sim.deployers[t_id]
                c_charge = sim.cannon_charge if t_id == TEAM_CAT else sim.p2_cannon_charge
                c_anim = sim.cannon_anim_timer.get(t_id, 0)
                cards = []
                for idx, k in enumerate(d.deck_keys):
                    raw_sp = d._lookup_spec(k) or {}
                    sp = d.get_slot_info(idx) or raw_sp
                    max_cd = max(1, int(d.max_cooldowns[idx] if idx < len(d.max_cooldowns) else raw_sp.get("cooldown_frames", 60)))
                    cur_cd = int(d.cooldowns[idx] if idx < len(d.cooldowns) else 0)
                    cards.append({
                        "slot": idx,
                        "key": str(raw_sp["key"]) if isinstance(k, dict) else str(k),
                        "name": raw_sp.get("name", sp.get("name", str(k))),
                        "cost": int(sp.get("cost", raw_sp.get("cost", 50))),
                        "cd": cur_cd,
                        "max_cd": max_cd,
                        "rig": raw_sp.get("texture_code", sp.get("texture_code", "000_f")),
                        "icon": raw_sp.get("icon_code", sp.get("icon_code", "uni000_f00")),
                        "rarity": str(raw_sp.get("rarity", sp.get("rarity", "normal"))),
                        "rarity_label": raw_sp.get("rarity_label", sp.get("rarity_label", "基本")),
                        "scale": float(raw_sp.get("render_scale", UNIT_RENDER_SCALE)),
                        "tint": raw_sp.get("tint_rgb"),
                        "custom": bool(raw_sp.get("is_custom", False)),
                        "conjure_ready": any(
                            u is not None and u.is_alive and u.deck_slot_idx == idx and getattr(u, "can_conjure", False)
                            for u in sim.units[t_id][1:]
                        ),
                        "conjure_locked": any(
                            u is not None and u.is_alive and u.deck_slot_idx == idx
                            and getattr(u, "spirit_id", 0) > 0 and not getattr(u, "can_conjure", False)
                            for u in sim.units[t_id][1:]
                        ),
                    })
                    if raw_sp.get("portrait"):
                        cards[-1]["portrait"] = raw_sp["portrait"]
                castle = sim.get_castle(t_id)
                c_style = (getattr(sim, "castle_styles", None) or {}).get(t_id) or (self.p1_castle_style if t_id == TEAM_CAT else self.p2_castle_style)
                return {
                    "money": int(w.money),
                    "max_money": int(w.max_money),
                    "worker_lv": int(w.level),
                    "worker_cost": int(w.upgrade_cost) if w.upgrade_cost is not None else None,
                    "cannon_charge": int(c_charge),
                    "cannon_max": int(sim.cannon_max_charge if t_id == TEAM_CAT else getattr(sim, "p2_cannon_max_charge", sim.cannon_max_charge)),
                    "cannon_anim": int(c_anim),
                    "castle_hp": int(castle.hp) if castle else 0,
                    "castle_max_hp": int(castle.max_hp) if castle else 1,
                    "castle_x": float(castle.pos_x) if castle else (700.0 if t_id == TEAM_ENEMY else float(sim.battlefield_length - 700.0)),
                    "cannon_range": float(sim.cannon_ranges.get(t_id, sim.cannon_range)),
                    "cannon_type": str(sim.cannon_types.get(t_id, "normal")),
                    "castle_style": dict(c_style),
                    "base_levels": dict(self.p1_base_levels if t_id == TEAM_CAT else self.p2_base_levels),
                    "treasures": dict(self.p1_treasures if t_id == TEAM_CAT else self.p2_treasures),
                    "sniper_on": bool(sim.sniper_enabled.get(t_id, False)),
                    "sniper_cd": int(sim.sniper_cooldown.get(t_id, 0)),
                    "stats": self._serialize_team_stats(t_id),
                    "cards": cards,
                }

            new_events = [item for item in self.recent_events if item["id"] > since_event_id]

            return {
                "room_code": self.room_code,
                "status": self.status,
                "host_name": self.host_name,
                "guest_name": self.guest_name,
                "vs_ai": self.vs_ai,
                "cat_level": self.cat_level,
                "speed_mult": self.speed_mult,
                "frame": sim.current_frame,
                "length": sim.battlefield_length,
                "stage_bg": self.stage_bg,
                "rich_cat": self.rich_cat,
                "pvp_trait_mode": self.pvp_trait_mode,
                "pvp_ruleset": self.pvp_ruleset,
                "cannon_level": self.cannon_level,
                "cannon_range": sim.cannon_range,
                "game_over": sim.game_over,
                "winner": sim.winner,
                "teams": {
                    "0": serialize_team_hud(TEAM_CAT),
                    "1": serialize_team_hud(TEAM_ENEMY),
                },
                "ready": {
                    "0": bool(self.ready_flags.get(TEAM_CAT, False)),
                    "1": bool(self.ready_flags.get(TEAM_ENEMY, False)),
                },
                "chat": list(self.chat_log[-8:]),
                "units": units_out,
                "events": new_events,
                "last_event_id": self.event_log_id,
            }


class RoomManager:
    """Manages all active rooms by Room Code (`房號`) and runs the 30 FPS simulation loop."""

    def __init__(self):
        self.rooms: Dict[str, BattleRoom] = {}
        self.lock = threading.Lock()
        self.rigs_cache: Dict[str, Any] = {}
        self._load_all_rigs()
        self.running = True
        self.thread = threading.Thread(target=self._tick_loop, daemon=True)
        self.thread.start()

    def get_or_load_rig(self, code: str) -> Optional[Dict[str, Any]]:
        if not code or ".." in code or "/" in code or "\\" in code:
            return None
        with self.lock:
            cached = self.rigs_cache.get(code)
        if cached is not None:
            return cached
        base_dir = ENEMY_186_DIR if code == "186_e" else ASSET_DIR
        r = serialize_rig_to_dict(base_dir, code, "/assets/")
        if r:
            with self.lock:
                self.rigs_cache[code] = r
        return r

    def _load_all_rigs(self):
        CustomUnitLoader.load_all()
        # Preload lightweight core + default deck rigs so startup & /api/bootstrap stay fast (<0.5s);
        # all other 800+ official final-form rigs are serialized & cached on demand via /api/rig.
        preload_codes = [
            "000_f", "000_s", "001_s", "002_s", "004_s",
            "010_s", "018_s", "024_s", "025_s",
            "031_s", "032_s", "033_s", "036_s", "037_s", "041_s", "042_s", "048_s",
            "455_s", "733_s",
        ]
        for code in preload_codes:
            self.get_or_load_rig(code)
        for eid in [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 18, 21, 22, 186]:
            self.get_or_load_rig(f"{eid:03d}_e")
        # Official PONOS skeletal effect rigs (Wave, Mini-Wave, Surge, Mini-Surge, Explosion, Wave-Stop)
        skill_fx_specs = [
            ("fx_wave", "skill_wave_attack.mamodel", "skill004.imgcut", "skill004.png", {"play": "skill_wave_attack.maanim"}),
            ("fx_wave_e", "skill_wave_attack_e.mamodel", "skill005.imgcut", "skill005.png", {"play": "skill_wave_attack_e.maanim"}),
            ("fx_miniwave", "skill_smallwave_attack.mamodel", "skill012.imgcut", "skill012.png", {"play": "skill_smallwave_attack.maanim"}),
            ("fx_miniwave_e", "skill_smallwave_attack_e.mamodel", "skill013.imgcut", "skill013.png", {"play": "skill_smallwave_attack_e.maanim"}),
            ("fx_surge", "skill_volcano.mamodel", "skill009.imgcut", "skill009.png", {"start": "skill_volcano00.maanim", "loop": "skill_volcano01.maanim", "end": "skill_volcano02.maanim"}),
            ("fx_surge_e", "skill_volcano_e.mamodel", "skill010.imgcut", "skill010.png", {"start": "skill_volcano00.maanim", "loop": "skill_volcano01.maanim", "end": "skill_volcano02.maanim"}),
            ("fx_minisurge", "skill_smallvolcano.mamodel", "skill015.imgcut", "skill015.png", {"start": "skill_smallvolcano00.maanim", "loop": "skill_smallvolcano01.maanim", "end": "skill_smallvolcano02.maanim"}),
            ("fx_minisurge_e", "skill_smallvolcano_e.mamodel", "skill016.imgcut", "skill016.png", {"start": "skill_smallvolcano_e00.maanim", "loop": "skill_smallvolcano_e01.maanim", "end": "skill_smallvolcano_e02.maanim"}),
            ("fx_explosion", "skill_explosion.mamodel", "skill021.imgcut", "skill021.png", {"start": "skill_explosion00.maanim", "blast": "skill_explosion01.maanim", "end": "skill_explosion02.maanim"}),
            ("fx_explosion_e", "skill_explosion_e.mamodel", "skill022.imgcut", "skill022.png", {"start": "skill_explosion00.maanim", "blast": "skill_explosion01.maanim", "end": "skill_explosion02.maanim"}),
            ("fx_wavestop", "skill_wave_stop.mamodel", "skill000.imgcut", "skill000.png", {"play": "skill_wave_stop.maanim"}),
            ("fx_wavestop_e", "skill_wave_stop_e.mamodel", "skill000.imgcut", "skill000.png", {"play": "skill_wave_stop_e.maanim"}),
            ("fx_cannon_pillar", "nyankoCastle_001_00_00.mamodel", "nyankoCastle_001_00_00.imgcut", "nyankoCastle_001_00_00.png", {"play": "nyankoCastle_001_00_00.maanim"}),
            ("fx_cannon_iron", "nyankoCastle_001_02_00.mamodel", "nyankoCastle_001_02_00.imgcut", "nyankoCastle_001_02_00.png", {"play": "nyankoCastle_001_02_00.maanim"}),
            ("fx_cannon_thunder", "nyankoCastle_001_03_00.mamodel", "nyankoCastle_001_03_00.imgcut", "nyankoCastle_001_03_00.png", {"play": "nyankoCastle_001_03_00.maanim"}),
            ("fx_cannon_thunder_hit", "nyankoCastle_001_03_01.mamodel", "nyankoCastle_001_03_00.imgcut", "nyankoCastle_001_03_00.png", {"play": "nyankoCastle_001_03_01.maanim"}),
            ("fx_cannon_water", "nyankoCastle_001_04_00.mamodel", "nyankoCastle_001_04_00.imgcut", "nyankoCastle_001_04_00.png", {"play": "nyankoCastle_001_04_00.maanim"}),
            ("fx_cannon_water_wave", "nyankoCastle_001_04_01.mamodel", "nyankoCastle_001_04_00.imgcut", "nyankoCastle_001_04_00.png", {"play": "nyankoCastle_001_04_01.maanim"}),
            ("fx_cannon_breaker", "nyankoCastle_001_06_00.mamodel", "nyankoCastle_001_06_00.imgcut", "nyankoCastle_001_06_00.png", {"play": "nyankoCastle_001_06_00.maanim"}),
            ("fx_cannon_breaker_blast", "nyankoCastle_001_06_01.mamodel", "nyankoCastle_001_06_00.imgcut", "nyankoCastle_001_06_00.png", {"play": "nyankoCastle_001_06_01.maanim"}),
            ("fx_cannon_curse", "nyankoCastle_001_07_00.mamodel", "nyankoCastle_001_07_00.imgcut", "nyankoCastle_001_07_00.png", {"play": "nyankoCastle_001_07_00.maanim"}),
            ("fx_skill_stop", "skill_stop.mamodel", "skill000.imgcut", "skill000.png", {"play": "skill_stop.maanim"}),
            ("fx_skill_slow", "skill_slow.mamodel", "skill000.imgcut", "skill000.png", {"play": "skill_slow.maanim"}),
            ("fx_skill_down", "skill_down.mamodel", "skill000.imgcut", "skill000.png", {"play": "skill_down.maanim"}),
            ("fx_skill_up", "skill_up.mamodel", "skill000.imgcut", "skill000.png", {"play": "skill_up.maanim"}),
            ("fx_skill_curse", "skill_curse.mamodel", "skill003.imgcut", "skill003.png", {"play": "skill_curse.maanim"}),
            ("fx_skill_savage", "skill_strong_attack.mamodel", "skill006.imgcut", "skill006.png", {"play": "skill_strong_attack.maanim"}),
            ("fx_skill_zk", "skill_zombie_strong.mamodel", "skill001.imgcut", "skill001.png", {"play": "skill_zombie_strong.maanim"}),
            ("fx_skill_barrier", "skill_barrier.mamodel", "skill002.imgcut", "skill002.png", {"during": "skill_barrier_during.maanim", "break": "skill_barrier_breaker.maanim", "destroy": "skill_barrier_destruction.maanim"}),
            ("fx_skill_demonshield", "skill_demonshield.mamodel", "skill014.imgcut", "skill014.png", {"idle": "skill_demonshield00.maanim", "hit": "skill_demonshield01.maanim", "break": "skill_demonshield_breaker.maanim", "destroy": "skill_demonshield_destruction.maanim", "revive": "skill_demonshield_revive.maanim"}),
            ("fx_skill_dodge", "skill_attack_invalid.mamodel", "skill007.imgcut", "skill007.png", {"play": "skill_attack_invalid.maanim"}),
            ("fx_skill_toxic", "skill_percentage_attack.mamodel", "skill008.imgcut", "skill008.png", {"play": "skill_percentage_attack.maanim"}),
            ("fx_skill_warp", "skill_warp.mamodel", "skill002.imgcut", "skill002.png", {"enter": "skill_warp_entrance.maanim", "exit": "skill_warp_exit.maanim"}),
            ("fx_cannon_holy", "nyankoCastle_001_05_00.mamodel", "nyankoCastle_001_05_00.imgcut", "nyankoCastle_001_05_00.png", {"play": "nyankoCastle_001_05_00.maanim"}),
            ("fx_cannon_holy_hit", "nyankoCastle_001_05_01.mamodel", "nyankoCastle_001_05_00.imgcut", "nyankoCastle_001_05_00.png", {"play": "nyankoCastle_001_05_01.maanim"}),
            ("fx_skill_conjure", "skill_demonsummon.mamodel", "skill017.imgcut", "skill017.png", {"play": "skill_demonsummon.maanim"}),
        ]
        for fx_code, m_fn, c_fn, p_fn, a_map in skill_fx_specs:
            r = serialize_skill_rig_to_dict(ASSET_DIR, fx_code, m_fn, c_fn, p_fn, a_map)
            if r:
                self.rigs_cache[fx_code] = r

    def create_room(self, custom_code: str = "", host_name: str = "P1 房主", vs_ai: bool = False, host_deck: Optional[List[str]] = None, cat_level: int = 30, host_talent_overrides: Optional[Dict[str, List[int]]] = None, stage_bg: str = "bg000", stage_length: int = 5200, host_cannon_type: str = "normal", host_cat_levels: Optional[Dict[str, int]] = None, rich_cat: bool = False, host_talent_orbs: Optional[Dict[str, Dict[str, Any]]] = None, sniper_cat: bool = False, require_ready: bool = False, pvp_trait_mode: str = "all_traits", pvp_ruleset: str = "max", cannon_level: int = 30, host_castle_style: Optional[Dict[str, str]] = None, host_talent_levels: Optional[Dict[str, Any]] = None, host_base_levels: Optional[Dict[str, Any]] = None, host_treasures: Optional[Dict[str, Any]] = None) -> BattleRoom:
        with self.lock:
            code = custom_code.strip()
            if not code:
                for _ in range(100):
                    cand = f"{random.randint(1000, 9999)}"
                    if cand not in self.rooms:
                        code = cand
                        break
                if not code:
                    code = "8888"
            room = BattleRoom(room_code=code, host_name=host_name, vs_ai=vs_ai, host_deck=host_deck, cat_level=cat_level, host_talent_overrides=host_talent_overrides, stage_bg=stage_bg, stage_length=stage_length, host_cannon_type=host_cannon_type, host_cat_levels=host_cat_levels, rich_cat=rich_cat, host_talent_orbs=host_talent_orbs, sniper_cat=sniper_cat, require_ready=require_ready, pvp_trait_mode=pvp_trait_mode, pvp_ruleset=pvp_ruleset, cannon_level=cannon_level, host_castle_style=host_castle_style, host_talent_levels=host_talent_levels, host_base_levels=host_base_levels, host_treasures=host_treasures)
            self.rooms[code] = room
            return room

    def get_room(self, room_code: str) -> Optional[BattleRoom]:
        with self.lock:
            return self.rooms.get(room_code.strip())

    def list_rooms(self) -> List[Dict[str, Any]]:
        with self.lock:
            out = []
            for code, rm in list(self.rooms.items()):
                out.append({
                    "room_code": code,
                    "host_name": rm.host_name,
                    "guest_name": rm.guest_name,
                    "status": rm.status,
                    "vs_ai": rm.vs_ai,
                })
            return out

    def _tick_loop(self):
        interval = 1.0 / 30.0
        next_tick = time.perf_counter()
        prune_ctr = 0
        while self.running:
            now = time.perf_counter()
            if now < next_tick:
                time.sleep(max(0.001, next_tick - now))
                continue
            next_tick += interval
            if now - next_tick > 0.15:
                next_tick = now + interval
            prune_ctr += 1
            if prune_ctr >= 300:
                prune_ctr = 0
                cutoff = time.time() - 1800.0
                with self.lock:
                    stale = [k for k, rm in self.rooms.items() if rm.last_active < cutoff]
                    for k in stale:
                        rm = self.rooms.pop(k, None)
                        if rm:
                            with rm.frame_cond:
                                rm.frame_cond.notify_all()
            with self.lock:
                active_rooms = list(self.rooms.values())
            for rm in active_rooms:
                try:
                    rm.step_frame()
                except Exception as e:
                    print(f"[!] Room {rm.room_code} step error: {e}")


ROOM_MGR: Optional[RoomManager] = None
PUBLIC_TUNNEL_URL: str = ""


def _start_cloudflare_tunnel(port: int):
    """Automatically launches a free Cloudflare HTTPS Quick Tunnel so the site is reachable from anywhere."""
    global PUBLIC_TUNNEL_URL
    cf_bin = shutil.which("cloudflared")
    if not cf_bin:
        cand = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "bin", "cloudflared.exe")
        if os.path.isfile(cand):
            cf_bin = cand
    if not cf_bin or not os.path.isfile(cf_bin):
        return
    try:
        proc = subprocess.Popen(
            [cf_bin, "tunnel", "--url", f"http://127.0.0.1:{port}", "--no-autoupdate"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="ignore",
        )
        url_pattern = re.compile(r"(https://[a-zA-Z0-9\-]+\.trycloudflare\.com)")
        for line in proc.stdout:
            m = url_pattern.search(line)
            if m:
                PUBLIC_TUNNEL_URL = m.group(1)
                print(f"[+] 外網公開網址已就緒 (任何電腦/手機皆可直接點開): {PUBLIC_TUNNEL_URL}", flush=True)
    except Exception as e:
        print(f"[!] Tunnel warning: {e}", flush=True)



class BattleCatsWebHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"; timeout = 15

    def log_message(self, format: str, *args):
        # Quiet standard request logs to keep terminal clean
        pass

    def _accepts_gzip(self) -> bool:
        return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

    def _send_json(self, data: Any, status: int = 200):
        raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        use_gz = len(raw) >= 1024 and self._accepts_gzip()
        if use_gz:
            raw = gzip.compress(raw, compresslevel=5)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if use_gz:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(raw)

    def _send_file(self, filepath: str, content_type: str):
        if not os.path.isfile(filepath):
            self.send_error(404, "File not found")
            return
        with open(filepath, "rb") as f:
            raw = f.read()
        is_media = content_type.startswith("image/") or content_type.startswith("audio/")
        use_gz = (not is_media) and len(raw) >= 1024 and self._accepts_gzip()
        if use_gz:
            raw = gzip.compress(raw, compresslevel=5)
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        if use_gz:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(raw)))
        if is_media:
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True

    def do_GET(self):
        global ROOM_MGR
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path in ("/", "/index.html"):
            return self._send_file(os.path.join(WEB_DIR, "index.html"), "text/html; charset=utf-8")

        if path.startswith("/web/"):
            rel = path[len("/web/"):]
            if ".." in rel or "/" in rel or "\\" in rel:
                self.send_error(403)
                return
            ext = os.path.splitext(rel)[1].lower()
            ctype = {
                ".js": "application/javascript; charset=utf-8",
                ".css": "text/css; charset=utf-8",
                ".html": "text/html; charset=utf-8",
                ".png": "image/png",
            }.get(ext, "application/octet-stream")
            return self._send_file(os.path.join(WEB_DIR, rel), ctype)

        if path.startswith("/assets/"):
            rel = path[len("/assets/"):]
            if ".." in rel or "/" in rel or "\\" in rel:
                self.send_error(403)
                return
            candidate = os.path.join(ASSET_DIR, rel)
            if not os.path.isfile(candidate) and rel == "186_e.png":
                candidate = os.path.join(ENEMY_186_DIR, "186_e.png")
            return self._send_file(candidate, "image/png")

        if path.startswith("/audio/"):
            rel = path[len("/audio/"):]
            if ".." in rel or "/" in rel or "\\" in rel:
                self.send_error(403)
                return
            audio_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "audio")
            candidate = os.path.join(audio_dir, rel)
            ctype = "audio/ogg" if rel.endswith(".ogg") else ("audio/wav" if rel.endswith(".wav") else "application/octet-stream")
            return self._send_file(candidate, ctype)

        if path == "/api/bootstrap":
            CustomUnitLoader.load_all()
            base_cats = []
            for k in FINAL_CAT_KEYS:
                sp = CAT_REGISTRY.get(k, {})
                if sp:
                    base_cats.append(_serialize_cat_spec(k, sp))
            return self._send_json({
                "lan_ip": get_local_ip(),
                "public_url": PUBLIC_TUNNEL_URL,
                "rigs": {
                    k: v for k, v in ROOM_MGR.rigs_cache.items()
                    if k.startswith("fx_") or k in ("000_f", "000_s", "001_s", "018_s", "037_s", "041_s", "032_s", "031_s", "024_s", "025_s", "455_s")
                },
                "base_cats": base_cats,
                "custom_units": CustomUnitLoader.export_all_specs(),
                "builtin_unit": {**BUILTIN_UNIT, "player_name": BUILTIN_PLAYER_NAME},
                "stage_bgs": STAGE_BG_CATALOG,
                "cannon_types": CANNON_TYPE_CATALOG,
                "castle_parts_catalog": CASTLE_PARTS_CATALOG,
                "pvp_rulesets": PVP_RULESETS,
                "pvp_trait_modes": PVP_TRAIT_MODES,
                "bgm_tracks": BGM_TRACKS,
                "talent_orbs_catalog": TALENT_ORB_CATALOG,
                "rooms": ROOM_MGR.list_rooms(),
            })

        if path == "/api/cat_forms":
            forms_out = []
            seen_keys = set()
            if "id" in qs and qs["id"][0].strip().isdigit():
                uid = int(qs["id"][0].strip())
                for fk in CAT_FORMS_BY_ID.get(uid, []):
                    sp = CAT_REGISTRY.get(fk)
                    if sp and fk not in seen_keys:
                        seen_keys.add(fk)
                        forms_out.append(_serialize_cat_spec(fk, sp))
            if "keys" in qs and qs["keys"][0]:
                for fk in [x.strip() for x in qs["keys"][0].split(",") if x.strip()]:
                    sp = CAT_REGISTRY.get(fk)
                    if sp and fk not in seen_keys and not sp.get("is_custom", False):
                        seen_keys.add(fk)
                        forms_out.append(_serialize_cat_spec(fk, sp))
            return self._send_json({"ok": True, "forms": forms_out})

        if path == "/api/combos/catalog":
            mgr = NyancomboManager.get_instance()
            final_by_uid = {}
            for fk in FINAL_CAT_KEYS:
                sp = CAT_REGISTRY.get(fk)
                if sp and isinstance(sp.get("id"), int):
                    final_by_uid[sp["id"]] = sp
            combos_out = []
            for rule in mgr.combos:
                req_units = []
                valid = True
                for req_uid, req_form in rule.units:
                    fkeys = CAT_FORMS_BY_ID.get(req_uid, [])
                    chosen = None
                    if fkeys and req_form < len(fkeys):
                        chosen = CAT_REGISTRY.get(fkeys[req_form])
                    if not chosen:
                        chosen = final_by_uid.get(req_uid)
                    if not chosen:
                        valid = False
                        break
                    req_units.append({
                        "key": chosen["key"],
                        "id": req_uid,
                        "name": chosen.get("name", chosen["key"]),
                        "icon": chosen.get("icon_code", ""),
                        "min_form": req_form,
                    })
                if valid and req_units:
                    combos_out.append({
                        "combo_id": rule.combo_id,
                        "name": rule.name,
                        "size": {0: "小", 1: "中", 2: "大"}.get(rule.size, "小"),
                        "size_idx": rule.size,
                        "effect_key": rule.effect_key,
                        "magnitude": rule.magnitude,
                        "units": req_units,
                    })
            return self._send_json({"ok": True, "combos": combos_out})

        if path == "/api/rig":
            codes = []
            if "code" in qs and qs["code"][0]:
                codes.append(qs["code"][0].strip())
            if "codes" in qs and qs["codes"][0]:
                codes.extend([c.strip() for c in qs["codes"][0].split(",") if c.strip()])
            rigs_out = {}
            for code in codes[:40]:
                rig = ROOM_MGR.get_or_load_rig(code)
                if rig:
                    rigs_out[code] = rig
            return self._send_json({"ok": True, "rigs": rigs_out})

        if path == "/api/room/list":
            return self._send_json({"rooms": ROOM_MGR.list_rooms(), "public_url": PUBLIC_TUNNEL_URL})

        if path == "/api/room/state":
            code = qs.get("room", [""])[0]
            since_id = int(qs.get("since", ["0"])[0])
            rm = ROOM_MGR.get_room(code)
            if rm is None:
                return self._send_json({"error": f"找不到房號 {code}"}, status=404)
            return self._send_json(rm.serialize_state(since_event_id=since_id))

        if path == "/api/room/stream":
            code = qs.get("room", [""])[0]
            rm = ROOM_MGR.get_room(code)
            if rm is None:
                self.send_error(404, "Room not found")
                return
            self.send_response(200)
            try:
                self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            except Exception:
                pass
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Connection", "keep-alive")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()

            last_ev_id = 0
            try:
                while ROOM_MGR.get_room(code) is rm:
                    state = rm.serialize_state(since_event_id=last_ev_id)
                    last_ev_id = state.get("last_event_id", last_ev_id)
                    payload = f"data: {json.dumps(state, ensure_ascii=False, separators=(',', ':'))}\n\n".encode("utf-8")
                    self.wfile.write(payload)
                    self.wfile.flush()
                    wait_sec = 0.05 if rm.status == "PLAYING" else 0.4
                    with rm.frame_cond:
                        rm.frame_cond.wait(timeout=wait_sec)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                self.close_connection = True
                return

        self.send_error(404, "Not found")

    def do_POST(self):
        global ROOM_MGR
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        length = int(self.headers.get("Content-Length", "0"))
        raw_body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw_body.decode("utf-8"))
        except Exception:
            body = {}

        if path == "/api/room/create":
            # Sync any custom units uploaded by Host
            custom_list = body.get("custom_units", [])
            if isinstance(custom_list, list) and custom_list:
                CustomUnitLoader.sync_specs_from_list(custom_list)
            room_code = str(body.get("room_code", "")).strip()
            host_name = str(body.get("player_name", "P1 房主")).strip() or "P1 房主"
            vs_ai = bool(body.get("vs_ai", False))
            deck = body.get("deck")
            cat_level = int(body.get("cat_level", 30) or 30)
            talent_ov = body.get("talent_overrides") if isinstance(body.get("talent_overrides"), dict) else None
            stage_bg = str(body.get("stage_bg", "bg000") or "bg000")
            stage_length = int(body.get("stage_length", 5200) or 5200)
            cannon_type = str(body.get("cannon_type", "normal") or "normal")
            cat_levels = body.get("cat_levels") if isinstance(body.get("cat_levels"), dict) else None
            talent_orbs = body.get("talent_orbs") if isinstance(body.get("talent_orbs"), dict) else None
            rich_cat = bool(body.get("rich_cat", False))
            sniper_cat = bool(body.get("sniper_cat", False))
            require_ready = bool(body.get("require_ready", False))
            pvp_trait_mode = str(body.get("pvp_trait_mode", "all_traits") or "all_traits")
            pvp_ruleset = str(body.get("pvp_ruleset", "max") or "max")
            cannon_level = int(body.get("cannon_level", 30) or 30)
            castle_style = body.get("castle_style") if isinstance(body.get("castle_style"), dict) else None
            talent_levels = body.get("talent_levels") if isinstance(body.get("talent_levels"), dict) else None
            base_levels = body.get("base_levels") if isinstance(body.get("base_levels"), dict) else None
            treasures = body.get("treasures") if isinstance(body.get("treasures"), dict) else None
            rm = ROOM_MGR.create_room(custom_code=room_code, host_name=host_name, vs_ai=vs_ai, host_deck=deck, cat_level=cat_level, host_talent_overrides=talent_ov, stage_bg=stage_bg, stage_length=stage_length, host_cannon_type=cannon_type, host_cat_levels=cat_levels, rich_cat=rich_cat, host_talent_orbs=talent_orbs, sniper_cat=sniper_cat, require_ready=require_ready, pvp_trait_mode=pvp_trait_mode, pvp_ruleset=pvp_ruleset, cannon_level=cannon_level, host_castle_style=castle_style, host_talent_levels=talent_levels, host_base_levels=base_levels, host_treasures=treasures)
            return self._send_json({
                "ok": True,
                "room_code": rm.room_code,
                "team": TEAM_CAT,
                "player_token": rm.host_token,
                "state": rm.serialize_state(),
            })

        if path == "/api/room/join":
            room_code = str(body.get("room_code", "")).strip()
            rm = ROOM_MGR.get_room(room_code)
            if rm is None:
                return self._send_json({"ok": False, "error": f"找不到房號「{room_code}」，請確認房號是否正確或先建立房間！"}, status=404)
            custom_list = body.get("custom_units", [])
            if isinstance(custom_list, list) and custom_list:
                CustomUnitLoader.sync_specs_from_list(custom_list)
            guest_name = str(body.get("player_name", "P2 挑戰者")).strip() or "P2 挑戰者"
            deck = body.get("deck")
            talent_ov = body.get("talent_overrides") if isinstance(body.get("talent_overrides"), dict) else None
            cannon_type = str(body.get("cannon_type", "normal") or "normal")
            cat_levels = body.get("cat_levels") if isinstance(body.get("cat_levels"), dict) else None
            talent_orbs = body.get("talent_orbs") if isinstance(body.get("talent_orbs"), dict) else None
            castle_style = body.get("castle_style") if isinstance(body.get("castle_style"), dict) else None
            talent_levels = body.get("talent_levels") if isinstance(body.get("talent_levels"), dict) else None
            base_levels = body.get("base_levels") if isinstance(body.get("base_levels"), dict) else None
            treasures = body.get("treasures") if isinstance(body.get("treasures"), dict) else None
            player_token = rm.join_guest(guest_name=guest_name, guest_deck=deck, guest_talent_overrides=talent_ov, guest_cannon_type=cannon_type, guest_cat_levels=cat_levels, guest_talent_orbs=talent_orbs, guest_castle_style=castle_style, guest_talent_levels=talent_levels, guest_base_levels=base_levels, guest_treasures=treasures)
            if player_token is None:
                return self._send_json({"ok": False, "error": f"房號「{room_code}」已有 2 位玩家，請改按「觀戰」！"}, status=409)
            return self._send_json({
                "ok": True,
                "room_code": rm.room_code,
                "team": TEAM_ENEMY,
                "player_token": player_token,
                "state": rm.serialize_state(),
            })

        if path == "/api/room/spectate":
            room_code = str(body.get("room_code", "")).strip()
            rm = ROOM_MGR.get_room(room_code)
            if rm is None:
                return self._send_json({"ok": False, "error": f"找不到房號「{room_code}」"}, status=404)
            return self._send_json({
                "ok": True,
                "room_code": rm.room_code,
                "team": -1,
                "player_token": "",
                "state": rm.serialize_state(),
            })

        if path == "/api/check_combos":
            deck = body.get("deck", [])
            combos = []
            if isinstance(deck, list) and deck:
                row1 = []
                for k in deck[:5]:
                    sp = CAT_REGISTRY.get(str(k))
                    if sp and isinstance(sp.get("id"), int):
                        tc = str(sp.get("texture_code", ""))
                        fm_idx = 3 if "_u" in tc else (2 if "_s" in tc else (1 if "_c" in tc else 0))
                        row1.append((int(sp["id"]), fm_idx))
                mgr = NyancomboManager.get_instance()
                active = mgr.evaluate_deck(row1)
                combos = mgr.calculate_combo_effects(active).get("active_combos", [])
            return self._send_json({"ok": True, "combos": combos})

        if path == "/api/room/action":
            room_code = str(body.get("room_code", "")).strip()
            rm = ROOM_MGR.get_room(room_code)
            if rm is None:
                return self._send_json({"ok": False, "error": "房間不存在"}, status=404)
            team = int(body.get("team", TEAM_CAT))
            action = str(body.get("action", ""))
            payload = body.get("payload")
            applied = rm.apply_action(team, action, payload, body.get("player_token", ""))
            return self._send_json({"ok": applied})

        if path == "/api/custom_unit":
            spec = body.get("spec", body)
            if not isinstance(spec, dict) or not spec.get("name"):
                return self._send_json({"ok": False, "error": "請提供角色名稱與數值"}, status=400)
            uid = str(spec.get("id") or spec.get("key") or f"custom_{int(time.time())}").strip()
            if not uid.startswith("custom_"):
                uid = "custom_" + uid
            spec["id"] = uid
            spec["key"] = uid

            # Persist to custom_units/<uid>.json
            cu_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "custom_units")
            os.makedirs(cu_dir, exist_ok=True)
            save_path = os.path.join(cu_dir, f"{uid}.json")
            with open(save_path, "w", encoding="utf-8") as f:
                json.dump(spec, f, ensure_ascii=False, indent=2)

            CustomUnitLoader.load_from_dict(spec)
            return self._send_json({
                "ok": True,
                "key": uid,
                "custom_units": CustomUnitLoader.export_all_specs(),
            })

        self.send_error(404, "Unknown API endpoint")


def run_web_server(host: str = "0.0.0.0", port: int = 8080, open_browser: bool = False):
    global ROOM_MGR
    if ROOM_MGR is None:
        ROOM_MGR = RoomManager()
    threading.Thread(target=_start_cloudflare_tunnel, args=(port,), daemon=True).start()
    lan_ip = get_local_ip()
    server = ThreadingHTTPServer((host, port), BattleCatsWebHandler)
    print("=" * 68, flush=True)
    print("  貓咪大戰爭 (The Battle Cats) - 網頁房號聯機對戰版 (Web PvP Server)", flush=True)
    print(f"  本機瀏覽器開啟 : http://127.0.0.1:{port}", flush=True)
    print(f"  區網瀏覽器開啟 : http://{lan_ip}:{port}", flush=True)
    print("  功能：輸入 4 位數房號對戰 / 網頁直接自製角色 / 官方骨骼動畫完整渲染", flush=True)
    print("=" * 68, flush=True)
    if open_browser:
        # The socket is already listening, so the browser's first request
        # simply waits until serve_forever() starts answering.
        import webbrowser
        local_url = f"http://127.0.0.1:{server.server_address[1]}"
        threading.Thread(target=webbrowser.open, args=(local_url,), daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[*] Shutting down web server...")
        server.server_close()


if __name__ == "__main__":
    port_arg = 8080
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        port_arg = int(sys.argv[1])
    run_web_server(port=port_arg, open_browser="--open-browser" in sys.argv[1:])
