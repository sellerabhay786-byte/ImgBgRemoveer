import { NextRequest, NextResponse } from 'next/server';

export function buildCorsHeaders(req: NextRequest): Record<string, string> {
  const configured = (process.env.CORS_ORIGINS || '*')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const requestOrigin = req.headers.get('origin') || '';
  let allowOrigin = '*';

  if (!configured.includes('*')) {
    if (requestOrigin && configured.includes(requestOrigin)) {
      allowOrigin = requestOrigin;
    } else if (configured.length > 0) {
      allowOrigin = configured[0];
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-API-Key',
  };
}

export function corsOptionsResponse(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req),
  });
}
