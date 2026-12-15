# WhiteStudio — Product Photo Background Removal, Edge Refinement & REST API

WhiteStudio is a full-stack product photography studio and authenticated REST API built with **React + Vite + Tailwind CSS** on the frontend and **Express + Sharp + ONNX (`@imgly/background-removal-node`)** on the backend.

It removes busy backgrounds from product images (via public URL, file upload, clipboard paste, or built-in sample frames), cleans up edge halos and enclosed interior holes, composites subjects onto pure white (`#FFFFFF`) with a grounded bottom-weighted contact shadow or transparent PNG, offers an interactive **Erase / Restore Touch-Up Brush**, and exposes a secure REST API for automation.

---

## Table of Contents

1. [Core Capabilities](#1-core-capabilities)
2. [How the Architecture & Pipeline Work](#2-how-the-architecture--pipeline-work)
3. [Project Structure](#3-project-structure)
4. [Environment Variables & API Keys (Setup Guide)](#4-environment-variables--api-keys-setup-guide)
5. [How to Generate & Use Your `API_KEY` and `IMGBB_API_KEY`](#5-how-to-generate--use-your-api_key-and-imgbb_api_key)
6. [REST API Reference](#6-rest-api-reference)
7. [Client Integration Examples (cURL, Node.js, Next.js, Python)](#7-client-integration-examples)
8. [Security, SSRF Protection & Limits](#8-security-ssrf-protection--limits)
9. [Running Locally & Building for Production](#9-running-locally--building-for-production)
10. [Deploying to Production (Render, Railway, Cloud Run & Vercel)](#10-deploying-to-production-render-railway-cloud-run--vercel)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. Core Capabilities

- **Multiple Input Sources**:
  - **Public Image URL**: Paste any direct `http://` or `https://` image link (server-fetched with SSRF protection).
  - **File Upload & Drag-and-Drop**: Upload PNG, JPEG, or WebP files up to 12 MB, or paste images directly from your clipboard (`Ctrl+V` / `Cmd+V`).
  - **Sample Studio Frames**: Built-in sample product photos to test immediately.
- **Three Neural Segmentation Models**:
  - **Fast (`small`)**: Speed-first quantized ONNX model.
  - **Balanced (`medium`, default)**: FP16 model delivering sharper borders and cleaner inner hole detection.
  - **Precision (`large`)**: Maximum boundary accuracy for complex silhouettes.
- **Automated Edge Accuracy & Hole Cleanup (`edgeRefine: true`)**:
  - **Alpha Choke & 1 px Morphological Erosion**: Removes faint semi-transparent outer haze along product edges.
  - **Enclosed Hole Cleanup**: Samples the exterior backdrop color and clears residual semi-transparent smudges inside enclosed cutouts (such as circular holes or handle openings).
  - **Foreground Color Decontamination**: Replaces dark background bleed on boundary pixels (`0 < alpha < 250`) by pulling clean RGB color from adjacent solid interior pixels so dark fringes do not stain light edges on white.
- **Studio Finishing**:
  - **Bottom-Weighted Contact Shadow**: Subtle 18% charcoal shadow tucked beneath the lower base of the subject (with zero top/side halo bleed).
  - **Detail Sharpening**: Crisp edge and texture enhancement (`sharp.sharpen`).
  - **2× Lanczos Upscale**: Optional high-quality 2× output scaling.
  - **Pure White JPEG (Q92) or Alpha Transparent PNG**.
- **Interactive Viewer & Manual Touch-Up Brush**:
  - **Split Compare** draggable before/after slider, **Studio Output**, **Original**, and **Touch-Up Brush** modes.
  - **Erase & Restore Brush**: Paint out stray holes/edges or restore clipped details directly in the browser with adjustable brush size (`6–80 px`), `100% / 200%` zoom, 20-step Undo/Redo, Reset, and live re-compositing for immediate download.

---

## 2. How the Architecture & Pipeline Work

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                         Browser (React + Vite UI)                         │
│                                                                           │
│  [URL / File / Sample] ──► POST /api/process                              │
│                                                                           │
│  Result Stage:                                                            │
│   • Split Compare Slider   • Studio Output   • Original                   │
│   • Touch-Up Brush (HTML5 Canvas: Erase / Restore, Zoom, Undo / Redo)     │
└────────────────────────────────────┬──────────────────────────────────────┘
                                     │ HTTP / JSON / Multipart
                                     ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                         Express Server (server.ts)                        │
│                                                                           │
│  • GET  /api/v1/health       ──► Engine status & key configuration        │
│  • POST /api/process         ──► UI endpoint (URL, File upload, Sample)   │
│  • POST /api/v1/remove-bg    ──► Authenticated REST API (X-API-Key)       │
│  • GET  /api/output/:id      ──► Built-in temporary image host            │
└────────────────────────────────────┬──────────────────────────────────────┘
                                     │
                                     ▼
┌───────────────────────────────────────────────────────────────────────────┐
│               Image Pipeline (src/server/whitestudio.ts)                  │
│                                                                           │
│  1. SSRF-Safe Fetch / Decode + EXIF Auto-Rotate + Cap Edge (1,600 px)     │
│  2. Local ONNX Neural Segmentation (@imgly/background-removal-node)       │
│  3. Matte Refinement (Alpha Choke, 1px Erosion, Hole Cleanup, RGB Pull)   │
│  4. Studio Compositing (Bottom Contact Shadow on #FFFFFF or Alpha PNG)    │
│  5. Sharpening + Optional 2× Lanczos Upscale + JPEG Q92 / PNG Encode      │
│  6. Hosting: Upload to ImgBB (if IMGBB_API_KEY set) OR Built-in Store     │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Project Structure

```text
.
├── server.ts                       # Express server, API routes, Multer upload, Vite/dist serving
├── index.html                      # HTML entry point & Google Fonts (Bricolage, Plus Jakarta, JetBrains Mono)
├── vite.config.ts                  # Vite + React + Tailwind v4 + static asset copy config
├── tsconfig.json                   # TypeScript compiler configuration
├── package.json                    # Scripts (dev, build, start, lint) and dependencies
├── .env.example                    # Environment variable template
└── src/
    ├── main.tsx                    # React mount entry
    ├── App.tsx                     # Main studio workbench, controls, session history
    ├── index.css                   # Tailwind v4 theme variables & checkerboard surface
    ├── types.ts                    # Shared client TypeScript types
    ├── assets/images/              # Generated sample product photos
    ├── components/
    │   ├── StudioHeader.tsx        # Top 3-zone navigation bar
    │   ├── CompareStage.tsx        # Before/after split slider & preview mode switcher
    │   ├── MaskBrushEditor.tsx     # Interactive HTML5 Canvas Erase/Restore touch-up tool
    │   └── ApiConsoleSection.tsx   # Live /api/v1/health diagnostics, code snippets & specs table
    └── server/
        ├── whitestudio.ts          # SSRF URL validator, ONNX inference, matte refinement, Sharp compositing
        ├── output-store.ts         # Bounded in-memory LRU cache (40 items, 30-min TTL)
        └── samples.ts              # Sample asset ID-to-filename registry
```

---

## 4. Environment Variables & API Keys (Setup Guide)

Copy `.env.example` to `.env` for local development, or configure secrets in your hosting platform (**Settings > Secrets** in AI Studio):

| Variable | Required? | Default | Where to Get It / Exact Value to Enter |
| --- | --- | --- | --- |
| `API_KEY` | Optional (Required for `/api/v1/remove-bg`) | `""` | **Not from a third-party site — you create this yourself.** Generate any long random secret (see Section 5A) and paste it here; then pass the same secret in `X-API-Key`. |
| `IMGBB_API_KEY` | Optional | `""` | Get a free key at **[https://api.imgbb.com/](https://api.imgbb.com/)** (**Get API key**). Leave blank to use WhiteStudio's built-in `/api/output/:id` URLs. |
| `CORS_ORIGINS` | Optional | `"*"` | **Not an API key — configuration value.** Enter `*` for testing/any origin, or comma-separated allowed URLs (e.g., `https://myapp.com,https://admin.myapp.com`). |
| `REMBG_MODEL` | Optional | `"medium"` | **Not an API key — model selector.** Enter `medium` (Balanced default), `small` (Fast), or `large` (Precision). |
| `MAX_PROCESS_EDGE` | Optional | `"1600"` | **Not an API key — pixel limit.** Enter `1600` (recommended default; accepts `256`–`4096`). |
| `PORT` | Optional | `"3000"` | **Not an API key — port number.** Default is `3000`. |

> **Important:** `CORS_ORIGINS`, `REMBG_MODEL`, and `MAX_PROCESS_EDGE` are **settings, not external API keys**, and already have built-in defaults (`*`, `medium`, `1600`). The web UI (`POST /api/process`) works out-of-the-box without setting any secrets at all. You only need `API_KEY` when calling `POST /api/v1/remove-bg` from external apps, scripts, or automation workflows.

---

## 5. How to Generate & Use Your `API_KEY` and `IMGBB_API_KEY`

### Step A: Generate Your Own `API_KEY`

`API_KEY` is a shared secret you create yourself to protect `POST /api/v1/remove-bg` from unauthorized callers. Generate a cryptographically random 64-character hex string using either Node.js or OpenSSL:

```bash
# Option 1: Using Node.js
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Option 2: Using OpenSSL
openssl rand -hex 32
```

Add the generated value to your server environment:

```env
API_KEY=9f8a7c6b5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b
```

- **Local development**: Put it inside `.env` (never commit `.env` to Git).
- **AI Studio / Cloud deployment**: Open **Settings > Secrets** (or your host's Environment Variables panel) and add `API_KEY` with that generated value, then restart the server.

### Step B: Optional `IMGBB_API_KEY` (External Permanent Image Hosting)

By default, WhiteStudio stores processed images in memory for 30 minutes and returns a working URL like `https://your-app/api/output/whitestudio-<id>.jpg` plus an inline `data_url`. If you want permanent public image URLs on `i.ibb.co`:

1. Sign in at [https://api.imgbb.com/](https://api.imgbb.com/) and click **Get API key**.
2. Set `IMGBB_API_KEY=your_imgbb_key` in `.env` or **Settings > Secrets**.
3. Verify via `GET /api/v1/health` — `"imgbb_configured": true` confirms ImgBB uploads are active.

### Step C: Verify Both Keys Are Active

Run a health check against your running server:

```bash
curl https://YOUR_WHITESTUDIO_URL/api/v1/health
```

Expected response when both are configured:

```json
{
  "ok": true,
  "service": "WhiteStudio",
  "model": "medium",
  "engine": "onnx-node",
  "max_process_edge": 1600,
  "imgbb_configured": true,
  "api_key_configured": true
}
```

### Security Rule for `API_KEY`

- **Never** put `API_KEY` in client-side browser JavaScript, React components (`VITE_*`), or public repositories.
- Always call `POST /api/v1/remove-bg` from your **backend server**, **Node/Python script**, or **webhook worker** using the `X-API-Key` HTTP header.

---

## 6. REST API Reference

### `GET /api/v1/health`

Returns server status, active default model, edge cap, and whether `IMGBB_API_KEY` and `API_KEY` are configured.

- **Auth**: None
- **Response (`200 OK`)**:

```json
{
  "ok": true,
  "service": "WhiteStudio",
  "model": "medium",
  "engine": "onnx-node",
  "max_process_edge": 1600,
  "imgbb_configured": false,
  "api_key_configured": true
}
```

---

### `POST /api/v1/remove-bg` (Authenticated REST API)

Fetches a public product photo URL, removes its background, refines edges and interior holes, composites onto pure white (or transparent PNG), and returns the processed image URL and metadata.

- **Required Headers**:
  - `Content-Type: application/json`
  - `X-API-Key: <your-server-API_KEY>`

- **Request Body (JSON)**:

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `url` | `string` | *(required)* | Direct public `http://` or `https://` image URL (redirects are rejected). |
| `model` | `"small" \| "medium" \| "large"` | `"medium"` | Segmentation model (`small` = Fast, `medium` = Balanced, `large` = Precision). |
| `background` | `"white" \| "transparent"` | `"white"` | `"white"` outputs `#FFFFFF` JPEG (Q92); `"transparent"` outputs alpha PNG. |
| `edgeRefine` | `boolean` | `true` | Runs alpha choke, 1 px erosion, hole cleanup, and color decontamination. |
| `shadow` | `boolean` | `true` | Adds bottom-weighted 18% charcoal contact shadow (applies to `"white"` background). |
| `sharpen` | `boolean` | `true` | Applies crisp studio detail sharpening. |
| `upscale` | `boolean` | `false` | Enables 2× Lanczos-3 upscaling. |

- **Success Response (`200 OK`)**:

```json
{
  "ok": true,
  "url": "https://your-app/api/output/whitestudio-a1b2c3d4e5f6a1b2c3d4e5f6.jpg",
  "display_url": "https://your-app/api/output/whitestudio-a1b2c3d4e5f6a1b2c3d4e5f6.jpg",
  "data_url": "data:image/jpeg;base64,...",
  "cutout_data_url": "data:image/png;base64,...",
  "source_data_url": "data:image/jpeg;base64,...",
  "elapsed_seconds": 6.84,
  "width": 1200,
  "height": 900,
  "original_width": 1600,
  "original_height": 1200,
  "size_bytes": 68420,
  "mime_type": "image/jpeg",
  "model": "medium",
  "edge_refined": true,
  "hosted": "studio"
}
```

- **Error Status Codes**:
  - `400 Bad Request`: Missing/invalid URL, redirected URL, non-image `Content-Type`, private IP/SSRF attempt, or file > 12 MB.
  - `401 Unauthorized`: Missing or incorrect `X-API-Key`.
  - `502 Bad Gateway`: Upstream source server unreachable or ImgBB upload error.
  - `503 Service Unavailable`: `API_KEY` is not configured in the server environment.

---

### `POST /api/process` (Studio UI Endpoint)

Used by the web workbench. Supports the same JSON options as `/api/v1/remove-bg` **plus** `sampleId` and `multipart/form-data` (`file` field upload) without requiring `X-API-Key`.

---

### `GET /api/output/:id`

Serves processed images stored in the built-in output cache when `IMGBB_API_KEY` is not set.

- Append `?download=1` to force a `Content-Disposition: attachment` download.
- Cached outputs expire automatically after **30 minutes** (max **40** recent items in memory).

---

## 7. Client Integration Examples

### cURL

```bash
curl -X POST https://YOUR_WHITESTUDIO_URL/api/v1/remove-bg \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_SERVER_API_KEY" \
  -d '{
    "url": "https://example.com/product.jpg",
    "model": "medium",
    "edgeRefine": true,
    "shadow": true,
    "upscale": false
  }'
```

### Node.js (Server-to-Server)

```ts
const response = await fetch(`${process.env.WHITESTUDIO_API_URL}/api/v1/remove-bg`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": process.env.WHITESTUDIO_API_KEY!,
  },
  body: JSON.stringify({
    url: "https://example.com/product.jpg",
    model: "medium",
    edgeRefine: true,
    shadow: true,
    background: "white",
  }),
});

const result = await response.json();
if (!response.ok) {
  throw new Error(result.error || "Image processing failed");
}

console.log("White background URL:", result.url);
console.log("Dimensions:", result.width, "x", result.height);
```

### Next.js Server Route Proxy (`app/api/clean-photo/route.ts`)

If your frontend app needs to clean product photos, forward requests through your own backend route so `WHITESTUDIO_API_KEY` stays secret:

```ts
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const { imageUrl } = await req.json();

  const res = await fetch(`${process.env.WHITESTUDIO_API_URL}/api/v1/remove-bg`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": process.env.WHITESTUDIO_API_KEY!,
    },
    body: JSON.stringify({ url: imageUrl, model: "medium", edgeRefine: true }),
  });

  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}
```

### Python (`requests`)

```python
import os
import requests

resp = requests.post(
    f"{os.environ['WHITESTUDIO_API_URL']}/api/v1/remove-bg",
    headers={
        "Content-Type": "application/json",
        "X-API-Key": os.environ["WHITESTUDIO_API_KEY"],
    },
    json={
        "url": "https://example.com/product.jpg",
        "model": "medium",
        "edgeRefine": True,
        "shadow": True,
    },
    timeout=60,
)
resp.raise_for_status()
data = resp.json()
print("Processed URL:", data["url"])
```

---

## 8. Security, SSRF Protection & Limits

- **SSRF Blocking**: Before fetching any URL, DNS resolution checks every IPv4 and IPv6 address and rejects loopback (`127.0.0.0/8`, `::1`), private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`), link-local (`169.254.0.0/16`, `fe80::/10`), CGNAT, and multicast ranges.
- **No Redirect Following**: HTTP `3xx` responses are rejected to prevent open-redirect SSRF bypasses—always pass the direct final image URL.
- **Content & Size Guards**: Only responses whose `Content-Type` starts with `image/` are accepted, up to **12 MB**.
- **Timing-Safe Key Check**: `X-API-Key` validation uses `crypto.timingSafeEqual`.

---

## 9. Running Locally & Building for Production

### Prerequisites

- **Node.js 22.18+** recommended (needed for `node server.ts` native TypeScript execution; on Node 20, run `npx tsx server.ts`)
- **npm**

### Commands

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env with your optional API_KEY and IMGBB_API_KEY

# 3. Start development server (Express + Vite middleware on port 3000)
npm run dev

# 4. Type-check
npm run lint

# 5. Build frontend bundle and start production server
npm run build
npm start
```

---

## 10. Deploying to Production (Render, Railway, Cloud Run & Vercel)

### Fixing the `npm install` (`esbuild` `ERESOLVE`) Error

If you previously saw `npm error code ERESOLVE` with `Found: esbuild@0.25.12` during deployment, that conflict came from an explicit `"esbuild": "^0.25.0"` devDependency clashing with `vite@8`'s `peerOptional esbuild@"^0.27.0 || ^0.28.0"`. That pin has been removed from `package.json`, so `npm install` resolves cleanly.

> **Tip for Git deployments:** If your repo still contains `bun.lock`, delete `bun.lock` before pushing (or set your host's install command explicitly to `npm install`) so the platform uses `npm` consistently without lockfile warnings.

---

### Recommended Platforms: Render, Railway, Fly.io, or Google Cloud Run

Because WhiteStudio runs a persistent **Express server** (`server.ts`) paired with native **`sharp`** bindings and **~132 MB of local ONNX neural models** (`@imgly/background-removal-node`), persistent Node.js container hosts work best out of the box:

1. **Create a new Web Service** connected to your repository on **Render**, **Railway**, **Fly.io**, or **Google Cloud Run**.
2. **Runtime**: Select **Node.js 22.18+** (so `npm start` -> `node server.ts` runs TypeScript natively; if your host uses Node 20, set the Start Command to `npx tsx server.ts`).
3. **Build Command**:
   ```bash
   rm -f bun.lock && npm install && npm run build
   ```
4. **Start Command**:
   ```bash
   npm start
   ```
5. **Port**: The server automatically binds to `process.env.PORT || 3000` on `0.0.0.0`.
6. **Environment Variables**: Add `API_KEY` (if using `/api/v1/remove-bg`) and optionally `IMGBB_API_KEY`, `REMBG_MODEL=medium`, `MAX_PROCESS_EDGE=1600`, and `CORS_ORIGINS=*`.

---

### What About Vercel?

Vercel is designed for static sites and lightweight serverless functions with a **250 MB unzipped function bundle limit**, execution time caps, and stateless memory per invocation:

- **Why a direct all-in-one Vercel deploy has limits**: `@imgly/background-removal-node` (~132 MB of ONNX models) + `onnxruntime-node` + `sharp` native binaries exceed or approach Vercel's serverless bundle size limit, and `/api/output/:id` relies on an in-memory cache that does not persist across serverless cold starts.
- **Recommended ways to use Vercel**:
  - **Option A (Simplest)**: Deploy the entire WhiteStudio app on **Render**, **Railway**, or **Google Cloud Run** using the steps above.
  - **Option B (Split Architecture)**: Deploy WhiteStudio's backend on **Render / Railway / Cloud Run** (with `IMGBB_API_KEY` set for permanent URLs) and deploy your frontend or Next.js app on **Vercel**, calling WhiteStudio's `/api/v1/remove-bg` from a Vercel API route using `WHITESTUDIO_API_URL` and `WHITESTUDIO_API_KEY`.

---

## 11. Troubleshooting

- **`503 API is not configured. Set API_KEY on the server.`**
  - You called `POST /api/v1/remove-bg` without setting `API_KEY` in `.env` or your server secrets. Generate a random key (see [Section 5](#5-how-to-generate--use-your-api_key-and-imgbb_api_key)), set `API_KEY`, and restart the server.
- **`401 Invalid or missing X-API-Key.`**
  - Ensure your request sends the exact `API_KEY` value in the `X-API-Key` HTTP header with no extra whitespace.
- **`Redirected image URLs are not supported.`**
  - The URL returned a `301`/`302` redirect. Paste the direct final URL pointing to the image file.
- **Edge residue or missed inner holes on complex items**
  - Keep **Crisp edge & hole cleanup** enabled, switch the Segmentation Model to **Precision (`large`)**, or open the **Touch-Up Brush** tab in the Proof Stage to erase or restore pixels at 200% zoom.
