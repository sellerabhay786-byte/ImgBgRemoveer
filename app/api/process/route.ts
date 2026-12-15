import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, corsOptionsResponse } from '@/lib/cors';
import {
  fetchPublicImage,
  loadSampleImage,
  MAX_IMAGE_BYTES,
  processProductImage,
  StudioBackground,
  StudioModel,
  StudioValidationError,
} from '@/lib/whitestudio';

export const runtime = 'nodejs';

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function GET(req: NextRequest) {
  return NextResponse.json(
    {
      error:
        'This endpoint only processes POST requests. Open the WhiteStudio app, paste an image URL or upload a file, and press Remove background.',
    },
    { status: 405, headers: buildCorsHeaders(req) }
  );
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  const origin = req.nextUrl.origin;

  try {
    const contentType = (req.headers.get('content-type') || '').toLowerCase();

    let sourceBuffer: Buffer;
    let model: StudioModel | undefined;
    let upscale = false;
    let shadow = true;
    let sharpen = true;
    let background: StudioBackground = 'white';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file');
      const urlValue = String(formData.get('url') || '').trim();
      const sampleId = String(formData.get('sampleId') || '').trim();

      model = (String(formData.get('model') || '') as StudioModel) || undefined;
      upscale = String(formData.get('upscale') || '') === 'true';
      shadow = String(formData.get('shadow') || 'true') !== 'false';
      sharpen = String(formData.get('sharpen') || 'true') !== 'false';
      background =
        String(formData.get('background') || 'white') === 'transparent'
          ? 'transparent'
          : 'white';

      if (file && file instanceof File) {
        if (!file.type.startsWith('image/')) {
          return NextResponse.json(
            { error: 'Please upload a PNG, JPEG, or WebP image file.' },
            { status: 400, headers: corsHeaders }
          );
        }
        if (file.size > MAX_IMAGE_BYTES) {
          return NextResponse.json(
            { error: 'Image is larger than 12 MB.' },
            { status: 400, headers: corsHeaders }
          );
        }
        sourceBuffer = Buffer.from(await file.arrayBuffer());
      } else if (sampleId) {
        sourceBuffer = await loadSampleImage(sampleId);
      } else if (urlValue) {
        sourceBuffer = await fetchPublicImage(urlValue);
      } else {
        return NextResponse.json(
          { error: 'Upload an image file or paste an image URL first.' },
          { status: 400, headers: corsHeaders }
        );
      }
    } else {
      const payload = (await req.json().catch(() => ({}))) as {
        url?: string;
        sampleId?: string;
        model?: StudioModel;
        upscale?: boolean;
        shadow?: boolean;
        sharpen?: boolean;
        background?: StudioBackground;
      };

      model = payload.model;
      upscale = Boolean(payload.upscale);
      shadow = payload.shadow !== false;
      sharpen = payload.sharpen !== false;
      background = payload.background === 'transparent' ? 'transparent' : 'white';

      const sampleId = (payload.sampleId || '').trim();
      const imageUrl = (payload.url || '').trim();

      if (sampleId) {
        sourceBuffer = await loadSampleImage(sampleId);
      } else if (imageUrl) {
        sourceBuffer = await fetchPublicImage(imageUrl);
      } else {
        return NextResponse.json(
          { error: 'Paste an image URL or select a file first.' },
          { status: 400, headers: corsHeaders }
        );
      }
    }

    const result = await processProductImage(sourceBuffer, {
      model,
      upscale,
      shadow,
      sharpen,
      background,
      origin,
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
        : 'Could not process the image. Check the source and try again.';
    return NextResponse.json(
      { error: message },
      { status: 500, headers: corsHeaders }
    );
  }
}
