import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import sharp from 'sharp';
import type { Sharp, OverlayOptions } from 'sharp';
import { removeBackground } from '@imgly/background-removal-node';
import { SAMPLE_ASSETS } from './samples.ts';
import { saveOutputToStore } from './output-store.ts';

export type StudioModel = 'small' | 'medium' | 'large';
export type StudioBackground = 'white' | 'transparent';

export interface ProcessOptions {
  model?: StudioModel;
  upscale?: boolean;
  shadow?: boolean;
  sharpen?: boolean;
  edgeRefine?: boolean;
  background?: StudioBackground;
  origin?: string;
}

export interface ProcessResult {
  ok: true;
  url: string;
  display_url: string;
  data_url: string;
  cutout_data_url: string;
  source_data_url: string;
  elapsed_seconds: number;
  width: number;
  height: number;
  original_width: number;
  original_height: number;
  size_bytes: number;
  mime_type: 'image/jpeg' | 'image/png';
  model: StudioModel;
  edge_refined: boolean;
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
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true;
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
  if (firstWord.startsWith('fc') || firstWord.startsWith('fd')) return true;
  if (
    firstWord.startsWith('fe8') ||
    firstWord.startsWith('fe9') ||
    firstWord.startsWith('fea') ||
    firstWord.startsWith('feb')
  ) {
    return true;
  }
  if (firstWord.startsWith('ff')) return true;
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
  if (envDefault === 'small' || envDefault === 'medium' || envDefault === 'large') {
    return envDefault;
  }
  return 'medium';
}

/**
 * Refines an RGBA cutout buffer:
 * 1. Alpha choke & crisp S-curve to remove faint outer haze.
 * 2. 1px morphological boundary erosion to trim fuzzy dark edge halos.
 * 3. Background-color hole cleanup for semi-transparent interior smudges.
 * 4. Foreground color decontamination on semi-transparent edge pixels using
 *    nearest solid interior foreground pixels so background spill never stains borders.
 */
async function refineCutoutMatte(
  cutoutBuffer: Buffer,
  sourcePngBuffer: Buffer,
  w: number,
  h: number
): Promise<Buffer> {
  const [cutoutRgba, sourceRgba] = await Promise.all([
    sharp(cutoutBuffer).ensureAlpha().raw().toBuffer(),
    sharp(sourcePngBuffer).resize(w, h, { fit: 'fill' }).ensureAlpha().raw().toBuffer(),
  ]);

  const totalPixels = w * h;
  const alphaA = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    alphaA[i] = cutoutRgba[i * 4 + 3] ?? 0;
  }

  // 1. Sample coherent exterior background color from confident background pixels
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgCount = 0;
  let bgSumSq = 0;

  const stride = Math.max(1, Math.floor(totalPixels / 15000));
  for (let i = 0; i < totalPixels; i += stride) {
    if (alphaA[i] <= 8) {
      const off = i * 4;
      const r = sourceRgba[off] ?? 0;
      const g = sourceRgba[off + 1] ?? 0;
      const b = sourceRgba[off + 2] ?? 0;
      bgR += r;
      bgG += g;
      bgB += b;
      bgSumSq += r * r + g * g + b * b;
      bgCount++;
    }
  }

  let hasUniformBg = false;
  let meanBgR = 0;
  let meanBgG = 0;
  let meanBgB = 0;
  if (bgCount >= 32) {
    meanBgR = bgR / bgCount;
    meanBgG = bgG / bgCount;
    meanBgB = bgB / bgCount;
    const meanSq = bgSumSq / bgCount;
    const meanMagSq = meanBgR * meanBgR + meanBgG * meanBgG + meanBgB * meanBgB;
    const stdDev = Math.sqrt(Math.max(0, meanSq - meanMagSq));
    hasUniformBg = stdDev < 55;
  }

  // 2. Alpha choke + background-matched hole haze cleanup
  const choked = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    let a = alphaA[i];
    if (a < 42) {
      choked[i] = 0;
      continue;
    }

    if (hasUniformBg && a < 225) {
      const off = i * 4;
      const dr = (sourceRgba[off] ?? 0) - meanBgR;
      const dg = (sourceRgba[off + 1] ?? 0) - meanBgG;
      const db = (sourceRgba[off + 2] ?? 0) - meanBgB;
      const colorDist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (colorDist < 34) {
        choked[i] = 0;
        continue;
      }
    }

    if (a > 232) {
      choked[i] = 255;
    } else {
      // Narrow transition S-curve
      const t = (a - 42) / (232 - 42);
      const steep = t * t * (3 - 2 * t);
      a = Math.round(steep * 255);
      choked[i] = a < 24 ? 0 : a;
    }
  }

  // 3. 1-pixel morphological boundary erosion to trim fuzzy outer edge pixels
  const eroded = new Uint8Array(totalPixels);
  for (let y = 0; y < h; y++) {
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      const idx = rowOffset + x;
      const cur = choked[idx];
      if (cur === 0) {
        eroded[idx] = 0;
        continue;
      }

      const up = y > 0 ? choked[idx - w] : 0;
      const down = y < h - 1 ? choked[idx + w] : 0;
      const left = x > 0 ? choked[idx - 1] : 0;
      const right = x < w - 1 ? choked[idx + 1] : 0;
      const minN = Math.min(up, down, left, right);

      if (minN === 0 && cur < 200) {
        eroded[idx] = 0;
      } else if (minN < 48 && cur < 255) {
        eroded[idx] = Math.min(cur, Math.round(cur * 0.4 + minN * 0.6));
      } else {
        eroded[idx] = cur;
      }
    }
  }

  // 4. Despeckle isolated tiny foreground noise islands (<= 2 neighbors)
  const cleanedAlpha = new Uint8Array(eroded);
  for (let y = 1; y < h - 1; y++) {
    const rowOffset = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = rowOffset + x;
      if (eroded[idx] === 0) continue;
      let activeNeighbors = 0;
      if (eroded[idx - 1] > 0) activeNeighbors++;
      if (eroded[idx + 1] > 0) activeNeighbors++;
      if (eroded[idx - w] > 0) activeNeighbors++;
      if (eroded[idx + w] > 0) activeNeighbors++;
      if (activeNeighbors <= 1 && eroded[idx] < 220) {
        cleanedAlpha[idx] = 0;
      }
    }
  }

  // 5. Foreground color decontamination on semi-transparent boundary pixels
  const finalRgba = Buffer.allocUnsafe(totalPixels * 4);
  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const a = cleanedAlpha[i];
    finalRgba[off] = sourceRgba[off] ?? 0;
    finalRgba[off + 1] = sourceRgba[off + 1] ?? 0;
    finalRgba[off + 2] = sourceRgba[off + 2] ?? 0;
    finalRgba[off + 3] = a;
  }

  const maxRadius = 4;
  for (let y = 0; y < h; y++) {
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      const idx = rowOffset + x;
      const a = cleanedAlpha[idx];
      if (a === 0 || a >= 248) continue;

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;

      for (let r = 1; r <= maxRadius && count === 0; r++) {
        const yMin = Math.max(0, y - r);
        const yMax = Math.min(h - 1, y + r);
        const xMin = Math.max(0, x - r);
        const xMax = Math.min(w - 1, x + r);

        for (let ny = yMin; ny <= yMax; ny++) {
          const nRow = ny * w;
          for (let nx = xMin; nx <= xMax; nx++) {
            const nIdx = nRow + nx;
            if (cleanedAlpha[nIdx] >= 248) {
              const nOff = nIdx * 4;
              sumR += sourceRgba[nOff] ?? 0;
              sumG += sourceRgba[nOff + 1] ?? 0;
              sumB += sourceRgba[nOff + 2] ?? 0;
              count++;
            }
          }
        }
      }

      if (count > 0) {
        const off = idx * 4;
        finalRgba[off] = Math.round(sumR / count);
        finalRgba[off + 1] = Math.round(sumG / count);
        finalRgba[off + 2] = Math.round(sumB / count);
      }
    }
  }

  return sharp(finalRgba, {
    raw: { width: w, height: h, channels: 4 },
  })
    .png({ compressionLevel: 7 })
    .toBuffer();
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
  const useEdgeRefine = options.edgeRefine !== false;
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
  const infMeta = await sharp(inferencePng).metadata();
  const infW = infMeta.width || originalWidth;
  const infH = infMeta.height || originalHeight;

  const sourceJpegBuffer = await sharp(inferencePng)
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();

  const inputBlob = new Blob([new Uint8Array(inferencePng)], { type: 'image/png' });

  const cutoutBlob = await removeBackground(inputBlob, {
    publicPath: getModelPublicPath(),
    model,
    output: {
      format: 'image/png',
      quality: 1,
    },
  });

  const rawModelCutout = Buffer.from(await cutoutBlob.arrayBuffer());
  const cutoutMeta = await sharp(rawModelCutout).ensureAlpha().metadata();
  const w = cutoutMeta.width || infW;
  const h = cutoutMeta.height || infH;

  const cutoutPng = useEdgeRefine
    ? await refineCutoutMatte(rawModelCutout, inferencePng, w, h)
    : await sharp(rawModelCutout).ensureAlpha().png().toBuffer();

  let composedBuffer: Buffer;
  let mimeType: 'image/jpeg' | 'image/png';

  if (background === 'transparent') {
    let transparentImg = sharp(cutoutPng).ensureAlpha();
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
      const dy = Math.max(3, Math.round(h * 0.008));
      const blurSigma = Math.max(2, Math.round(Math.min(w, h) * 0.009));

      const alphaRaw = await sharp(cutoutPng)
        .ensureAlpha()
        .extractChannel(3)
        .raw()
        .toBuffer();

      // Determine vertical bounding span of foreground to weight shadow cleanly toward the base
      let minY = h;
      let maxY = 0;
      for (let y = 0; y < h; y++) {
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
          if ((alphaRaw[rowOff + x] ?? 0) > 128) {
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            break;
          }
        }
      }
      const objHeight = Math.max(1, maxY - minY);

      const pixelCount = w * h;
      const shadowRgba = Buffer.allocUnsafe(pixelCount * 4);
      for (let y = 0; y < h; y++) {
        const relY = Math.max(0, Math.min(1, (y - minY) / objHeight));
        // Zero shadow along top 35% so upper/side edges never look bruised; ramp softly at base
        const verticalWeight = relY <= 0.35 ? 0 : (relY - 0.35) / 0.65;
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
          const i = rowOff + x;
          const offset = i * 4;
          // 1px horizontal tuck so shadow does not protrude past crisp vertical side edges
          const leftA = x > 1 ? (alphaRaw[i - 2] ?? 0) : 0;
          const rightA = x < w - 2 ? (alphaRaw[i + 2] ?? 0) : 0;
          const tuckedAlpha = Math.min(alphaRaw[i] ?? 0, leftA, rightA);
          shadowRgba[offset] = 28;
          shadowRgba[offset + 1] = 30;
          shadowRgba[offset + 2] = 32;
          shadowRgba[offset + 3] = Math.round(tuckedAlpha * 0.18 * verticalWeight);
        }
      }

      const cropHeight = Math.max(1, h - dy);
      const blurredShadow = await sharp(shadowRgba, {
        raw: { width: w, height: h, channels: 4 },
      })
        .blur(blurSigma)
        .extract({ left: 0, top: 0, width: w, height: cropHeight })
        .png()
        .toBuffer();

      composites.push({ input: blurredShadow, top: dy, left: 0 });
    }

    composites.push({ input: cutoutPng, top: 0, left: 0 });

    const flattened = await sharp({
      create: {
        width: w,
        height: h,
        channels: 3,
        background: { r: 255, g: 255, b: 255 },
      },
    })
      .composite(composites)
      .png()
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
  const cutoutDataUrl = `data:image/png;base64,${cutoutPng.toString('base64')}`;
  const sourceDataUrl = `data:image/jpeg;base64,${sourceJpegBuffer.toString('base64')}`;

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
      cutout_data_url: cutoutDataUrl,
      source_data_url: sourceDataUrl,
      elapsed_seconds: Number(((performance.now() - started) / 1000).toFixed(2)),
      width: outWidth,
      height: outHeight,
      original_width: originalWidth,
      original_height: originalHeight,
      size_bytes: composedBuffer.byteLength,
      mime_type: mimeType,
      model,
      edge_refined: useEdgeRefine,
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
    cutout_data_url: cutoutDataUrl,
    source_data_url: sourceDataUrl,
    elapsed_seconds: Number(((performance.now() - started) / 1000).toFixed(2)),
    width: outWidth,
    height: outHeight,
    original_width: originalWidth,
    original_height: originalHeight,
    size_bytes: composedBuffer.byteLength,
    mime_type: mimeType,
    model,
    edge_refined: useEdgeRefine,
    hosted: 'studio',
  };
}
