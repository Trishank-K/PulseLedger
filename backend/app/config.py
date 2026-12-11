from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "PulseLedger API"
    app_version: str = "1.0.0"
    database_url: str = "postgresql+asyncpg://pulseledger:pulseledger@localhost:5432/pulseledger"
    database_url_sync: str = "postgresql+psycopg2://pulseledger:pulseledger@localhost:5432/pulseledger"
    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://localhost:8080"
    embedded_analytics_worker: bool = True
    analytics_poll_interval_seconds: float = 0.75
    auto_seed_on_empty: bool = True
    pg_notify_channel: str = "pulseledger_events"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def is_postgres(self) -> bool:
        return self.database_url.startswith("postgresql")


@lru_cache
def get_settings() -> Settings:
    return Settings()
