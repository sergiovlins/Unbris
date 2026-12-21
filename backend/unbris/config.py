"""Caminhos da aplicação e configurações locais em JSON."""

from __future__ import annotations

import json
import os
import threading
import time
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
    # Preferências da aba Interface (tema, escala e modo de acessibilidade).
    # "scale" é "auto" (135% em 1920px, reduzindo até 100% em 1366px) ou um
    # percentual manual de 100 a 150 (passos de 5). "effects" = intensidade dos efeitos
    # visuais (linhas, brilhos e sinais), salva separadamente por tema.
    "interface": {"theme": "dark", "scale": "auto", "high_contrast": False, "effects": {"dark": "normal", "light": "normal"}},
}
INTERFACE_THEMES = ("dark", "light")
INTERFACE_SCALE_MIN, INTERFACE_SCALE_MAX, INTERFACE_SCALE_STEP = 100, 150, 5
INTERFACE_EFFECT_LEVELS = ("soft", "normal", "strong")
MILESTONE_METRICS = ("neurons", "connections")
MAX_MILESTONES_PER_METRIC = 20
MAX_MILESTONE_VALUE = 10_000_000

_MAX_NAME_LENGTH = 80


class SettingsError(ValueError):
    pass


# Bloqueio temporário da senha global (decisão do responsável):
# na 2ª tentativa incorreta seguida, 10 minutos fixos (sem progressão exponencial). O estado é
# gravado no settings.json e, portanto, continua valendo após reiniciar o UNBRIS.
PASSWORD_MAX_FAILURES = 2
PASSWORD_LOCK_SECONDS = 10 * 60


def _clean_interface(value) -> dict:
    """Valida as preferências de interface; campos ausentes mantêm o padrão."""
    if not isinstance(value, dict) or set(value) - set(DEFAULT_SETTINGS["interface"]):
        raise SettingsError("Formato de preferências de interface inválido.")
    cleaned = json.loads(json.dumps(DEFAULT_SETTINGS["interface"]))
    if "theme" in value:
        if value["theme"] not in INTERFACE_THEMES:
            raise SettingsError("Tema inválido.")
        cleaned["theme"] = value["theme"]
    if "scale" in value:
        scale = value["scale"]
        valid_manual = (
            isinstance(scale, int) and not isinstance(scale, bool)
            and INTERFACE_SCALE_MIN <= scale <= INTERFACE_SCALE_MAX and scale % INTERFACE_SCALE_STEP == 0
        )
        if scale != "auto" and not valid_manual:
            raise SettingsError("Tamanho da interface inválido (use automático ou de 100% a 150%, de 5 em 5).")
        cleaned["scale"] = scale
    if "effects" in value:
        effects = value["effects"]
        if not isinstance(effects, dict) or set(effects) - set(INTERFACE_THEMES):
            raise SettingsError("Intensidade dos efeitos inválida.")
        for theme, level in effects.items():
            if level not in INTERFACE_EFFECT_LEVELS:
                raise SettingsError("Intensidade dos efeitos inválida.")
            cleaned["effects"][theme] = level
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
            "interface": settings["interface"],
            "export_password_set": settings["export_password"] is not None,
        }

    def _read(self) -> dict:
        settings = json.loads(json.dumps(DEFAULT_SETTINGS))
        settings["export_password"] = None
        settings["password_guard"] = {"failures": 0, "locked_until": 0.0}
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
            settings["interface"] = _clean_interface(stored.get("interface", settings["interface"]))
        except SettingsError:
            pass
        guard = stored.get("password_guard")
        if isinstance(guard, dict):
            failures, until = guard.get("failures", 0), guard.get("locked_until", 0)
            if isinstance(failures, int) and not isinstance(failures, bool) and isinstance(until, (int, float)) and not isinstance(until, bool):
                settings["password_guard"] = {"failures": max(0, failures), "locked_until": float(until)}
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
        if "interface" in changes:
            changes = {**changes, "interface": _clean_interface(changes["interface"])}
        with self._lock:
            settings = self._read()
            settings.update(changes)
            self._write(settings)
        return self.public()

    # ------------------------------------------------------------------ Tentativas de senha
    clock = staticmethod(time.time)

    def guard_status(self) -> dict:
        guard = self.load()["password_guard"]
        remaining = guard["locked_until"] - self.clock()
        return {"locked": remaining > 0, "retry_after": max(0, int(remaining + 0.999)), "failures": guard["failures"]}

    def register_failure(self) -> dict:
        with self._lock:
            settings = self._read()
            guard = settings["password_guard"]
            guard["failures"] += 1
            if guard["failures"] >= PASSWORD_MAX_FAILURES:
                guard["failures"] = 0
                guard["locked_until"] = self.clock() + PASSWORD_LOCK_SECONDS
            self._write(settings)
        return self.guard_status()

    def clear_guard(self) -> None:
        with self._lock:
            settings = self._read()
            if settings["password_guard"] != {"failures": 0, "locked_until": 0.0}:
                settings["password_guard"] = {"failures": 0, "locked_until": 0.0}
                self._write(settings)

    def set_export_verifier(self, verifier: dict | None) -> None:
        with self._lock:
            settings = self._read()
            settings["export_password"] = verifier
            self._write(settings)


# Decisão do responsável: os marcos de notificação passam a ser
# PREDEFINIDOS pelo projeto — o usuário não os configura mais. As quantidades ainda serão
# estipuladas pelo responsável; até lá a lista fica vazia e nenhum alerta é gerado.
# Para ativar, preencha as listas abaixo (ex.: {"neurons": [10, 50], "connections": [25]}).
PREDEFINED_MILESTONES: dict = _clean_milestones({"neurons": [], "connections": []})
