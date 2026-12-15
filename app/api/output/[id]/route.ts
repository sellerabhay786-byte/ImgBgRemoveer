import { NextRequest, NextResponse } from 'next/server';
import { getOutputFromStore } from '@/lib/output-store';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const entry = getOutputFromStore(id);

  if (!entry) {
    return NextResponse.json(
      { error: 'Processed image not found or expired.' },
      { status: 404 }
    );
  }

  const forceDownload = req.nextUrl.searchParams.get('download') === '1';
  const headers: Record<string, string> = {
    'Content-Type': entry.mimeType,
    'Content-Length': String(entry.buffer.byteLength),
    'Cache-Control': 'public, max-age=1800',
  };

  if (forceDownload) {
    headers['Content-Disposition'] = `attachment; filename="${entry.filename}"`;
  }

  return new NextResponse(new Uint8Array(entry.buffer), {
    status: 200,
    headers,
  });
}
