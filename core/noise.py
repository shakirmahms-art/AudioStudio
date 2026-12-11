"""تقليل الضوضاء: Spectral Subtraction / Wiener Filter / Spectral Gate."""
import numpy as np
from scipy.signal import stft, istft

NFFT, HOP = 1024, 256


def _stft(ch, sr):
    n = min(NFFT, len(ch))
    _, _, Z = stft(ch, sr, nperseg=n, noverlap=n - max(1, n // 4))
    return Z, n


def _istft(Z, sr, n, length):
    _, y = istft(Z, sr, nperseg=n, noverlap=n - max(1, n // 4))
    return np.pad(y, (0, max(0, length - len(y))))[:length]


def _noise_psd(power, sr, n, noise_seconds):
    """تقدير طيف الضوضاء: من بداية الملف، أو من أهدأ 10% من الإطارات إذا كانت المدة صفر."""
    if noise_seconds > 0:
        frames = max(2, int(noise_seconds * sr / max(1, n // 4)))
        return power[:, :frames].mean(axis=1, keepdims=True)
    energy = power.sum(axis=0)
    k = max(2, len(energy) // 10)
    return power[:, np.argsort(energy)[:k]].mean(axis=1, keepdims=True)


def _process(x, sr, gain_fn, noise_seconds):
    out = np.empty_like(x)
    for c in range(x.shape[1]):
        Z, n = _stft(x[:, c], sr)
        power = np.abs(Z) ** 2
        noise = _noise_psd(power, sr, n, noise_seconds) + 1e-14
        out[:, c] = _istft(Z * gain_fn(Z, power, noise), sr, n, len(x))
    return out


def spectral_subtraction(x, sr, alpha=2.0, beta=0.02, noise_seconds=0.0):
    """|S|² = |Y|² − α|N|²  مع أرضية طيفية β."""
    def gain(Z, power, noise):
        clean = np.maximum(power - alpha * noise, beta * noise)
        return np.minimum(1.0, np.sqrt(clean / (power + 1e-14)))
    return _process(x, sr, gain, noise_seconds)


def wiener(x, sr, smoothing=0.98, floor=0.05, noise_seconds=0.0):
    """H = SNR / (SNR + 1) مع تقدير Decision-Directed."""
    def gain(Z, power, noise):
        post = power / noise
        G = np.empty_like(power)
        prev = np.zeros(power.shape[0])
        for t in range(power.shape[1]):
            prio = smoothing * prev + (1 - smoothing) * np.maximum(post[:, t] - 1, 0)
            G[:, t] = np.maximum(prio / (1 + prio), floor)
            prev = G[:, t] ** 2 * post[:, t]
        return G
    return _process(x, sr, gain, noise_seconds)


def spectral_gate(x, sr, strength=0.8, threshold=1.5, noise_seconds=0.0):
    """يخفض المكونات الأقل من عتبة الضوضاء بمقدار قابل للتحكم."""
    from scipy.ndimage import uniform_filter

    def gain(Z, power, noise):
        mask = (power > noise * threshold ** 2).astype(float)
        mask = uniform_filter(mask, size=(3, 5))
        return 1 - strength * (1 - mask)
    return _process(x, sr, gain, noise_seconds)


def add_noise(x, sr, kind="white", snr_db=15.0, hum_freq=50.0):
    """إضافة ضوضاء للتجربة والمقارنة."""
    power = float(np.mean(x.astype(np.float64) ** 2)) or 1e-4
    target = power / 10 ** (snr_db / 10)
    if kind == "hum":
        t = np.arange(len(x)) / sr
        noise = np.sin(2 * np.pi * hum_freq * t)[:, None] * np.ones((1, x.shape[1]))
    else:
        noise = np.random.default_rng(1).standard_normal(x.shape)
    noise *= np.sqrt(target / np.mean(noise ** 2))
    return (x + noise).astype(np.float32)
