"""Criptografia opcional da exportação/importação.

Somente primitivos consolidados (nada de criptografia própria):
- derivação de chave e verificador de senha: scrypt (`hashlib.scrypt`, OpenSSL), sal aleatório;
- cifragem autenticada: AES-256-GCM (`cryptography`), nonce aleatório de 96 bits;
- comparação do verificador em tempo constante (`hmac.compare_digest`).

A senha nunca é armazenada: as configurações guardam apenas o verificador scrypt.
Os parâmetros do scrypt ficam registrados no verificador e no arquivo cifrado, para
que possam evoluir sem quebrar arquivos antigos.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .repository import ValidationError

ENVELOPE_FORMAT = "unbris-encrypted"
ENVELOPE_VERSION = 1
ENCRYPTED_EXTENSION = ".unbris"

# Parâmetros recomendados (OWASP) para scrypt: N=2^17, r=8, p=1 (~128 MiB, ~0,5 s).
SCRYPT_N = 2**17
SCRYPT_R = 8
SCRYPT_P = 1
_SCRYPT_MAXMEM = 512 * 1024 * 1024
_MAX_SCRYPT_N = 2**20

# Política da senha de exportação.
MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LENGTH = 256
SEQUENCE_RUN = 3  # 3 ou mais dígitos consecutivos em sequência (ex.: 123, 987) são proibidos


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _unb64(text) -> bytes:
    try:
        return base64.b64decode(text, validate=True)
    except Exception:
        raise ValidationError("Arquivo protegido inválido ou corrompido.") from None


def _has_digit_sequence(password: str, run: int = SEQUENCE_RUN) -> bool:
    for i in range(len(password) - run + 1):
        chunk = password[i : i + run]
        if not chunk.isascii() or not chunk.isdigit():
            continue
        steps = {int(chunk[j + 1]) - int(chunk[j]) for j in range(run - 1)}
        if steps == {1} or steps == {-1}:
            return True
    return False


def password_problems(password) -> list[str]:
    """Lista as regras da política que a senha não atende (vazia = senha aceita)."""
    if not isinstance(password, str):
        return ["Informe uma senha."]
    problems = []
    if len(password) < MIN_PASSWORD_LENGTH:
        problems.append(f"Use pelo menos {MIN_PASSWORD_LENGTH} caracteres.")
    if len(password) > MAX_PASSWORD_LENGTH:
        problems.append(f"Use no máximo {MAX_PASSWORD_LENGTH} caracteres.")
    if not any(not ch.isalnum() and not ch.isspace() for ch in password):
        problems.append("Inclua pelo menos um sinal (ex.: @ ! # $ % & *).")
    if _has_digit_sequence(password):
        problems.append("Não use números em sequência (ex.: 123, 4567, 987).")
    return problems


def validate_password(password) -> str:
    problems = password_problems(password)
    if problems:
        raise ValidationError(" ".join(problems))
    return password


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    if not (2 <= n <= _MAX_SCRYPT_N) or n & (n - 1) or not (1 <= r <= 32) or not (1 <= p <= 16):
        raise ValidationError("Parâmetros de proteção inválidos.")
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, maxmem=_SCRYPT_MAXMEM, dklen=32)


def make_verifier(password: str) -> dict:
    validate_password(password)
    salt = os.urandom(16)
    digest = _scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return {"algorithm": "scrypt", "n": SCRYPT_N, "r": SCRYPT_R, "p": SCRYPT_P, "salt": _b64(salt), "hash": _b64(digest)}


def check_verifier(password, verifier) -> bool:
    if not isinstance(password, str) or not isinstance(verifier, dict) or verifier.get("algorithm") != "scrypt":
        return False
    try:
        digest = _scrypt(password, _unb64(verifier["salt"]), int(verifier["n"]), int(verifier["r"]), int(verifier["p"]))
        return hmac.compare_digest(digest, _unb64(verifier["hash"]))
    except (KeyError, TypeError, ValueError, ValidationError):
        return False


def _aad(header: dict) -> bytes:
    return json.dumps(header, sort_keys=True, separators=(",", ":")).encode("utf-8")


def encrypt_export(plaintext: str, inner_format: str, password: str) -> str:
    """Gera o arquivo protegido: cabeçalho público (autenticado como AAD) + conteúdo cifrado."""
    salt = os.urandom(16)
    nonce = os.urandom(12)
    header = {
        "format": ENVELOPE_FORMAT,
        "version": ENVELOPE_VERSION,
        "inner_format": inner_format,
        "kdf": {"name": "scrypt", "n": SCRYPT_N, "r": SCRYPT_R, "p": SCRYPT_P, "salt": _b64(salt)},
        "cipher": {"name": "AES-256-GCM", "nonce": _b64(nonce)},
    }
    key = _scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext.encode("utf-8"), _aad(header))
    return json.dumps({**header, "ciphertext": _b64(ciphertext)}, ensure_ascii=False, indent=2) + "\n"


def parse_envelope(content: str) -> dict | None:
    """Devolve o envelope se o conteúdo for um arquivo protegido do UNBRIS; senão, None."""
    if not isinstance(content, str) or ENVELOPE_FORMAT not in content[:2000]:
        return None
    try:
        data = json.loads(content)
    except json.JSONDecodeError:
        return None
    if isinstance(data, dict) and data.get("format") == ENVELOPE_FORMAT:
        return data
    return None


def decrypt_export(envelope: dict, password) -> tuple[str, str]:
    """Valida a senha e devolve (conteúdo, formato interno). Falha sem revelar o motivo exato."""
    if not isinstance(password, str) or not password:
        raise ValidationError("Informe a senha do arquivo protegido.")
    if envelope.get("version") != ENVELOPE_VERSION:
        raise ValidationError("Versão de arquivo protegido não suportada.")
    try:
        kdf, cipher = envelope["kdf"], envelope["cipher"]
        if kdf.get("name") != "scrypt" or cipher.get("name") != "AES-256-GCM":
            raise ValidationError("Algoritmo de proteção não suportado.")
        header = {k: envelope[k] for k in ("format", "version", "inner_format", "kdf", "cipher")}
        key = _scrypt(password, _unb64(kdf["salt"]), int(kdf["n"]), int(kdf["r"]), int(kdf["p"]))
        plaintext = AESGCM(key).decrypt(_unb64(cipher["nonce"]), _unb64(envelope["ciphertext"]), _aad(header))
    except InvalidTag:
        raise ValidationError("Senha incorreta ou arquivo corrompido.") from None
    except (KeyError, TypeError, ValueError, AttributeError):
        raise ValidationError("Arquivo protegido inválido ou corrompido.") from None
    inner = envelope.get("inner_format")
    if inner not in ("json", "md"):
        raise ValidationError("Arquivo protegido inválido ou corrompido.")
    return plaintext.decode("utf-8"), inner
