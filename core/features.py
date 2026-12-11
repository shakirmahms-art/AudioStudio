"""خصائص الصوت: Time-domain (ZCR, RMS, Peak) و Spectral (Centroid, Flux, Roll-off)."""
import numpy as np


def frames(m, size=2048, hop=512):
    if len(m) < size:
        m = np.pad(m, (0, size - len(m)))
    return np.lib.stride_tricks.sliding_window_view(m, size)[::hop]


def thin(a, n=800):
    a = np.asarray(a)
    if len(a) <= n:
        return a.tolist()
    return [float(c.mean()) for c in np.array_split(a, n)]


def extract(x, sr, rolloff=0.85):
    m = x.mean(axis=1).astype(np.float64)
    size, hop = 2048, 512
    if len(m) > sr * 300:
        hop = 2048
    F = frames(m, size, hop)
    win = np.hanning(size)
    freqs = np.fft.rfftfreq(size, 1 / sr)
    zcr, rms, peak, cen, flux, roll = [], [], [], [], [], []
    prev = None
    for i in range(0, len(F), 512):  # معالجة على دفعات لتوفير الذاكرة
        B = F[i:i + 512]
        s = np.signbit(B)
        zcr.extend(np.mean(s[:, 1:] != s[:, :-1], axis=1))
        rms.extend(np.sqrt(np.mean(B ** 2, axis=1)))
        peak.extend(np.max(np.abs(B), axis=1))
        S = np.abs(np.fft.rfft(B * win, axis=1))
        total = S.sum(axis=1)
        cen.extend((S @ freqs) / np.maximum(total, 1e-12))
        c = np.cumsum(S, axis=1)
        idx = np.argmax(c >= rolloff * c[:, -1:], axis=1)
        roll.extend(freqs[idx])
        N = S / np.maximum(np.linalg.norm(S, axis=1, keepdims=True), 1e-12)
        before = np.vstack([N[:1] if prev is None else prev, N[:-1]])
        flux.extend(np.sqrt(np.sum(np.maximum(N - before, 0) ** 2, axis=1)))
        prev = N[-1:]
    series = {"zcr": zcr, "rms": rms, "peak": peak, "centroid": cen, "flux": flux, "rolloff": roll}
    mean = {k: float(np.mean(v)) for k, v in series.items()}
    signs = np.signbit(m)
    mean["zcr"] = float(np.mean(signs[1:] != signs[:-1]))
    mean["rms"] = float(np.sqrt(np.mean(m ** 2)))
    mean["peak"] = float(np.max(np.abs(x)))
    return {"series": {k: thin(v) for k, v in series.items()}, "summary": mean,
            "duration": len(m) / sr}


def overview(x, sr):
    """بيانات الرسم: الموجة، الطيف، الطيف الزمني (Spectrogram) والمقاييس."""
    m = x.mean(axis=1).astype(np.float64)
    n = min(1200, len(m))
    wave = [[float(c.min()), float(c.max())] for c in np.array_split(m, n)]
    size = 4096
    F = frames(m, size, size // 2)
    F = F[:: max(1, len(F) // 600)]
    win = np.hanning(size)
    mag = np.mean(np.abs(np.fft.rfft(F * win, axis=1)), axis=0) / (win.sum() / 2)
    freqs = np.fft.rfftfreq(size, 1 / sr)
    G = frames(m, 1024, max(1, (len(m) - 1024) // 360 or 1))[:360]
    S = 20 * np.log10(np.abs(np.fft.rfft(G * np.hanning(1024), axis=1)) / 256 + 1e-9)
    S = S[:, :512].reshape(len(S), 128, 4).max(axis=2)
    S = (np.clip((S + 100) / 90, 0, 1) * 255).astype(int)
    peak = float(np.max(np.abs(x)))
    rms = float(np.sqrt(np.mean(m ** 2)))
    return {
        "wave": wave,
        "spectrum": {"freq": freqs[1:].tolist(),
                     "db": (20 * np.log10(mag[1:] + 1e-8)).tolist()},
        "spectrogram": S.tolist(),
        "stats": {"peak": peak, "rms": rms, "dc": float(m.mean()),
                  "peak_db": 20 * np.log10(peak + 1e-9), "rms_db": 20 * np.log10(rms + 1e-9),
                  "dominant": float(freqs[1:][np.argmax(mag[1:])]) if peak > 0 else 0.0,
                  "clipped": int(np.sum(np.abs(x) >= 0.999))},
    }
