#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GeoWrisX — reference backend (v2)

The upstream repository advertises `python3 server.py` but does not ship it.
This file implements the same API contract the dashboard (app.js) expects, using
only the Python standard library:

    GET  /api/info         -> {mode, history, logs, bead_d_model_mm, needles, sol_ml}
    POST /api/cmd          -> {ok:true}   (start/stop/reset/set/test/sim)
    GET  /api/batches      -> [ ... ]
    POST /api/batches      -> append or {delete:id}
    GET  /api/batches.csv
    GET  /api/history.csv
    GET  /api/components   -> parts/modules.json
    GET  /api/project      -> shops.json (if present)
    GET  /api/content      -> data/content.json (content published from the admin panel)
    POST /api/content      -> write data/content.json  (requires admin Basic auth)
    GET  /events           -> text/event-stream of {t:"rig"|"log",...}

By default the machine is *simulated in the backend* (mode="sim") and batch data
is persisted to data/batches.json, so results survive a reload and are shared
between every browser that opens the server.

To drive real hardware, install pyserial and pass a port:

    pip install pyserial
    python server.py --serial COM4          # Windows
    python server.py --serial /dev/ttyACM0  # Linux / macOS

Protocol on the serial line is the same newline-delimited JSON the browser build
uses:  {t:"rig",...} / {t:"log","msg"}  in,  START/STOP/RESET/SET:k=v/TEST:o=v out.

Usage:
    python server.py [--host 0.0.0.0] [--port 8080] [--speed 60]
                     [--serial PORT] [--open]
"""

import argparse
import base64
import hmac
import json
import math
import os
import random
import re
import sys
import threading
import time
import webbrowser
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from queue import Queue, Empty
from urllib.parse import urlparse, unquote

try:  # optional, only needed for real hardware
    import serial  # type: ignore
except Exception:  # pragma: no cover
    serial = None

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, "data")
BATCHES_FILE = os.path.join(DATA_DIR, "batches.json")
CONTENT_FILE = os.path.join(DATA_DIR, "content.json")

# Admin credentials for the /admin.html panel. Override with --admin-user /
# --admin-pass (or the GEOWRISX_ADMIN_PASS environment variable) in production.
ADMIN_USER = "GeoWrisX"
ADMIN_PASS = os.environ.get("GEOWRISX_ADMIN_PASS", "CCLP001")

SOL_ML = 500.0          # solution volume used by the simulator
BEAD_MASS = 0.02        # g per bead
SPHERICITY = 0.8
NEEDLES = 12
BEAD_D_MM = round((6 * BEAD_MASS * 1000 / math.pi) ** (1 / 3) * SPHERICITY, 2)  # ~2.70 mm

CSV_COLS = ["id", "time", "biochar_pct", "rep", "dose_g", "drip_min", "beads_n",
            "bead_d_mm", "bead_d_sd", "yield_wet_g", "dry_g", "swell_g",
            "swelling_pct", "final_ph", "rinse_cycles", "run_h", "note"]

HIST_COLS = ["ts", "ms", "state", "ph", "peri", "top", "ch", "rinse", "beads"]


def _u(a, b):
    return a + random.random() * (b - a)


def _gauss(sd):
    return random.gauss(0.0, sd)


def _r3(x, n):
    return round(x * 10 ** n) / 10 ** n


# --------------------------------------------------------------------------- #
# Simulator                                                                   #
# --------------------------------------------------------------------------- #
class Simulator:
    def __init__(self, speed=60):
        self.lock = threading.RLock()
        self.mode = "sim"
        self.cfg = {
            "dose_g": 30, "biochar_pct": 2, "acid_ml": 500,
            "bio_g_per_rev": 0.09, "bio_rpm": 30,
            "auger_g_per_rev": 0.89, "auger_rpm": 30,
            "dissolve_min": 120, "drip_min": 40,
            "peri_duty": 140, "set_min": 360,
            "chamber_stir_duty": 90, "top_stir_duty": 200,
            "drain_s": 60, "rinse_spray_s": 20, "rinse_drain_s": 40,
            "ph_target": 7.5, "rinse_max": 12,
            "servo_home": 10, "servo_dump": 120, "dump_hold_s": 5,
            "ph_v7": 2.5, "ph_slope": 0.18,
        }
        self.out = {k: 0 for k in ("peri", "auger", "bio", "top", "ch", "rinse", "valve", "servo")}
        self.out["servo"] = self.cfg["servo_home"]
        self.state = {
            "speed": int(speed), "st": "IDLE", "t_step": 0.0, "len": 0.0, "t": 0.0,
            "rinse": 0, "estop": False, "test": False,
            "powder": 0.0, "biochar": 0.0, "dissolved": 0.0,
            "acid": 0.0, "dripped": 0.0, "beads": 0,
            "oh": 1e-7, "ph": 7.0,
            "true_k": _u(0.10, 0.16), "flow_k": _u(0.92, 1.08),
            "lvl": [1, 1, 0], "alarm": 0,
        }
        self.history = []
        self.logs = []
        self.clients = set()
        self._stop = threading.Event()
        self.serial_port = None

    # ---- helpers (mirror static_mode.js) ----
    def A(self):
        c = self.cfg
        return c["dose_g"] / c["auger_g_per_rev"] / c["auger_rpm"] * 60

    def E(self):
        c = self.cfg
        if c["biochar_pct"] <= 0:
            return 0.0
        return (c["acid_ml"] + c["dose_g"]) * c["biochar_pct"] / 100 / c["bio_g_per_rev"] / c["bio_rpm"] * 60

    def G(self):
        return max(self.A(), self.E())

    def flow(self, pwm):
        return max(0.0, (pwm - 30) / 110 * 12.5) * self.state["flow_k"]

    def _set_top(self, v):
        self.out["top"] = 128 if 0 < v < 128 else int(v)

    def _reset_out(self):
        for k in ("peri", "auger", "bio", "top", "ch", "rinse", "valve"):
            self.out[k] = 0

    def log(self, msg):
        with self.lock:
            self.logs.append({"msg": msg})
            if len(self.logs) > 200:
                del self.logs[:-200]
        self._emit({"t": "log", "msg": msg})

    def alarm(self, code, msg):
        with self.lock:
            self.state["alarm"] = code
        self.log("ALARM " + msg)

    def goto(self, name, length):
        st = self.state
        st["st"] = name
        st["t_step"] = st["t"]
        st["len"] = length
        st["alarm"] = 0
        self.log("-> " + name)
        c = self.cfg
        if name == "DOSE":
            self._set_top(c["top_stir_duty"])
            self.out["auger"] = 255
            self.out["bio"] = 255 if self.E() > 0 else 0
            st.update(biochar=0.0, powder=0.0, dissolved=0.0, acid=SOL_ML,
                      dripped=0.0, beads=0, oh=1e-7, ph=7.0)
        elif name == "DISSOLVE":
            self.out["auger"] = 0
            self.out["bio"] = 0
            self._set_top(c["top_stir_duty"])
        elif name == "DRIP":
            self._set_top(c["top_stir_duty"] / 2)
            self.out["ch"] = c["chamber_stir_duty"]
            self.out["peri"] = c["peri_duty"]
        elif name == "SET":
            self.out["peri"] = 0
            self._set_top(0)
            self.out["ch"] = int(c["chamber_stir_duty"] / 2)
        elif name == "DRAIN":
            self.out["ch"] = 0
            self.out["valve"] = 1
            st["oh"] = 2 * _u(0.15, 0.30)
        elif name == "RINSE_SPRAY":
            self.out["valve"] = 1
            self.out["rinse"] = 255
        elif name == "RINSE_WAIT":
            self.out["rinse"] = 0
            st["oh"] *= st["true_k"] * _u(0.9, 1.1)
        elif name == "TILT":
            self.out["valve"] = 0
            self.out["servo"] = c["servo_dump"]
        else:
            st["test"] = False
            self._reset_out()
            self.out["servo"] = c["servo_home"]

    # ---- physics ----
    def tick(self, dt):
        st, out, c = self.state, self.out, self.cfg
        st["t"] += dt
        if st["estop"] and st["st"] != "SAFE":
            self.goto("SAFE", 0)

        if st["st"] == "DOSE":
            if st["t"] - st["t_step"] >= self.A():
                out["auger"] = 0
            if st["t"] - st["t_step"] >= self.E():
                out["bio"] = 0
        if out["bio"]:
            st["biochar"] += c["bio_g_per_rev"] * c["bio_rpm"] / 60 * dt * (out["bio"] / 255)
        if out["auger"]:
            st["powder"] = min(c["dose_g"] * 1.3,
                               st["powder"] + c["auger_g_per_rev"] * c["auger_rpm"] / 60 * dt * (out["auger"] / 255))
        if out["top"] and st["powder"] > 0:
            tau = 535500 / max(out["top"], 1)
            st["dissolved"] += (1 - st["dissolved"]) * (1 - math.exp(-dt / tau))
        if out["peri"] and st["acid"] > 0:
            q = min(st["acid"], self.flow(out["peri"]) / 60 * dt)
            st["acid"] -= q
            st["dripped"] += q
            st["beads"] = int(st["dripped"] / BEAD_MASS)
        if st["oh"] > 1e-7:
            st["ph"] = 14 + math.log10(st["oh"])
        st["ph"] = max(6.8, st["ph"])

        done = st["len"] > 0 and st["t"] - st["t_step"] >= st["len"]
        cur = st["st"]
        lvl = st["lvl"]
        if cur == "DOSE" and done:
            self.goto("DISSOLVE", c["dissolve_min"] * 60)
        elif cur == "DISSOLVE" and done:
            self.goto("DRIP", c["drip_min"] * 60)
        elif cur == "DRIP" and (done or (st["t"] - st["t_step"] > 60 and not lvl[0])):
            self.goto("SET", c["set_min"] * 60)
        elif cur == "SET" and (done or (st["alarm"] == 3 and not lvl[2])):
            if lvl[2]:
                if st["alarm"] != 3:
                    self.goto("SET", 0)
                    self.alarm(3, "waste tank full - empty it")
            else:
                st["rinse"] = 0
                self.goto("DRAIN", c["drain_s"])
        elif cur == "DRAIN" and done:
            if lvl[1]:
                self.goto("RINSE_SPRAY", c["rinse_spray_s"])
            else:
                self.goto("RINSE_WAIT", 0)
                self.alarm(2, "rinse water low - refill")
        elif cur == "RINSE_WAIT" and st["alarm"] == 2 and lvl[1]:
            self.goto("RINSE_SPRAY", c["rinse_spray_s"])
        elif cur == "RINSE_SPRAY" and done:
            self.goto("RINSE_WAIT", c["rinse_drain_s"])
        elif cur == "RINSE_WAIT" and done:
            st["rinse"] += 1
            reading = st["ph"] + _gauss(0.05)
            self.log("pH after rinse %d: %.2f" % (st["rinse"], reading))
            if reading <= c["ph_target"] or st["rinse"] >= c["rinse_max"]:
                self.goto("TILT", c["dump_hold_s"])
            elif lvl[1]:
                self.goto("RINSE_SPRAY", c["rinse_spray_s"])
            else:
                self.goto("RINSE_WAIT", 0)
                self.alarm(2, "rinse water low - refill")
        elif cur == "TILT" and done:
            self.goto("TILT_BACK", 2)
        elif cur == "TILT_BACK" and done:
            self.goto("DONE", 0)

    # ---- payload ----
    def rig_payload(self):
        st, out, c = self.state, self.out, self.cfg
        left = 0 if st["st"] in ("IDLE", "DONE", "SAFE") else max(0, st["len"] - (st["t"] - st["t_step"]))
        ph = _r3(st["ph"] + _gauss(0.02), 2)
        p = {k: c[k] for k in ("dose_g", "biochar_pct", "bio_g_per_rev", "auger_g_per_rev",
                               "dissolve_min", "drip_min", "set_min", "peri_duty",
                               "top_stir_duty", "chamber_stir_duty", "ph_target",
                               "rinse_max", "ph_v7", "ph_slope")}
        return {
            "t": "rig",
            "ms": int(st["t"] * 1000),
            "state": st["st"],
            "left_s": int(left),
            "step_s": int(st["len"]),
            "ph": ph,
            "ph_v": _r3(c["ph_v7"] - (ph - 7) * c["ph_slope"], 3),
            "rinse": st["rinse"],
            "estop": int(st["estop"]),
            "test": int(st["test"]),
            "alarm": st["alarm"],
            "lvl": list(st["lvl"]),
            "out": dict(out),
            "p": p,
            "sim": True,
            "speed": st["speed"],
            "sim_powder_g": _r3(st["powder"], 1),
            "sim_biochar_g": _r3(st["biochar"], 2),
            "sim_dissolved": _r3(st["dissolved"], 3),
            "sim_acid_ml": _r3(st["acid"], 1),
            "sim_dripped_ml": _r3(st["dripped"], 1),
            "sim_beads": st["beads"],
            "sim_flow_mlpm": _r3(self.flow(out["peri"]), 2),
            "sim_bead_d_mm": BEAD_D_MM,
            "t_host": time.time(),
        }

    def _emit(self, obj):
        data = "data: " + json.dumps(obj, ensure_ascii=False) + "\n\n"
        for q in list(self.clients):
            try:
                q.put_nowait(data)
            except Exception:
                self.clients.discard(q)

    def broadcast(self):
        with self.lock:
            payload = self.rig_payload()
            st = self.state
            self.history.append({
                "ts": time.time(), "ms": payload["ms"], "state": st["st"], "ph": payload["ph"],
                "peri": self.out["peri"], "top": self.out["top"], "ch": self.out["ch"],
                "rinse": self.out["rinse"], "beads": st["beads"],
            })
            if len(self.history) > 1200:
                del self.history[:-1200]
        self._emit(payload)

    def loop(self):
        last = time.monotonic()
        last_bcast = 0.0
        while not self._stop.is_set():
            now = time.monotonic()
            speed = self.state["speed"]
            dt = min(1.0, now - last) * speed
            last = now
            with self.lock:
                if self.mode != "serial":
                    sub = min(400, max(1, int(dt / 2)))
                    for _ in range(sub):
                        self.tick(dt / sub)
            if self.mode != "serial" and now - last_bcast >= 0.5:
                last_bcast = now
                self.broadcast()
            time.sleep(0.05)

    # ---- commands ----
    def send_serial(self, line):
        if not self.serial_port:
            return False
        try:
            self.serial_port.write((line + "\n").encode("ascii"))
            return True
        except Exception as exc:
            self.log("serial write failed: %s" % exc)
            return False

    def command(self, body):
        with self.lock:
            cmd = str(body.get("cmd", ""))
            if self.mode == "serial":
                if cmd == "set":
                    self.send_serial("SET:%s=%s" % (body.get("key"), body.get("val")))
                elif cmd == "test":
                    self.send_serial("TEST:%s=%s" % (body.get("out"), int(float(body.get("val") or 0))))
                elif cmd == "sim":
                    pass
                elif cmd in ("start", "stop", "reset"):
                    self.send_serial(cmd.upper())
                return {"ok": True}

            st = self.state
            if cmd == "start" and st["st"] in ("IDLE", "DONE"):
                if st["lvl"][0]:
                    self.goto("DOSE", self.G())
                else:
                    self.alarm(1, "acid low - fill 500 mL first")
            elif cmd == "stop":
                self.goto("SAFE", 0)
            elif cmd == "reset" and st["st"] == "SAFE" and not st["estop"]:
                self.goto("IDLE", 0)
            elif cmd == "set":
                key = body.get("key")
                if key in self.cfg:
                    try:
                        self.cfg[key] = float(body.get("val"))
                    except (TypeError, ValueError):
                        pass
            elif cmd == "test" and st["st"] in ("IDLE", "DONE") and not st["estop"]:
                target = body.get("out")
                try:
                    val = int(float(body.get("val") or 0))
                except (TypeError, ValueError):
                    val = 0
                st["test"] = True
                if target == "off":
                    self._reset_out()
                    self.out["servo"] = self.cfg["servo_home"]
                    st["test"] = False
                elif target == "top":
                    self._set_top(val)
                elif target in self.out:
                    hi = 180 if target == "servo" else 255
                    self.out[target] = max(0, min(hi, val))
            elif cmd == "sim":
                op = body.get("op")
                if op == "estop":
                    st["estop"] = bool(body.get("val"))
                elif op == "speed":
                    try:
                        st["speed"] = max(1, min(3600, int(float(body.get("val") or 60))))
                    except (TypeError, ValueError):
                        pass
                elif op == "lvl":
                    vals = body.get("val") or [1, 1, 0]
                    st["lvl"] = [1 if v else 0 for v in vals[:3]]
                elif op == "skip" and st["len"] > 0:
                    st["t_step"] = st["t"] - st["len"]
            return {"ok": True}

    def info(self):
        with self.lock:
            return {
                "mode": self.mode,
                "history": list(self.history[-1200:]),
                "logs": list(self.logs[-60:]),
                "bead_d_model_mm": BEAD_D_MM,
                "needles": NEEDLES,
                "sol_ml": SOL_ML,
                "version": "2.0",
            }


# --------------------------------------------------------------------------- #
# Persistence                                                                 #
# --------------------------------------------------------------------------- #
_batch_lock = threading.Lock()


def load_batches():
    try:
        with open(BATCHES_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except Exception:
        return []


def save_batches(rows):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = BATCHES_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)
    os.replace(tmp, BATCHES_FILE)


def to_csv(rows, cols):
    def esc(v):
        s = "" if v is None else str(v)
        return '"' + s.replace('"', '""') + '"' if re.search(r'[",\n]', s) else s
    lines = [",".join(cols)]
    for r in rows:
        lines.append(",".join(esc(r.get(c)) for c in cols))
    return "\ufeff" + "\r\n".join(lines)


# --------------------------------------------------------------------------- #
# HTTP handler                                                                #
# --------------------------------------------------------------------------- #
SIM = None  # set in main()


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "GeoWrisX/2.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):
        try:
            sys.stderr.write("[%s] %s\n" % (datetime.now().strftime("%H:%M:%S"), fmt % args))
        except Exception:
            pass

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        if self.path.endswith((".html", "/")) or self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # -- helpers --
    def _json(self, obj, code=200):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _csv(self, text, filename):
        raw = text.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", 'attachment; filename="%s"' % filename)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _body(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
            return json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return {}

    def _authed(self):
        """Basic-auth check for admin writes (constant-time compare)."""
        hdr = self.headers.get("Authorization") or ""
        if not hdr.startswith("Basic "):
            return False
        try:
            raw = base64.b64decode(hdr[6:]).decode("utf-8")
        except Exception:
            return False
        user, _, pw = raw.partition(":")
        return (hmac.compare_digest(user, ADMIN_USER)
                and hmac.compare_digest(pw, ADMIN_PASS))

    def _load_content(self):
        try:
            with open(CONTENT_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def _save_content(self, obj):
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = CONTENT_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            json.dump(obj, f, ensure_ascii=False, indent=2)
            f.write("\n")
        os.replace(tmp, CONTENT_FILE)

    def _sse(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Connection", "close")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        q = Queue(maxsize=256)
        SIM.clients.add(q)
        self.close_connection = True
        try:
            self.wfile.write(b"retry: 3000\n\n")
            self.wfile.flush()
            while True:
                try:
                    self.wfile.write(q.get(timeout=15).encode("utf-8"))
                    self.wfile.flush()
                except Empty:
                    self.wfile.write(b": keep-alive\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            SIM.clients.discard(q)

    # -- routing --
    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/events":
            return self._sse()
        if path == "/api/info":
            return self._json(SIM.info())
        if path == "/api/batches":
            with _batch_lock:
                return self._json(load_batches())
        if path == "/api/batches.csv":
            with _batch_lock:
                return self._csv(to_csv(load_batches(), CSV_COLS), "batches.csv")
        if path == "/api/history.csv":
            with SIM.lock:
                rows = list(SIM.history)
            return self._csv(to_csv(rows, HIST_COLS), "history.csv")
        if path == "/api/components":
            try:
                with open(os.path.join(ROOT, "parts", "modules.json"), "r", encoding="utf-8") as f:
                    mods = json.load(f)
            except Exception:
                mods = []
            return self._json({"modules": mods if isinstance(mods, list) else mods.get("modules", [])})
        if path == "/api/project":
            try:
                with open(os.path.join(ROOT, "shops.json"), "r", encoding="utf-8") as f:
                    return self._json(json.load(f))
            except Exception:
                return self._json({})
        if path == "/api/content":
            return self._json(self._load_content())
        return super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        if path == "/api/content":
            if not self._authed():
                return self._json({"ok": False, "error": "unauthorized",
                                   "hint": "POST with HTTP Basic auth (admin user/password)"}, 401)
            body = self._body()
            if not isinstance(body, dict) or not isinstance(body.get("site"), dict):
                return self._json({"ok": False, "error": "invalid content payload"}, 400)
            body["updated"] = datetime.now().strftime("%Y-%m-%d")
            self._save_content(body)
            return self._json({"ok": True, "saved": True, "updated": body["updated"]})
        if path == "/api/cmd":
            body = self._body()
            return self._json(SIM.command(body))
        if path == "/api/batches":
            body = self._body()
            with _batch_lock:
                rows = load_batches()
                if body.get("delete"):
                    rows = [r for r in rows if r.get("id") != body.get("delete")]
                else:
                    body["id"] = max([0] + [int(r.get("id") or 0) for r in rows]) + 1
                    body["time"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                    rows.append(body)
                save_batches(rows)
            return self._json(rows)
        if path == "/api/history-clear":
            with SIM.lock:
                SIM.history.clear()
            return self._json({"ok": True})
        self.send_error(404)


# --------------------------------------------------------------------------- #
# Serial bridge                                                               #
# --------------------------------------------------------------------------- #
def start_serial(port_name, sim):
    if serial is None:
        print("[!] pyserial not installed. Run: pip install pyserial")
        return False
    try:
        port = serial.Serial(port_name, 115200, timeout=1)
    except Exception as exc:
        print("[!] could not open %s: %s" % (port_name, exc))
        return False

    sim.serial_port = port
    sim.mode = "serial"

    def reader():
        while not sim._stop.is_set():
            try:
                line = port.readline().decode("utf-8", "replace").strip()
            except Exception:
                break
            if not line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            if obj.get("t") in ("rig", "log"):
                sim._emit(obj)
        print("[i] serial reader stopped")

    threading.Thread(target=reader, daemon=True).start()
    print("[i] serial bridge open on %s" % port_name)
    return True


# --------------------------------------------------------------------------- #
def main(argv=None):
    global SIM, ADMIN_USER, ADMIN_PASS
    ap = argparse.ArgumentParser(description="GeoWrisX reference backend")
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--speed", type=float, default=60, help="simulator speed multiplier (default 60)")
    ap.add_argument("--serial", default=None, help="serial port for real hardware, e.g. COM4")
    ap.add_argument("--open", action="store_true", help="open the dashboard in a browser")
    ap.add_argument("--admin-user", default=ADMIN_USER, help="admin panel user (default GeoWrisX)")
    ap.add_argument("--admin-pass", default=ADMIN_PASS, help="admin panel password (default CCLP001)")
    args = ap.parse_args(argv)

    ADMIN_USER = args.admin_user
    ADMIN_PASS = args.admin_pass

    SIM = Simulator(speed=max(1, min(3600, int(args.speed))))
    if args.serial:
        if not start_serial(args.serial, SIM):
            print("[i] falling back to simulation mode")

    threading.Thread(target=SIM.loop, daemon=True).start()

    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    httpd.daemon_threads = True
    url = "http://localhost:%d/app.html" % args.port
    print("GeoWrisX backend v2")
    print("  mode   : %s" % SIM.mode)
    print("  root   : %s" % ROOT)
    print("  data   : %s" % BATCHES_FILE)
    print("  serve  : http://%s:%d/" % (args.host, args.port))
    print("  dash   : %s" % url)
    print("  admin  : http://localhost:%d/admin.html  (%s)" % (args.port, ADMIN_USER))
    print("  (Ctrl+C to stop)")

    if args.open:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nstopping...")
    finally:
        SIM._stop.set()
        httpd.server_close()


if __name__ == "__main__":
    main()
