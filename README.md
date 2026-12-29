# PDF Local Suite

A private, self-hosted, offline-first PDF utility suite designed to run locally on a computer or home server (including Raspberry Pi / ARM64) so sensitive documents never leave your network.

![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white)
![Offline-First](https://img.shields.io/badge/Offline--First-Zero%20CDN-0ea5e9)
![Tests](https://img.shields.io/badge/Tests-32%20Passing-16a34a)
![License](https://img.shields.io/badge/License-ISC-64748b)

![PDF Local Suite: Light Mode Interface](assets/screenshot-light.png)

---

## Features

| Tool | Execution | Tech | Description |
| :--- | :--- | :--- | :--- |
| **Scan Document** | Client | Canvas, `pdf-lib` | Take a photo or pick images, auto-detect edges, straighten perspective, remove shadows (`Magic Color` / `B&W` / `Grayscale`), and export an A4 PDF. |
| **Edit PDF** | Client | `PDF.js`, Canvas, `pdf-lib` | Add text (with optional whiteout cover), draw freehand, highlight, insert shapes/arrows/lines & images, undo/redo, and zoom. |
| **Merge PDF** | Client | `pdf-lib`, `SortableJS` | Combine multiple PDFs with drag-and-drop reordering. |
| **Split / Extract** | Client | `PDF.js`, `pdf-lib` | Preview pages, select visually or by range (`1-3, 5`), and extract into a new PDF. |
| **Images to PDF** | Client | `pdf-lib`, `SortableJS` | Convert and reorder JPG/PNG images into a PDF. |
| **Organize PDF** | Client | `PDF.js`, `pdf-lib`, `SortableJS` | Reorder, rotate (90° steps), preview, or delete pages visually. |
| **Sign PDF** | Client | Canvas, `PDF.js`, `pdf-lib` | Draw a signature, upload an image, or add a date stamp and place/resize it on any page. |
| **Page Numbers** | Client | `PDF.js`, `pdf-lib` | Add customizable page numbers (position, format, start number, skip cover) with live preview. |
| **Compress PDF** | Server (`POST /api/compress`) | `Ghostscript` | Reduce PDF size with 3 presets (`72`, `150`, `300 dpi`) and display actual savings. |
| **PDF Vault** | Server (`POST /api/encrypt`, `/decrypt`) | `QPDF` | Add or remove AES-256 password protection. |
| **OCR PDF** *(optional)* | Server (`POST /api/ocr`) | `OCRmyPDF`, `Tesseract` | Async text recognition (`--skip-text`, `--deskew`, `--rotate-pages`) included in the `:ocr` image. |

### Privacy & Design

* **Client/server split:** Most tools run entirely in the browser; only compression, encryption, and OCR hit the local Node.js backend.
* **Zero data retention:** Server temp files live in a dedicated `0700` directory (`tmpfs` in RAM with Docker Compose) and are deleted immediately after download, error, or timeout.
* **Security & offline-first:** Strict CSP (`script-src 'self'`), no external CDNs (all libs and Tailwind CSS bundled at build time), `%PDF-` magic-byte checks, `0600` QPDF job files (no passwords on CLI argv), and non-root `read_only` Docker containers.
* **Everyday UX:** Responsive mobile-first layout, installable mini-PWA, light/dark mode, Smart Drop anywhere, `Ctrl+K` command palette, page lightbox, and direct tool chaining (e.g., *Scan → OCR → Compress*).

---

## Quick Start (Docker)

Multi-arch images (`linux/amd64`, `linux/arm64`) are published to GHCR on every push to `main`:

* `ghcr.io/local-suite/pdf-tools:latest`: lean image (~421 MB)
* `ghcr.io/local-suite/pdf-tools:ocr`: includes OCRmyPDF + Tesseract `fra` & `eng` (~701 MB)

### Option A: `docker run`

**Lean image:**
```bash
docker run -d --name pdf-tools --restart unless-stopped \
  --read-only --security-opt no-new-privileges:true \
  --tmpfs /tmp:size=256M,mode=1777 --memory 512m \
  -p 3000:3000 ghcr.io/local-suite/pdf-tools:latest
```

**OCR image:**
```bash
docker run -d --name pdf-tools --restart unless-stopped \
  --read-only --security-opt no-new-privileges:true \
  --tmpfs /tmp:size=512M,mode=1777 --memory 1536m \
  -e OCR_JOBS=2 \
  -p 3000:3000 ghcr.io/local-suite/pdf-tools:ocr
```

Open `http://localhost:3000`. *(On low-RAM devices like a Raspberry Pi, set `-e OCR_JOBS=1`.)*

### Option B: Docker Compose

```bash
# Default lean variant
docker compose up -d

# OCR-enabled variant (fra + eng)
docker compose --profile ocr up -d pdf-suite-ocr

# Stop
docker compose down
```

To add extra Tesseract languages, place `.traineddata` files in `./tessdata/`, uncomment `volumes` and `TESSDATA_PREFIX=/tessdata` under `pdf-suite-ocr` in [docker-compose.yml](docker-compose.yml), and restart.

---

## Local Development & Tests

Install system dependencies (`ghostscript` and `qpdf`; optionally `ocrmypdf` and `tesseract-ocr` for OCR):

```bash
sudo apt update && sudo apt install -y ghostscript qpdf
```

Build, test, and run:

```bash
git clone https://github.com/local-suite/pdf-tools.git
cd pdf-tools
npm install
npm run build
npm test
npm start
```

Tests run with Node's built-in `node --test` runner across `test/api.test.js`, `test/ocr.test.js`, `test/scan.test.js`, `test/pdfLayout.test.js`, and `test/editEngine.test.js` (32 tests).

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP port exposed by Express. |
| `MAX_FILE_SIZE_MB` | `100` | Max PDF upload size (MB) for server endpoints. |
| `CLI_TIMEOUT_MS` | `120000` | Timeout (ms) for `gs` and `qpdf`. |
| `OCR_TIMEOUT_MS` | `600000` | Timeout (ms) per `ocrmypdf` job. |
| `OCR_JOBS` | `2` | Worker count passed to `ocrmypdf --jobs`. |
| `OCR_RESULT_TTL_MS` | `600000` | Auto-expiry delay (ms) for undownloaded OCR results. |
| `OCR_MAX_QUEUE` | `10` | Max active + queued OCR jobs. |
| `TESSDATA_PREFIX` | *(default)* | Optional path to custom `.traineddata` files. |

---

## Project Structure

```text
pdf-tools/
├── .github/workflows/docker-publish.yml  # Multi-arch :latest & :ocr CI
├── Dockerfile                            # Multi-stage build (ARG ENABLE_OCR)
├── docker-compose.yml                    # Default + ocr profile
├── server.js                             # Express entry, CSP & asset hashing
├── scripts/copy-vendor.js                # Vendors frontend libs locally
├── src/
│   ├── config.js
│   ├── middleware/upload.js              # Limits & %PDF- validation
│   ├── routes/pdfRoutes.js
│   ├── controllers/                      # compress, vault, ocr
│   ├── services/                         # capabilities, ocrJobManager
│   └── utils/                            # cliRunner, fileCleanup
├── public/
│   ├── index.html
│   ├── manifest.json & icons/
│   ├── css/styles.css
│   └── js/
│       ├── main.js
│       ├── core/                         # scanEngine, editEngine, pdfLayout, smartDrop, commandPalette, lightbox, theme, toast, navigation, utils
│       └── features/                     # scan, edit, merge, split, img2pdf, organize, sign, pageNumbers, compress, vault, ocr
└── test/                                 # api, ocr, scan, pdfLayout, editEngine
```

---

## License

ISC
