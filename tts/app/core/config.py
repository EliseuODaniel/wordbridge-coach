"""Configuration settings for the WordBridge Coach TTS service."""

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Audio cache settings
    AUDIO_CACHE_PATH: str = "./audio"
    MODELS_PATH: str = "./models"
    
    # TTS settings
    DEFAULT_VOICE_ENGINE: str = "piper"
    CACHE_VERSION: str = "piper-1.7"
    MAX_LOADED_VOICES: int = 1
    CPU_THREADS: int = 4
    MAX_TEXT_LENGTH: int = 500
    SUPPORTED_LANGUAGES: list[str] = ["en", "es", "fr", "pt"]
    
    class Config:
        env_file = ".env"


settings = Settings()
