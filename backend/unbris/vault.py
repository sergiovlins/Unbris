"""Neurônios Protegidos: chave de dados, sessão de desbloqueio e cifragem por campo.

Modelo (somente primitivos criptográficos consolidados):
- Uma chave de dados (DEK) aleatória de 256 bits cifra título e Sub-dados dos Neurônios
  protegidos com AES-256-GCM. Cada campo usa nonce próprio e dados associados (AAD) que o
  amarram ao registro (ex.: ``neuron-title:42``), impedindo trocar textos cifrados entre registros.
- A DEK fica no banco cifrada por uma chave derivada da **senha global** (a mesma da exportação protegida) via
  scrypt. Trocar a senha só recifra a DEK; sem a senha, o conteúdo é ilegível — por isso o
  reset da senha exige excluir os Neurônios protegidos.
- Títulos protegidos ficam no banco como impressão HMAC-SHA256 (``prot:…``), garantindo
  unicidade sem revelar o texto.
- Desbloqueada, a DEK fica apenas na memória do servidor e expira após
  ``SESSION_IDLE_SECONDS`` sem uso (decisão do responsável).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import threading
import time

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import security
from .repository_errors import DomainError, ValidationError

ENC_PREFIX = "enc:v1:"
FINGERPRINT_PREFIX = "prot:"
SESSION_IDLE_SECONDS = 15 * 60
PROTECTED_NEURON_LABEL = "Neurônio protegido"
PROTECTED_CONNECTION_LABEL = "Sinapse protegida"


class VaultLockedError(DomainError):
    """O recurso pertence aos Neurônios Protegidos e a sessão não está desbloqueada."""

    status = 403

    def __init__(self, message: str = "Neurônio protegido. Desbloqueie os Neurônios Protegidos para continuar."):
        super().__init__(message, extra={"locked": True})


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.b64decode(text, validate=True)


def wrap_new_key(password: str) -> tuple[bytes, dict]:
    """Cria uma DEK nova e devolve (dek, registro com a DEK cifrada pela senha)."""
    dek = AESGCM.generate_key(bit_length=256)
    return dek, wrap_key(dek, password)


def wrap_key(dek: bytes, password: str) -> dict:
    salt, nonce = os.urandom(16), os.urandom(12)
    params = {"n": security.SCRYPT_N, "r": security.SCRYPT_R, "p": security.SCRYPT_P}
    kek = security._scrypt(password, salt, params["n"], params["r"], params["p"])
    wrapped = AESGCM(kek).encrypt(nonce, dek, b"unbris-vault-key")
    return {"salt": _b64(salt), **params, "nonce": _b64(nonce), "wrapped": _b64(wrapped)}


def unwrap_key(record: dict, password: str) -> bytes:
    try:
        kek = security._scrypt(password, _unb64(record["salt"]), int(record["n"]), int(record["r"]), int(record["p"]))
        return AESGCM(kek).decrypt(_unb64(record["nonce"]), _unb64(record["wrapped"]), b"unbris-vault-key")
    except (InvalidTag, KeyError, TypeError, ValueError):
        raise ValidationError(
            "A senha não abre a chave dos Neurônios Protegidos. Se ela foi esquecida ou trocada fora do UNBRIS, "
            "use “Redefinir senha” em Configurações › Segurança."
        ) from None


class VaultSession:
    """Estado de desbloqueio (somente em memória)."""

    def __init__(self, idle_seconds: int | None = None, clock=time.monotonic):
        self._dek: bytes | None = None
        self._last_used = 0.0
        self._idle = idle_seconds
        self._clock = clock
        self._lock = threading.Lock()

    @property
    def idle_seconds(self) -> int:
        return SESSION_IDLE_SECONDS if self._idle is None else self._idle

    def open(self, dek: bytes) -> None:
        with self._lock:
            self._dek = dek
            self._last_used = self._clock()

    def close(self) -> None:
        with self._lock:
            self._dek = None

    @property
    def unlocked(self) -> bool:
        with self._lock:
            if self._dek is not None and self._clock() - self._last_used > self.idle_seconds:
                self._dek = None  # expirou por inatividade
            return self._dek is not None

    def seconds_left(self) -> int:
        with self._lock:
            if self._dek is None:
                return 0
            return max(0, int(self.idle_seconds - (self._clock() - self._last_used)))

    def _key(self) -> bytes:
        if not self.unlocked:
            raise VaultLockedError()
        with self._lock:
            self._last_used = self._clock()
            return self._dek  # type: ignore[return-value]

    def encrypt(self, text: str, aad: str) -> str:
        nonce = os.urandom(12)
        return ENC_PREFIX + _b64(nonce + AESGCM(self._key()).encrypt(nonce, text.encode("utf-8"), aad.encode("utf-8")))

    def decrypt(self, token: str, aad: str) -> str:
        if not isinstance(token, str) or not token.startswith(ENC_PREFIX):
            return token
        raw = _unb64(token[len(ENC_PREFIX):])
        try:
            return AESGCM(self._key()).decrypt(raw[:12], raw[12:], aad.encode("utf-8")).decode("utf-8")
        except InvalidTag:
            raise ValidationError("Conteúdo protegido corrompido ou cifrado com outra chave.") from None

    def fingerprint(self, key: str) -> str:
        return FINGERPRINT_PREFIX + hmac.new(self._key(), b"title:" + key.encode("utf-8"), hashlib.sha256).hexdigest()
