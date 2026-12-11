"""ضغط وتصدير الملف الصوتي بصيغ مختلفة."""
import os
import tempfile
from .audio_io import run_ffmpeg, wav_bytes
from .surround import upmix51

FORMATS = {
    # الصيغة: (المرمّز, الحاوية, الامتداد, ضائع؟)
    "mp3": ("libmp3lame", "mp3", "mp3", True),
    "aac": ("aac", "ipod", "m4a", True),
    "ogg": ("libvorbis", "ogg", "ogg", True),
    "opus": ("libopus", "ogg", "opus", True),
    "ac3": ("ac3", "ac3", "ac3", True),      # Dolby Digital
    "eac3": ("eac3", "eac3", "eac3", True),   # Dolby Digital Plus
    "ac3_51": ("ac3", "ac3", "ac3", True),
    "eac3_51": ("eac3", "eac3", "eac3", True),
    "flac": ("flac", "flac", "flac", False),
    "wav16": ("pcm_s16le", "wav", "wav", False),
    "wav24": ("pcm_s24le", "wav", "wav", False),
    "wav8": ("pcm_u8", "wav", "wav", False),
}


def encode(x, sr, fmt, bitrate=128):
    codec, container, ext, lossy = FORMATS[fmt]
    if fmt.endswith("_51"):
        x = upmix51(x, sr)
    with tempfile.TemporaryDirectory() as d:
        src, dst = os.path.join(d, "in.wav"), os.path.join(d, "out." + ext)
        with open(src, "wb") as f:
            f.write(wav_bytes(x, sr, 32))
        args = ["-y", "-i", src, "-c:a", codec]
        if lossy:
            args += ["-b:a", f"{int(bitrate)}k"]
        if codec in ("ac3", "eac3"):
            args += ["-ar", str(sr if sr in (32000, 44100, 48000) else 48000)]
            if fmt.endswith("_51"):
                args += ["-channel_layout", "5.1"]
        elif fmt == "opus":
            args += ["-ar", "48000"]
        elif fmt == "mp3":  # MP3 يدعم معدلات محددة فقط
            rates = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]
            args += ["-ar", str(next((r for r in rates if r >= sr), 48000))]
        r = run_ffmpeg(args + ["-f", container, dst])
        if r.returncode:
            msg = r.stderr.decode("utf-8", "replace").strip().splitlines()[-3:]
            raise ValueError("فشل التصدير، جرّب معدل بت آخر / Export failed: " + " | ".join(msg))
        with open(dst, "rb") as f:
            return f.read(), ext
