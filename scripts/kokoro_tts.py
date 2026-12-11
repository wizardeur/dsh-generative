#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["kokoro-onnx==0.6.1", "soundfile==0.14.0"]
# #
# # This fork pins the two dependencies and commits their full lock next to this file
# # (kokoro_tts.py.lock, made with `uv lock --script`); the plugin runs with --frozen.
# # After changing a dependency here, run that command again.
# ///
"""Local Kokoro-82M TTS (ONNX, CPU) -> WAV files. No server, no network after first run.

Single line / long text (.wav, .flac, .ogg or .mp3 by extension):
  kokoro_tts.py --text "Welcome to the show." --out public/voiceover/intro.wav
  kokoro_tts.py --text-file article.txt --out article.mp3
Batch (JSON list of {"id", "text", optional "voice"/"speed"}, or an object with a "lines" list):
  kokoro_tts.py --scenes scenes.json --out-dir public/voiceover/my-comp
List voices:
  kokoro_tts.py --list-voices

Model files (~340 MB) download once to ~/.cache/kokoro-onnx.
Voice prefix = language: a=US English, b=UK English, p=pt-BR, e=Spanish, f=French,
i=Italian, h=Hindi, j=Japanese, z=Mandarin. Default voice: af_heart.
"""
import argparse
import hashlib
import json
import pathlib
import urllib.request

import soundfile as sf
from kokoro_onnx import Kokoro

CACHE = pathlib.Path.home() / ".cache" / "kokoro-onnx"
BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
FILES = ["kokoro-v1.0.onnx", "voices-v1.0.bin"]
# sha256 of the two files, read from the release on 2026-12-11. A download that does not
# match is deleted and reported, never used.
SHA256 = {
    "kokoro-v1.0.onnx": "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
LANG = {"a": "en-us", "b": "en-gb", "p": "pt-br", "e": "es", "f": "fr-fr",
        "i": "it", "h": "hi", "j": "ja", "z": "cmn"}


def ensure_models() -> list[pathlib.Path]:
    CACHE.mkdir(parents=True, exist_ok=True)
    paths = []
    for name in FILES:
        p = CACHE / name
        if not p.exists():
            print(f"downloading {name} (one-time) ...", flush=True)
            tmp = p.with_suffix(".part")
            urllib.request.urlretrieve(BASE + name, tmp)
            digest = hashlib.sha256(tmp.read_bytes()).hexdigest()
            if digest != SHA256[name]:
                tmp.unlink(missing_ok=True)
                raise SystemExit(f"{name}: sha256 mismatch, expected {SHA256[name]}, got {digest}")
            tmp.rename(p)
        paths.append(p)
    return paths


def synth(k: Kokoro, text: str, voice: str, speed: float, out: pathlib.Path) -> float:
    samples, sr = k.create(text, voice=voice, speed=speed, lang=LANG.get(voice[0], "en-us"))
    out.parent.mkdir(parents=True, exist_ok=True)
    if out.suffix.lower() == ".wav":
        sf.write(out, samples, sr, subtype="PCM_16")
    else:
        sf.write(out, samples, sr)  # format inferred from extension
    dur = len(samples) / sr
    print(f"{out}  {dur:.2f}s")
    return dur


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--text")
    ap.add_argument("--text-file", type=pathlib.Path)
    ap.add_argument("--out", type=pathlib.Path)
    ap.add_argument("--scenes", type=pathlib.Path)
    ap.add_argument("--out-dir", type=pathlib.Path)
    ap.add_argument("--voice", default="af_heart")
    ap.add_argument("--speed", type=float, default=1.0)
    ap.add_argument("--list-voices", action="store_true")
    a = ap.parse_args()

    model, voices = ensure_models()
    k = Kokoro(str(model), str(voices))
    if a.list_voices:
        print("\n".join(sorted(k.get_voices())))
        return
    if a.scenes:
        if not a.out_dir:
            ap.error("--scenes needs --out-dir")
        data = json.loads(a.scenes.read_text())
        if isinstance(data, dict):  # e.g. animate's voice/script.json: {"lines": [...]}
            data = data["lines"]
        for s in data:
            synth(k, s["text"], s.get("voice", a.voice), s.get("speed", a.speed),
                  a.out_dir / f"{s['id']}.wav")
    elif (a.text or a.text_file) and a.out:
        text = a.text if a.text else a.text_file.read_text()
        synth(k, text, a.voice, a.speed, a.out)
    else:
        ap.error("give --text|--text-file with --out, --scenes/--out-dir, or --list-voices")


if __name__ == "__main__":
    main()
