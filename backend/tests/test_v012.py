"""Testes das preferências de interface (tema, escala e modo de acessibilidade)."""

import json
import tempfile
import unittest
from pathlib import Path

from unbris.config import SettingsError, SettingsStore


class InterfaceSettingsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = SettingsStore(Path(self.tmp.name))

    def tearDown(self):
        self.tmp.cleanup()

    def test_defaults(self):
        self.assertEqual(self.store.public()["interface"], {"theme": "dark", "scale": "auto", "high_contrast": False, "effects": {"dark": "normal", "light": "normal"}})

    def test_persist_partial_update(self):
        self.store.update({"interface": {"theme": "light"}})
        self.store.update({"interface": {"theme": "light", "scale": 130, "high_contrast": True}})
        stored = json.loads((Path(self.tmp.name) / "settings.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["interface"], {"theme": "light", "scale": 130, "high_contrast": True, "effects": {"dark": "normal", "light": "normal"}})
        self.assertEqual(SettingsStore(Path(self.tmp.name)).public()["interface"]["scale"], 130)  # sobrevive à reabertura

    def test_validation(self):
        for bad in ({"theme": "blue"}, {"scale": 95}, {"scale": 155}, {"scale": 117}, {"scale": True}, {"scale": "130"}, {"high_contrast": "sim"},
                    {"font": 2}, "claro", {"effects": {"dark": "max"}}, {"effects": {"sepia": "soft"}}, {"effects": "strong"}):
            with self.assertRaises(SettingsError, msg=bad):
                self.store.update({"interface": bad})

    def test_corrupted_file_falls_back_to_defaults(self):
        (Path(self.tmp.name) / "settings.json").write_text('{"user_name": "Ana", "interface": {"theme": "roxo"}}', encoding="utf-8")
        settings = self.store.public()
        self.assertEqual(settings["user_name"], "Ana")
        self.assertEqual(settings["interface"]["theme"], "dark")

    def test_v011_settings_file_still_loads(self):
        (Path(self.tmp.name) / "settings.json").write_text('{"user_name": "Ana", "milestones": {"neurons": [5], "connections": []}}', encoding="utf-8")
        settings = self.store.public()
        # Marcos antigos salvos pelo usuário são ignorados (agora são predefinidos)
        self.assertNotIn("milestones", settings)
        self.assertEqual((settings["user_name"], settings["interface"]["theme"]), ("Ana", "dark"))




class ScaleAndEffectsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = SettingsStore(Path(self.tmp.name))

    def tearDown(self):
        self.tmp.cleanup()

    def test_manual_scale_range_and_auto(self):
        for value in (100, 120, 135, 150, "auto"):
            self.assertEqual(self.store.update({"interface": {"scale": value}})["interface"]["scale"], value)

    def test_effects_saved_per_theme(self):
        prefs = self.store.update({"interface": {"effects": {"light": "strong"}}})["interface"]
        self.assertEqual(prefs["effects"], {"dark": "normal", "light": "strong"})
        prefs = self.store.update({"interface": {"effects": {"dark": "soft", "light": "strong"}}})["interface"]
        self.assertEqual(prefs["effects"], {"dark": "soft", "light": "strong"})


if __name__ == "__main__":
    unittest.main()
