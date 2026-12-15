import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, corsOptionsResponse } from '@/lib/cors';
import { MAX_PROCESS_EDGE, normalizeModel } from '@/lib/whitestudio';

export const runtime = 'nodejs';

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function GET(req: NextRequest) {
  const model = normalizeModel();
  return NextResponse.json(
    {
      ok: true,
      service: 'WhiteStudio',
      model,
      engine: 'onnx-node',
      max_process_edge: MAX_PROCESS_EDGE,
      imgbb_configured: Boolean(process.env.IMGBB_API_KEY?.trim()),
      api_key_configured: Boolean(process.env.API_KEY?.trim()),
    },
    { status: 200, headers: buildCorsHeaders(req) }
  );
}
