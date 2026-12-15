# WhiteStudio — product photo cleaner + REST API

Paste a direct public image URL to remove its background, place the product on pure white, add a subtle contact shadow, sharpen it, and upload the JPEG to ImgBB. The project includes a responsive web UI and an authenticated REST API.

## Requirements

- Python 3.12 or newer
- ImgBB API key for public image links
- Optional NVIDIA GPU + compatible CUDA stack for faster inference

## Run locally (CPU)

```bash
cd bgwhite
python -m venv .venv
# macOS/Linux:
source .venv/bin/activate
# Windows PowerShell instead:
# .venv\\Scripts\\Activate.ps1
pip install -r requirements.txt
cp .env.example .env       # Windows: copy .env.example .env
```

**Windows install note:** for the pre-pinned Python 3.12 wheel set, double-click `install_windows.bat` from the extracted folder (or run it in Command Prompt). It installs `requirements-windows.txt` without compiling native packages. Use 64-bit Python 3.12. This avoids the scikit-image/Meson source-build error that can occur when pip has no matching wheel for the installed Python version.

Edit `.env` and set `IMGBB_API_KEY` to your ImgBB key and `API_KEY` to a long random secret. Keep `.env` private; it is excluded from Git and from the ZIP archive.

```bash
python app.py
```

Open `http://localhost:5000`. The first request may download the rembg model. The process reuses its model session on later requests.

## Run in Docker

```bash
cp .env.example .env
# Edit .env with your ImgBB and API keys.
docker build -t whitestudio .
docker run --env-file .env -p 5000:5000 whitestudio
```

## API

### Health

```http
GET /api/v1/health
```

### Remove background and publish result

```http
POST /api/v1/remove-bg
Content-Type: application/json
X-API-Key: YOUR_SERVER_API_KEY
```

Request:

```json
{"url":"https://example.com/product.jpg"}
```

Optional request property `upscale: true` requests 2× Lanczos resizing. Leave it off for the faster default.

Success response:

```json
{"ok":true,"url":"https://i.ibb.co/.../white-background.jpg","display_url":"https://i.ibb.co/.../white-background.jpg","elapsed_seconds":3.2,"model":"u2netp"}
```

Example cURL:

```bash
curl -X POST http://localhost:5000/api/v1/remove-bg \\
  -H 'Content-Type: application/json' \\
  -H 'X-API-Key: YOUR_SERVER_API_KEY' \\
  -d '{"url":"https://example.com/product.jpg"}'
```

Example Node server-to-server call:

```js
const response = await fetch(`${process.env.WHITESTUDIO_API_URL}/api/v1/remove-bg`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": process.env.WHITESTUDIO_API_KEY,
  },
  body: JSON.stringify({ url: "https://example.com/product.jpg" }),
});
const result = await response.json();
if (!response.ok) throw new Error(result.error || "Image processing failed");
console.log(result.url);
```

**Security:** make calls from your app's server/backend. Do not put `WHITESTUDIO_API_KEY` in browser JavaScript, a mobile app bundle, or a public repository. Set `CORS_ORIGINS` to your exact frontend origin(s) if browser calls are necessary; CORS is not a replacement for authentication.

## Faster GPU setup

The default `requirements.txt` uses CPU inference. On a supported NVIDIA/CUDA host, make a clean virtual environment and install `requirements-gpu.txt` instead. Ensure your CUDA driver and ONNX Runtime GPU requirements match. Set `REMBG_MODEL=u2netp` for the speed-first model. Warm the server before measuring latency.

The app downsizes the inference input to a maximum 1600-pixel long edge and skips 2× resizing unless requested. A 3–5 second result is a goal for a warm, appropriately sized image on suitable GPU hardware—not a guaranteed end-to-end SLA. Cold downloads, CPU-only processing, slow source/ImgBB network requests, and image dimensions affect total time.

## Vercel deployment

Vercel can host a frontend and server-side proxy, but it does not provide a GPU for local Qwen or fast image-model inference. Run this Flask API on a persistent machine/service (ideally the GPU machine), then set `WHITESTUDIO_API_URL` and `WHITESTUDIO_API_KEY` as **server-side** Vercel environment variables. Your Vercel server route forwards requests to WhiteStudio; do not call a private/local `localhost` address from a deployed site. See `docs/DEPLOYMENT.md` for the architecture and checklist.

## Image URL and privacy limits

- Accepts publicly accessible HTTP(S) image URLs (redirects are rejected); paste a direct/final image URL.
- Private/local-network targets are blocked to reduce SSRF risk.
- Source image maximum: 12 MB.
- The processed pixels are uploaded to ImgBB and may be publicly accessible. Only upload images you have permission to share.
- This is a small starter app; add rate limits, request quotas, logging policy, and stronger operational controls before public launch.
