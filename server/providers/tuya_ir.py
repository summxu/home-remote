"""One JSON request per process. Closing stdin cancels a learning session."""
import base64
import json
import os
from pathlib import Path
import sys
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / ".python-deps"))
from tinytuya.Contrib.IRRemoteControlDevice import IRRemoteControlDevice


def checked(result):
    if isinstance(result, dict) and ("Err" in result or "Error" in result):
        raise ConnectionError("Tuya transport error")
    return result


class Remote(IRRemoteControlDevice):
    # TinyTuya's send_command discards the result of both nowait writes.
    def set_value(self, *args, **kwargs):
        return checked(super().set_value(*args, **kwargs))

    def set_multiple_values(self, *args, **kwargs):
        return checked(super().set_multiple_values(*args, **kwargs))


def validate(code):
    if not isinstance(code, str) or not code or not base64.b64decode(code, validate=True):
        raise ValueError("Invalid IR signal")
    return code


def learn(remote, cancelled):
    deadline = time.monotonic() + 30
    if cancelled.is_set():
        return None
    remote.study_end()
    try:
        remote.study_start()
        remote.set_socketTimeout(0.5)
        while not cancelled.is_set() and time.monotonic() < deadline:
            report = checked(remote.receive())
            if not report:
                continue
            dps = report.get("dps", {})
            code = dps.get(remote.DP_LEARNED_ID) or dps.get(remote.DP_LEARNED_REPORT)
            if code:
                return validate(code)
    finally:
        remote.set_socketTimeout(2)
        remote.study_end()


def execute(request, cancelled):
    remote = Remote(
        request["deviceId"], request["ip"], request["localKey"],
        version=request["version"], control_type=request.get("controlType"),
        persist=True, connection_timeout=2, connection_retry_limit=1,
        connection_retry_delay=0, send_retry_limit=0,
    )
    try:
        if request["action"] == "learn":
            return learn(remote, cancelled)
        if request["action"] == "send":
            remote.send_button(validate(request["code"]))
            return True
        raise ValueError("Unknown action")
    finally:
        remote.close()


def watch_parent(cancelled):
    try:
        os.read(sys.stdin.fileno(), 1)
    finally:
        cancelled.set()


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        print(f"Python {sys.version.split()[0]} ({sys.executable}) - TinyTuya IR ready")
        sys.exit(0)
    try:
        request = json.loads(sys.stdin.buffer.readline())
        cancelled = threading.Event()
        if request["action"] == "learn":
            threading.Thread(target=watch_parent, args=(cancelled,), daemon=True).start()
        print(json.dumps(execute(request, cancelled)))
    except Exception as exc:
        # Never print the request or exception text, which may contain credentials.
        print(type(exc).__name__, file=sys.stderr)
        sys.exit(1)
