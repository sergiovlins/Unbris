"""Caminhos da aplicação e configurações locais em JSON."""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("UNBRIS_DATA_DIR", ROOT_DIR / "data"))
CONFIG_DIR = Path(os.environ.get("UNBRIS_CONFIG_DIR", ROOT_DIR / "config"))
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"
DB_FILENAME = "unbris.duckdb"
SETTINGS_FILENAME = "settings.json"

# Preferências conhecidas e seus valores padrão. Somente estas chaves são aceitas.
DEFAULT_SETTINGS: dict = {
    "user_name": "",
}

_MAX_NAME_LENGTH = 80


class SettingsError(ValueError):
    pass


class SettingsStore:
    """Lê e grava as preferências do usuário em um arquivo JSON independente do banco."""

    def __init__(self, config_dir: Path):
        self.path = Path(config_dir) / SETTINGS_FILENAME
        self._lock = threading.Lock()

    def load(self) -> dict:
        with self._lock:
            return self._read()

    def _read(self) -> dict:
        settings = dict(DEFAULT_SETTINGS)
        if self.path.exists():
            try:
                stored = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                stored = {}
            if isinstance(stored, dict):
                for key in DEFAULT_SETTINGS:
                    if key in stored and isinstance(stored[key], type(DEFAULT_SETTINGS[key])):
                        settings[key] = stored[key]
        return settings

    def update(self, changes: dict) -> dict:
        if not isinstance(changes, dict):
            raise SettingsError("Formato de configuração inválido.")
        unknown = set(changes) - set(DEFAULT_SETTINGS)
        if unknown:
            raise SettingsError(f"Configuração desconhecida: {', '.join(sorted(unknown))}.")
        if "user_name" in changes:
            name = changes["user_name"]
            if not isinstance(name, str):
                raise SettingsError("O nome deve ser um texto.")
            name = " ".join(name.split())
            if len(name) < 2 or len(name) > _MAX_NAME_LENGTH:
                raise SettingsError(f"O nome deve ter entre 2 e {_MAX_NAME_LENGTH} caracteres.")
            changes = {**changes, "user_name": name}
        with self._lock:
            settings = self._read()
            settings.update(changes)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(settings, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            os.replace(tmp, self.path)
            return settings
