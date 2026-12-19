"""
Cat Deployment and Cooldown Controller - Authentic Ponos Battle Cats Edition.
Manages player 10-slot battle deck, cooldown timers, production authorization,
and Level-scaled combat specifications from SaveManager.
"""

from typing import List, Dict, Any, Optional, Union
from ..core.unit_data import CAT_REGISTRY
from ..core.official_data_parser import OfficialDataParser, compute_ponos_level_stat
from ..core.talents import apply_talents_to_spec, resolve_talent_vals

_CAT_IDX_TO_KEY = {
    0: "cat", 1: "tank_cat", 2: "axe_cat", 3: "gross_cat", 4: "cow_cat",
    5: "bird_cat", 6: "fish_cat", 7: "lizard_cat", 8: "titan_cat"
}

DEFAULT_CORE_DECK = [0, 1, 2, 3, 4, 5, 6, 7, 8, -1]

class CatDeployer:
    def __init__(self, deck_keys: Optional[List[Union[str, int]]] = None, cat_levels: Optional[Dict[str, int]] = None, registry: Optional[Dict[Union[str, int], Dict[str, Any]]] = None):
        if deck_keys is None:
            deck_keys = list(DEFAULT_CORE_DECK)
        self.registry = registry if registry is not None else CAT_REGISTRY
        self.cat_levels = cat_levels or {}
        self.talent_overrides: Dict[str, List[int]] = {}  # key -> list of disabled talent indices
        self.talent_levels: Dict[str, Dict[Any, int]] = {}  # key -> {talent_idx: level (0..max_lv)}
        self.talent_orbs: Dict[str, Dict[str, Any]] = {}  # key/id -> {"effect": ..., "trait": ..., "grade": "S"|"A"|"B"}

        self.last_reduction_frames: int = 0
        self.talents_enabled: bool = True
        self.level_cap: Optional[int] = None
        self.set_deck(deck_keys)

    def set_deck(self, deck_keys: List[Union[str, int]]):
        self.deck_keys = [
            _CAT_IDX_TO_KEY.get(k, k) if isinstance(k, int) and k in _CAT_IDX_TO_KEY and self.registry is CAT_REGISTRY else k
            for k in deck_keys[:10]
        ]
        self.cooldowns = [0] * len(self.deck_keys)
        self.base_max_cooldowns = []
        self.max_cooldowns = []
        for k in self.deck_keys:
            spec = self._lookup_spec(k)
            if spec is not None:
                base_cd = int(spec.get("cooldown_frames", 150))
                self.base_max_cooldowns.append(base_cd)
                self.max_cooldowns.append(base_cd)
            else:
                self.base_max_cooldowns.append(999999)
                self.max_cooldowns.append(999999)
        self.apply_cooldown_reduction(self.last_reduction_frames)

    def apply_cooldown_reduction(self, reduction_frames: int = 0):
        """Applies EoC treasure and Nyancombo reduction to deck slot max cooldowns,
        strictly respecting the PONOS native engine hard minimum of 60 frames (2.0s)."""
        self.last_reduction_frames = int(reduction_frames)
        for idx, base_cd in enumerate(self.base_max_cooldowns):
            eff_cd = self._effective_cooldown(idx, base_cd, self.last_reduction_frames)
            self.max_cooldowns[idx] = eff_cd
            if self.cooldowns[idx] > eff_cd:
                self.cooldowns[idx] = eff_cd

    def _lookup_spec(self, key: Any) -> Optional[Dict[str, Any]]:
        if key is None or key == -1:
            return None
        if isinstance(key, dict):
            return key
        if key in self.registry:
            return self.registry[key]
        if key in CAT_REGISTRY:
            return CAT_REGISTRY[key]
        return None

    def update(self):
        """Decrements cooldown timers by 1 frame."""
        for i in range(len(self.cooldowns)):
            if self.cooldowns[i] > 0:
                self.cooldowns[i] -= 1

    def _resolve_slot_level(self, idx: int, base_spec: Dict[str, Any]) -> int:
        key = self.deck_keys[idx]
        cat_id_str = str(base_spec.get("id", key))
        explicit_lv = self.cat_levels.get(str(key), self.cat_levels.get(cat_id_str))
        if explicit_lv is not None:
            max_cap = max(50, int(base_spec.get("max_level", 50)))
            level = max(1, min(max_cap, int(explicit_lv)))
        elif self.cat_levels.get("__max__"):
            level = max(1, int(base_spec.get("max_level", 50)))
        else:
            default_lv = self.cat_levels.get("__default__", 1)
            level = max(1, int(default_lv))
        if self.level_cap is not None and not base_spec.get("fixed_stats"):
            level = max(1, min(level, int(self.level_cap)))
        return level

    def _disabled_talents(self, idx: int, spec: Dict[str, Any]) -> set:
        key = self.deck_keys[idx]
        disabled = self.talent_overrides.get(str(key))
        if disabled is None:
            disabled = self.talent_overrides.get(str(spec.get("id", key)), [])
        return {int(i) for i in disabled}

    def _get_unit_talent_levels(self, idx: int, spec: Dict[str, Any]) -> Dict[int, int]:
        key = self.deck_keys[idx]
        raw = self.talent_levels.get(str(key))
        if raw is None:
            raw = self.talent_levels.get(str(spec.get("id", key)))
        if not isinstance(raw, dict):
            return {}
        return {int(k): int(v) for k, v in raw.items()}

    def _talent_adjusted_base_cd(self, idx: int, base_cd: int) -> int:
        if not self.talents_enabled or not self.cat_levels.get("__max__"):
            return base_cd
        spec = self._lookup_spec(self.deck_keys[idx]) or {}
        if spec.get("fixed_stats") or not spec.get("talents") or spec.get("form") in ("f", "c"):
            return base_cd
        disabled = self._disabled_talents(idx, spec)
        lv_map = self._get_unit_talent_levels(idx, spec)
        level = self._resolve_slot_level(idx, spec)
        for talent in spec["talents"]:
            t_idx = int(talent.get("idx", 0))
            if t_idx in lv_map:
                if lv_map[t_idx] <= 0:
                    continue
                vals = resolve_talent_vals(talent, lv_map[t_idx])
            elif t_idx in disabled:
                continue
            else:
                vals = talent.get("max_vals") or [0]
            if talent.get("is_ultra") and level < 60:
                continue
            if int(talent.get("ability_id", 0)) == 26:
                base_cd -= int(vals[0]) * 2
        return base_cd

    def get_slot_info(self, idx: int) -> Optional[Dict[str, Any]]:
        if not (0 <= idx < len(self.deck_keys)):
            return None
        key = self.deck_keys[idx]
        base_spec = self._lookup_spec(key)
        if base_spec is None:
            return None

        # Authentic PONOS unitlevel.csv growth curve matching ARM64 0x9632d8 / 0x9645a8
        cat_id_str = str(base_spec.get("id", key))
        level = self._resolve_slot_level(idx, base_spec)
        self.max_cooldowns[idx] = self._effective_cooldown(
            idx, self.base_max_cooldowns[idx], self.last_reduction_frames
        )
        self.cooldowns[idx] = min(self.cooldowns[idx], self.max_cooldowns[idx])
        brackets = base_spec.get("level_brackets")
        if not brackets:
            is_crazed = "crazed" in str(key).lower() or "狂亂" in base_spec.get("name", "")
            if is_crazed:
                brackets = [20, 20, 10, 10, 10, 10, 10, 10, 10, 10]
            else:
                brackets = OfficialDataParser.get_instance().get_unit_level_brackets(base_spec.get("id"))

        scaled_spec = dict(base_spec)
        scaled_spec["level"] = level
        scaled_spec["hp"] = compute_ponos_level_stat(base_spec["hp"], level, brackets)
        scaled_hits = []
        for h in base_spec.get("attack_hits") or []:
            hc = dict(h)
            hc["damage"] = compute_ponos_level_stat(h.get("damage", 1), level, brackets)
            scaled_hits.append(hc)
        if scaled_hits:
            scaled_spec["attack_hits"] = scaled_hits
            scaled_spec["attack_power"] = sum(h["damage"] for h in scaled_hits)
        else:
            scaled_spec["attack_power"] = compute_ponos_level_stat(base_spec["attack_power"], level, brackets)

        # Apply all enabled official PONOS Talents + Standard 1.5x PvP/Ch.2+ Cost when in Web PvP MAX mode
        if self.cat_levels.get("__max__"):
            if self.talents_enabled and scaled_spec.get("talents"):
                scaled_spec = apply_talents_to_spec(
                    scaled_spec, self._disabled_talents(idx, base_spec),
                    unit_level=level, form=scaled_spec.get("form"),
                    talent_levels=self._get_unit_talent_levels(idx, base_spec),
                )
            if not scaled_spec.get("is_custom", False):
                scaled_spec["cost"] = max(15, int(round(scaled_spec.get("cost", 50) * 1.5)))

        # Apply equipped PONOS Talent Orb (effect/trait/grade) if present
        orb = self.talent_orbs.get(str(key)) or self.talent_orbs.get(cat_id_str)
        if isinstance(orb, dict) and orb.get("effect"):
            eff = str(orb.get("effect"))
            grade = str(orb.get("grade", "S")).upper()
            ab = dict(scaled_spec.get("abilities") or {})
            ab["talent_orb"] = {"effect": eff, "trait": str(orb.get("trait", "red")), "grade": grade}
            if eff == "cost_down":
                pct = {"S": 0.90, "A": 0.93, "B": 0.95}.get(grade, 0.95)
                scaled_spec["cost"] = max(15, int(round(scaled_spec.get("cost", 50) * pct)))
            elif eff == "death_surge":
                prob = {"S": 25, "A": 15, "B": 10}.get(grade, 10)
                ab["death_surge_prob"] = min(100, int(ab.get("death_surge_prob", 0)) + prob)
                ab["death_surge_lvl"] = max(1, int(ab.get("death_surge_lvl", 0)))
            scaled_spec["abilities"] = ab

        cost = scaled_spec.get("cost", max(50, scaled_spec.get("money_drop", 100)))

        return {
            "key": key if not isinstance(key, dict) else base_spec.get("id", "custom"),
            "id": base_spec.get("id", key),
            "name": base_spec.get("name", str(key)),
            "level": level,
            "cost": cost,
            "current_cd": self.cooldowns[idx],
            "max_cd": self.max_cooldowns[idx],
            "cd_ratio": self.cooldowns[idx] / max(1, self.max_cooldowns[idx]),
            "texture_code": base_spec.get("texture_code", "000_f"),
            "icon_code": base_spec.get("icon_code", "uni000_f00"),
            "rarity": base_spec.get("rarity", 0),
            "rarity_label": base_spec.get("rarity_label", "基本"),
            "is_custom": bool(base_spec.get("is_custom", False)),
            "tint_rgb": base_spec.get("tint_rgb"),
            "spec": scaled_spec
        }

    def can_deploy(self, idx: int, current_money: int, has_free_slot: bool) -> bool:
        if not (0 <= idx < len(self.deck_keys)):
            return False
        if not has_free_slot:
            return False
        if self.cooldowns[idx] > 0:
            return False
        slot_info = self.get_slot_info(idx)
        if slot_info is None:
            return False
        cost = slot_info.get("cost", 100)
        return current_money >= cost

    def trigger_cooldown(self, idx: int, reduction_frames: Optional[int] = None):
        if 0 <= idx < len(self.cooldowns):
            if reduction_frames is None:
                reduction_frames = self.last_reduction_frames
            eff_cd = self._effective_cooldown(idx, self.base_max_cooldowns[idx], reduction_frames)
            self.max_cooldowns[idx] = eff_cd
            self.cooldowns[idx] = eff_cd

    def _effective_cooldown(self, idx: int, base_cd: int, reduction_frames: int) -> int:
        spec = self._lookup_spec(self.deck_keys[idx]) or {}
        if spec.get("fixed_stats"):
            return base_cd
        return max(60, self._talent_adjusted_base_cd(idx, base_cd) - reduction_frames)
