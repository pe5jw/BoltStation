import numpy as np
import pytest

from boltvoice.audio import RATE, decode_wav, encode_wav, for_dvk, resample, trim_silence
from boltvoice.text import letter_text, spell_callsigns, spoken_text


def test_resample_keeps_tone():
    sr = 24000
    t = np.arange(sr) / sr
    x = 0.5 * np.sin(2 * np.pi * 1000 * t)
    y = resample(x, sr, RATE)
    assert y.size == 2 * x.size
    spec = np.abs(np.fft.rfft(y[4800:-4800]))
    peak_hz = np.argmax(spec) * RATE / (y.size - 9600)
    assert abs(peak_hz - 1000) < 5
    assert 0.45 < np.max(np.abs(y[1000:-1000])) < 0.55


def test_resample_down_and_same():
    x = np.random.default_rng(1).normal(size=4410).astype(np.float32)
    assert resample(x, 44100, 22050).size == 2205
    assert np.array_equal(resample(x, 48000, 48000), x)


def test_trim_and_for_dvk():
    x = np.concatenate([np.zeros(24000), 0.3 * np.ones(2400), np.zeros(24000)]).astype(np.float32)
    y = trim_silence(x, 24000)
    assert 2400 <= y.size < 2400 + 2 * 24000 * 50 // 1000
    z = for_dvk(x, 24000)
    assert z.dtype == np.float32 and z.size < 10000
    assert np.max(np.abs(z)) == pytest.approx(0.89, abs=0.02)


def test_wav_roundtrip():
    x = np.linspace(-0.9, 0.9, 1000, dtype=np.float32)
    data = encode_wav(x)
    assert data[:4] == b"RIFF" and data[8:12] == b"WAVE" and len(data) == 44 + 2000
    y, rate = decode_wav(data)
    assert rate == RATE and np.allclose(x, y, atol=1e-4)
    with pytest.raises(ValueError):
        decode_wav(b"nope")


def test_decode_float_stereo():
    import struct
    pcm = np.array([[0.5, -0.5], [0.25, 0.25]], dtype="<f4").tobytes()
    fmt = struct.pack("<HHIIHH", 3, 2, 22050, 22050 * 8, 8, 32)
    data = b"RIFF" + struct.pack("<I", 4 + 8 + 16 + 8 + len(pcm)) + b"WAVE" + b"fmt " + struct.pack("<I", 16) + fmt \
        + b"data" + struct.pack("<I", len(pcm)) + pcm
    y, rate = decode_wav(data)
    assert rate == 22050 and np.allclose(y, [0.0, 0.25])


def test_spelling():
    assert spell_callsigns("CQ PA6D test") == "CQ Papa, Alpha, Six, Delta test"
    assert "stroke" in spell_callsigns("PE5JW/P")
    assert spell_callsigns("CQ contest 599") == "CQ contest 599"
    assert spoken_text("QRZ PA6D", "QRZ=Q R Z", spell=False) == "Q R Z PA6D"
    assert letter_text("j") == "Juliet" and letter_text("j", nato=False) == "J" and letter_text("7") == "Seven"


def test_clean_reference():
    from boltvoice.audio import clean_reference, shorten_pauses
    sr = 16000
    tone = 0.5 * np.sin(2 * np.pi * 200 * np.arange(sr) / sr)
    x = np.concatenate([np.zeros(2 * sr), tone, np.zeros(2 * sr), tone, np.zeros(sr)]).astype(np.float32)
    y, rate = decode_wav(clean_reference(encode_wav(x, sr)))
    assert rate == sr
    # 2 s spraak + ~0,3 s pauze + kleine marges, i.p.v. 7 s
    assert 2.2 * sr < y.size < 2.6 * sr
    assert np.max(np.abs(y[: int(0.2 * sr)])) > 0.1  # begint (bijna) meteen met spraak
    assert shorten_pauses(tone, sr).size == tone.size
    with pytest.raises(ValueError):
        clean_reference(encode_wav(np.zeros(5 * sr, dtype=np.float32), sr))
