# IGseek Wave — Live Voice Mode Specification

## Concept
IGseek Wave is a dedicated real-time duplex voice conversation mode inside IGseek Studio — structured like a phone call with AI, rather than asynchronous text-to-chat dictation.

## States & Lifecycle
- `idle`: Ready to connect; user sees capabilities, voice/auto-turn settings, and the bottom **"Start Wave Call"** (`Запустить Wave`) launch button.
- `listening`: Active microphone stream (`navigator.mediaDevices.getUserMedia`) + live `AnalyserNode` waveform visualization. Uses browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) when available, with automatic `MediaRecorder` + `/api/transcribe` (Groq Whisper / Gemini Transcribe) fallback.
- `thinking`: User utterance finalized and sent to `/api/chat` with concise spoken-dialogue instructions (short natural sentences, no markdown noise, matching user language).
- `speaking`: AI reply spoken aloud via `/api/wave/tts` (`gemini-3.8-flash-lite-tts` PCM/audio when `GEMINI_API_KEY` is configured) or browser `window.speechSynthesis` fallback, accompanied by live cadence bar animation.
- `interrupted` -> `listening`: Tapping **Interrupt** (`Перебить`) during `thinking` or `speaking` immediately aborts the in-flight request/audio playback and returns to `listening`.
- `muted`: Suspends microphone capture while keeping the active call timer and conversation transcript open.
- `error`: Explicitly surfaces permission denials (`NotAllowedError`), missing microphone hardware, or missing server STT/AI keys without fake success states.

## Controls & UI Contract
- Zero `SOON` badges or placeholder "coming in future update" notices.
- Bottom primary launch button (`Start Wave Call`) initiates the live voice session cleanly; during an active call, bottom call controls expose **Mute/Unmute**, **Tap to Send / Speak**, **Interrupt**, and **End Call**.
- Settings allow toggling Auto-listen after reply, Auto-speak AI replies, and Speech language (`ru-RU` / `en-US` / UI language).
- Full live call transcript allows copying or continuing in regular Chat at any time.
