import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import { removeBackground } from '@imgly/background-removal-node';
import { SAMPLE_ASSETS } from './samples';
import { saveOutputToStore } from './output-store';

export type StudioModel = 'small' | 'medium' | 'large';
export type StudioBackground = 'white' | 'transparent';

export interface ProcessOptions {
  model?: StudioModel;
  upscale?: boolean;
  shadow?: boolean;
  sharpen?: boolean;
  background?: StudioBackground;
  origin?: string;
}

export interface ProcessResult {
  ok: true;
  url: string;
  display_url: string;
  data_url: string;
  elapsed_seconds: number;
  width: number;
  height: number;
  original_width: number;
  original_height: number;
  size_bytes: number;
  mime_type: 'image/jpeg' | 'image/png';
  model: StudioModel;
  hosted: 'imgbb' | 'studio';
}

export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
export const MAX_PROCESS_EDGE = Math.max(
  256,
  Math.min(4096, Number.parseInt(process.env.MAX_PROCESS_EDGE || '1600', 10) || 1600)
);

export class StudioValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'StudioValidationError';
    this.status = status;
  }
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) return isPrivateIPv4(mapped);
  }
  const firstWord = lower.split(':')[0] || '';
  if (firstWord.startsWith('fc') || firstWord.startsWith('fd')) return true; // ULA fc00::/7
  if (firstWord.startsWith('fe8') || firstWord.startsWith('fe9') || firstWord.startsWith('fea') || firstWord.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  if (firstWord.startsWith('ff')) return true; // multicast
  return false;
}

function isDisallowedIp(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return isPrivateIPv4(address);
  if (family === 6) return isPrivateIPv6(address);
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new StudioValidationError('Enter a valid public HTTP or HTTPS image URL.', 400);
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password
  ) {
    throw new StudioValidationError('Enter a valid public HTTP or HTTPS image URL.', 400);
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isDisallowedIp(host)) {
      throw new StudioValidationError('Private or local network URLs are not allowed.', 400);
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new StudioValidationError('Could not resolve that image host.', 400);
  }

  if (!resolved.length) {
    throw new StudioValidationError('Could not resolve that image host.', 400);
  }

  for (const item of resolved) {
    if (isDisallowedIp(item.address)) {
      throw new StudioValidationError('Private or local network URLs are not allowed.', 400);
    }
  }

  return parsed;
}

export async function fetchPublicImage(rawUrl: string): Promise<Buffer> {
  const parsed = await assertSafePublicUrl(rawUrl);

  let response: Response;
  try {
    response = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': 'WhiteStudio/1.0' },
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new StudioValidationError(
      'Could not fetch the image URL. Check that it is publicly reachable.',
      502
    );
  }

  if (response.status >= 300 && response.status < 400) {
    throw new StudioValidationError(
      'Redirected image URLs are not supported. Paste the direct final image URL.',
      400
    );
  }

  if (!response.ok) {
    throw new StudioValidationError(
      `Source server returned HTTP ${response.status}. Check the image URL and try again.`,
      502
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('image/')) {
    throw new StudioValidationError('That URL did not return an image.', 400);
  }

  if (!response.body) {
    throw new StudioValidationError('Image response body was empty.', 502);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new StudioValidationError('Image is larger than 12 MB.', 400);
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks, total);
}

export async function loadSampleImage(sampleId: string): Promise<Buffer> {
  const asset = SAMPLE_ASSETS.find((item) => item.id === sampleId);
  if (!asset) {
    throw new StudioValidationError('Unknown sample asset selected.', 400);
  }
  const filePath = path.join(process.cwd(), 'src', 'assets', 'images', asset.filename);
  return fs.readFile(filePath);
}

function getModelPublicPath(): string {
  const distDir = path.join(
    process.cwd(),
    'node_modules',
    '@imgly',
    'background-removal-node',
    'dist'
  );
  return `file://${distDir.endsWith(path.sep) ? distDir : `${distDir}${path.sep}`}`;
}

export function normalizeModel(model?: string): StudioModel {
  if (model === 'medium' || model === 'large' || model === 'small') {
    return model;
  }
  const envDefault = process.env.REMBG_MODEL?.trim().toLowerCase();
  if (envDefault === 'medium' || envDefault === 'large') return envDefault;
  return 'small';
}

export async function processProductImage(
  inputBuffer: Buffer,
  options: ProcessOptions = {}
): Promise<ProcessResult> {
  const started = performance.now();
  const model = normalizeModel(options.model);
  const background: StudioBackground =
    options.background === 'transparent' ? 'transparent' : 'white';
  const useShadow = options.shadow !== false;
  const useSharpen = options.sharpen !== false;
  const upscale = Boolean(options.upscale);

  if (!inputBuffer || inputBuffer.byteLength === 0) {
    throw new StudioValidationError('Image data is empty.', 400);
  }
  if (inputBuffer.byteLength > MAX_IMAGE_BYTES) {
    throw new StudioValidationError('Image is larger than 12 MB.', 400);
  }

  let basePipeline: Sharp;
  let originalWidth = 0;
  let originalHeight = 0;

  try {
    const orientedBuffer = await sharp(inputBuffer).rotate().toBuffer();
    const meta = await sharp(orientedBuffer).metadata();
    if (!meta.width || !meta.height) {
      throw new StudioValidationError('Unsupported or corrupted image file.', 400);
    }
    originalWidth = meta.width;
    originalHeight = meta.height;

    basePipeline = sharp(orientedBuffer);
    if (Math.max(meta.width, meta.height) > MAX_PROCESS_EDGE) {
      basePipeline = basePipeline.resize({
        width: MAX_PROCESS_EDGE,
        height: MAX_PROCESS_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
        kernel: 'lanczos3',
      });
    }
  } catch (err) {
    if (err instanceof StudioValidationError) throw err;
    throw new StudioValidationError('Could not decode that image file.', 400);
  }

  const inferencePng = await basePipeline.png().toBuffer();
  const inputBlob = new Blob([new Uint8Array(inferencePng)], { type: 'image/png' });

  const cutoutBlob = await removeBackground(inputBlob, {
    publicPath: getModelPublicPath(),
    model,
    output: {
      format: 'image/png',
      quality: 1,
    },
  });

  const cutoutRaw = Buffer.from(await cutoutBlob.arrayBuffer());
  const cutoutMeta = await sharp(cutoutRaw).ensureAlpha().metadata();
  const w = cutoutMeta.width || originalWidth;
  const h = cutoutMeta.height || originalHeight;

  let composedBuffer: Buffer;
  let mimeType: 'image/jpeg' | 'image/png';

  if (background === 'transparent') {
    let transparentImg = sharp(cutoutRaw).ensureAlpha();
    if (upscale) {
      transparentImg = transparentImg.resize(w * 2, h * 2, { kernel: 'lanczos3' });
    }
    if (useSharpen) {
      transparentImg = transparentImg.sharpen({ sigma: 0.9, m1: 0.5, m2: 1.0 });
    }
    composedBuffer = await transparentImg.png({ compressionLevel: 8 }).toBuffer();
    mimeType = 'image/png';
  } else {
    const composites: OverlayOptions[] = [];

    if (useShadow) {
      const dy = Math.max(2, Math.round(h * 0.006));
      const blurSigma = Math.max(2, Math.round(Math.min(w, h) * 0.012));

      // Extract alpha channel, scale opacity to 20%, build charcoal shadow layer, and blur.
      const scaledAlpha = await sharp(cutoutRaw)
        .ensureAlpha()
        .extractChannel(3)
        .linear(0.2, 0)
        .toBuffer();

      const shadowLayer = await sharp({
        create: {
          width: w,
          height: h,
          channels: 3,
          background: { r: 28, g: 30, b: 32 },
        },
      })
        .joinChannel(scaledAlpha)
        .png()
        .toBuffer();

      const cropHeight = Math.max(1, h - dy);
      const blurredShadow = await sharp(shadowLayer)
        .blur(blurSigma)
        .extract({ left: 0, top: 0, width: w, height: cropHeight })
        .png()
        .toBuffer();

      composites.push({ input: blurredShadow, top: dy, left: 0 });
    }

    composites.push({ input: cutoutRaw, top: 0, left: 0 });

    const flattened = await sharp({
      create: {
        width: w,
        height: h,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .composite(composites)
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .toBuffer();

    let finalImg = sharp(flattened);
    if (upscale) {
      finalImg = finalImg.resize(w * 2, h * 2, { kernel: 'lanczos3' });
    }
    if (useSharpen) {
      finalImg = finalImg.sharpen({ sigma: 1.0, m1: 0.6, m2: 1.1 });
    }

    composedBuffer = await finalImg.jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    mimeType = 'image/jpeg';
  }

  const outMeta = await sharp(composedBuffer).metadata();
  const outWidth = outMeta.width || (upscale ? w * 2 : w);
  const outHeight = outMeta.height || (upscale ? h * 2 : h);

  const imgbbKey = process.env.IMGBB_API_KEY?.trim();
  const dataUrl = `data:${mimeType};base64,${composedBuffer.toString('base64')}`;

  if (imgbbKey) {
    const formData = new FormData();
    formData.append('key', imgbbKey);
    const filename = mimeType === 'image/png' ? 'white-background.png' : 'white-background.jpg';
    formData.append(
      'image',
      new Blob([new Uint8Array(composedBuffer)], { type: mimeType }),
      filename
    );

    const uploadRes = await fetch('https://api.imgbb.com/1/upload', {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(40000),
    });

    if (!uploadRes.ok) {
      throw new StudioValidationError('ImgBB could not upload the processed image.', 502);
    }

    const uploadJson = (await uploadRes.json()) as {
      success?: boolean;
      data?: { url?: string; display_url?: string };
    };

    if (!uploadJson.success || !uploadJson.data?.url) {
      throw new StudioValidationError('ImgBB could not upload the processed image.', 502);
    }

    return {
      ok: true,
      url: uploadJson.data.url,
      display_url: uploadJson.data.display_url || uploadJson.data.url,
      data_url: dataUrl,
      elapsed_seconds: Number(((performance.now() - started) / 1000).toFixed(2)),
      width: outWidth,
      height: outHeight,
      original_width: originalWidth,
      original_height: originalHeight,
      size_bytes: composedBuffer.byteLength,
      mime_type: mimeType,
      model,
      hosted: 'imgbb',
    };
  }

  const stored = saveOutputToStore(composedBuffer, mimeType, outWidth, outHeight);
  const baseOrigin = options.origin ? options.origin.replace(/\/$/, '') : '';
  const publicUrl = `${baseOrigin}/api/output/${stored.filename}`;

  return {
    ok: true,
    url: publicUrl,
    display_url: publicUrl,
    data_url: dataUrl,
    elapsed_seconds: Number(((performance.now() - started) / 1000).toFixed(2)),
    width: outWidth,
    height: outHeight,
    original_width: originalWidth,
    original_height: originalHeight,
    size_bytes: composedBuffer.byteLength,
    mime_type: mimeType,
    model,
    hosted: 'studio',
  };
}
