from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="FT_", extra="ignore")

    data_dir: Path = DATA_DIR
    db_path: Path = DATA_DIR / "finance.db"

    # Yahoo is unofficial and bans aggressively, so the sustained rate stays low.
    # The burst is sized to the largest fan-out the app performs -- eleven sector
    # documents for the market grid -- so one user action never queues behind the
    # pacer, while the mean over any real session stays at the sustained rate.
    yahoo_rate_per_sec: float = 2.0
    yahoo_burst: int = 12
    yahoo_max_retries: int = 4

    # Company marks come from a ticker-keyed CDN, proxied and cached by the API so the
    # browser only ever talks to one origin. Set FT_LOGO_URL="" to draw monograms only
    # and make the app fully offline after the market data itself.
    logo_url: str = "https://assets.parqet.com/logos/symbol/{symbol}"

    # Host headers the API answers; see the DNS-rebinding note in main.py.
    allowed_hosts: list[str] = ["127.0.0.1", "localhost"]

    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "tauri://localhost",
    ]


settings = Settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
