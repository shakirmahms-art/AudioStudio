"""المرشحات: Low-pass / High-pass / Band-pass / Band-stop / Notch (Butterworth & IIR)."""
import numpy as np
from scipy import signal


def _limit(f, sr):
    return float(np.clip(f, 10.0, sr / 2 * 0.98))


def design(kind, sr, low=300.0, high=3000.0, order=4, q=30.0, freq=50.0):
    """يرجع معاملات المرشح بصيغة SOS."""
    order = int(np.clip(order, 1, 10))
    low, high = _limit(low, sr), _limit(high, sr)
    if kind in ("bandpass", "bandstop") and low >= high:
        raise ValueError("يجب أن يكون التردد الأدنى أقل من الأعلى / Low cutoff must be below high cutoff")
    if kind == "lowpass":
        return signal.butter(order, high, "lowpass", fs=sr, output="sos")
    if kind == "highpass":
        return signal.butter(order, low, "highpass", fs=sr, output="sos")
    if kind in ("bandpass", "bandstop"):
        return signal.butter(order, [low, high], kind, fs=sr, output="sos")
    if kind == "notch":
        b, a = signal.iirnotch(_limit(freq, sr), max(0.5, float(q)), fs=sr)
        return signal.tf2sos(b, a)
    raise ValueError("Unknown filter: " + kind)


def apply(x, sr, kind, **params):
    sos = design(kind, sr, **params)
    return signal.sosfiltfilt(sos, x, axis=0).astype(np.float32)


def response(sr, kind, **params):
    """منحنى الاستجابة الترددية للرسم (مع تأثير التمرير ذهاباً وإياباً)."""
    sos = design(kind, sr, **params)
    f = np.geomspace(20, sr / 2 * 0.999, 400)
    _, h = signal.sosfreqz(sos, worN=f, fs=sr)
    db = 40 * np.log10(np.maximum(np.abs(h), 1e-6))
    return {"freq": f.tolist(), "db": np.clip(db, -90, 12).tolist()}
