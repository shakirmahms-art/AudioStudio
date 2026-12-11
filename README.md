# استوديو معالجة وتحسين الصوت الرقمي

<img width="1587" height="834" alt="image" src="https://github.com/user-attachments/assets/0a51c9c2-7a9b-4cae-a904-d367ebecdf2a" />


مشروع مادة الوسائط المتعددة — علوم الحاسبات / المرحلة الرابعة  
**منتج المشروع:** محمود شاكر محمود

## التشغيل (ويندوز)
1. نصّب Python 3.10 أو أحدث من python.org وفعّل خيار **Add python.exe to PATH**.
2. فك ضغط المشروع.
3. انقر مرتين على `run.bat` (أول مرة تحتاج إنترنت لتنصيب المكتبات).

أو يدوياً من الطرفية داخل مجلد المشروع:

    python -m pip install -r requirements.txt
    python main.py

(على لينكس/ماك استعمل python3). يفتح البرنامج بنافذة مستقلة (على ويندوز يعتمد على Microsoft Edge WebView2 الموجود عادة مع النظام).

## المكتبات
| المكتبة | وظيفتها |
|---|---|
| pywebview | نافذة البرنامج المستقلة |
| numpy | العمليات الرياضية على العينات و FFT |
| scipy | تصميم المرشحات و STFT وإعادة أخذ العينات |
| imageio-ffmpeg | قراءة MP3 وغيره والتصدير والضغط (يجلب FFmpeg معه) |

## ملفات المشروع
| الملف | الموضوع |
|---|---|
| main.py | تشغيل البرنامج |
| server.py | الربط بين الواجهة والمعالجة |
| core/audio_io.py | قراءة الملف وخصائصه |
| core/digitization.py | Sampling, Sub-sampling, Quantization, Error |
| core/filters.py | Low/High/Band-pass, Band-stop, Notch |
| core/noise.py | Noise Reduction, Spectral Subtraction, Wiener |
| core/features.py | ZCR, RMS, Peak, Centroid, Flux, Roll-off |
| core/equalizer.py | Equalizer والتحسين |
| core/compression.py | الضغط والتصدير |
| core/surround.py | مؤثرات بأسلوب Dolby وتحويل 5.1 |
| core/session.py | Undo / Redo |
| web/ | الواجهة (HTML, CSS, JavaScript) والترجمة i18n.js |

## المعادلات (للمناقشة)
- نايكويست: fs ≥ 2·fmax
- مستويات التكميم: L = 2ⁿ ، حجم الخطوة Δ = 2/L ، الخطأ e = xq − x
- SQNR ≈ 6.02n + 1.76 dB
- ZCR = عدد مرات تغيّر الإشارة / (N−1)
- RMS = √(Σx²/N) ، Peak = max|x|
- Centroid = Σ f·|X(f)| / Σ|X(f)|
- Flux = √Σ max(0, |Xt| − |Xt−1|)² (بعد تطبيع الطيف)
- Roll-off: التردد الذي تحته 85% من مجموع مقادير الطيف
- Spectral Subtraction: |S|² = max(|Y|² − α|N|², β|N|²)
- Wiener: H = SNR / (SNR + 1)
- المرشحات: Butterworth تطبق ذهاباً وإياباً (zero-phase) فيتضاعف التوهين بالديسيبل

## تجربة سريعة أمام الأستاذ
1. اضغط "تجربة بصوت جاهز" (فيه نغمات + طنين 50Hz + ضوضاء).
2. المرشحات ← Notch على 50Hz.
3. إزالة الضوضاء ← Wiener، وضع مدة العينة 0.4 ثانية.
4. قارن بخيار "استماع للأصلي A/B"، ثم رجوع / تقدم خطوة (Ctrl+Z / Ctrl+Y).
