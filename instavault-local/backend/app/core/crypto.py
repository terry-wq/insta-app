from __future__ import annotations

from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


class CryptoError(Exception):
    """Raised when encrypting or decrypting sensitive stored secrets fails."""


class CryptoService:
    def __init__(self, key: str) -> None:
        try:
            self._fernet = Fernet(key.encode("utf-8"))
        except Exception as exc:
            raise CryptoError("Invalid FERNET_KEY format. Expected 32 url-safe base64 bytes.") from exc

    def encrypt(self, plaintext: str) -> str:
        if not plaintext:
            return ""
        return self._fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")

    def decrypt(self, ciphertext: str) -> str:
        if not ciphertext:
            return ""
        try:
            return self._fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
        except InvalidToken as exc:
            raise CryptoError(
                "Unable to decrypt stored credentials. Check that FERNET_KEY matches the key used to encrypt them."
            ) from exc


@lru_cache(maxsize=1)
def get_crypto_service() -> CryptoService:
    settings = get_settings()
    return CryptoService(settings.effective_fernet_key)
