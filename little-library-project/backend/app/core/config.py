"""Environment-based configuration (Pydantic settings)."""

from functools import lru_cache
from pathlib import Path

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent


def normalise_database_url(value: str) -> str:
    """Use the psycopg 3 driver for plain postgresql:// URLs."""
    for prefix in ("postgresql://", "postgres://"):
        if value.startswith(prefix):
            return "postgresql+psycopg://" + value[len(prefix) :]
    return value


class Settings(BaseSettings):
    """Read from environment variables, then backend/.env, then the repository's .env."""

    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "The Little Library API"
    environment: str = "development"
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/little_library"
    # Comma-separated list of origins allowed to call the API from a browser.
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"
    api_prefix: str = "/api"
    max_cover_bytes: int = 2 * 1024 * 1024
    google_books_api_key: str = ""
    max_attachment_bytes: int = 10 * 1024 * 1024
    notebook_storage_dir: Path = REPO_ROOT / "data" / "notebook-uploads"
    # Optional password authentication (recommended when the library is reachable
    # over a network). Both secrets come from the environment, never the frontend.
    auth_enabled: bool = False
    auth_password_hash: str = ""
    session_secret: str = ""
    # Optional AI providers (Version 7). Keys stay in the environment only.
    ai_openai_base_url: str = "https://api.openai.com/v1"
    ai_openai_api_key: str = ""
    ai_openai_models: str = "gpt-4o-mini,gpt-4o"
    ai_anthropic_api_key: str = ""
    ai_anthropic_models: str = "claude-3-5-haiku-latest"

    @field_validator("database_url")
    @classmethod
    def _use_psycopg_driver(cls, value: str) -> str:
        return normalise_database_url(value)

    @model_validator(mode="after")
    def _require_auth_secrets(self) -> "Settings":
        if self.auth_enabled and (not self.auth_password_hash.strip() or not self.session_secret.strip()):
            raise ValueError(
                "AUTH_ENABLED=true requires AUTH_PASSWORD_HASH (scrypt) and SESSION_SECRET "
                "in the environment. See docs/V6_COMPLETION.md."
            )
        if "*" in self.cors_origin_list:
            raise ValueError("CORS_ORIGINS must list explicit origins, never '*'.")
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
