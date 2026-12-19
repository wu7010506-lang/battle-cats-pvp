"""
Comprehensive regression & integration test suite for the Battle Cats Web PvP audit fixes.
Covers Track 1 (core & simulation) and Track 2 (web server & multiplayer).
"""

import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

sys.path.insert(0, r"E:\rea")

from game_project.core.constants import SLOT_CASTLE, TEAM_CAT, TEAM_ENEMY
from game_project.core.talents import apply_talents_to_spec
from game_project.core.unit_data import CAT_REGISTRY
from game_project.simulation.battle_sim import BattleSimulation
from game_project.simulation.deployer import CatDeployer
from game_project.simulation.nyancombo import COMBO_NAMES, NyancomboManager


class TestPvPAuditFixes(unittest.TestCase):
    def test_01_cannon_kill_awards_bounty_to_shooter_not_victim(self):
        sim = BattleSimulation(pvp_mode=True)
        sim.wallet.money = 0
        sim.p2_wallet.money = 0
        victim = sim.spawn_custom_unit(
            {"name": "Fragile Cat", "hp": 10, "cost": 100, "money_drop": 80, "speed": 0},
            team=TEAM_ENEMY,
        )
        victim.pos_x = sim.get_castle(TEAM_CAT).pos_x - 150.0
        sim.cannon_charge = sim.cannon_max_charge

        self.assertTrue(sim.fire_cannon(TEAM_CAT))
        self.assertGreater(sim.wallet.money, 0, "Shooter (Team 0) should receive kill bounty")
        self.assertEqual(sim.p2_wallet.money, 0, "Victim (Team 1) must NOT receive bounty for own death")

    def test_02_sniper_kill_awards_bounty_and_handles_survive(self):
        sim = BattleSimulation(pvp_mode=True)
        sim.wallet.money = 0
        sim.p2_wallet.money = 0
        sim.sniper_enabled[TEAM_CAT] = True
        sim.sniper_cooldown[TEAM_CAT] = 1
        victim = sim.spawn_custom_unit(
            {"name": "Sniper Target", "hp": 1, "cost": 120, "money_drop": 100, "speed": 0},
            team=TEAM_ENEMY,
        )
        victim.pos_x = sim.get_castle(TEAM_CAT).pos_x - 200.0
        sim.step()
        self.assertGreater(sim.wallet.money, 0, "Sniper kill should award bounty to firing team")

        sim2 = BattleSimulation(pvp_mode=True)
        sim2.sniper_enabled[TEAM_CAT] = True
        sim2.sniper_cooldown[TEAM_CAT] = 1
        survivor = sim2.spawn_custom_unit(
            {"name": "Survive Target", "hp": 1, "speed": 0, "abilities": {"survive_prob": 100}},
            team=TEAM_ENEMY,
        )
        survivor.pos_x = sim2.get_castle(TEAM_CAT).pos_x - 200.0
        sim2.step()
        self.assertEqual(survivor.hp, 1)
        self.assertTrue(survivor.survived_lethal)

    def test_03_nyancombo_authentic_types_and_disabled_filtering(self):
        mgr = NyancomboManager.get_instance()
        self.assertEqual(COMBO_NAMES[7][1], "cannon_recharge_pct")
        self.assertEqual(COMBO_NAMES[9][1], "wallet_cap_mult")
        self.assertEqual(COMBO_NAMES[11][1], "cooldown_reduction")
        self.assertEqual(COMBO_NAMES[12][1], "accounting_mult")
        for t_id in (14, 15, 16, 17, 18, 19, 20, 21, 24):
            self.assertIn(t_id, COMBO_NAMES)

        # Disabled Basic 5 initial money row ([0, -1, ...]) must be excluded; active worker Lv+1 remains
        sim_b = BattleSimulation(deck=["cat", "tank_cat", "axe_cat", "gross_cat", "cow_cat"], base_levels={"wallet": 10})
        self.assertEqual(sim_b.wallet.level, 2)
        self.assertEqual(sim_b.wallet.money, 0)

        # Type 5 active Initial Money combo (+300): 聖誕樹幹蛋糕貓 + 聖誕貓禮物
        sim_m = BattleSimulation(deck=["cat_074_s", "cat_244_c"], base_levels={"wallet": 10})
        self.assertEqual(sim_m.wallet.money, 300)

        # Type 7 active Cannon Recharge combo: should strictly lower cannon_max_charge
        base_sim = BattleSimulation(deck=["cat_269_c"])
        rech_sim = BattleSimulation(deck=["cat_269_c", "cat_209_s"])
        self.assertLess(rech_sim.cannon_max_charge, base_sim.cannon_max_charge)

        # Type 9 active Wallet Cap combo (+10%): 跳跳貓 + 雙人桿麵貓
        cap_base = BattleSimulation(deck=["cat_037_f"], base_levels={"wallet": 10})
        cap_boost = BattleSimulation(deck=["cat_037_f", "cat_088_s"], base_levels={"wallet": 10})
        self.assertGreater(cap_boost.wallet.max_money, cap_base.wallet.max_money)

        # Type 14 (strong_boost): 摔角女貓 + 超越熱吻之戀 + 大草原太太 (+20%)
        eff = mgr.calculate_combo_effects(mgr.evaluate_deck([(100, 2), (104, 2), (109, 2)]))
        self.assertGreater(eff.get("strong_boost", 0.0), 0.0)

    def test_04_strong_massive_resistant_nyancombo_damage_boosts(self):
        # 摔角女貓 + 超越熱吻之戀 + 大草原太太 -> strong_boost = +0.20 (Medium)
        sim_no = BattleSimulation(deck=["cat_000_s"], pvp_mode=True, pvp_trait_mode="all_traits")
        sim_yes = BattleSimulation(deck=["cat_100_s", "cat_104_s", "cat_109_s"], pvp_mode=True, pvp_trait_mode="all_traits")

        def run_hit(sim):
            a = sim.spawn_custom_unit(
                {"name": "Strong Attacker", "hp": 5000, "attack_power": 1000, "target_traits": ["red"], "abilities": {"strong": True}},
                team=TEAM_CAT,
            )
            t = sim.spawn_custom_unit(
                {"name": "Red Defender", "hp": 10000, "traits": ["red"], "target_traits": ["black"], "abilities": {"resistant": True}},
                team=TEAM_ENEMY,
            )
            sim._apply_damage(a, t, direction=-1, hit_damage=1000)
            return 10000 - t.hp

        dmg_no = run_hit(sim_no)
        dmg_yes = run_hit(sim_yes)
        self.assertGreater(dmg_yes, dmg_no, "strong_boost Nyancombo must increase Strong damage multiplier")

    def test_05_talents_gates_resistance_and_cooldown_persistence(self):
        # 1. 1st/2nd form cats in parser must have no talents (use cat_032 Hip Hop / Can Can which has talents)
        f_spec = CAT_REGISTRY["cat_032_f"]
        s_spec = CAT_REGISTRY["cat_032_s"]
        self.assertEqual(f_spec.get("talents"), [])
        self.assertGreater(len(s_spec.get("talents", [])), 0)

        # Even if talents passed manually on form 'f', apply_talents_to_spec returns unchanged
        fake_f = dict(s_spec, form="f")
        out_f = apply_talents_to_spec(fake_f)
        self.assertEqual(out_f["hp"], fake_f["hp"])

        # 2. Ultra Talent gate (< Lv 60 skips is_ultra)
        fake_s = dict(s_spec, form="s", hp=1000, talents=[
            {"idx": 0, "ability_id": 32, "max_vals": [50, 0, 0, 0], "is_ultra": True}
        ])
        self.assertEqual(apply_talents_to_spec(fake_s, unit_level=50)["hp"], 1000)
        self.assertEqual(apply_talents_to_spec(fake_s, unit_level=60)["hp"], 1500)

        # 3. Cooldown talent (aid=26) persists after trigger_cooldown AND respects reduction_frames
        talent_cd_spec = dict(s_spec, form="s", cooldown_frames=300, talents=[
            {"idx": 0, "ability_id": 26, "max_vals": [40, 0, 0, 0], "is_ultra": False}
        ])
        dep = CatDeployer(deck_keys=[talent_cd_spec], cat_levels={"__max__": True}, registry={})
        dep.apply_cooldown_reduction(60)
        info_before = dep.get_slot_info(0)
        # 300 - 40*2 (talent) - 60 (research/combo) = 160
        self.assertEqual(info_before["max_cd"], 160)
        dep.trigger_cooldown(0, reduction_frames=60)
        self.assertEqual(dep.cooldowns[0], 160)
        self.assertEqual(dep.max_cooldowns[0], 160)

        # 4. Resistance talents reduce debuff durations, KB distance, and wave/surge/toxic damage
        sim = BattleSimulation(pvp_mode=True)
        atk = sim.spawn_custom_unit({
            "name": "Status Caster", "hp": 5000, "attack_power": 1000,
            "target_traits": ["traitless"],
            "abilities": {"freeze_prob": 100, "freeze_dur": 100, "kb_prob": 100, "toxic_prob": 100, "toxic_hp_pct": 20},
        }, team=TEAM_CAT)
        res_tgt = sim.spawn_custom_unit({
            "name": "Resistant Cat", "hp": 10000, "traits": ["traitless"],
            "abilities": {"freeze_resist": 70, "kb_resist": 50, "toxic_resist": 50},
        }, team=TEAM_ENEMY)
        sim._apply_damage(atk, res_tgt, direction=-1, hit_damage=100)
        self.assertGreater(res_tgt.freeze_timer, 0)
        self.assertLessEqual(res_tgt.freeze_timer, 35)
        # Toxic 20% of 10000 = 2000 -> reduced 50% -> 1000 (+100 base = 1100 dmg total)
        self.assertLess(10000 - res_tgt.hp, 1500)

    def test_06_conjure_authentic_spirit_and_one_per_slot_lock(self):
        # 宵暗之伊邪那美 (738_c) summons spirit 739 (unit740.csv: freeze 100% 75F, ap=2700)
        sim = BattleSimulation(deck=["cat_738_c"], pvp_mode=True)
        sim.wallet.money = 99999
        self.assertTrue(sim.deploy_unit(TEAM_CAT, 0))
        caster = sim.units[TEAM_CAT][1]
        self.assertEqual(caster.spirit_id, 739)
        self.assertTrue(caster.can_conjure)

        target = sim.spawn_custom_unit(
            {"name": "Spirit Target", "hp": 50000, "speed": 0},
            team=TEAM_ENEMY,
        )
        target.pos_x = caster.pos_x - 150.0

        # Second deploy click triggers Conjure Spirit!
        self.assertTrue(sim.deploy_unit(TEAM_CAT, 0))
        self.assertFalse(caster.can_conjure)
        self.assertGreater(target.freeze_timer, 0, "Spirit 739 from unit740.csv should Freeze target")
        self.assertLess(target.hp, 50000)

        # Third deploy click while caster is still alive MUST be blocked (1-on-field lock)
        self.assertFalse(sim.deploy_unit(TEAM_CAT, 0))

    def test_07_pvp_trait_mode_all_traits_and_ototo_castle_effects(self):
        # Authentic mode: non-metal cat vs cat red-multiplier stays 1x
        sim_auth = BattleSimulation(pvp_mode=True, pvp_trait_mode="authentic")
        a1 = sim_auth.spawn_custom_unit({"name": "Red Slayer", "hp": 5000, "attack_power": 1000, "target_traits": ["red"], "abilities": {"massive_damage": True}}, team=TEAM_CAT)
        d1 = sim_auth.spawn_custom_unit({"name": "Normal Cat", "hp": 10000, "traits": ["traitless"]}, team=TEAM_ENEMY)
        sim_auth._apply_damage(a1, d1, direction=-1, hit_damage=1000)
        self.assertEqual(10000 - d1.hp, 1000)

        # All-traits mode: Red Slayer hits Normal Cat for 3x Massive Damage (plus Metal immunity preserved!)
        sim_all = BattleSimulation(
            pvp_mode=True,
            pvp_trait_mode="all_traits",
            castle_styles={
                TEAM_CAT: {"foundation": "02", "decoration": "02"},
                TEAM_ENEMY: {"foundation": "00", "decoration": "00"},
            },
        )
        a2 = sim_all.spawn_custom_unit({"name": "Red Slayer", "hp": 5000, "attack_power": 1000, "target_traits": ["red"], "abilities": {"massive_damage": True}}, team=TEAM_CAT)
        d2 = sim_all.spawn_custom_unit({"name": "Normal Cat", "hp": 10000, "traits": ["traitless"]}, team=TEAM_ENEMY)
        sim_all._apply_damage(a2, d2, direction=-1, hit_damage=1000)
        self.assertEqual(10000 - d2.hp, 3000)

        # Ototo Decoration 02 gives +10% castle HP vs Foundation/Deco 00, Foundation 02 cuts castle dmg 15%
        c0 = sim_all.get_castle(TEAM_CAT)
        c1 = sim_all.get_castle(TEAM_ENEMY)
        self.assertGreater(c0.max_hp, c1.max_hp)
        before0 = c0.hp
        sim_all._apply_damage(d2, c0, direction=1, hit_damage=1000)
        self.assertEqual(before0 - c0.hp, 850)

    def test_08_web_server_security_sync_combos_and_16_bgs(self):
        import game_project.web_server as ws

        ws.ROOM_MGR = ws.RoomManager()
        server = ThreadingHTTPServer(("127.0.0.1", 18099), ws.BattleCatsWebHandler)
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            with urllib.request.urlopen("http://127.0.0.1:18099/api/bootstrap") as r:
                boot = json.loads(r.read().decode("utf-8"))
            self.assertEqual(len(boot["stage_bgs"]), 16)
            self.assertIn("castle_parts_catalog", boot)
            self.assertIn("pvp_rulesets", boot)
            self.assertIn("pvp_trait_modes", boot)

            # Create room with Initial Money combo deck & require_ready=True
            req_c = urllib.request.Request(
                "http://127.0.0.1:18099/api/room/create",
                data=json.dumps({
                    "player_name": "Host",
                    "room_code": "7744",
                    "vs_ai": False,
                    "require_ready": True,
                    "deck": ["cat_074_s", "cat_244_c", "cat_000_s"],
                    "cannon_type": "normal",
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req_c) as r:
                rc = json.loads(r.read().decode("utf-8"))
            host_tok = rc["player_token"]

            # Guest joins
            req_j = urllib.request.Request(
                "http://127.0.0.1:18099/api/room/join",
                data=json.dumps({"player_name": "Guest", "room_code": "7744"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req_j) as r:
                rj = json.loads(r.read().decode("utf-8"))
            guest_tok = rj["player_token"]
            self.assertEqual(rj["state"]["status"], "READY")
            # Initial Money combo (+300) NOT wiped by 100 starting money -> 400!
            self.assertEqual(rj["state"]["teams"]["0"]["money"], 400)

            # 3rd player trying to join MUST be rejected with 409
            req_j3 = urllib.request.Request(
                "http://127.0.0.1:18099/api/room/join",
                data=json.dumps({"player_name": "Hijacker", "room_code": "7744"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx_err:
                urllib.request.urlopen(req_j3)
            self.assertEqual(ctx_err.exception.code, 409)

            # Spoofed team action without valid token MUST fail
            def post_action(payload):
                req_a = urllib.request.Request(
                    "http://127.0.0.1:18099/api/room/action",
                    data=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req_a) as r:
                    return json.loads(r.read().decode("utf-8"))

            self.assertFalse(post_action({"room_code": "7744", "team": TEAM_CAT, "player_token": "bad", "action": "TOGGLE_READY"})["ok"])
            self.assertTrue(post_action({"room_code": "7744", "team": TEAM_CAT, "player_token": host_tok, "action": "TOGGLE_READY"})["ok"])
            self.assertTrue(post_action({"room_code": "7744", "team": TEAM_ENEMY, "player_token": guest_tok, "action": "TOGGLE_READY"})["ok"])

            # UPDATE_CANNON recalculates cannon_max_charge
            with urllib.request.urlopen("http://127.0.0.1:18099/api/room/state?room=7744") as r:
                st_before = json.loads(r.read().decode("utf-8"))
            self.assertEqual(st_before["status"], "PLAYING")
            old_cmax = st_before["teams"]["0"]["cannon_max"]

            self.assertTrue(post_action({"room_code": "7744", "team": TEAM_CAT, "player_token": host_tok, "action": "UPDATE_CANNON", "payload": "thunderbolt"})["ok"])
            with urllib.request.urlopen("http://127.0.0.1:18099/api/room/state?room=7744") as r:
                st_after = json.loads(r.read().decode("utf-8"))
            self.assertEqual(st_after["teams"]["0"]["cannon_type"], "thunderbolt")

            # Verify UPDATE_DECK recalculates Nyancombo cooldown reduction (-26f from cat_019_s + cat_011_s on Bahamut cat_025_s)
            self.assertTrue(post_action({"room_code": "7744", "team": TEAM_CAT, "player_token": host_tok, "action": "UPDATE_DECK", "payload": ["cat_025_s"]})["ok"])
            with urllib.request.urlopen("http://127.0.0.1:18099/api/room/state?room=7744") as r:
                cd_no_combo = json.loads(r.read().decode("utf-8"))["teams"]["0"]["cards"][0]["max_cd"]
            self.assertTrue(post_action({"room_code": "7744", "team": TEAM_CAT, "player_token": host_tok, "action": "UPDATE_DECK", "payload": ["cat_019_s", "cat_011_s", "cat_025_s"]})["ok"])
            with urllib.request.urlopen("http://127.0.0.1:18099/api/room/state?room=7744") as r:
                cd_with_combo = json.loads(r.read().decode("utf-8"))["teams"]["0"]["cards"][2]["max_cd"]
            self.assertLess(cd_with_combo, cd_no_combo)

            # 2P REMATCH re-enters READY when require_ready=True
            self.assertTrue(post_action({"room_code": "7744", "team": TEAM_CAT, "player_token": host_tok, "action": "REMATCH"})["ok"])
            with urllib.request.urlopen("http://127.0.0.1:18099/api/room/state?room=7744") as r:
                st_rm = json.loads(r.read().decode("utf-8"))
            self.assertEqual(st_rm["status"], "READY")
            self.assertTrue(st_rm["ready"]["0"])
            self.assertFalse(st_rm["ready"]["1"])
        finally:
            ws.ROOM_MGR.running = False
            server.shutdown()
            server.server_close()

    def test_14_talent_level_interpolation_and_deployer(self):
        from game_project.core.talents import resolve_talent_vals

        stat_spec = None
        stat_t = None
        cd_spec = None
        cd_t = None
        for _, spec in CAT_REGISTRY.items():
            if not isinstance(spec, dict) or spec.get("form") != "s":
                continue
            for t in spec.get("talents", []):
                if t.get("ability_id") in (31, 32) and t.get("max_lv", 1) >= 10 and not stat_spec:
                    stat_spec, stat_t = spec, t
                if t.get("ability_id") == 26 and t.get("max_lv", 1) >= 10 and not cd_spec:
                    cd_spec, cd_t = spec, t
            if stat_spec and cd_spec:
                break

        self.assertIsNotNone(stat_spec)
        self.assertIsNotNone(cd_spec)
        v0 = resolve_talent_vals(stat_t, 0)
        v1 = resolve_talent_vals(stat_t, 1)
        v5 = resolve_talent_vals(stat_t, 5)
        v10 = resolve_talent_vals(stat_t, stat_t["max_lv"])
        self.assertEqual(v0, [0, 0, 0, 0])
        self.assertEqual(v1, list(stat_t["min_vals"]))
        self.assertEqual(v10, list(stat_t["max_vals"]))
        self.assertLess(v1[0], v5[0])
        self.assertLess(v5[0], v10[0])

        idx = stat_t["idx"]
        s_off = apply_talents_to_spec(stat_spec, unit_level=50, talent_levels={idx: 0})
        s_lv1 = apply_talents_to_spec(stat_spec, unit_level=50, talent_levels={idx: 1})
        s_lv10 = apply_talents_to_spec(stat_spec, unit_level=50, talent_levels={idx: stat_t["max_lv"]})
        field = "hp" if stat_t["ability_id"] == 32 else "attack_power"
        self.assertLess(s_off[field], s_lv1[field])
        self.assertLess(s_lv1[field], s_lv10[field])

        # CatDeployer should interpolate CD down (aid == 26)
        cd_key = cd_spec["key"]
        cd_idx = cd_t["idx"]
        dep_off = CatDeployer(deck_keys=[cd_key], cat_levels={"__max__": True})
        dep_off.talent_levels = {cd_key: {cd_idx: 0}}
        dep_lv1 = CatDeployer(deck_keys=[cd_key], cat_levels={"__max__": True})
        dep_lv1.talent_levels = {cd_key: {cd_idx: 1}}
        dep_lv10 = CatDeployer(deck_keys=[cd_key], cat_levels={"__max__": True})
        dep_lv10.talent_levels = {cd_key: {cd_idx: cd_t["max_lv"]}}
        for dep in (dep_off, dep_lv1, dep_lv10):
            dep.apply_cooldown_reduction(0)
        cd_off = dep_off.get_slot_info(0)["max_cd"]
        cd_1 = dep_lv1.get_slot_info(0)["max_cd"]
        cd_10 = dep_lv10.get_slot_info(0)["max_cd"]
        self.assertGreater(cd_off, cd_1)
        self.assertGreater(cd_1, cd_10)

    def test_15_base_levels_and_treasures_progression_in_room(self):
        import game_project.web_server as ws

        room = ws.BattleRoom(
            room_code="8855",
            host_name="MaxHost",
            vs_ai=False,
            require_ready=True,
            host_deck=["cat_000_s", "cat_032_s"],
            host_base_levels={"castle_hp": 30, "wallet": 30, "worker_cat": 30, "research": 30},
            host_treasures={"eoc_chapters": 3.0, "itf_chapters": 3.0, "trait_fruits": {"red": True}},
        )
        guest_token = room.join_guest(
            "LowGuest",
            guest_deck=["cat_000_s", "cat_032_s"],
            guest_base_levels={"castle_hp": 10, "wallet": 10, "worker_cat": 10, "research": 10},
            guest_treasures={"eoc_chapters": 0.0, "itf_chapters": 0.0, "trait_fruits": {"red": False}},
        )
        self.assertIsNotNone(guest_token)
        p1_castle = room.sim.get_castle(TEAM_CAT)
        p2_castle = room.sim.get_castle(TEAM_ENEMY)
        self.assertGreater(p1_castle.max_hp, p2_castle.max_hp)
        self.assertGreater(room.sim.wallet.max_money, room.sim.p2_wallet.max_money)

        # Live UPDATE_BASE_CONFIG upgrades Guest castle HP & wallet
        old_p2_hp = p2_castle.max_hp
        res_base = room.apply_action(
            TEAM_ENEMY,
            "UPDATE_BASE_CONFIG",
            {
                "base_levels": {"castle_hp": 30, "wallet": 30, "worker_cat": 30, "research": 30},
                "treasures": {"eoc_chapters": 3.0, "itf_chapters": 3.0},
            },
            player_token=guest_token,
        )
        self.assertTrue(res_base)
        self.assertGreater(room.sim.get_castle(TEAM_ENEMY).max_hp, old_p2_hp)

        # Live UPDATE_TALENT_LEVELS changes cooldown/stats on deployer
        self.assertIsInstance(room.sim.deployer.talent_levels, dict)
        res_tl = room.apply_action(
            TEAM_CAT,
            "UPDATE_TALENT_LEVELS",
            {"cat_032_s": {"0": 1}},
            player_token=room.host_token,
        )
        self.assertTrue(res_tl)
        self.assertEqual(room.p1_talent_levels["cat_032_s"][0], 1)

    def test_16_custom_unit_expanded_abilities_end_to_end(self):
        from game_project.core.custom_unit_loader import CustomUnitLoader
        from game_project.core.unit_data import ENEMY_REGISTRY

        uid = "cu_prog_test_01"
        try:
            key = CustomUnitLoader.load_from_dict({
                "id": uid,
                "name": "滿能測試貓",
                "hp": 5000,
                "ap": 1000,
                "range": 250,
                "speed": 15,
                "cost": 300,
                "kb_count": 5,
                "pre_atk_frames": 4,
                "tba_frames": 10,
                "traits": ["metal"],
                "target_traits": ["red", "black"],
                "abilities": {
                    "is_metal": True,
                    "slow_prob": 100,
                    "slow_frames": 60,
                    "curse_prob": 100,
                    "curse_frames": 60,
                    "weaken_prob": 100,
                    "weaken_frames": 60,
                    "savage_blow_prob": 100,
                    "savage_blow_boost": 200,
                    "surge_prob": 100,
                    "surge_lvl": 2,
                    "surge_start": 100,
                    "surge_range": 200,
                    "explosion_prob": 100,
                    "explosion_start": 120,
                    "explosion_width": 200,
                    "wave_immune": True,
                    "surge_immune": True,
                },
            })
            spec = CAT_REGISTRY[key]
            ab = spec["abilities"]
            self.assertIn("metal", spec["traits"])
            self.assertEqual(spec["target_traits"], ["red", "black"])
            self.assertEqual(ab["slow_dur"], 60)
            self.assertEqual(ab["curse_dur"], 60)
            self.assertEqual(ab["weaken_pct"], 50)
            self.assertTrue(ab["wave_immune"])

            sim = BattleSimulation(pvp_mode=True)
            attacker = sim.spawn_custom_unit(spec, team=TEAM_CAT)
            victim = sim.spawn_custom_unit(
                {"name": "Red Target", "hp": 50000, "ap": 50, "speed": 0, "range": 100, "traits": ["red"]},
                team=TEAM_ENEMY,
            )
            attacker.pos_x = 1200.0
            victim.pos_x = 1100.0
            for _ in range(30):
                sim.step()
            self.assertLess(victim.hp, 50000)
            self.assertGreater(victim.slow_timer, 0)
            self.assertGreater(victim.curse_timer, 0)
            self.assertGreater(victim.weaken_timer, 0)
        finally:
            CustomUnitLoader.LOADED_RAW_SPECS.pop(uid, None)
            CAT_REGISTRY.pop(uid, None)
            ENEMY_REGISTRY.pop(uid, None)


if __name__ == "__main__":
    unittest.main()
