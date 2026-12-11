"""قراءة الملفات الصوتية وخصائصها وتحويلها (Audio I/O) عن طريق FFmpeg."""
import io
import os
import re
import shutil
import subprocess
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

MAX_SECONDS = 15 * 60  # حد أقصى لطول الملف حتى لا تمتلئ الذاكرة


def ffmpeg_path():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        exe = shutil.which("ffmpeg")
        if exe:
            return exe
        raise RuntimeError("FFmpeg not found: pip install imageio-ffmpeg")


def run_ffmpeg(args, data=None):
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    return subprocess.run([ffmpeg_path(), "-hide_banner", *args], input=data,
                          capture_output=True, creationflags=flags)


def probe(path):
    """استخراج خصائص الملف الأصلي من مخرجات FFmpeg."""
    text = run_ffmpeg(["-i", path]).stderr.decode("utf-8", "replace")
    line = re.search(r"Stream #.*?Audio: (.*)", text)
    if not line:
        raise ValueError("الملف لا يحتوي على صوت / No audio stream found")
    desc = line.group(1)
    parts = [p.strip() for p in desc.split(",")]
    rate = re.search(r"(\d+) Hz", desc)
    rate = int(rate.group(1)) if rate else 44100
    layout = parts[2] if len(parts) > 2 else "stereo"
    channels = 1 if layout.startswith("mono") else 2
    if re.match(r"(\d+) channels", layout):
        channels = int(layout.split()[0])
    elif re.match(r"(5\.|7\.|quad)", layout):
        channels = 6
    sample_fmt = parts[3] if len(parts) > 3 else ""
    codec = desc.split()[0].rstrip(",")
    bits = None
    m = re.search(r"\((\d+) bit\)", desc)
    if m:
        bits = int(m.group(1))
    elif codec.startswith("pcm_"):
        m = re.search(r"\d+", codec)
        bits = int(m.group()) if m else None
    elif codec == "flac":
        bits = 16 if sample_fmt.startswith("s16") else 24
    br = re.search(r"bitrate: (\d+) kb/s", text)
    tags = {}
    for key in ("title", "artist", "album"):
        m = re.search(rf"^\s+{key}\s*:\s*(.+)$", text, re.M | re.I)
        if m:
            tags[key] = m.group(1).strip()
    return {"codec": codec, "sample_rate": rate, "channels": channels,
            "bits": bits, "bitrate": int(br.group(1)) if br else None, "tags": tags}


def load(path):
    """يرجع (إشارة float32 بشكل [عينات, قنوات], معدل العينة, الخصائص)."""
    info = probe(path)
    sr, ch = info["sample_rate"], min(info["channels"], 2)
    out = run_ffmpeg(["-i", path, "-vn", "-t", str(MAX_SECONDS), "-f", "f32le",
                      "-acodec", "pcm_f32le", "-ac", str(ch), "-ar", str(sr), "-"])
    x = np.frombuffer(out.stdout, dtype=np.float32)
    if x.size < ch * 32:
        raise ValueError("تعذر فك ترميز الملف / Could not decode this file")
    x = np.nan_to_num(x[: x.size // ch * ch].reshape(-1, ch)).copy()
    info["size"] = os.path.getsize(path)
    info["name"] = os.path.basename(path)
    return x, sr, info


def wav_bytes(x, sr, bits=16):
    x = np.clip(x, -1.0, 1.0)
    if bits == 32:
        data = x.astype(np.float32)
    else:
        data = np.round(x * 32767).astype(np.int16)
    buf = io.BytesIO()
    wavfile.write(buf, int(sr), data)
    return buf.getvalue()


def playback_wav(x, sr):
    """المتصفح لا يشغل المعدلات المنخفضة جداً، لذلك نرفعها للتشغيل فقط."""
    if sr < 8000:
        x = resample_poly(x, 48000, sr, axis=0)
        sr = 48000
    return wav_bytes(x, sr)


def mono(x):
    return x.mean(axis=1) if x.ndim == 2 else x
