from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken, MultiFernet


ENCRYPTED_TOKEN_PREFIX = "enc:v1:"


class TokenEncryptionError(Exception):
    """Raised when an encrypted token cannot be decrypted."""


class TokenEncryptionService:
    def __init__(self, keys: list[str] | None = None) -> None:
        cleaned_keys = [key.strip() for key in keys or [] if key.strip()]
        self._fernet = (
            MultiFernet([Fernet(key.encode("utf-8")) for key in cleaned_keys])
            if cleaned_keys
            else None
        )

    @property
    def is_enabled(self) -> bool:
        return self._fernet is not None

    def encrypt(self, value: str) -> str:
        if not self._fernet or value.startswith(ENCRYPTED_TOKEN_PREFIX):
            return value

        encrypted_value = self._fernet.encrypt(value.encode("utf-8")).decode("utf-8")
        return f"{ENCRYPTED_TOKEN_PREFIX}{encrypted_value}"

    def decrypt(self, value: str) -> str:
        if not value.startswith(ENCRYPTED_TOKEN_PREFIX):
            return value

        if not self._fernet:
            raise TokenEncryptionError("Token encryption key is not configured.")

        encrypted_value = value.removeprefix(ENCRYPTED_TOKEN_PREFIX)
        try:
            return self._fernet.decrypt(encrypted_value.encode("utf-8")).decode("utf-8")
        except InvalidToken as exc:
            raise TokenEncryptionError("Unable to decrypt token.") from exc
