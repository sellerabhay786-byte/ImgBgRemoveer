import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, corsOptionsResponse } from '@/lib/cors';
import {
  fetchPublicImage,
  processProductImage,
  StudioBackground,
  StudioModel,
  StudioValidationError,
} from '@/lib/whitestudio';

export const runtime = 'nodejs';

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  const configuredKey = (process.env.API_KEY || '').trim();

  if (!configuredKey) {
    return NextResponse.json(
      { error: 'API is not configured. Set API_KEY on the server.' },
      { status: 503, headers: corsHeaders }
    );
  }

  const supplied = req.headers.get('x-api-key') || '';
  if (!safeTimingEqual(supplied, configuredKey)) {
    return NextResponse.json(
      { error: 'Invalid or missing X-API-Key.' },
      { status: 401, headers: corsHeaders }
    );
  }

  try {
    const payload = (await req.json().catch(() => ({}))) as {
      url?: string;
      model?: StudioModel;
      upscale?: boolean;
      shadow?: boolean;
      sharpen?: boolean;
      background?: StudioBackground;
    };

    const imageUrl = (payload.url || '').trim();
    if (!imageUrl) {
      return NextResponse.json(
        { error: 'Paste an image URL first.' },
        { status: 400, headers: corsHeaders }
      );
    }

    const sourceBuffer = await fetchPublicImage(imageUrl);
    const result = await processProductImage(sourceBuffer, {
      model: payload.model,
      upscale: Boolean(payload.upscale),
      shadow: payload.shadow !== false,
      sharpen: payload.sharpen !== false,
      background: payload.background === 'transparent' ? 'transparent' : 'white',
      origin: req.nextUrl.origin,
    });

    return NextResponse.json(result, { status: 200, headers: corsHeaders });
  } catch (err) {
    if (err instanceof StudioValidationError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status, headers: corsHeaders }
      );
    }
    const message =
      err instanceof Error
        ? err.message
        : 'Could not fetch or process the image. Check the URL and try again.';
    return NextResponse.json(
      { error: message },
      { status: 502, headers: corsHeaders }
    );
  }
}
