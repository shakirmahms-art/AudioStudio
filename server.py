"""خادم محلي صغير يربط الواجهة بملفات المعالجة."""
import json
import os
import re
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, quote
import numpy as np

from core import audio_io, digitization, filters, noise, features, equalizer, compression, surround
from core.session import Session

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")
OUTPUT = os.path.join(ROOT, "exports")
MAX_UPLOAD = 200 * 1024 * 1024
S = Session()
LOCK = threading.Lock()

OPS = {  # العملية: دالة ترجع (الإشارة, معدل العينة)
    "resample": digitization.resample,
    "subsample": digitization.subsample,
    "quantize": lambda x, sr, **p: (digitization.quantize(x, **p), sr),
}
for name, fn in {
    "filter": filters.apply, "subtract": noise.spectral_subtraction, "wiener": noise.wiener,
    "gate": noise.spectral_gate, "addnoise": noise.add_noise, "eq": equalizer.apply,
    "amplify": equalizer.amplify, "normalize": equalizer.normalize, "fade": equalizer.fade,
    "compressor": equalizer.compressor,
}.items():
    OPS[name] = (lambda f: lambda x, sr, **p: (f(x, sr, **p), sr))(fn)
for name in ("virtualizer", "widener", "dialogue", "bass", "leveler", "night", "hiss_reduction", "mode"):
    OPS[name] = (lambda f: lambda x, sr, **p: (f(x, sr, **p), sr))(getattr(surround, name))
OPS["reverse"] = lambda x, sr: (x[::-1].copy(), sr)
OPS["mono"] = lambda x, sr: (x.mean(axis=1, keepdims=True), sr)


def state():
    x, sr = S.current
    data = features.overview(x, sr)
    info = dict(S.info)
    data.update(version=S.version, index=S.index, history=S.history(), file=info,
                current={"sample_rate": sr, "channels": x.shape[1], "samples": len(x),
                         "duration": len(x) / sr, "pcm_size": len(x) * x.shape[1] * 2 + 44})
    return data


def load_bytes(name, data):
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", name)[-120:] or "audio"
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "upload" + os.path.splitext(name)[1][:10])
        with open(path, "wb") as f:
            f.write(data)
        x, sr, info = audio_io.load(path)
    info["name"] = name
    S.start(x, sr, info)


def demo():
    """إشارة تجريبية: نغمات + طنين 50Hz + ضوضاء، تبدأ بنصف ثانية ضوضاء فقط."""
    sr = 44100
    t = np.arange(sr * 6) / sr
    y = np.zeros_like(t)
    for i, f in enumerate([262, 330, 392, 523, 659, 784, 1047, 784, 523, 392]):
        s = 0.5 + i * 0.5
        m = (t >= s) & (t < s + 0.5)
        env = np.sin(np.pi * (t[m] - s) / 0.5)
        y[m] = env * (0.35 * np.sin(2 * np.pi * f * t[m]) + 0.12 * np.sin(4 * np.pi * f * t[m])
                      + 0.06 * np.sin(2 * np.pi * f * 6 * t[m]))
    y += 0.05 * np.sin(2 * np.pi * 50 * t) + 0.025 * np.random.default_rng(3).standard_normal(len(t))
    load_bytes("demo.wav", audio_io.wav_bytes(y[:, None], sr))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, body, ctype="application/json", code=200, headers=None):
        if not isinstance(body, bytes):
            body = json.dumps(body, allow_nan=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        host = (self.headers.get("Host") or "").split(":")[0]
        return host in ("127.0.0.1", "localhost")

    def do_GET(self):
        if not self.local():
            return self.send({"error": "forbidden"}, code=403)
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            if url.path == "/api/audio":
                with LOCK:
                    x, sr = S.original if q.get("original") else S.current
                return self.send(audio_io.playback_wav(x, sr), "audio/wav")
            files = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
                     "/app.js": ("app.js", "text/javascript"), "/i18n.js": ("i18n.js", "text/javascript")}
            if url.path in files:
                name, ctype = files[url.path]
                with open(os.path.join(WEB, name), "rb") as f:
                    return self.send(f.read(), ctype + "; charset=utf-8")
            self.send({"error": "not found"}, code=404)
        except Exception as e:
            self.send({"error": str(e)}, code=400)

    def do_POST(self):
        # الترويسة X-App تمنع المواقع الأخرى من إرسال طلبات للبرنامج
        if not self.local() or self.headers.get("X-App") != "audio":
            return self.send({"error": "forbidden"}, code=403)
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if size > MAX_UPLOAD:
                raise ValueError("الملف أكبر من 200MB / File is larger than 200MB")
            raw = self.rfile.read(size)
            body = {} if url.path == "/api/upload" else json.loads(raw or b"{}")
            with LOCK:
                self.route(url.path, q, raw, body)
        except Exception as e:
            self.send({"error": str(e)}, code=400)

    def route(self, path, q, raw, body):
        if path == "/api/upload":
            load_bytes(q.get("name", "audio"), raw)
        elif path == "/api/demo":
            demo()
        elif path == "/api/state":
            pass
        elif path == "/api/process":
            x, sr = S.current
            y, new_sr = OPS[body["op"]](x, sr, **body.get("params", {}))
            S.push(y, new_sr, body["op"], body.get("detail", ""))
        elif path == "/api/goto":
            S.goto(body["index"])
        elif path == "/api/features":
            x, sr = S.current
            return self.send(features.extract(x, sr, float(body.get("rolloff", 0.85))))
        elif path == "/api/quant":
            x, sr = S.current
            return self.send(digitization.analyze_quantization(x, sr, body["bits"], body.get("start", 0)))
        elif path == "/api/response":
            _, sr = S.current
            return self.send(filters.response(sr, **body))
        elif path in ("/api/export", "/api/save"):
            x, sr = S.current
            data, ext = compression.encode(x, sr, body["format"], body.get("bitrate", 128))
            stem = os.path.splitext(S.info["name"])[0]
            tag = "_5.1" if body["format"].endswith("_51") else ""
            name = f"{stem}_processed{tag}.{ext}"
            if path == "/api/export":
                return self.send(data, "application/octet-stream",
                                 headers={"X-Filename": quote(name), "X-Original": str(S.info["size"])})
            os.makedirs(OUTPUT, exist_ok=True)
            target, n = os.path.join(OUTPUT, name), 1
            while os.path.exists(target):
                n += 1
                target = os.path.join(OUTPUT, f"{stem}_processed{tag}_{n}.{ext}")
            with open(target, "wb") as f:
                f.write(data)
            return self.send({"path": target, "size": len(data), "original": S.info["size"]})
        else:
            return self.send({"error": "not found"}, code=404)
        self.send(state())


def create(port=8765):
    for p in list(range(port, port + 20)) + [0]:
        try:
            return ThreadingHTTPServer(("127.0.0.1", p), Handler)
        except OSError:
            continue
    raise OSError("No free port")
