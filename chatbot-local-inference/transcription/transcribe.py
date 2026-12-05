#!/usr/bin/env python3
"""Transcribe a local audio/video file using Whisper large-v3 via faster-whisper."""
import argparse
import json
import sys
from pathlib import Path

from faster_whisper import WhisperModel

HERE = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', nargs='?', type=Path, default=HERE / 'demo.mp4', help='Audio or video file (default: demo.mp4)')
    parser.add_argument('--output', type=Path, default=HERE / 'transcript.txt', help='Text output path (default: transcript.txt)')
    parser.add_argument('--json', type=Path, help='Optional path for word-level timestamps in JSON')
    parser.add_argument('--model', default='large-v3', help='Whisper model size (default: large-v3)')
    parser.add_argument('--language', default=None, help='Language code, e.g. en; omit for automatic detection')
    args = parser.parse_args()
    if not args.input.is_file():
        parser.error(f'input file not found: {args.input}')
    print(f'Loading {args.model}; first run may download model weights...', file=sys.stderr, flush=True)
    model = WhisperModel(args.model, device='cpu', compute_type='int8')
    print(f'Transcribing {args.input.name}...', file=sys.stderr, flush=True)
    segments, info = model.transcribe(str(args.input), language=args.language, word_timestamps=True, vad_filter=True)
    lines, words = [], []
    for segment in segments:
        line = segment.text.strip()
        if line:
            lines.append(line)
        for word in segment.words or []:
            words.append({'text': word.word.strip(), 'start': round(word.start, 3), 'end': round(word.end, 3), 'type': 'word'})
    transcript = '\n'.join(lines)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(transcript + ('\n' if transcript else ''), encoding='utf-8')
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps({'language': info.language, 'words': words}, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(transcript or '[No speech detected]')
    print(f'\nSaved transcript to {args.output}' + (f'; word timestamps to {args.json}' if args.json else ''), file=sys.stderr)


if __name__ == '__main__':
    main()
