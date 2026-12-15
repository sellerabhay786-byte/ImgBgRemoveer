import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { getOutputFromStore } from './src/server/output-store.ts';
import {
  MAX_IMAGE_BYTES,
  MAX_PROCESS_EDGE,
  StudioValidationError,
  fetchPublicImage,
  loadSampleImage,
  normalizeModel,
  processProductImage,
} from './src/server/whitestudio.ts';
import type { StudioBackground, StudioModel } from './src/server/whitestudio.ts';

const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getRequestOrigin(req: Request): string {
  const protoHeader = req.get('x-forwarded-proto');
  const proto = protoHeader ? protoHeader.split(',')[0].trim() : req.protocol;
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function corsMiddleware(req: Request, res: Response, next: NextFunction) {
  const configured = (process.env.CORS_ORIGINS || '*')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const reqOrigin = req.get('origin') || '';
  let allowOrigin = '*';
  if (!configured.includes('*')) {
    if (reqOrigin && configured.includes(reqOrigin)) {
      allowOrigin = reqOrigin;
    } else if (configured.length > 0) {
      allowOrigin = configured[0];
    }
  }
  res.setHeader('Access-Control-Allow-Origin', allowOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api', corsMiddleware);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'WhiteStudio',
      model: normalizeModel(),
      engine: 'onnx-node',
      max_process_edge: MAX_PROCESS_EDGE,
      imgbb_configured: Boolean(process.env.IMGBB_API_KEY?.trim()),
      api_key_configured: Boolean(process.env.API_KEY?.trim()),
    });
  });

  app.get('/api/output/:id', (req: Request, res: Response) => {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const entry = getOutputFromStore(idParam || '');
    if (!entry) {
      res.status(404).json({ error: 'Processed image not found or expired.' });
      return;
    }
    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Content-Length', String(entry.buffer.byteLength));
    res.setHeader('Cache-Control', 'public, max-age=1800');
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${entry.filename}"`);
    }
    res.send(entry.buffer);
  });

  app.get('/api/process', (_req: Request, res: Response) => {
    res.status(405).json({
      error:
        'This endpoint only processes POST requests. Open the WhiteStudio app, paste an image URL or upload a file, and press Remove background.',
    });
  });

  app.post('/api/process', upload.single('file'), async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        url?: string;
        sampleId?: string;
        model?: StudioModel;
        upscale?: boolean | string;
        shadow?: boolean | string;
        sharpen?: boolean | string;
        edgeRefine?: boolean | string;
        background?: StudioBackground;
      };

      const model = body.model;
      const upscale = body.upscale === true || body.upscale === 'true';
      const shadow = body.shadow !== false && body.shadow !== 'false';
      const sharpen = body.sharpen !== false && body.sharpen !== 'false';
      const edgeRefine = body.edgeRefine !== false && body.edgeRefine !== 'false';
      const background: StudioBackground =
        body.background === 'transparent' ? 'transparent' : 'white';

      let sourceBuffer: Buffer;
      if (req.file) {
        if (!req.file.mimetype.startsWith('image/')) {
          res.status(400).json({ error: 'Please upload a PNG, JPEG, or WebP image file.' });
          return;
        }
        sourceBuffer = req.file.buffer;
      } else if (body.sampleId && String(body.sampleId).trim()) {
        sourceBuffer = await loadSampleImage(String(body.sampleId).trim());
      } else if (body.url && String(body.url).trim()) {
        sourceBuffer = await fetchPublicImage(String(body.url).trim());
      } else {
        res.status(400).json({ error: 'Paste an image URL or upload a photo first.' });
        return;
      }

      const result = await processProductImage(sourceBuffer, {
        model,
        upscale,
        shadow,
        sharpen,
        edgeRefine,
        background,
        origin: getRequestOrigin(req),
      });

      res.json(result);
    } catch (err) {
      if (err instanceof StudioValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Could not process the image. Check the source and try again.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/v1/remove-bg', async (req: Request, res: Response) => {
    const configuredKey = (process.env.API_KEY || '').trim();
    if (!configuredKey) {
      res.status(503).json({ error: 'API is not configured. Set API_KEY on the server.' });
      return;
    }
    const supplied = req.get('X-API-Key') || '';
    if (!safeTimingEqual(supplied, configuredKey)) {
      res.status(401).json({ error: 'Invalid or missing X-API-Key.' });
      return;
    }

    try {
      const body = (req.body || {}) as {
        url?: string;
        model?: StudioModel;
        upscale?: boolean;
        shadow?: boolean;
        sharpen?: boolean;
        edgeRefine?: boolean;
        background?: StudioBackground;
      };
      const imageUrl = (body.url || '').trim();
      if (!imageUrl) {
        res.status(400).json({ error: 'Paste an image URL first.' });
        return;
      }

      const sourceBuffer = await fetchPublicImage(imageUrl);
      const result = await processProductImage(sourceBuffer, {
        model: body.model,
        upscale: Boolean(body.upscale),
        shadow: body.shadow !== false,
        sharpen: body.sharpen !== false,
        edgeRefine: body.edgeRefine !== false,
        background: body.background === 'transparent' ? 'transparent' : 'white',
        origin: getRequestOrigin(req),
      });

      res.json(result);
    } catch (err) {
      if (err instanceof StudioValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Could not fetch or process the image. Check the URL and try again.';
      res.status(502).json({ error: message });
    }
  });

  // Multer file-size error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ error: 'Image is larger than 12 MB.' });
      return;
    }
    next(err);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WhiteStudio listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
