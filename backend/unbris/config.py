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

# Preferências editáveis pela API e seus valores padrão. Somente estas chaves são aceitas.
DEFAULT_SETTINGS: dict = {
    "user_name": "",
    # Limites dos marcos de notificação. Vazios por padrão: as quantidades
    # definitivas dependem do responsável pelo projeto e são configuradas pelo usuário.
    "milestones": {"neurons": [], "connections": []},
    # Preferências da aba Interface (tema, escala e modo de acessibilidade).
    "interface": {"theme": "dark", "scale": 100, "high_contrast": False},
}
INTERFACE_THEMES = ("dark", "light")
INTERFACE_SCALES = (100, 115, 130)
MILESTONE_METRICS = ("neurons", "connections")
MAX_MILESTONES_PER_METRIC = 20
MAX_MILESTONE_VALUE = 10_000_000

_MAX_NAME_LENGTH = 80


class SettingsError(ValueError):
    pass


def _clean_interface(value) -> dict:
    """Valida as preferências de interface; campos ausentes mantêm o padrão."""
    if not isinstance(value, dict) or set(value) - set(DEFAULT_SETTINGS["interface"]):
        raise SettingsError("Formato de preferências de interface inválido.")
    cleaned = dict(DEFAULT_SETTINGS["interface"])
    if "theme" in value:
        if value["theme"] not in INTERFACE_THEMES:
            raise SettingsError("Tema inválido.")
        cleaned["theme"] = value["theme"]
    if "scale" in value:
        if isinstance(value["scale"], bool) or value["scale"] not in INTERFACE_SCALES:
            raise SettingsError("Tamanho da interface inválido.")
        cleaned["scale"] = value["scale"]
    if "high_contrast" in value:
        if not isinstance(value["high_contrast"], bool):
            raise SettingsError("Modo de acessibilidade inválido.")
        cleaned["high_contrast"] = value["high_contrast"]
    return cleaned


def _clean_milestones(value) -> dict:
    if not isinstance(value, dict) or set(value) - set(MILESTONE_METRICS):
        raise SettingsError("Formato de marcos inválido.")
    cleaned = {}
    for metric in MILESTONE_METRICS:
        raw = value.get(metric, [])
        if not isinstance(raw, list):
            raise SettingsError("Formato de marcos inválido.")
        numbers = set()
        for item in raw:
            if isinstance(item, bool) or not isinstance(item, int) or not 1 <= item <= MAX_MILESTONE_VALUE:
                raise SettingsError(f"Cada marco deve ser um número inteiro entre 1 e {MAX_MILESTONE_VALUE:,}.".replace(",", "."))
            numbers.add(item)
        if len(numbers) > MAX_MILESTONES_PER_METRIC:
            raise SettingsError(f"Use no máximo {MAX_MILESTONES_PER_METRIC} marcos por tipo.")
        cleaned[metric] = sorted(numbers)
    return cleaned


class SettingsStore:
    """Lê e grava as preferências do usuário em um arquivo JSON independente do banco.

    Além das preferências públicas, guarda o verificador scrypt da senha de exportação
    (exportação protegida). A senha em si nunca é gravada, e o verificador nunca é devolvido pela API.
    """

    def __init__(self, config_dir: Path):
        self.path = Path(config_dir) / SETTINGS_FILENAME
        self._lock = threading.Lock()

    def load(self) -> dict:
        """Configurações completas, incluindo o verificador (uso interno do servidor)."""
        with self._lock:
            return self._read()

    def public(self) -> dict:
        """Configurações seguras para enviar à interface."""
        settings = self.load()
        return {
            "user_name": settings["user_name"],
            "milestones": settings["milestones"],
            "interface": settings["interface"],
            "export_password_set": settings["export_password"] is not None,
        }

    def _read(self) -> dict:
        settings = json.loads(json.dumps(DEFAULT_SETTINGS))
        settings["export_password"] = None
        stored = {}
        if self.path.exists():
            try:
                stored = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                stored = {}
        if not isinstance(stored, dict):
            stored = {}
        if isinstance(stored.get("user_name"), str):
            settings["user_name"] = stored["user_name"]
        try:
            settings["milestones"] = _clean_milestones(stored.get("milestones", settings["milestones"]))
        except SettingsError:
            pass
        try:
            settings["interface"] = _clean_interface(stored.get("interface", settings["interface"]))
        except SettingsError:
            pass
        if isinstance(stored.get("export_password"), dict):
            settings["export_password"] = stored["export_password"]
        return settings

    def _write(self, settings: dict) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(settings, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, self.path)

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
        if "milestones" in changes:
            changes = {**changes, "milestones": _clean_milestones(changes["milestones"])}
        if "interface" in changes:
            changes = {**changes, "interface": _clean_interface(changes["interface"])}
        with self._lock:
            settings = self._read()
            settings.update(changes)
            self._write(settings)
        return self.public()

    def set_export_verifier(self, verifier: dict | None) -> None:
        with self._lock:
            settings = self._read()
            settings["export_password"] = verifier
            self._write(settings)
