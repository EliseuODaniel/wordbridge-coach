use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use wb_speech::{
    align_transcript, build_textpa_evidence, compute_cache_key, parse_allowed_mime,
    rate_to_piper_length_scale, rate_to_sapi_rate, validate_audio_upload, verify_magic_bytes,
    AcousticSummary, AllowedAudioMime, AsrEngine, AudioSetupPlan, CacheStatus, EphemeralAudioFile,
    SpeechError, WavDiskCache, MAX_AUDIO_BYTES, SPEECH_VERSION,
};
#[cfg(windows)]
use wb_speech::{SpeechCapabilities, TtsBackendKind, TtsEngine};

fn build_synthetic_wav(duration_secs: f32) -> Vec<u8> {
    let sample_rate: u32 = 16_000;
    let num_channels: u16 = 1;
    let bits_per_sample: u16 = 16;
    let byte_rate: u32 = sample_rate * num_channels as u32 * (bits_per_sample as u32 / 8);
    let block_align: u16 = num_channels * (bits_per_sample / 8);
    let data_size: u32 = (byte_rate as f32 * duration_secs) as u32;
    let riff_size: u32 = 36u32.saturating_add(data_size);

    let mut buf = Vec::with_capacity(44 + 64);
    buf.extend_from_slice(b"RIFF");
    buf.extend_from_slice(&riff_size.to_le_bytes());
    buf.extend_from_slice(b"WAVE");
    buf.extend_from_slice(b"fmt ");
    buf.extend_from_slice(&16u32.to_le_bytes()); // PCM fmt chunk size
    buf.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    buf.extend_from_slice(&num_channels.to_le_bytes());
    buf.extend_from_slice(&sample_rate.to_le_bytes());
    buf.extend_from_slice(&byte_rate.to_le_bytes());
    buf.extend_from_slice(&block_align.to_le_bytes());
    buf.extend_from_slice(&bits_per_sample.to_le_bytes());
    buf.extend_from_slice(b"data");
    buf.extend_from_slice(&data_size.to_le_bytes());
    // Minimal payload bytes for header tests (actual data_size field encodes duration).
    buf.extend_from_slice(&[0u8; 64]);
    buf
}

#[test]
fn speech_version_is_non_empty() {
    assert!(!SPEECH_VERSION.is_empty());
}

#[test]
fn cache_key_is_deterministic_and_sensitive_to_all_fields() {
    let k1 = compute_cache_key("piper:2.0.0", "en-US", 1.0, "Hello world");
    let k2 = compute_cache_key("piper:2.0.0", "en-us", 1.0, "Hello world");
    let k_ver = compute_cache_key("piper:2.0.1", "en-US", 1.0, "Hello world");
    let k_rate = compute_cache_key("piper:2.0.0", "en-US", 0.75, "Hello world");
    let k_text = compute_cache_key("piper:2.0.0", "en-US", 1.0, "Hello world!");

    assert_eq!(k1.len(), 64);
    assert_eq!(k1, k2);
    assert_ne!(k1, k_ver);
    assert_ne!(k1, k_rate);
    assert_ne!(k1, k_text);
}

#[tokio::test]
async fn cache_miss_then_hit_and_persists_atomically() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let cache = WavDiskCache::new(tmp.path()).expect("cache init");
    let synth_calls = Arc::new(AtomicUsize::new(0));
    let wav = build_synthetic_wav(1.0);

    let calls_ref = Arc::clone(&synth_calls);
    let wav_clone = wav.clone();
    let first = cache
        .get_or_synthesize("test:1", "en-US", 1.0, "Good morning", move || async move {
            calls_ref.fetch_add(1, Ordering::SeqCst);
            Ok(wav_clone)
        })
        .await
        .expect("first synthesis");

    assert_eq!(first.status, CacheStatus::Miss);
    assert_eq!(first.status.as_header_value(), "MISS");
    assert_eq!(first.bytes, wav);
    assert_eq!(synth_calls.load(Ordering::SeqCst), 1);

    let calls_ref2 = Arc::clone(&synth_calls);
    let second = cache
        .get_or_synthesize("test:1", "en-US", 1.0, "Good morning", move || async move {
            calls_ref2.fetch_add(1, Ordering::SeqCst);
            Ok(vec![1, 2, 3])
        })
        .await
        .expect("second lookup");

    assert_eq!(second.status, CacheStatus::Hit);
    assert_eq!(second.status.as_header_value(), "HIT");
    assert_eq!(second.bytes, wav);
    assert_eq!(synth_calls.load(Ordering::SeqCst), 1);

    let stats = cache.stats().expect("stats");
    assert_eq!(stats.entries, 1);
    assert_eq!(stats.total_bytes, wav.len() as u64);

    // Reopen cache on same directory: still a disk HIT.
    let cache_reopened = WavDiskCache::new(tmp.path()).expect("reopen");
    let third = cache_reopened
        .get_or_synthesize("test:1", "en-US", 1.0, "Good morning", || async {
            panic!("should not synthesize on disk hit");
        })
        .await
        .expect("third lookup");
    assert_eq!(third.status, CacheStatus::Hit);
    assert_eq!(third.bytes, wav);
}

#[tokio::test]
async fn single_flight_coalesces_concurrent_requests_into_one_synthesis() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let cache = Arc::new(WavDiskCache::new(tmp.path()).expect("cache init"));
    let synth_calls = Arc::new(AtomicUsize::new(0));
    let expected_wav = build_synthetic_wav(1.5);

    let concurrency = 12usize;
    let mut handles = Vec::with_capacity(concurrency);

    for _ in 0..concurrency {
        let cache = Arc::clone(&cache);
        let calls = Arc::clone(&synth_calls);
        let wav = expected_wav.clone();
        handles.push(tokio::spawn(async move {
            cache
                .get_or_synthesize(
                    "test:1",
                    "en-US",
                    0.9,
                    "Let's check the schedule.",
                    move || async move {
                        calls.fetch_add(1, Ordering::SeqCst);
                        tokio::time::sleep(Duration::from_millis(80)).await;
                        Ok(wav)
                    },
                )
                .await
                .expect("coalesced call")
        }));
    }

    let mut miss_count = 0usize;
    let mut hit_count = 0usize;
    for handle in handles {
        let outcome = handle.await.expect("join");
        assert_eq!(outcome.bytes, expected_wav);
        match outcome.status {
            CacheStatus::Miss => miss_count += 1,
            CacheStatus::Hit => hit_count += 1,
        }
    }

    assert_eq!(
        synth_calls.load(Ordering::SeqCst),
        1,
        "expected exactly 1 synthesis for {concurrency} concurrent callers"
    );
    assert_eq!(miss_count, 1);
    assert_eq!(hit_count, concurrency - 1);
}

#[test]
fn asr_rejects_magic_byte_spoofing_and_unsupported_mime() {
    let wav = build_synthetic_wav(2.0);
    let webm = [0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x86, 0x81];
    let ogg = b"OggS\x00\x02\x00\x00";
    let mp3_id3 = b"ID3\x03\x00\x00\x00\x00";
    let mp3_sync = [0xFF, 0xFB, 0x90, 0x64];
    let fake_png = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

    // Valid allowlisted formats pass.
    assert_eq!(
        validate_audio_upload("audio/wav", &wav, Some(2.0)).unwrap(),
        AllowedAudioMime::Wav
    );
    assert_eq!(
        validate_audio_upload("audio/webm;codecs=opus", &webm, Some(2.0)).unwrap(),
        AllowedAudioMime::Webm
    );
    assert_eq!(
        validate_audio_upload("audio/ogg", ogg, Some(2.0)).unwrap(),
        AllowedAudioMime::Ogg
    );
    assert_eq!(
        validate_audio_upload("audio/mpeg", mp3_id3, Some(2.0)).unwrap(),
        AllowedAudioMime::Mpeg
    );
    assert_eq!(
        validate_audio_upload("audio/mpeg", &mp3_sync, Some(2.0)).unwrap(),
        AllowedAudioMime::Mpeg
    );

    // Spoofed magic bytes rejected.
    assert!(matches!(
        validate_audio_upload("audio/wav", &fake_png, None),
        Err(SpeechError::MagicBytesMismatch { .. })
    ));
    assert!(matches!(
        validate_audio_upload("audio/wav", &webm, None),
        Err(SpeechError::MagicBytesMismatch { .. })
    ));
    assert!(matches!(
        validate_audio_upload("audio/webm", &wav, None),
        Err(SpeechError::MagicBytesMismatch { .. })
    ));
    assert!(matches!(
        verify_magic_bytes(AllowedAudioMime::Ogg, b"NOT_OGG_DATA"),
        Err(SpeechError::MagicBytesMismatch { .. })
    ));
    assert!(matches!(
        verify_magic_bytes(AllowedAudioMime::Mpeg, b"plain text"),
        Err(SpeechError::MagicBytesMismatch { .. })
    ));

    // Unsupported MIME rejected.
    assert!(matches!(
        parse_allowed_mime("audio/flac"),
        Err(SpeechError::UnsupportedMediaType(_))
    ));
    assert!(matches!(
        validate_audio_upload("application/octet-stream", &wav, None),
        Err(SpeechError::UnsupportedMediaType(_))
    ));
}

#[test]
fn asr_enforces_8mib_payload_limit_and_30s_duration_limit() {
    let mut oversized = vec![0u8; MAX_AUDIO_BYTES + 1];
    oversized[0..4].copy_from_slice(b"RIFF");
    oversized[8..12].copy_from_slice(b"WAVE");

    let err = validate_audio_upload("audio/wav", &oversized, None).unwrap_err();
    assert!(matches!(
        err,
        SpeechError::PayloadTooLarge {
            actual_bytes,
            max_bytes
        } if actual_bytes == MAX_AUDIO_BYTES + 1 && max_bytes == MAX_AUDIO_BYTES
    ));

    // Declared duration > 30s rejected.
    let valid_webm = [0x1A, 0x45, 0xDF, 0xA3, 0x00, 0x00];
    let dur_err = validate_audio_upload("audio/webm", &valid_webm, Some(30.5)).unwrap_err();
    assert!(matches!(dur_err, SpeechError::DurationTooLong { .. }));

    // Parsed WAV duration > 30s rejected even without declared duration.
    let long_wav = build_synthetic_wav(35.0);
    let wav_dur_err = validate_audio_upload("audio/wav", &long_wav, None).unwrap_err();
    assert!(matches!(wav_dur_err, SpeechError::DurationTooLong { .. }));
}

#[test]
fn ephemeral_audio_file_cleans_up_on_error_and_panic() {
    let leaked_path: PathBuf;
    let res: Result<(), &'static str> = {
        let guard = EphemeralAudioFile::create("wav", b"RIFF0000WAVE").expect("create temp");
        leaked_path = guard.path().to_path_buf();
        assert!(leaked_path.exists(), "temp file must exist while guard is alive");
        Err("simulated transcription error")
    };
    assert!(res.is_err());
    assert!(
        !leaked_path.exists(),
        "ephemeral audio file must be deleted immediately after error"
    );

    // Also verify cleanup on panic unwind.
    let panic_path = Arc::new(std::sync::Mutex::new(PathBuf::new()));
    let panic_path_clone = Arc::clone(&panic_path);
    let panic_result = std::panic::catch_unwind(move || {
        let guard = EphemeralAudioFile::create("webm", &[0x1A, 0x45, 0xDF, 0xA3])
            .expect("create temp");
        *panic_path_clone.lock().unwrap() = guard.path().to_path_buf();
        assert!(guard.path().exists());
        panic!("simulated crash");
    });
    assert!(panic_result.is_err());
    let path_after_panic = panic_path.lock().unwrap().clone();
    assert!(
        !path_after_panic.exists(),
        "ephemeral audio file must be deleted even after panic"
    );
}

#[test]
fn textpa_evidence_builder_produces_honest_non_audio_summary() {
    let expected = "Let's check the schedule before booking the call.";
    let transcript = "lets check the skedule before the call";
    let alignment = align_transcript(expected, transcript);

    assert!(alignment.wer > 0.0 && alignment.wer < 1.0);
    assert!(alignment.pronunciation_score > 0.0 && alignment.pronunciation_score < 1.0);
    assert_eq!(alignment.omitted_words, 1); // "booking"
    assert!(alignment
        .word_diffs
        .iter()
        .any(|d| d.expected.as_deref() == Some("schedule") && d.status == "substituted"));

    let acoustic = AcousticSummary {
        duration_secs: Some(3.8),
        speaking_rate_wpm: Some(112.0),
        pause_count: Some(1),
        voice_ratio: Some(0.84),
        pitch_variation_hz: Some(24.5),
    };

    let evidence = build_textpa_evidence(expected, transcript, &alignment, Some(&acoustic));
    assert_eq!(evidence.pattern, "TextPA");
    assert!(!evidence.stored_audio);
    assert!(!evidence.phoneme_scoring);
    assert!(evidence.evidence_text.contains("Expected:"));
    assert!(evidence.evidence_text.contains("Recognized transcript:"));
    assert!(evidence.evidence_text.contains("schedule -> skedule"));
    assert!(evidence.evidence_text.contains("omitted 'booking'"));
    assert!(evidence.evidence_text.contains("pace=112wpm"));
}

#[test]
fn asr_capabilities_are_honest_and_detect_repo_model() {
    let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf();
    let repo_asr_models = repo_root.join("asr_models");
    let tmp = tempfile::tempdir().unwrap();

    let asr = AsrEngine::with_paths(
        tmp.path().join("bin"),
        tmp.path().join("models"),
        Some(repo_asr_models.clone()),
    );
    let caps = asr.capabilities();

    assert!(!caps.phoneme_scoring);
    assert!(!caps.prosody_scoring);
    assert!(!caps.stored);
    assert_eq!(caps.max_payload_bytes, MAX_AUDIO_BYTES);

    if repo_asr_models.join("ggml-base.bin").is_file() {
        assert!(caps.model_present, "should detect repo asr_models/ggml-base.bin");
    }
}

#[test]
fn setup_plan_and_rate_mappings_work() {
    let tmp = tempfile::tempdir().unwrap();
    let plan = AudioSetupPlan::detect_with_dirs(
        tmp.path(),
        &tmp.path().join("bin"),
        &tmp.path().join("models"),
        &tmp.path().join("cache"),
        None,
    );
    let report = plan.format_check_report();
    assert!(report.contains("WordBridge Coach Offline Audio Setup Check"));
    assert!(report.contains("piper.exe"));
    assert!(report.contains("whisper-cli.exe"));
    assert!(report.contains("ggml-base.bin"));

    let json = plan.to_json_pretty().expect("json");
    assert!(json.contains("piper_binary_installed"));

    // Verify Piper length_scale and SAPI rate mappings across supported speeds.
    assert!((rate_to_piper_length_scale(0.75) - (1.0 / 0.75)).abs() < 1e-4);
    assert!((rate_to_piper_length_scale(0.9) - (1.0 / 0.9)).abs() < 1e-4);
    assert!((rate_to_piper_length_scale(1.0) - 1.0).abs() < 1e-4);
    assert!((rate_to_piper_length_scale(1.15) - (1.0 / 1.15)).abs() < 1e-4);

    assert_eq!(rate_to_sapi_rate(0.75), -3);
    assert_eq!(rate_to_sapi_rate(0.9), -1);
    assert_eq!(rate_to_sapi_rate(1.0), 0);
    assert_eq!(rate_to_sapi_rate(1.15), 2);
}

#[cfg(windows)]
#[tokio::test]
async fn windows_sapi_generates_valid_riff_wave_and_caches_hit() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let engine = TtsEngine::with_windows_sapi(tmp.path().join("cache"), tmp.path().join("models"))
        .expect("init sapi engine");

    assert_eq!(engine.backend_kind(), TtsBackendKind::WindowsSapi);
    let caps = engine.capabilities();
    assert!(caps.tts_available);
    assert_eq!(caps.engine, "windows_sapi");

    let asr = AsrEngine::with_explicit(None, None);
    let combined = SpeechCapabilities::collect(&engine, &asr);
    assert!(combined.tts.tts_available);
    assert!(!combined.asr.phoneme_scoring);

    // Synthesize a phrase with punctuation/quotes to verify injection safety too.
    let first = engine
        .synthesize("Let's check the schedule!", "en-US", 1.0)
        .await
        .expect("windows sapi synthesis");

    assert_eq!(first.cache_status, CacheStatus::Miss);
    assert_eq!(first.engine, "windows_sapi");
    assert_eq!(first.content_type, "audio/wav");
    assert!(
        first.audio_wav.len() > 100,
        "expected real PCM WAV data, got {} bytes",
        first.audio_wav.len()
    );
    assert_eq!(&first.audio_wav[0..4], b"RIFF");
    assert_eq!(&first.audio_wav[8..12], b"WAVE");

    // Second call must hit disk cache immediately.
    let second = engine
        .synthesize("Let's check the schedule!", "en-US", 1.0)
        .await
        .expect("cached sapi lookup");

    assert_eq!(second.cache_status, CacheStatus::Hit);
    assert_eq!(second.audio_wav, first.audio_wav);
}
