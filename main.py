"""نقطة تشغيل البرنامج بنافذة مستقلة:  python main.py"""
import sys
import threading


def main():
    try:
        import webview
        from server import create
        from core.audio_io import ffmpeg_path
        ffmpeg_path()
    except (ImportError, RuntimeError) as e:
        print("Missing library:", e)
        print("Run:  python -m pip install -r requirements.txt")
        sys.exit(1)
    srv = create()
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    webview.settings["ALLOW_DOWNLOADS"] = True
    webview.create_window("Audio Studio - استوديو معالجة الصوت",
                          f"http://127.0.0.1:{srv.server_address[1]}",
                          width=1450, height=900, min_size=(1000, 650),
                          background_color="#07080a")
    try:
        webview.start()
    finally:
        srv.shutdown()


if __name__ == "__main__":
    main()
