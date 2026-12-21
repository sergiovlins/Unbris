"""API HTTP local do U.N.B.R.I.S. (somente biblioteca padrão + DuckDB).

Escuta apenas em 127.0.0.1 e também serve a interface React compilada
(`frontend/dist`), de modo que todo o sistema funciona offline.
"""

from __future__ import annotations

import json
import mimetypes
import re
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

import duckdb

from . import __version__
from .config import FRONTEND_DIST, PREDEFINED_MILESTONES, SettingsError, SettingsStore
from . import security
from .portability import MAX_IMPORT_BYTES, export_json, export_markdown, parse_import
from .repository import ConflictError, DomainError, Repository, ValidationError
from .repository_errors import DomainError as _DomainError

MAX_BODY_BYTES = MAX_IMPORT_BYTES + 1024 * 1024
_ALLOWED_HOSTS = {"127.0.0.1", "localhost", "[::1]"}


class App:
    """Agrupa as dependências do servidor (facilita testes com diretórios temporários)."""

    def __init__(self, repo: Repository, settings: SettingsStore, static_dir: Path | None = FRONTEND_DIST):
        self.repo = repo
        self.settings = settings
        self.static_dir = Path(static_dir).resolve() if static_dir else None
        # O repositório consulta os limites de marcos configurados pelo usuário.
        repo.milestones_provider = lambda: PREDEFINED_MILESTONES
        # Marcos predefinidos já alcançados geram o alerta ao iniciar o servidor.
        repo.evaluate_milestones()


Route = tuple[str, "re.Pattern[str]", str]
_ROUTES: list[Route] = [
    ("GET", re.compile(r"^/api/health$"), "health"),
    ("GET", re.compile(r"^/api/settings$"), "get_settings"),
    ("PUT", re.compile(r"^/api/settings$"), "put_settings"),
    ("GET", re.compile(r"^/api/stats$"), "stats"),
    ("GET", re.compile(r"^/api/neurons$"), "list_neurons"),
    ("GET", re.compile(r"^/api/neurons/lookup$"), "lookup_title"),
    ("POST", re.compile(r"^/api/neurons$"), "create_neuron"),
    ("GET", re.compile(r"^/api/neurons/(\d+)$"), "get_neuron"),
    ("PUT", re.compile(r"^/api/neurons/(\d+)$"), "update_neuron"),
    ("DELETE", re.compile(r"^/api/neurons/(\d+)$"), "delete_neuron"),
    ("POST", re.compile(r"^/api/neurons/(\d+)/subdata$"), "add_subdata"),
    ("PUT", re.compile(r"^/api/subdata/(\d+)$"), "update_subdata"),
    ("DELETE", re.compile(r"^/api/subdata/(\d+)$"), "delete_subdata"),
    ("POST", re.compile(r"^/api/connections$"), "add_connection"),
    ("DELETE", re.compile(r"^/api/connections/(\d+)$"), "delete_connection"),
    ("GET", re.compile(r"^/api/graph$"), "graph"),
    ("GET", re.compile(r"^/api/search$"), "search"),
    ("GET", re.compile(r"^/api/export$"), "export"),
    ("POST", re.compile(r"^/api/export$"), "export_protected"),
    ("GET", re.compile(r"^/api/history$"), "history"),
    ("GET", re.compile(r"^/api/history/events$"), "history_events"),
    ("GET", re.compile(r"^/api/notifications$"), "notifications"),
    ("POST", re.compile(r"^/api/notifications/read$"), "notifications_read"),
    ("POST", re.compile(r"^/api/security/password-policy$"), "password_policy"),
    ("PUT", re.compile(r"^/api/security/export-password$"), "set_export_password"),
    ("POST", re.compile(r"^/api/security/export-password/remove$"), "remove_export_password"),
    ("GET", re.compile(r"^/api/vault$"), "vault_status"),
    ("POST", re.compile(r"^/api/vault/unlock$"), "vault_unlock"),
    ("POST", re.compile(r"^/api/vault/lock$"), "vault_lock"),
    ("GET", re.compile(r"^/api/vault/neurons$"), "vault_neurons"),
    ("POST", re.compile(r"^/api/vault/reset$"), "vault_reset"),
    ("POST", re.compile(r"^/api/neurons/(\d+)/protect$"), "protect_neuron"),
    ("POST", re.compile(r"^/api/neurons/(\d+)/unprotect$"), "unprotect_neuron"),
    ("POST", re.compile(r"^/api/import/preview$"), "import_preview"),
    ("POST", re.compile(r"^/api/import/commit$"), "import_commit"),
]


class PasswordLockedError(_DomainError):
    """Senha global temporariamente bloqueada por tentativas incorretas."""

    status = 429

    def __init__(self, retry_after: int):
        minutes = max(1, (retry_after + 59) // 60)
        super().__init__(
            f"Muitas tentativas incorretas. Tente novamente em {minutes} minuto{'s' if minutes > 1 else ''}. "
            "Se esqueceu a senha, você pode redefini-la em Configurações › Segurança.",
            extra={"locked_out": True, "retry_after": retry_after, "suggest_reset": True},
        )


class WrongPasswordError(_DomainError):
    status = 403

    def __init__(self, message: str, guard: dict):
        extra = {"wrong_password": True, "locked_out": guard["locked"], "retry_after": guard["retry_after"]}
        if guard["locked"]:
            extra["suggest_reset"] = True
            message += " Muitas tentativas: a senha foi bloqueada por 10 minutos. Se a esqueceu, redefina-a em Configurações › Segurança."
        super().__init__(message, extra=extra)


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def make_handler(app: App):
    class Handler(BaseHTTPRequestHandler):
        server_version = f"UNBRIS/{__version__}"
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):  # registro enxuto no terminal
            print(f"[unbris] {self.address_string()} {fmt % args}")

        # -------------------------------------------------------------- despacho
        def do_GET(self):
            self._dispatch("GET")

        def do_POST(self):
            self._dispatch("POST")

        def do_PUT(self):
            self._dispatch("PUT")

        def do_DELETE(self):
            self._dispatch("DELETE")

        def _dispatch(self, method: str):
            # Garante que o corpo da requisição seja sempre consumido, mesmo quando o handler não o
            # lê ou a requisição é recusada antes: em conexões keep-alive, bytes que sobram no socket
            # seriam lidos como o início da próxima requisição (que falharia com HTTP 501).
            self._body_cache = None
            try:
                return self._route(method)
            finally:
                self._drain_body()

        def _drain_body(self):
            if self._body_cache is not None:
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                self.close_connection = True
                return
            if length > MAX_BODY_BYTES:
                self.close_connection = True
            elif length > 0:
                self.rfile.read(length)

        def _route(self, method: str):
            host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
            if host not in _ALLOWED_HOSTS:
                return self._send_json({"error": "Host não permitido."}, HTTPStatus.FORBIDDEN)
            url = urlsplit(self.path)
            path = url.path
            if not path.startswith("/api/"):
                if method != "GET":
                    return self._send_json({"error": "Método não permitido."}, HTTPStatus.METHOD_NOT_ALLOWED)
                return self._serve_static(path)
            self.query = parse_qs(url.query)
            allowed_path = False
            for route_method, pattern, name in _ROUTES:
                match = pattern.match(path)
                if not match:
                    continue
                allowed_path = True
                if route_method != method:
                    continue
                try:
                    if method in ("POST", "PUT") and not self._is_json_request():
                        raise ApiError(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Envie os dados em JSON.")
                    args = [int(g) for g in match.groups()]
                    return getattr(self, f"h_{name}")(*args)
                except ApiError as exc:
                    return self._send_json({"error": str(exc)}, exc.status)
                except DomainError as exc:
                    return self._send_json({"error": str(exc), **exc.extra}, exc.status)
                except duckdb.ConstraintException:
                    return self._send_json({"error": "Operação viola uma regra de integridade."}, HTTPStatus.CONFLICT)
                except Exception as exc:  # erro inesperado: não expor detalhes internos
                    print(f"[unbris] erro interno em {method} {path}: {exc!r}")
                    return self._send_json({"error": "Erro interno do servidor."}, HTTPStatus.INTERNAL_SERVER_ERROR)
            if allowed_path:
                return self._send_json({"error": "Método não permitido."}, HTTPStatus.METHOD_NOT_ALLOWED)
            return self._send_json({"error": "Rota não encontrada."}, HTTPStatus.NOT_FOUND)

        # -------------------------------------------------------------- utilitários
        def _is_json_request(self) -> bool:
            return (self.headers.get("Content-Type") or "").split(";")[0].strip().lower() == "application/json"

        def _body(self) -> dict:
            if self._body_cache is not None:
                return self._body_cache
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                raise ApiError(HTTPStatus.BAD_REQUEST, "Cabeçalho Content-Length inválido.")
            if length > MAX_BODY_BYTES:
                raise ApiError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "Requisição grande demais.")
            raw = self.rfile.read(length) if length else b""
            self._body_cache = {}  # corpo já consumido (mesmo que o JSON seja inválido)
            try:
                data = json.loads(raw.decode("utf-8") or "{}")
            except (UnicodeDecodeError, json.JSONDecodeError):
                raise ApiError(HTTPStatus.BAD_REQUEST, "JSON inválido.")
            if not isinstance(data, dict):
                raise ApiError(HTTPStatus.BAD_REQUEST, "JSON inválido.")
            self._body_cache = data
            return data

        def _q(self, name: str, default=None):
            values = self.query.get(name)
            return values[0] if values else default

        def _send_bytes(self, body: bytes, content_type: str, status=HTTPStatus.OK, extra_headers=None):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            for key, value in (extra_headers or {}).items():
                self.send_header(key, value)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _send_json(self, payload, status=HTTPStatus.OK):
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self._send_bytes(body, "application/json; charset=utf-8", status)

        def _serve_static(self, path: str):
            root = app.static_dir
            if root is None or not root.is_dir():
                return self._send_bytes(
                    "Interface não compilada. Execute `npm run build` em frontend/.".encode("utf-8"),
                    "text/plain; charset=utf-8",
                    HTTPStatus.NOT_FOUND,
                )
            target = (root / path.lstrip("/")).resolve()
            if not target.is_relative_to(root) or not target.is_file():
                target = root / "index.html"  # SPA: qualquer rota volta para o index
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript", "image/svg+xml"):
                ctype += "; charset=utf-8"
            self._send_bytes(target.read_bytes(), ctype)

        # -------------------------------------------------------------- handlers
        def h_health(self):
            self._send_json({"status": "ok", "version": __version__})

        def h_get_settings(self):
            self._send_json(app.settings.public())

        def h_put_settings(self):
            body = self._body()
            try:
                result = app.settings.update(body)
            except SettingsError as exc:
                raise ApiError(HTTPStatus.BAD_REQUEST, str(exc))
            self._send_json(result)

        def h_stats(self):
            self._send_json(app.repo.stats())

        def h_list_neurons(self):
            self._send_json(app.repo.list_neurons(self._q("limit", 24), self._q("offset", 0)))

        def h_create_neuron(self):
            body = self._body()
            protected = body.get("protected") is True  # Criar já protegido (sessão desbloqueada)
            self._send_json(app.repo.create_neuron(body.get("title"), body.get("subdata"), protected=protected), HTTPStatus.CREATED)

        def h_get_neuron(self, neuron_id):
            self._send_json(app.repo.get_neuron(neuron_id))

        def h_lookup_title(self):
            self._send_json(app.repo.lookup_title(self._q("title", "")))

        def h_update_neuron(self, neuron_id):
            # Título e cor numa única transação (antes eram duas gravações separadas)
            body = self._body()
            changes = {k: body[k] for k in ("title", "color") if k in body}
            self._send_json(app.repo.update_neuron(neuron_id, **changes))

        def h_delete_neuron(self, neuron_id):
            self._send_json(app.repo.delete_neuron(neuron_id))

        def h_add_subdata(self, neuron_id):
            body = self._body()
            self._send_json(app.repo.add_subdata(neuron_id, body.get("heading"), body.get("content")), HTTPStatus.CREATED)

        def h_update_subdata(self, sub_id):
            body = self._body()
            self._send_json(app.repo.update_subdata(sub_id, body.get("heading"), body.get("content")))

        def h_delete_subdata(self, sub_id):
            app.repo.delete_subdata(sub_id)
            self._send_json({"deleted": True})

        def h_add_connection(self, *_):
            body = self._body()
            self._send_json(app.repo.add_connection(body.get("source_id"), body.get("target_id")), HTTPStatus.CREATED)

        def h_delete_connection(self, conn_id):
            app.repo.delete_connection(conn_id)
            self._send_json({"deleted": True})

        def h_graph(self):
            self._send_json(app.repo.graph())

        def h_search(self):
            self._send_json(app.repo.search(self._q("q", ""), self._q("limit", 20), self._q("offset", 0)))

        def _render_export(self, fmt, neuron_id):
            if fmt not in ("json", "md"):
                raise ValidationError("Formato de exportação inválido. Use json ou md.")
            ids = None
            if neuron_id not in (None, ""):
                try:
                    ids = [int(neuron_id)]
                except (TypeError, ValueError):
                    raise ValidationError("Neurônio inválido.")
            data = app.repo.export_data(ids)
            now = datetime.now(timezone.utc)
            stamp = now.replace(microsecond=0).isoformat().replace("+00:00", "Z")
            text = export_json(data, stamp) if fmt == "json" else export_markdown(data, stamp)
            return text, f"unbris-export-{now.strftime('%Y%m%d-%H%M%S')}"

        def _send_download(self, body: str, ctype: str, filename: str):
            self._send_bytes(
                body.encode("utf-8"),
                ctype,
                extra_headers={"Content-Disposition": f"attachment; filename=\"{filename}\"; filename*=UTF-8''{quote(filename)}"},
            )

        def h_export(self):
            fmt = self._q("format", "json")
            text, base = self._render_export(fmt, self._q("neuron_id"))
            ctype = "application/json; charset=utf-8" if fmt == "json" else "text/markdown; charset=utf-8"
            self._send_download(text, ctype, f"{base}.{fmt}")

        def _verify_global_password(self, password, wrong_message: str) -> dict:
            """Toda verificação da senha global passa pelo controle de tentativas."""
            guard = app.settings.guard_status()
            if guard["locked"]:
                raise PasswordLockedError(guard["retry_after"])
            verifier = app.settings.load()["export_password"]
            if verifier is None:
                raise ValidationError("Cadastre a senha global em Configurações › Segurança.")
            if not security.check_verifier(password, verifier):
                raise WrongPasswordError(wrong_message, app.settings.register_failure())
            app.settings.clear_guard()
            return verifier

        def h_export_protected(self):
            """Exportação cifrada com a senha cadastrada nas configurações."""
            body = self._body()
            password = body.get("password")
            self._verify_global_password(password, "Senha de exportação incorreta.")
            fmt = body.get("format", "json")
            text, base = self._render_export(fmt, body.get("neuron_id"))
            envelope = security.encrypt_export(text, fmt, password)
            self._send_download(envelope, "application/octet-stream", f"{base}-{fmt}{security.ENCRYPTED_EXTENSION}")

        def h_password_policy(self):
            self._send_json({"problems": security.password_problems(self._body().get("password"))})

        def h_set_export_password(self):
            body = self._body()
            new_password = body.get("new_password")
            security.validate_password(new_password)
            if app.settings.load()["export_password"] is not None:
                current = body.get("current_password")
                self._verify_global_password(current, "Senha atual incorreta.")
                app.repo.vault_rewrap(current, new_password)  # A chave dos protegidos segue a senha
            app.settings.set_export_verifier(security.make_verifier(new_password))
            self._send_json(app.settings.public())

        def h_remove_export_password(self):
            if app.settings.load()["export_password"] is None:
                raise ValidationError("Nenhuma senha de exportação cadastrada.")
            self._verify_global_password(self._body().get("current_password"), "Senha atual incorreta.")
            if app.repo.protected_count() > 0:
                raise ConflictError("Existem Neurônios protegidos por esta senha. Remova a proteção deles antes de remover a senha.")
            app.repo.reset_protected()  # nenhum protegido: apenas descarta a chave vazia
            app.settings.set_export_verifier(None)
            self._send_json(app.settings.public())

        # -------------------------------------------------------------- Neurônios Protegidos
        def _vault_payload(self) -> dict:
            guard = app.settings.guard_status()
            return {
                **app.repo.vault_status(),
                "password_set": app.settings.load()["export_password"] is not None,
                "locked_out": guard["locked"],
                "retry_after": guard["retry_after"],
            }

        def h_vault_status(self):
            self._send_json(self._vault_payload())

        def h_vault_unlock(self):
            password = self._body().get("password")
            self._verify_global_password(password, "Senha incorreta.")
            app.repo.vault_unlock(password)
            self._send_json(self._vault_payload())

        def h_vault_lock(self):
            app.repo.vault_lock()
            self._send_json(self._vault_payload())

        def h_vault_neurons(self):
            self._send_json({"items": app.repo.list_protected()})

        def h_protect_neuron(self, neuron_id):
            self._send_json(app.repo.protect_neuron(neuron_id))

        def h_unprotect_neuron(self, neuron_id):
            self._send_json(app.repo.unprotect_neuron(neuron_id))

        def h_vault_reset(self):
            """Redefine a senha global excluindo exclusivamente os Neurônios protegidos.

            Não exige a senha antiga (é o caminho para quem a esqueceu) e funciona durante o
            bloqueio temporário. Exige confirmação explícita e uma nova senha válida.
            """
            body = self._body()
            if body.get("confirm") is not True:
                raise ValidationError("Confirme que os Neurônios protegidos serão excluídos.")
            verifier = security.make_verifier(body.get("new_password"))  # valida a política antes de excluir
            removed = app.repo.reset_protected()
            app.settings.set_export_verifier(verifier)
            app.settings.clear_guard()
            self._send_json({"removed": removed, "settings": app.settings.public(), "vault": self._vault_payload()})

        def h_history(self):
            self._send_json(app.repo.history(self._q("days", 30), self._q("tz_offset", 0)))

        def h_history_events(self):
            self._send_json(app.repo.events(self._q("limit", 30), self._q("offset", 0), self._q("kind", "all")))

        def h_notifications(self):
            self._send_json(app.repo.notifications(self._q("limit", 50)))

        def h_notifications_read(self):
            target = self._body().get("id")
            if target is not None and (isinstance(target, bool) or not isinstance(target, int)):
                raise ValidationError("Notificação inválida.")
            app.repo.mark_notifications_read(target)
            self._send_json(app.repo.notifications())

        def h_import_preview(self):
            body = self._body()
            content = body.get("content")
            filename = body.get("filename", "")
            envelope = security.parse_envelope(content)
            if envelope is not None:
                # Arquivo protegido — a senha é exigida antes de qualquer leitura.
                if not body.get("password"):
                    return self._send_json({"encrypted": True})
                content, inner = security.decrypt_export(envelope, body.get("password"))
                filename = f"protegido.{inner}"
            elif str(filename).lower().endswith(security.ENCRYPTED_EXTENSION):
                raise ValidationError("Arquivo protegido inválido ou corrompido.")
            self._send_json(parse_import(filename, content))

        def h_import_commit(self):
            body = self._body()
            result = app.repo.import_neurons(body.get("items"), body.get("connections"))
            self._send_json(result, HTTPStatus.CREATED)

    return Handler


def create_server(app: App, host: str = "127.0.0.1", port: int = 8765) -> ThreadingHTTPServer:
    if host not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError("Por segurança, o servidor do U.N.B.R.I.S. só escuta localmente.")
    server = ThreadingHTTPServer((host, port), make_handler(app))
    server.daemon_threads = True
    return server


__all__ = ["App", "create_server"]
