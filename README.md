# HK-Green-15 — v2

**เครื่องผลิตเม็ดไฮโดรเจลไคโตซาน–ไบโอชาร์อัตโนมัติ** · automatic chitosan–biochar hydrogel bead machine
พร้อมแดชบอร์ด โมเดล 3 มิติ จอสัมผัสจำลอง 7 นิ้ว และ **backend ที่รันได้จริง**

> A rebuilt, hardened and completed version of the original HK-Green-15 artifact.
> The original site is a static demo; this one ships the backend it promised.

---

## 🔗 Live demo

**https://chayapholpannak.github.io/hk-green-15-pro/**

| หน้า | ลิงก์ |
|---|---|
| หน้าแรก / showcase | `/` |
| แดชบอร์ด + Simulation | `/app.html` |
| ทัวร์ 3 มิติ 10 ฉาก | `/app.html?tour=1` |
| จอ 7 นิ้ว (WASM) | `/app.html#screen` |
| แปลงทดลอง | `/trials.html` |
| ตลาดไบโอชาร์ | `/market.html` |
| สำรอง/ย้ายข้อมูล | `/backup.html` |

On the hosted build the in-browser simulator is active — everything works with **no server**.

---

## ✨ What this version adds

| # | Improvement | Why it matters |
|---|---|---|
| 1 | **`server.py` — the missing backend** | Upstream README says `python3 server.py`; the file did not exist. Now it does, stdlib-only. |
| 2 | **Server-side persistence** | Batches are written to `data/batches.json`, so results survive reloads and are shared across browsers. |
| 3 | **Simulator on every host** | `?sim=1` forces simulation (works on `localhost`, `file://`, anywhere); `?real=1` forces hardware. |
| 4 | **Optional real-hardware bridge** | `--serial COM4` streams the same NDJSON protocol as the browser Web Serial path. |
| 5 | **`backup.html`** | Export / import all local data as one JSON file — move a field trial between devices. |
| 6 | **Proper offline + 404** | Dedicated `offline.html` / `404.html`; service worker covers every page, not just the dashboard. |
| 7 | **SEO / social cards** | Canonical URLs, Open Graph, Twitter cards, `robots.txt`, `sitemap.xml`. |
| 8 | **Richer PWA manifest** | Screenshots, categories, four shortcuts, `id`, `display_override`. |
| 9 | **Accessibility pass** | Visible focus rings, reduced-motion support, print styles. |
| 10 | **Fixed upstream bugs** | Two gallery images (`electronics.jpg`, `rinse_tray.jpg`) returned 404 — now present. |
| 11 | **Security headers** | `_headers` for Cloudflare Pages / Netlify (CSP, nosniff, frame options). |
| 12 | **Docs** | This README, architecture notes and attribution (see `NOTICE.md`). |

---

## 🚀 Quick start

### A. Static demo (no server)

```bash
python -m http.server 8080
# open http://localhost:8080/app.html?sim=1
```

Or simply open the deployed link above. The simulator lives entirely in the browser
(`static_mode.js` swaps `fetch` and `EventSource`).

### B. Real backend (simulated machine)

```bash
python server.py
# open http://localhost:8080/app.html
```

The dashboard talks to `/api/*` and `/events` for real; the machine itself is simulated
server-side so you can drive a full 9-hour cycle at ×600 (≈ 1 minute).

```bash
python server.py --port 8080 --speed 600 --open
```

### C. Real hardware

```bash
pip install pyserial
python server.py --serial COM4        # Windows
python server.py --serial /dev/ttyACM0 # Linux / macOS
```

The serial protocol is newline-delimited:

```
host -> Mega : START | STOP | RESET | SET:<key>=<val> | TEST:<out>=<val>
Mega -> host : {"t":"rig", ...} | {"t":"log","msg":"..."}
```

---

## 🧠 Architecture

```
                    ┌──────────────────────────────┐
                    │  app.html  (dashboard)       │
                    │  app.js · model3d.js · i18n  │
                    └───────────────┬──────────────┘
                                    │  fetch /api/* · EventSource /events
        ┌───────────────────────────┼────────────────────────────┐
        │                           │                            │
  static_mode.js              server.py                    Web Serial
  (browser simulator)      (reference backend)          (Arduino Mega)
        │                           │                            │
   GitHub Pages                data/batches.json       115200 baud NDJSON
   no backend                 optional --serial
```

### Batch cycle

```
IDLE → DOSE → DISSOLVE → DRIP → SET → DRAIN →
RINSE_SPRAY → RINSE_WAIT → (rinse until pH ≤ target)
→ TILT → TILT_BACK → DONE            (+ SAFE on stop / E-stop)
```

### Core formulas (shared by the JS and Python simulators)

| Quantity | Formula |
|---|---|
| Auger dose time | `dose_g / 0.89 / 30 × 60` s |
| Biochar dose time | `(acid_ml + dose_g) × biochar_pct/100 / 0.09 / 30 × 60` s |
| Pump flow | `max(0, (PWM−30)/110 × 12.5) × flow_k` mL/min |
| Bead diameter | `cbrt(6 × 0.02 × 1000 / π) × 0.8 ≈ 2.70 mm` |
| Bead count | `floor(dripped_ml / 0.02)` |
| pH | `14 + log10([OH⁻])`, floor 6.8 |
| Rinse decay | `[OH⁻] *= true_k × U(0.9, 1.1)` |
| Dissolution | `dissolved += (1 − dissolved)(1 − e^(−dt/τ))`, `τ = 535500 / max(top_pwm,1)` ms |

`true_k ∈ U(0.10, 0.16)` and `flow_k ∈ U(0.92, 1.08)` are redrawn per session, so two runs of
the same recipe are never identical.

---

## 🔌 API

| Method | Path | Description |
|---|---|---|
| GET | `/api/info` | `{mode, history, logs, bead_d_model_mm, needles, sol_ml}` |
| POST | `/api/cmd` | `{cmd: start\|stop\|reset\|set\|test\|sim, ...}` |
| GET | `/api/batches` | batch log array |
| POST | `/api/batches` | append a row, or `{delete: id}` |
| GET | `/api/batches.csv` | CSV export (UTF-8 BOM for Excel) |
| GET | `/api/history.csv` | rig history CSV |
| GET | `/api/components` | exploded-part manifest |
| GET | `/api/project` | market/project data |
| GET | `/events` | SSE stream of `{t:"rig"\|"log"}` |

`mode` is `sim` · `serial` · `online`, and the dashboard adapts its controls to it.

---

## 🗂 Project layout

```
index.html          landing / showcase
app.html            dashboard (live, run, 3D, screen, batch, test, cal, doc)
learn.html          explainer
trials.html         field-trial planner/logger
market.html         biochar marketplace
business.html       business case
judges.html         judging summary
backup.html         data export / import
404.html offline.html

app.js              dashboard controller
static_mode.js      in-browser simulator + fetch/SSE shims
model3d.js          three.js scene, part groups, 10-scene tour
screen.js           WASM 7" screen bridge
crops.js trial.js   agronomy helpers
i18n.js             Thai / English
sw.js pwa.js        offline + install
server.py           reference backend (this version)
data/batches.json   server-side batch store (created at runtime)

model/              GLB models
display/            ESP32 LVGL UI compiled to WASM
parts/              exploded part renders + manifest
doc/                manuals, SOP, PCB, wiring, BOM
vendor/             three.js modules
fw/                 camera firmware binary
```

---

## 🧪 Data & privacy

- Static build: everything stays in `localStorage` (`hk15_batches`, `hk15_trial`, `hk15_3d`, `hk15_lang`, `theme`).
- Server build: batches are stored in `data/batches.json` on the machine running `server.py`.
- Sample rows are labelled **“ข้อมูลตัวอย่าง (สมมติ)”** — they are not real measurements.
- No analytics, no tracking, no accounts.

---

## ⚠️ Security notes

- The optional MQTT path (`?dev=<id>&k=<key>`) uses the **public** `broker.hivemq.com` with a
  plaintext key prefix as the only gate. Do not use it on a live machine over the internet.
  Prefer Web Serial or this local backend.
- `_headers` provides a CSP and hardening for hosts that honour it. GitHub Pages ignores it.

---

## 📄 Attribution & licence

Original design, 3D model, firmware and content: **HK-Green-15 project**
(upstream: [`TANACHAT007/hk-green-15`](https://github.com/TANACHAT007/hk-green-15)).
This repository keeps that attribution and adds the backend, fixes and documentation
described above. The upstream repository does not declare a licence; see `NOTICE.md`
before redistributing or using it commercially.

---

## 🧾 Not included upstream (and not recovered here)

- Arduino Mega firmware source (`.ino` / `.cpp`)
- ESP32 LVGL screen source (only the compiled `hk_display.wasm` is published)
- Original Fusion 360 / KiCad source files

Everything else — site, 3D models, WASM screen, parts, documents, media — is included.
