"""Audio zonder PyTorch: resamplen, stilte weg, normaliseren, WAV lezen en schrijven.

BoltStation bewaart DVK-bestanden als WAV, mono, 16 bit, 48 kHz (frontend/src/engine/txaudio.ts).
Chatterbox geeft 24 kHz; hier gaat dat naar hetzelfde formaat als een opname in BoltStation.
"""

from __future__ import annotations

import io
import struct
import wave

import numpy as np

RATE = 48000


def resample(x: np.ndarray, src: int, dst: int = RATE) -> np.ndarray:
    """Resamplen met een windowed-sinc-filter (goed genoeg voor spraak, geen extra pakketten)."""
    x = np.asarray(x, dtype=np.float64).ravel()
    if src == dst or x.size == 0:
        return x.astype(np.float32)
    n_out = int(round(x.size * dst / src))
    t = np.arange(n_out) * (src / dst)  # posities in de bron
    cutoff = min(1.0, dst / src)  # bij omlaag: anti-aliasing
    half = 16  # taps aan elke kant (in bronsamples, geschaald bij omlaag)
    width = int(np.ceil(half / cutoff))
    out = np.zeros(n_out)
    base = np.floor(t).astype(np.int64)
    for k in range(-width + 1, width + 1):
        idx = base + k
        d = t - idx
        w = cutoff * np.sinc(cutoff * d) * (0.5 + 0.5 * np.cos(np.pi * np.clip(d / width, -1, 1)))
        valid = (idx >= 0) & (idx < x.size)
        out[valid] += w[valid] * x[idx[valid]]
    return out.astype(np.float32)


def trim_silence(x: np.ndarray, rate: int = RATE, threshold: float = 0.01, keep_ms: int = 40) -> np.ndarray:
    """Stilte aan begin en eind weghalen, met een klein stukje marge."""
    x = np.asarray(x, dtype=np.float32)
    if x.size == 0:
        return x
    loud = np.flatnonzero(np.abs(x) >= threshold * max(float(np.max(np.abs(x))), 1e-9))
    if loud.size == 0:
        return x[:0]
    keep = rate * keep_ms // 1000
    return x[max(0, loud[0] - keep) : min(x.size, loud[-1] + keep + 1)]


def normalize(x: np.ndarray, peak: float = 0.89) -> np.ndarray:
    """Piek op ~ -1 dBFS (zelfde als BoltStation)."""
    x = np.asarray(x, dtype=np.float32)
    m = float(np.max(np.abs(x))) if x.size else 0.0
    return x if m < 1e-6 else (x * (peak / m)).astype(np.float32)


def fade(x: np.ndarray, rate: int = RATE, ms: int = 5) -> np.ndarray:
    """Korte fade-in/out tegen klikken bij het zenden."""
    x = np.array(x, dtype=np.float32)
    n = min(x.size // 2, rate * ms // 1000)
    if n > 0:
        r = np.linspace(0, 1, n, dtype=np.float32)
        x[:n] *= r
        x[-n:] *= r[::-1]
    return x


def shorten_pauses(x: np.ndarray, rate: int, max_ms: int = 300, frame_ms: int = 20,
                   threshold: float = 0.03) -> np.ndarray:
    """Pauzes langer dan max_ms inkorten tot max_ms (stilte = frame met RMS onder threshold × piek-RMS)."""
    x = np.asarray(x, dtype=np.float32)
    fl = max(1, rate * frame_ms // 1000)
    n = x.size // fl
    if n == 0:
        return x
    rms = np.sqrt(np.mean(x[: n * fl].reshape(n, fl) ** 2, axis=1))
    quiet = rms < threshold * max(float(rms.max()), 1e-9)
    keep_frames = max(1, max_ms // frame_ms)
    parts, i = [], 0
    while i < n:
        j = i
        while j < n and quiet[j] == quiet[i]:
            j += 1
        if quiet[i] and j - i > keep_frames:
            half = keep_frames // 2
            parts.append(x[i * fl : (i + half) * fl])
            parts.append(x[(j - (keep_frames - half)) * fl : j * fl])
        else:
            parts.append(x[i * fl : j * fl])
        i = j
    parts.append(x[n * fl :])
    return np.concatenate(parts).astype(np.float32)


def clean_reference(data: bytes) -> bytes:
    """Eigen stemopname (WAV) klaarmaken: stilte aan begin en eind weg, lange pauzes korter.
    Chatterbox gebruikt alleen de eerste 6 s (tempo) en 10 s (klank): die moeten spraak zijn."""
    x, rate = decode_wav(data)
    y = shorten_pauses(trim_silence(x, rate, threshold=0.03, keep_ms=80), rate)
    if y.size < rate:  # minder dan 1 s spraak: dan liever het origineel
        raise ValueError("bijna geen spraak in de opname; staat de microfoon aan?")
    return encode_wav(fade(y, rate), rate)


def for_dvk(x: np.ndarray, src_rate: int) -> np.ndarray:
    """Chatterbox-uitvoer klaarmaken voor BoltStation: 48 kHz, stilte weg, genormaliseerd."""
    return fade(normalize(trim_silence(resample(x, src_rate, RATE))))


def encode_wav(x: np.ndarray, rate: int = RATE) -> bytes:
    """Float -1…1 → WAV, mono, 16 bit."""
    pcm = (np.clip(np.asarray(x, dtype=np.float32), -1, 1) * 32767).astype("<i2")
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return b.getvalue()


def decode_wav(data: bytes) -> tuple[np.ndarray, int]:
    """WAV (PCM 16/24/32 bit of float32, mono of stereo) → mono float en samplerate."""
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("geen WAV-bestand")
    pos, fmt, raw = 12, None, None
    while pos + 8 <= len(data):
        cid, size = data[pos : pos + 4], struct.unpack("<I", data[pos + 4 : pos + 8])[0]
        body = data[pos + 8 : pos + 8 + size]
        if cid == b"fmt ":
            fmt = struct.unpack("<HHIIHH", body[:16])
        elif cid == b"data":
            raw = body
        pos += 8 + size + (size & 1)
    if fmt is None or raw is None:
        raise ValueError("WAV zonder fmt- of data-blok")
    tag, ch, rate, _, _, bits = fmt
    if tag == 0xFFFE:  # WAVE_FORMAT_EXTENSIBLE: subformat zit verderop; PCM of float aan de bits
        tag = 3 if bits == 32 and b"\x03\x00\x00\x00\x00\x00\x10\x00" in data[:200] else 1
    if tag == 3 and bits == 32:
        x = np.frombuffer(raw[: len(raw) // 4 * 4], dtype="<f4").astype(np.float32)
    elif tag == 1 and bits == 16:
        x = np.frombuffer(raw[: len(raw) // 2 * 2], dtype="<i2").astype(np.float32) / 32768
    elif tag == 1 and bits == 24:
        b = np.frombuffer(raw[: len(raw) // 3 * 3], dtype=np.uint8).reshape(-1, 3)
        v = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        x = (np.where(v >= 1 << 23, v - (1 << 24), v)).astype(np.float32) / (1 << 23)
    elif tag == 1 and bits == 32:
        x = np.frombuffer(raw[: len(raw) // 4 * 4], dtype="<i4").astype(np.float32) / 2**31
    else:
        raise ValueError(f"WAV-formaat niet ondersteund ({tag}, {bits} bit)")
    if ch > 1:
        x = x[: x.size // ch * ch].reshape(-1, ch).mean(axis=1)
    return x.astype(np.float32), rate
