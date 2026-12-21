"""Erros de domínio do UNBRIS (módulo separado para evitar importação circular)."""

from __future__ import annotations


class DomainError(Exception):
    status = 400

    def __init__(self, message: str, extra: dict | None = None):
        super().__init__(message)
        self.extra = extra or {}


class ValidationError(DomainError):
    status = 400


class NotFoundError(DomainError):
    status = 404


class ConflictError(DomainError):
    status = 409
