import io, ipaddress, os, socket, time, hmac
from pathlib import Path
from urllib.parse import urlparse
from dotenv import load_dotenv
import requests

load_dotenv(Path(__file__).with_name(".env"))
from flask import Flask, jsonify, render_template, request
from flask_cors import CORS
from PIL import Image, ImageFilter, ImageEnhance
from rembg import remove, new_session

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024
allowed_origins = [x.strip() for x in os.environ.get("CORS_ORIGINS", "*").split(",") if x.strip()]
CORS(app, resources={r"/api/*": {"origins": allowed_origins}}, allow_headers=["Content-Type", "X-API-Key"])
SESSION = None
MAX_IMAGE_BYTES = 12 * 1024 * 1024
MAX_PROCESS_EDGE = int(os.environ.get("MAX_PROCESS_EDGE", "1600"))


def safe_image_url(url):
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Enter a valid public HTTP or HTTPS image URL.")
    try:
        for item in socket.getaddrinfo(parsed.hostname, None):
            ip = ipaddress.ip_address(item[4][0])
            if not ip.is_global:
                raise ValueError("Private or local network URLs are not allowed.")
    except socket.gaierror:
        raise ValueError("Could not resolve that image host.")


def fetch_image(url):
    safe_image_url(url)
    response = requests.get(url, timeout=20, stream=True, allow_redirects=False,
                            headers={"User-Agent": "BGWhite/1.0"})
    if 300 <= response.status_code < 400:
        raise ValueError("Redirected image URLs are not supported. Paste the final image URL.")
    response.raise_for_status()
    content_type = response.headers.get("Content-Type", "").lower()
    if not content_type.startswith("image/"):
        raise ValueError("That URL did not return an image.")
    data = bytearray()
    for chunk in response.iter_content(65536):
        data.extend(chunk)
        if len(data) > MAX_IMAGE_BYTES:
            raise ValueError("Image is larger than 12 MB.")
    return bytes(data)


@app.get("/")
def home():
    return render_template("index.html")


@app.get("/api/v1/health")
def api_health():
    return jsonify(ok=True, service="WhiteStudio", model=os.environ.get("REMBG_MODEL", "u2netp"), model_loaded=SESSION is not None)


@app.get("/api/process")
def process_method_help():
    return jsonify(error="This endpoint only processes POST requests. Open the WhiteStudio app, paste an image URL, and press Remove background."), 405


@app.post("/api/process")
@app.post("/api/v1/remove-bg")
def process():
    global SESSION
    started = time.perf_counter()
    try:
        if request.path == "/api/v1/remove-bg":
            api_key = os.environ.get("API_KEY", "").strip()
            if not api_key:
                return jsonify(error="API is not configured. Set API_KEY on the server."), 503
            supplied = request.headers.get("X-API-Key", "")
            if not hmac.compare_digest(supplied, api_key):
                return jsonify(error="Invalid or missing X-API-Key."), 401
        payload = request.get_json(silent=True) or {}
        image_url = payload.get("url", "").strip()
        if not image_url:
            return jsonify(error="Paste an image URL first."), 400
        source = fetch_image(image_url)
        # Bound pixel count to keep warm GPU inference quick and predictable.
        with Image.open(io.BytesIO(source)) as original:
            original.load()
            original = original.convert("RGB")
            if max(original.size) > MAX_PROCESS_EDGE:
                scale = MAX_PROCESS_EDGE / max(original.size)
                original = original.resize((round(original.width * scale), round(original.height * scale)), Image.Resampling.LANCZOS)
            inference_input = io.BytesIO()
            original.save(inference_input, format="JPEG", quality=90)
        if SESSION is None:
            SESSION = new_session(os.environ.get("REMBG_MODEL", "u2netp"))
        cutout = remove(inference_input.getvalue(), session=SESSION)
        foreground = Image.open(io.BytesIO(cutout)).convert("RGBA")
        # A subtle, soft contact shadow gives isolated product shots a grounded studio look.
        w, h = foreground.size
        alpha = foreground.getchannel("A")
        shadow = Image.new("RGBA", foreground.size, (28, 30, 32, 0))
        shadow_alpha = alpha.point(lambda a: int(a * 0.20))
        shadow.putalpha(shadow_alpha)
        shadow = shadow.filter(ImageFilter.GaussianBlur(max(2, round(min(w, h) * 0.012))))
        canvas = Image.new("RGBA", foreground.size, (255, 255, 255, 255))
        canvas.alpha_composite(shadow, (0, max(2, round(h * 0.006))))
        canvas.alpha_composite(foreground)
        # Mild edge/detail sharpening, then a 2x LANCZOS upscale for a cleaner listing image.
        rgb = canvas.convert("RGB")
        rgb = ImageEnhance.Sharpness(rgb).enhance(1.12)
        if payload.get("upscale", False):
            rgb = rgb.resize((w * 2, h * 2), Image.Resampling.LANCZOS)
        rgb = rgb.filter(ImageFilter.UnsharpMask(radius=1.0, percent=105, threshold=3))
        output = io.BytesIO()
        rgb.save(output, format="JPEG", quality=92, optimize=True)
        image_bytes = output.getvalue()
        key = os.environ.get("IMGBB_API_KEY", "").strip()
        if not key:
            return jsonify(error="Processing worked, but hosting is not configured. Add IMGBB_API_KEY to the server environment."), 503
        upload = requests.post("https://api.imgbb.com/1/upload", data={"key": key},
                               files={"image": ("white-background.jpg", image_bytes, "image/jpeg")}, timeout=40)
        upload.raise_for_status()
        result = upload.json()
        if not result.get("success"):
            return jsonify(error="ImgBB could not upload the processed image."), 502
        return jsonify(ok=True, url=result["data"]["url"], display_url=result["data"].get("display_url", result["data"]["url"]),
                       elapsed_seconds=round(time.perf_counter() - started, 2), model=os.environ.get("REMBG_MODEL", "u2netp"))
    except requests.RequestException as exc:
        return jsonify(error="Could not fetch or upload the image. Check the URL and try again."), 502
    except (ValueError, OSError) as exc:
        return jsonify(error=str(exc)), 400


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
