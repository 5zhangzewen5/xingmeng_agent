import hashlib
import json
import os
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_MAGIC = b"SD01"
_NONCE_BYTES = 12
_ASSOCIATED_DATA = b"star-dream-sensitive-payload-v1"


class PayloadDecryptionError(Exception):
    pass


class PayloadCipher:
    def __init__(self, secret: str) -> None:
        key = hashlib.sha256(secret.encode("utf-8")).digest()
        self._cipher = AESGCM(key)

    def encrypt_json(self, value: Any) -> bytes:
        plaintext = json.dumps(
            value,
            ensure_ascii=False,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")
        nonce = os.urandom(_NONCE_BYTES)
        ciphertext = self._cipher.encrypt(nonce, plaintext, _ASSOCIATED_DATA)
        return _MAGIC + nonce + ciphertext

    def decrypt_json(self, payload: bytes) -> Any:
        if len(payload) <= len(_MAGIC) + _NONCE_BYTES or not payload.startswith(_MAGIC):
            raise PayloadDecryptionError("加密载荷格式无效")

        nonce_start = len(_MAGIC)
        nonce = payload[nonce_start : nonce_start + _NONCE_BYTES]
        ciphertext = payload[nonce_start + _NONCE_BYTES :]
        try:
            plaintext = self._cipher.decrypt(nonce, ciphertext, _ASSOCIATED_DATA)
            return json.loads(plaintext.decode("utf-8"))
        except Exception as exc:
            raise PayloadDecryptionError("加密载荷无法解密") from exc
