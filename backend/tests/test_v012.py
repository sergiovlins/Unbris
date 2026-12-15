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
        self.assertEqual(self.store.public()["interface"], {"theme": "dark", "scale": 100, "high_contrast": False})

    def test_persist_partial_update(self):
        self.store.update({"interface": {"theme": "light"}})
        self.store.update({"interface": {"theme": "light", "scale": 130, "high_contrast": True}})
        stored = json.loads((Path(self.tmp.name) / "settings.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["interface"], {"theme": "light", "scale": 130, "high_contrast": True})
        self.assertEqual(SettingsStore(Path(self.tmp.name)).public()["interface"]["scale"], 130)  # sobrevive à reabertura

    def test_validation(self):
        for bad in ({"theme": "blue"}, {"scale": 120}, {"scale": True}, {"high_contrast": "sim"}, {"font": 2}, "claro"):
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
        self.assertEqual((settings["milestones"]["neurons"], settings["interface"]["theme"]), ([5], "dark"))


if __name__ == "__main__":
    unittest.main()
