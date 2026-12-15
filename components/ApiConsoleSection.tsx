'use client';

import { useState } from 'react';
import { Check, Copy, Activity, AlertCircle } from 'lucide-react';

type SnippetTab = 'curl' | 'node' | 'response';

interface HealthPayload {
  ok: boolean;
  service: string;
  model: string;
  engine: string;
  max_process_edge: number;
  imgbb_configured: boolean;
  api_key_configured: boolean;
}

export default function ApiConsoleSection() {
  const [activeTab, setActiveTab] = useState<SnippetTab>('curl');
  const [copied, setCopied] = useState(false);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthData, setHealthData] = useState<HealthPayload | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-whitestudio-host';

  const snippets: Record<SnippetTab, string> = {
    curl: `curl -X POST ${origin}/api/v1/remove-bg \\
  -H 'Content-Type: application/json' \\
  -H 'X-API-Key: YOUR_SERVER_API_KEY' \\
  -d '{"url":"https://example.com/product.jpg","upscale":false}'`,
    node: `const response = await fetch(\`\${process.env.WHITESTUDIO_API_URL}/api/v1/remove-bg\`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": process.env.WHITESTUDIO_API_KEY,
  },
  body: JSON.stringify({
    url: "https://example.com/product.jpg",
    upscale: false,
    shadow: true,
  }),
});
const result = await response.json();
if (!response.ok) throw new Error(result.error || "Image processing failed");
console.log(result.url);`,
    response: `{
  "ok": true,
  "url": "${origin}/api/output/whitestudio-a1b2c3d4.jpg",
  "display_url": "${origin}/api/output/whitestudio-a1b2c3d4.jpg",
  "elapsed_seconds": 3.42,
  "width": 1200,
  "height": 900,
  "size_bytes": 148920,
  "mime_type": "image/jpeg",
  "model": "small",
  "hosted": "studio"
}`,
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippets[activeTab]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  };

  const checkHealth = async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await fetch('/api/v1/health');
      const data = (await res.json()) as HealthPayload;
      if (!res.ok) {
        throw new Error('Health check returned an error status.');
      }
      setHealthData(data);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach /api/v1/health');
    } finally {
      setHealthLoading(false);
    }
  };

  return (
    <div className="space-y-14">
      <section id="api" className="scroll-mt-24 border-t border-zinc-200 pt-12">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
          <div className="lg:col-span-5 space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wide text-blue-600">
                REST Automation
              </p>
              <h2 className="font-display text-2xl font-bold tracking-tight text-zinc-900">
                Server-to-server product photo pipeline
              </h2>
              <p className="text-sm leading-relaxed text-zinc-600">
                Send any public HTTP or HTTPS image URL to{' '}
                <code className="font-mono text-xs text-zinc-900 bg-zinc-100 px-1.5 py-0.5 rounded">
                  POST /api/v1/remove-bg
                </code>{' '}
                with your{' '}
                <code className="font-mono text-xs text-zinc-900 bg-zinc-100 px-1.5 py-0.5 rounded">
                  X-API-Key
                </code>{' '}
                header. When{' '}
                <code className="font-mono text-xs text-zinc-900 bg-zinc-100 px-1.5 py-0.5 rounded">
                  IMGBB_API_KEY
                </code>{' '}
                is set, outputs publish directly to ImgBB; otherwise WhiteStudio serves ready URLs from its built-in output store.
              </p>
            </div>

            <div className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900">
                    Endpoint Diagnostics
                  </h3>
                  <p className="font-mono text-xs text-zinc-500 mt-0.5">
                    GET /api/v1/health
                  </p>
                </div>
                <button
                  type="button"
                  onClick={checkHealth}
                  disabled={healthLoading}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Activity className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  {healthLoading ? 'Checking…' : 'Ping Health'}
                </button>
              </div>

              {healthError && (
                <div className="flex items-center gap-2 text-xs text-red-600">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{healthError}</span>
                </div>
              )}

              {healthData && (
                <div className="border-t border-zinc-100 pt-3 grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
                  <div className="text-zinc-500">Service</div>
                  <div className="font-mono text-zinc-900 text-right tabular-nums">
                    {healthData.service} ({healthData.ok ? 'OK' : 'Error'})
                  </div>
                  <div className="text-zinc-500">Inference Model</div>
                  <div className="font-mono text-zinc-900 text-right">
                    {healthData.model} · {healthData.engine}
                  </div>
                  <div className="text-zinc-500">Max Process Edge</div>
                  <div className="font-mono text-zinc-900 text-right tabular-nums">
                    {healthData.max_process_edge} px
                  </div>
                  <div className="text-zinc-500">External ImgBB</div>
                  <div className="font-mono text-zinc-900 text-right">
                    {healthData.imgbb_configured ? 'Configured' : 'Built-in Hosting'}
                  </div>
                  <div className="text-zinc-500">API Key Auth</div>
                  <div className="font-mono text-zinc-900 text-right">
                    {healthData.api_key_configured ? 'Enabled' : 'Not Set (UI Active)'}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-zinc-200 bg-zinc-950 text-zinc-100 overflow-hidden">
            <div className="flex items-center justify-between gap-4 border-b border-zinc-800 px-4 py-2.5">
              <div role="tablist" aria-label="API code examples" className="flex items-center gap-1">
                {(
                  [
                    { id: 'curl', label: 'cURL' },
                    { id: 'node', label: 'Node.js' },
                    { id: 'response', label: 'JSON Response' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeTab === tab.id
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <pre className="overflow-x-auto p-5 font-mono text-xs leading-6 text-zinc-200">
              <code>{snippets[activeTab]}</code>
            </pre>
          </div>
        </div>
      </section>

      <section id="specs" className="scroll-mt-24 border-t border-zinc-200 pt-12 pb-12">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-blue-600">
              Technical Parameters
            </p>
            <h2 className="font-display text-2xl font-bold tracking-tight text-zinc-900 mt-1">
              Studio pipeline specifications
            </h2>
          </div>
          <p className="text-xs text-zinc-500">
            All dimensions and thresholds enforced server-side
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-600">
                <th className="px-5 py-3">Stage</th>
                <th className="px-5 py-3">Behavior</th>
                <th className="px-5 py-3 text-right">Limit / Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-zinc-700">
              <tr className="hover:bg-zinc-50/60 transition-colors">
                <td className="px-5 py-3.5 font-medium text-zinc-900">Source Ingestion</td>
                <td className="px-5 py-3.5 text-zinc-600">
                  Direct upload or public HTTP(S) URL with SSRF & redirect blocking
                </td>
                <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-zinc-900">
                  12 MB max
                </td>
              </tr>
              <tr className="hover:bg-zinc-50/60 transition-colors">
                <td className="px-5 py-3.5 font-medium text-zinc-900">Pre-Inference Scaling</td>
                <td className="px-5 py-3.5 text-zinc-600">
                  EXIF orientation normalized and bounded via Lanczos-3 downsampling
                </td>
                <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-zinc-900">
                  1,600 px edge
                </td>
              </tr>
              <tr className="hover:bg-zinc-50/60 transition-colors">
                <td className="px-5 py-3.5 font-medium text-zinc-900">Contact Shadow</td>
                <td className="px-5 py-3.5 text-zinc-600">
                  Charcoal alpha projection blurred proportional to frame size
                </td>
                <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-zinc-900">
                  20% opacity · #1C1E20
                </td>
              </tr>
              <tr className="hover:bg-zinc-50/60 transition-colors">
                <td className="px-5 py-3.5 font-medium text-zinc-900">Studio Encoding</td>
                <td className="px-5 py-3.5 text-zinc-600">
                  Pure #FFFFFF JPEG or alpha PNG with edge sharpening and optional 2× upscale
                </td>
                <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-zinc-900">
                  JPEG Q92 / PNG
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
