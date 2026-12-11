"""إيكولايزر 10 حزم (Peaking biquad - معادلات RBJ) مطابق لمرشحات المتصفح، وأدوات التحسين."""
import numpy as np
from scipy.signal import sosfilt

BANDS = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
Q = 1.41


def peaking(f, gain_db, sr, q=Q):
    A = 10 ** (gain_db / 40)
    w = 2 * np.pi * f / sr
    alpha = np.sin(w) / (2 * q)
    b = [1 + alpha * A, -2 * np.cos(w), 1 - alpha * A]
    a = [1 + alpha / A, -2 * np.cos(w), 1 - alpha / A]
    return [v / a[0] for v in b] + [v / a[0] for v in a]


def apply(x, sr, gains, preamp=0.0):
    sos = [peaking(f, g, sr) for f, g in zip(BANDS, gains) if f < sr / 2 and abs(g) > 0.01]
    y = x.astype(np.float64) * 10 ** (preamp / 20)
    if sos:
        y = sosfilt(np.array(sos), y, axis=0)
    return protect(y)


def protect(y):
    """منع القص (Clipping): إذا تجاوزت القمة 1 نخفض المستوى كله."""
    top = np.max(np.abs(y))
    if top > 0.999:
        y = y * (0.999 / top)
    return y.astype(np.float32)


def amplify(x, sr, gain_db=0.0):
    return protect(x.astype(np.float64) * 10 ** (gain_db / 20))


def normalize(x, sr, target_db=-1.0):
    top = np.max(np.abs(x))
    return x.copy() if top == 0 else (x * (10 ** (min(target_db, 0) / 20) / top)).astype(np.float32)


def fade(x, sr, fade_in=1.0, fade_out=1.0):
    y = x.copy()
    for sec, end in ((fade_in, False), (fade_out, True)):
        n = min(len(y), int(max(0, sec) * sr))
        if n:
            ramp = np.linspace(0, 1, n, dtype=np.float32)[:, None]
            if end:
                y[-n:] *= ramp[::-1]
            else:
                y[:n] *= ramp
    return y


def compressor(x, sr, threshold_db=-20.0, ratio=4.0):
    """ضغط المدى الديناميكي (يقلل الفرق بين العالي والواطئ)."""
    from scipy.ndimage import uniform_filter1d
    level = np.sqrt(uniform_filter1d(np.max(x.astype(np.float64) ** 2, axis=1), max(1, int(sr * 0.02))).clip(0))
    db = 20 * np.log10(level + 1e-9)
    cut = np.maximum(db - threshold_db, 0) * (1 - 1 / max(1.0, ratio))
    return protect(x * 10 ** (-cut / 20)[:, None])
