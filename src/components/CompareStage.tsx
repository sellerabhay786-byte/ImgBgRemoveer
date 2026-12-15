import { useCallback, useRef, useState } from 'react';
import { MoveHorizontal, ImageOff, Loader2, Paintbrush } from 'lucide-react';
import type { StudioBackground } from '../types';
import MaskBrushEditor from './MaskBrushEditor';

export type StageViewMode = 'split' | 'result' | 'original' | 'touchup';

interface CompareStageProps {
  originalUrl: string | null;
  processedUrl: string | null;
  sourceDataUrl: string | null;
  initialCutoutUrl: string | null;
  background: StudioBackground;
  shadow: boolean;
  isProcessing: boolean;
  elapsedTick: number;
  viewMode: StageViewMode;
  onViewModeChange: (mode: StageViewMode) => void;
  onCommitEdit: (compositeDataUrl: string, cutoutDataUrl: string) => void;
  sourceLabel: string;
}

export default function CompareStage({
  originalUrl,
  processedUrl,
  sourceDataUrl,
  initialCutoutUrl,
  background,
  shadow,
  isProcessing,
  elapsedTick,
  viewMode,
  onViewModeChange,
  onCommitEdit,
  sourceLabel,
}: CompareStageProps) {
  const [splitPercent, setSplitPercent] = useState(50);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const effectiveOriginalUrl = sourceDataUrl || originalUrl;
  const originalLoadError = Boolean(
    effectiveOriginalUrl && failedUrl === effectiveOriginalUrl
  );

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    setSplitPercent(Math.max(4, Math.min(96, Math.round(raw))));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode !== 'split' || !processedUrl || !effectiveOriginalUrl) return;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const surfaceClass =
    background === 'transparent' ? 'checker-surface' : 'bg-white';

  const hasComparison = Boolean(
    processedUrl && effectiveOriginalUrl && !originalLoadError
  );
  const canTouchUp = Boolean(sourceDataUrl && initialCutoutUrl);

  return (
    <div className="flex flex-col flex-1 min-h-[460px]">
      {processedUrl && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3">
          <span className="text-xs font-medium text-zinc-500 truncate max-w-[240px]">
            {sourceLabel}
          </span>
          <div
            role="tablist"
            aria-label="Preview mode"
            className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'split'}
              disabled={!hasComparison}
              onClick={() => onViewModeChange('split')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                viewMode === 'split'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Split Compare
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'result'}
              onClick={() => onViewModeChange('result')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'result'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Studio Output
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'original'}
              disabled={!effectiveOriginalUrl || originalLoadError}
              onClick={() => onViewModeChange('original')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                viewMode === 'original'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Original
            </button>
            {canTouchUp && (
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'touchup'}
                onClick={() => onViewModeChange('touchup')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'touchup'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Paintbrush className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Touch-Up Brush</span>
              </button>
            )}
          </div>
        </div>
      )}

      {viewMode === 'touchup' && canTouchUp && sourceDataUrl && initialCutoutUrl ? (
        <div className="relative flex flex-1 flex-col">
          <MaskBrushEditor
            sourceDataUrl={sourceDataUrl}
            initialCutoutUrl={initialCutoutUrl}
            background={background}
            shadow={shadow}
            onCommitEdit={onCommitEdit}
          />
        </div>
      ) : (
        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`relative flex-1 min-h-[420px] flex items-center justify-center overflow-hidden select-none ${
            processedUrl && viewMode !== 'original' ? surfaceClass : 'bg-zinc-50'
          } ${viewMode === 'split' && hasComparison ? 'cursor-ew-resize' : ''}`}
        >
          {isProcessing && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-white/88 backdrop-blur-[2px] px-6 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-blue-600" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-zinc-900">
                  Isolating subject & refining edge matte
                </p>
                <p className="font-mono text-xs text-zinc-500 tabular-nums">
                  Elapsed {elapsedTick.toFixed(1)}s
                </p>
              </div>
            </div>
          )}

          {!effectiveOriginalUrl && !processedUrl && (
            <div className="flex flex-col items-center justify-center gap-2 px-8 py-16 text-center max-w-md">
              <p className="font-display text-lg font-semibold text-zinc-900">
                Studio proof canvas ready
              </p>
              <p className="text-sm leading-relaxed text-zinc-500">
                Paste a direct image URL, upload a product photo, or select one of the sample frames on the left to inspect the background cutout.
              </p>
            </div>
          )}

          {effectiveOriginalUrl && !processedUrl && (
            <div className="relative flex h-full w-full items-center justify-center p-6">
              {originalLoadError ? (
                <div className="flex flex-col items-center gap-2 text-center text-zinc-500 max-w-sm">
                  <ImageOff className="h-7 w-7 text-zinc-400" aria-hidden="true" />
                  <p className="text-sm font-medium text-zinc-700">
                    Browser preview blocked by source host
                  </p>
                  <p className="text-xs text-zinc-500">
                    WhiteStudio can still fetch and process this URL directly on the server when you press Remove background.
                  </p>
                </div>
              ) : (
                <img
                  src={effectiveOriginalUrl}
                  alt="Selected product photo preview"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedUrl(effectiveOriginalUrl)}
                  onLoad={() => setFailedUrl(null)}
                  className="max-h-[480px] w-auto max-w-full object-contain rounded-md"
                />
              )}
            </div>
          )}

          {processedUrl && viewMode === 'result' && (
            <div className="relative flex h-full w-full items-center justify-center p-6">
              <img
                src={processedUrl}
                alt="Processed studio product photo"
                referrerPolicy="no-referrer"
                className="max-h-[480px] w-auto max-w-full object-contain"
              />
            </div>
          )}

          {processedUrl &&
            viewMode === 'original' &&
            effectiveOriginalUrl &&
            !originalLoadError && (
              <div className="relative flex h-full w-full items-center justify-center p-6">
                <img
                  src={effectiveOriginalUrl}
                  alt="Original product photo"
                  referrerPolicy="no-referrer"
                  className="max-h-[480px] w-auto max-w-full object-contain"
                />
              </div>
            )}

          {processedUrl && viewMode === 'split' && (
            <>
              <div className="relative flex h-full w-full items-center justify-center p-6">
                <img
                  src={processedUrl}
                  alt="Processed studio product photo"
                  referrerPolicy="no-referrer"
                  className="max-h-[480px] w-auto max-w-full object-contain"
                />
              </div>

              {effectiveOriginalUrl && !originalLoadError && (
                <div
                  className="absolute inset-0 flex items-center justify-center p-6 bg-zinc-50"
                  style={{
                    clipPath: `inset(0 ${100 - splitPercent}% 0 0)`,
                  }}
                >
                  <img
                    src={effectiveOriginalUrl}
                    alt="Original product photo"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedUrl(effectiveOriginalUrl)}
                    className="max-h-[480px] w-auto max-w-full object-contain"
                  />
                </div>
              )}

              {hasComparison && (
                <>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 z-10 w-px bg-zinc-900/70"
                    style={{ left: `${splitPercent}%` }}
                  >
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-zinc-300 bg-white text-zinc-800 shadow-sm">
                      <MoveHorizontal className="h-4 w-4" />
                    </div>
                  </div>

                  <input
                    type="range"
                    min={4}
                    max={96}
                    value={splitPercent}
                    onChange={(e) => setSplitPercent(Number(e.target.value))}
                    aria-label="Before and after comparison position"
                    className="sr-only"
                  />

                  <span className="pointer-events-none absolute bottom-3 left-4 z-10 rounded bg-zinc-900/80 px-2 py-0.5 text-[11px] font-medium text-white whitespace-nowrap">
                    Original
                  </span>
                  <span className="pointer-events-none absolute bottom-3 right-4 z-10 rounded bg-zinc-900/80 px-2 py-0.5 text-[11px] font-medium text-white whitespace-nowrap">
                    WhiteStudio
                  </span>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
