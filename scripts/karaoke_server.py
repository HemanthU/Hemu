#!/usr/bin/env python3
"""
Local Demucs (htdemucs) instrumental separator server for Hemu / TuneIN Desktop.
Listens on http://127.0.0.1:5174 with CORS enabled and caches separated WAVs
in ~/.hemu-karaoke-cache so replays are instant.
"""

import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

PORT = 5174
CACHE_DIR = Path.home() / ".hemu-karaoke-cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

_model_lock = threading.Lock()
_sep_lock = threading.Lock()
_model = None


def get_htdemucs():
    global _model
    with _model_lock:
        if _model is None:
            print("[karaoke_server] Loading htdemucs model...", flush=True)
            m = get_model("htdemucs")
            m.eval()
            device = "cuda" if torch.cuda.is_available() else "cpu"
            m.to(device)
            _model = (m, device)
            print(f"[karaoke_server] htdemucs ready on {device}", flush=True)
        return _model


def decode_to_pcm44100(raw_bytes: bytes) -> np.ndarray:
    """Uses ffmpeg to decode any container (webm/opus/m4a/mp3/wav) to stereo float32 44.1 kHz."""
    with tempfile.NamedTemporaryFile(suffix=".audio", delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = tmp.name
    try:
        cmd = [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            tmp_path,
            "-f",
            "f32le",
            "-acodec",
            "pcm_f32le",
            "-ac",
            "2",
            "-ar",
            "44100",
            "pipe:1",
        ]
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
        audio = np.frombuffer(proc.stdout, dtype=np.float32)
        if audio.size < 2:
            raise ValueError("Decoded audio is empty")
        return audio.reshape(-1, 2).T.copy()  # [2, samples]
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def encode_wav16(stereo: np.ndarray, sample_rate: int = 44100) -> bytes:
    """Encodes [2, samples] float32 in [-1, 1] to 16-bit PCM WAV bytes."""
    clipped = np.clip(stereo, -1.0, 1.0)
    pcm16 = (clipped.T * 32767.0).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def separate_instrumental(video_id: str, raw_bytes: bytes) -> bytes:
    safe_id = "".join(c for c in video_id if c.isalnum() or c in "-_") or "track"
    cache_path = CACHE_DIR / f"{safe_id}.wav"
    if cache_path.exists() and cache_path.stat().st_size > 44:
        return cache_path.read_bytes()

    audio = decode_to_pcm44100(raw_bytes)
    model, device = get_htdemucs()

    with _sep_lock:
        if cache_path.exists() and cache_path.stat().st_size > 44:
            return cache_path.read_bytes()
        wav = torch.from_numpy(audio).unsqueeze(0).to(device)  # [1, 2, T]
        ref = wav.mean(0)
        wav = (wav - ref.mean()) / (ref.std() + 1e-8)
        with torch.no_grad():
            sources = apply_model(model, wav, shifts=0, split=True, overlap=0.25, progress=False)[0]
        sources = sources * (ref.std() + 1e-8) + ref.mean()
        # htdemucs sources: ['drums', 'bass', 'other', 'vocals']
        vocals_idx = model.sources.index("vocals")
        inst = sum(sources[i] for i in range(len(model.sources)) if i != vocals_idx)
        wav_bytes = encode_wav16(inst.cpu().numpy(), model.samplerate)
        cache_path.write_bytes(wav_bytes)
        return wav_bytes


class KaraokeHandler(BaseHTTPRequestHandler):
    def _send_cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors()
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            body = json.dumps({"ok": True, "model": "htdemucs"}).encode("utf-8")
            self.send_response(200)
            self._send_cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(404)
        self._send_cors()
        self.end_headers()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/separate":
            self.send_response(404)
            self._send_cors()
            self.end_headers()
            return
        try:
            qs = parse_qs(parsed.query)
            video_id = (qs.get("videoId") or ["track"])[0]
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b""
            if not raw:
                raise ValueError("Empty request body")
            wav_bytes = separate_instrumental(video_id, raw)
            self.send_response(200)
            self._send_cors()
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(wav_bytes)))
            self.end_headers()
            self.wfile.write(wav_bytes)
        except Exception as exc:
            err = json.dumps({"error": str(exc)}).encode("utf-8")
            self.send_response(500)
            self._send_cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)

    def log_message(self, format, *args):
        pass


def main():
    # Preload htdemucs in background so first song is fast
    threading.Thread(target=get_htdemucs, daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), KaraokeHandler)
    print(f"[karaoke_server] Listening on http://127.0.0.1:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
