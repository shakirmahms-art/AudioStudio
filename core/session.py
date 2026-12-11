"""حالة المشروع وسجل الخطوات (Undo / Redo)."""
import numpy as np

MAX_STEPS = 25


class Session:
    def __init__(self):
        self.states, self.index, self.info = [], -1, None
        self.version = 0

    def start(self, x, sr, info):
        self.states, self.index, self.info = [(x, sr, "load", "")], 0, info
        self.version += 1

    @property
    def current(self):
        if self.index < 0:
            raise ValueError("ارفع ملفاً صوتياً أولاً / Load an audio file first")
        x, sr, *_ = self.states[self.index]
        return x, sr

    @property
    def original(self):
        self.current
        return self.states[0][:2]

    def push(self, x, sr, op, detail=""):
        x = np.nan_to_num(x).astype(np.float32)
        del self.states[self.index + 1:]
        self.states.append((x, sr, op, detail))
        if len(self.states) > MAX_STEPS:
            del self.states[1]  # نحتفظ دائماً بالأصل
        self.index = len(self.states) - 1
        self.version += 1

    def goto(self, i):
        self.current
        self.index = int(np.clip(i, 0, len(self.states) - 1))
        self.version += 1

    def history(self):
        return [{"op": s[2], "detail": s[3]} for s in self.states]
