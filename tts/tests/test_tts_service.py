"""Regression tests for the local TTS runtime."""

from __future__ import annotations

import asyncio
import tempfile
import unittest
import wave
from collections import Counter
from pathlib import Path

from app.services.tts_service import TTSService


class FakeVoice:
    def __init__(self, language: str, synthesis_calls: Counter[str]) -> None:
        self.language = language
        self.synthesis_calls = synthesis_calls

    def synthesize_wav(self, text: str, wav_file: wave.Wave_write) -> None:
        self.synthesis_calls[self.language] += 1
        wav_file.setframerate(16_000)
        wav_file.setsampwidth(2)
        wav_file.setnchannels(1)
        wav_file.writeframes(b"\x00\x00" * max(32, len(text)))


class TTSServiceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        root = Path(self.temporary_directory.name)
        self.cache_path = root / "cache"
        self.models_path = root / "models"
        for language in ("en", "es", "fr", "pt"):
            language_path = self.models_path / language
            language_path.mkdir(parents=True)
            (language_path / "model.onnx").write_bytes(b"model")
            (language_path / "model.onnx.json").write_text("{}", encoding="utf-8")

        self.load_calls: Counter[str] = Counter()
        self.synthesis_calls: Counter[str] = Counter()

        def load_voice(
            model_path: str,
            *,
            config_path: str,
            cpu_threads: int,
        ) -> FakeVoice:
            self.assertTrue(Path(config_path).is_file())
            self.assertEqual(cpu_threads, 4)
            language = Path(model_path).parent.name
            self.load_calls[language] += 1
            return FakeVoice(language, self.synthesis_calls)

        self.service = TTSService(
            str(self.cache_path),
            str(self.models_path),
            max_loaded_voices=1,
            voice_loader=load_voice,
        )

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    async def test_reuses_loaded_voice_and_reports_cache_honestly(self) -> None:
        first = await self.service.generate_audio("  Hello learner.  ", "en", "sentence")
        second = await self.service.generate_audio("Hello learner.", "en", "sentence")

        self.assertIsNotNone(first)
        self.assertIsNotNone(second)
        assert first is not None and second is not None
        self.assertFalse(first.cache_hit)
        self.assertTrue(second.cache_hit)
        self.assertEqual(first.data, second.data)
        self.assertEqual(self.load_calls["en"], 1)
        self.assertEqual(self.synthesis_calls["en"], 1)
        self.assertEqual(first.data[:4], b"RIFF")

    async def test_coalesces_concurrent_requests_for_the_same_uncached_phrase(self) -> None:
        results = await asyncio.gather(*(
            self.service.generate_audio("The same phrase.", "en", "sentence")
            for _ in range(20)
        ))

        self.assertTrue(all(result is not None for result in results))
        completed = [result for result in results if result is not None]
        self.assertEqual(sum(not result.cache_hit for result in completed), 1)
        self.assertEqual(sum(result.cache_hit for result in completed), 19)
        self.assertEqual(self.load_calls["en"], 1)
        self.assertEqual(self.synthesis_calls["en"], 1)
        self.assertEqual(len({result.data for result in completed}), 1)

    async def test_evicts_least_recently_used_voice(self) -> None:
        await self.service.generate_audio("First English phrase", "en", "sentence")
        await self.service.generate_audio("Frase en español", "es", "sentence")
        await self.service.generate_audio("Second English phrase", "en", "sentence")

        self.assertEqual(self.load_calls, Counter({"en": 2, "es": 1}))
        self.assertEqual(self.service.loaded_languages, ["en"])

    async def test_rejects_invalid_boundaries_without_writing_cache(self) -> None:
        empty = await self.service.generate_audio("   ", "en", "word")
        unsupported_language = await self.service.generate_audio("Hello", "de", "word")
        unsupported_type = await self.service.generate_audio("Hello", "en", "../escape")

        self.assertIsNone(empty)
        self.assertIsNone(unsupported_language)
        self.assertIsNone(unsupported_type)
        self.assertEqual(list(self.cache_path.rglob("*.wav")), [])

    def test_cache_identity_includes_version_and_audio_type(self) -> None:
        word_path = self.service._get_cache_path("Hello", "en", "word")
        sentence_path = self.service._get_cache_path("Hello", "en", "sentence")
        newer_service = TTSService(
            str(self.cache_path),
            str(self.models_path),
            cache_version="piper-future",
            voice_loader=lambda *_args, **_kwargs: FakeVoice("en", self.synthesis_calls),
        )
        newer_path = newer_service._get_cache_path("Hello", "en", "word")

        self.assertNotEqual(word_path, sentence_path)
        self.assertNotEqual(word_path, newer_path)


if __name__ == "__main__":
    unittest.main()
