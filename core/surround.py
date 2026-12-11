"""مؤثرات محيطية بأسلوب Dolby (تطبيق تعليمي خاص بالمشروع، وليست تقنية Dolby المرخّصة)."""
import numpy as np
from scipy.signal import butter, sosfilt, stft, istft
from scipy.ndimage import uniform_filter1d
from .equalizer import protect, peaking


def stereo(x):
    return x.astype(np.float64) if x.shape[1] == 2 else np.repeat(x[:, :1], 2, axis=1).astype(np.float64)


def _filt(y, sr, kind, f):
    f = np.clip(f, 10, sr * 0.45) if np.isscalar(f) else [min(v, sr * 0.45 * (0.5 + i / 2)) for i, v in enumerate(f)]
    return sosfilt(butter(2, f, kind, fs=sr, output="sos"), y, axis=0)


def _delay(a, n):
    n = min(int(n), len(a))
    return np.concatenate([np.zeros(n), a[:len(a) - n]])


def _mid_side(x):
    y = stereo(x)
    return (y[:, 0] + y[:, 1]) / 2, (y[:, 0] - y[:, 1]) / 2


def _surround_signal(x, sr):
    """قناة خلفية مستخرجة من الفرق L−R مع تأخير، وصدى خفيف حتى تعمل مع Mono."""
    mid, side = _mid_side(x)
    amb = _filt(side, sr, "bandpass", [120, 7000])
    left = _delay(amb, 0.012 * sr) + 0.35 * _delay(mid, 0.023 * sr)
    right = -_delay(amb, 0.017 * sr) + 0.35 * _delay(mid, 0.031 * sr)
    return left, right


def virtualizer(x, sr, amount=0.6):
    """محيطي افتراضي للسماعات: القنوات الخلفية تصل للأذن المقابلة متأخرة ومخففة."""
    y = stereo(x)
    sl, sr_ = _surround_signal(x, sr)
    for c, near, far in ((0, sl, sr_), (1, sr_, sl)):
        shadow = _filt(_delay(far, 0.0006 * sr), sr, "lowpass", 4000)
        y[:, c] += amount * (near + 0.5 * shadow)
    return protect(y)


def widener(x, sr, width=1.5):
    mid, side = _mid_side(x)
    if np.max(np.abs(side)) < 1e-4:  # ملف Mono: نصنع فرقاً بين القناتين
        side = 0.35 * _filt(_delay(mid, 0.011 * sr), sr, "highpass", 200)
    return protect(np.stack([mid + width * side, mid - width * side], axis=1))


def dialogue(x, sr, gain_db=6.0):
    """إبراز الحوار: رفع ترددات الكلام في القناة الوسطى فقط."""
    mid, side = _mid_side(x)
    boosted = sosfilt(np.array([peaking(min(f, sr * 0.45), gain_db, sr, 0.9) for f in (1200, 2800)]), mid)
    return protect(np.stack([boosted + side, boosted - side], axis=1))


def bass(x, sr, amount=0.6, cutoff=110.0):
    """تعزيز الباس مع توليد توافقيات تسمع حتى في السماعات الصغيرة."""
    y = stereo(x)
    low = _filt(y, sr, "lowpass", cutoff)
    harm = _filt(np.abs(low), sr, "bandpass", [cutoff, cutoff * 4])
    return protect(y + amount * (low + harm))


def leveler(x, sr, target_db=-18.0, amount=0.8):
    """توحيد مستوى الصوت بين المقاطع العالية والواطئة."""
    y = stereo(x)
    env = np.sqrt(np.maximum(uniform_filter1d(np.mean(y ** 2, axis=1), max(1, int(sr * 0.4))), 0))
    db = 20 * np.log10(env + 1e-9)
    gain = np.clip(target_db - db, -18, 18) * amount
    gain[db < -55] = 0  # لا نرفع الصمت والضوضاء
    gain = uniform_filter1d(gain, max(1, int(sr * 0.2)))
    return protect(y * 10 ** (gain / 20)[:, None])


def night(x, sr, amount=0.7):
    """الوضع الليلي: تقليل المدى الديناميكي."""
    y = stereo(x)
    env = np.sqrt(np.maximum(uniform_filter1d(np.mean(y ** 2, axis=1), max(1, int(sr * 0.05))), 0))
    db = 20 * np.log10(env + 1e-9)
    gain = np.where(db > -24, -(db + 24) * 0.75, np.where(db > -55, np.minimum((-24 - db) * 0.35, 9), 0))
    gain = uniform_filter1d(gain * amount, max(1, int(sr * 0.05)))
    return protect(y * 10 ** (gain / 20)[:, None])


def hiss_reduction(x, sr, depth_db=10.0, threshold_db=-45.0):
    """تقليل هسيس الأشرطة: يخفض الترددات العالية فقط عندما تكون ضعيفة (فكرة Dolby NR)."""
    out = np.empty_like(x)
    n = min(1024, len(x))
    for c in range(x.shape[1]):
        f, _, Z = stft(x[:, c], sr, nperseg=n, noverlap=n * 3 // 4)
        db = 20 * np.log10(uniform_filter1d(np.abs(Z), 5, axis=1) + 1e-9)
        weak = np.clip((threshold_db - db) / 12, 0, 1)
        weight = np.clip((f - 1000) / 2000, 0, 1)[:, None]
        _, y = istft(Z * 10 ** (-depth_db * weak * weight / 20), sr, nperseg=n, noverlap=n * 3 // 4)
        out[:, c] = np.pad(y, (0, max(0, len(x) - len(y))))[:len(x)]
    return protect(out)


MODES = {
    "movie": lambda x, sr: virtualizer(dialogue(bass(x, sr, 0.5), sr, 4), sr, 0.6),
    "music": lambda x, sr: widener(bass(x, sr, 0.4), sr, 1.35),
    "voice": lambda x, sr: leveler(dialogue(x, sr, 6), sr, -18, 0.7),
}


def mode(x, sr, name="movie"):
    return MODES[name](x, sr)


def upmix51(x, sr):
    """تحويل إلى 5.1 بترتيب FL FR FC LFE SL SR."""
    y = stereo(x)
    mid, _ = _mid_side(x)
    sl, sr_ = _surround_signal(x, sr)
    center = 0.5 * _filt(mid, sr, "bandpass", [100, 8000])
    lfe = 0.7 * _filt(mid, sr, "lowpass", 120)
    front = y - 0.3 * center[:, None]
    return protect(np.stack([front[:, 0], front[:, 1], center, lfe, 0.8 * sl, 0.8 * sr_], axis=1))
