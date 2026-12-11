"""الرقمنة: Sampling / Sub-sampling / Quantization / Quantization Error."""
from math import gcd
import numpy as np
from scipy.signal import resample_poly


def resample(x, sr, new_sr, antialias=True):
    """تغيير معدل أخذ العينات. بدون مرشح Anti-aliasing يظهر التشوه (Aliasing)."""
    new_sr = int(np.clip(new_sr, 1000, 192000))
    if new_sr == sr:
        return x.copy(), sr
    if antialias:
        g = gcd(new_sr, sr)
        return resample_poly(x, new_sr // g, sr // g, axis=0).astype(np.float32), new_sr
    n = max(32, int(len(x) * new_sr / sr))
    idx = np.minimum((np.arange(n) * sr / new_sr).astype(np.int64), len(x) - 1)
    return x[idx].copy(), new_sr


def subsample(x, sr, factor, antialias=False):
    """أخذ عينة واحدة من كل M عينة."""
    factor = int(np.clip(factor, 2, max(2, sr // 1000)))
    new_sr = sr // factor
    if antialias:
        return resample_poly(x, 1, factor, axis=0).astype(np.float32), new_sr
    return x[::factor].copy(), new_sr


def quantize(x, bits, dither=False):
    """تكميم منتظم Mid-tread بعدد مستويات 2^bits."""
    bits = int(np.clip(bits, 1, 24))
    if bits == 1:
        return np.where(x >= 0, 0.5, -0.5).astype(np.float32)
    step = 2.0 / (2 ** bits)
    y = x.astype(np.float64)
    if dither:
        rng = np.random.default_rng(0)
        y = y + (rng.random(y.shape) - rng.random(y.shape)) * step
    return np.clip(np.round(y / step) * step, -1.0, 1.0 - step).astype(np.float32)


def analyze_quantization(x, sr, bits, start=0.0, count=80):
    """مقطع صغير للرسم + مقاييس خطأ التكميم."""
    m = x.mean(axis=1)
    q = quantize(m, bits)
    err = q.astype(np.float64) - m
    mse = float(np.mean(err ** 2))
    power = float(np.mean(m.astype(np.float64) ** 2))
    sqnr = 10 * np.log10(power / mse) if mse > 0 and power > 0 else None
    i = int(np.clip(start * sr, 0, max(0, len(m) - count)))
    return {
        "original": m[i:i + count].tolist(), "quantized": q[i:i + count].tolist(),
        "error": err[i:i + count].tolist(), "start": i / sr,
        "levels": 2 ** int(bits), "step": 2.0 / 2 ** int(bits),
        "mse": mse, "max_error": float(np.max(np.abs(err))),
        "sqnr": sqnr, "sqnr_theory": 6.02 * int(bits) + 1.76,
        "nyquist": sr / 2, "bitrate": sr * int(bits) * x.shape[1] / 1000,
    }
