# Local video transcription with Whisper

A standalone audio/video transcription demo using Whisper `large-v3` through [faster-whisper](https://github.com/SYSTRAN/faster-whisper). It runs locally on your CPU; it does not use the Ollama chat API or require an API key. The sample video is Sanchit's finished content-creation reel.

## Setup

Use Python 3.9–3.12 (Python 3.11 is a good default). From this folder:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

On Windows PowerShell, activate with `.\.venv\Scripts\Activate.ps1` instead of the `source` command. If Python 3.11 is installed alongside another version, use `python3.11 -m venv .venv` on macOS/Linux or `py -3.11 -m venv .venv` on Windows.

## Run

```bash
python transcribe.py
```

This transcribes `sample-video.mp4`, prints the text, and saves `transcript.txt`. The first run downloads the large-v3 model (several GB), so an internet connection and sufficient disk space are needed. Later runs can use the cached weights. CPU transcription can take several minutes; the example uses 8-bit computation to reduce memory use. Smaller models are quicker but may be less accurate.

Try your own audio or a video with an audio track:

```bash
python transcribe.py "/path/to/your-video.mp4" --output my-transcript.txt
```

Language is detected automatically; use `--language en` to select English. To also save word-level timestamps:

```bash
python transcribe.py sample-video.mp4 --json transcript.json
```

The JSON uses `language` and a `words` array with `text`, `start`, `end`, and `type` fields. To experiment with a smaller model, pass `--model small` (it downloads separately). Check `python transcribe.py --help` for all options.

Review names and technical terms: transcripts can contain mistakes. The `faster-whisper` package decodes media through PyAV, so a separate FFmpeg install is not needed for supported files. If model download or audio decoding fails, check connectivity and that the file contains a supported audio track. The `.venv` and default transcript outputs are ignored by Git; create a fresh environment on each machine rather than sharing the environment itself.
