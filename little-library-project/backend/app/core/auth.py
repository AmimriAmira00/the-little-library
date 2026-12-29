"""Password hashing and signed session tokens for the optional single-owner login.

The token format is shared with the Next.js host so a session issued by one
implementation is accepted by the other when both point at the same environment:

    <base64url(json payload)>.<base64url(HMAC-SHA256(secret, payload))>
"""

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Any

COOKIE_NAME = "little_library_session"
SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32
    )
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    parts = stored.strip().split("$")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    try:
        salt = bytes.fromhex(parts[1])
        expected = bytes.fromhex(parts[2])
    except ValueError:
        return False
    try:
        actual = hashlib.scrypt(
            password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=len(expected)
        )
    except ValueError:
        return False
    return hmac.compare_digest(actual, expected)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64url(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def create_session_token(secret: str, ttl: int = SESSION_TTL_SECONDS) -> tuple[str, int]:
    now = int(time.time())
    expires = now + ttl
    payload: dict[str, Any] = {"iat": now, "exp": expires, "nonce": secrets.token_hex(12)}
    body = _b64url(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signature = _b64url(hmac.new(secret.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest())
    return f"{body}.{signature}", expires


def verify_session_token(secret: str, token: str | None) -> bool:
    if not token or "." not in token:
        return False
    body, _, signature = token.partition(".")
    expected = _b64url(hmac.new(secret.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest())
    if not hmac.compare_digest(signature, expected):
        return False
    try:
        payload = json.loads(_unb64url(body))
        exp = int(payload["exp"])
        int(payload["iat"])
    except (ValueError, KeyError, TypeError):
        return False
    return int(time.time()) < exp
