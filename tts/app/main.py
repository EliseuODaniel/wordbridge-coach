"""WordBridge Coach TTS service - main FastAPI application."""

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
import os

from app.api.api_v1.api import api_router
from app.core.config import settings
from app.services.tts_service import get_tts_service

app = FastAPI(
    title="WordBridge Coach TTS Service",
    version="0.1.0",
    description="Text-to-Speech service for WordBridge Coach vocabulary training",
)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Allow all origins for TTS service
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API router
app.include_router(api_router, prefix="/api")

# Ensure audio cache directory exists
os.makedirs(settings.AUDIO_CACHE_PATH, exist_ok=True)


@app.get("/health")
async def health_check():
    """Report readiness when at least one complete voice model is installed."""
    service = get_tts_service()
    available_languages = sorted(service.voices)
    if not available_languages:
        raise HTTPException(status_code=503, detail="No TTS voice models installed")
    return {
        "status": "healthy",
        "service": "WordBridge Coach TTS Service",
        "engine": settings.DEFAULT_VOICE_ENGINE,
        "available_languages": available_languages,
        "loaded_languages": service.loaded_languages,
    }


@app.get("/")
async def root():
    """Root endpoint"""
    return {
        "message": "WordBridge Coach TTS Service",
        "version": "0.1.0",
        "endpoints": ["/api/tts/word", "/api/tts/sentence", "/api/tts/audio"]
    }


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8001,
        reload=True
    )
