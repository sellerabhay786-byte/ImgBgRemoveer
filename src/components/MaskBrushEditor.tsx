import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Paintbrush, RotateCcw, Undo2, Redo2, ZoomIn, ZoomOut } from 'lucide-react';
import type { StudioBackground } from '../types';

export type BrushTool = 'erase' | 'restore';

interface MaskBrushEditorProps {
  sourceDataUrl: string;
  initialCutoutUrl: string;
  background: StudioBackground;
  shadow: boolean;
  onCommitEdit: (compositeDataUrl: string, cutoutDataUrl: string) => void;
}

const MAX_HISTORY = 20;

export default function MaskBrushEditor({
  sourceDataUrl,
  initialCutoutUrl,
  background,
  shadow,
  onCommitEdit,
}: MaskBrushEditorProps) {
  const [tool, setTool] = useState<BrushTool>('erase');
  const [brushSize, setBrushSize] = useState(26);
  const [zoom, setZoom] = useState<1 | 2>(1);
  const [ready, setReady] = useState(false);
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [displayScale, setDisplayScale] = useState(1);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0,
    y: 0,
    visible: false,
  });
  const [historyIndex, setHistoryIndex] = useState(0);
  const [historyLength, setHistoryLength] = useState(1);

  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<ImageData[]>([]);
  const historyIdxRef = useRef(0);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const renderDisplay = useCallback(() => {
    const display = displayCanvasRef.current;
    const work = workCanvasRef.current;
    if (!display || !work) return;
    const ctx = display.getContext('2d');
    if (!ctx) return;

    const w = work.width;
    const h = work.height;
    if (display.width !== w || display.height !== h) {
      display.width = w;
      display.height = h;
    }

    ctx.clearRect(0, 0, w, h);
    if (background === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      if (shadow) {
        ctx.save();
        ctx.shadowColor = 'rgba(28, 30, 32, 0.16)';
        ctx.shadowBlur = Math.max(4, Math.round(Math.min(w, h) * 0.01));
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.max(3, Math.round(h * 0.006));
        ctx.drawImage(work, 0, 0);
        ctx.restore();
        return;
      }
    }
    ctx.drawImage(work, 0, 0);
  }, [background, shadow]);

  const emitComposite = useCallback(() => {
    const work = workCanvasRef.current;
    if (!work) return;
    const cutoutUrl = work.toDataURL('image/png');

    if (background === 'transparent') {
      onCommitEdit(cutoutUrl, cutoutUrl);
      return;
    }

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = work.width;
    exportCanvas.height = work.height;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, work.width, work.height);
    if (shadow) {
      ctx.save();
      ctx.shadowColor = 'rgba(28, 30, 32, 0.16)';
      ctx.shadowBlur = Math.max(4, Math.round(Math.min(work.width, work.height) * 0.01));
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(3, Math.round(work.height * 0.006));
      ctx.drawImage(work, 0, 0);
      ctx.restore();
    } else {
      ctx.drawImage(work, 0, 0);
    }
    const jpegUrl = exportCanvas.toDataURL('image/jpeg', 0.92);
    onCommitEdit(jpegUrl, cutoutUrl);
  }, [background, shadow, onCommitEdit]);

  // Initialize offscreen source and working mask canvases
  useEffect(() => {
    let cancelled = false;
    setReady(false);

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
      });

    Promise.all([loadImg(sourceDataUrl), loadImg(initialCutoutUrl)])
      .then(([srcImg, cutImg]) => {
        if (cancelled) return;
        const w = cutImg.naturalWidth || srcImg.naturalWidth;
        const h = cutImg.naturalHeight || srcImg.naturalHeight;

        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = w;
        srcCanvas.height = h;
        const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
        srcCtx?.drawImage(srcImg, 0, 0, w, h);

        const workCanvas = document.createElement('canvas');
        workCanvas.width = w;
        workCanvas.height = h;
        const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
        workCtx?.drawImage(cutImg, 0, 0, w, h);

        sourceCanvasRef.current = srcCanvas;
        workCanvasRef.current = workCanvas;

        if (workCtx) {
          const snap = workCtx.getImageData(0, 0, w, h);
          historyRef.current = [snap];
          historyIdxRef.current = 0;
          setHistoryIndex(0);
          setHistoryLength(1);
        }

        setImgDims({ w, h });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sourceDataUrl, initialCutoutUrl]);

  useEffect(() => {
    if (ready) {
      renderDisplay();
    }
  }, [ready, renderDisplay]);

  const pushSnapshot = () => {
    const work = workCanvasRef.current;
    const ctx = work?.getContext('2d', { willReadFrequently: true });
    if (!work || !ctx) return;

    const snap = ctx.getImageData(0, 0, work.width, work.height);
    const trimmed = historyRef.current.slice(0, historyIdxRef.current + 1);
    trimmed.push(snap);
    if (trimmed.length > MAX_HISTORY) {
      trimmed.shift();
    }
    historyRef.current = trimmed;
    historyIdxRef.current = trimmed.length - 1;
    setHistoryIndex(historyIdxRef.current);
    setHistoryLength(trimmed.length);
  };

  const applyHistoryIndex = (targetIdx: number) => {
    const work = workCanvasRef.current;
    const ctx = work?.getContext('2d', { willReadFrequently: true });
    const snap = historyRef.current[targetIdx];
    if (!work || !ctx || !snap) return;

    ctx.putImageData(snap, 0, 0);
    historyIdxRef.current = targetIdx;
    setHistoryIndex(targetIdx);
    renderDisplay();
    emitComposite();
  };

  const handleReset = () => {
    const work = workCanvasRef.current;
    const ctx = work?.getContext('2d', { willReadFrequently: true });
    if (!work || !ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      ctx.clearRect(0, 0, work.width, work.height);
      ctx.drawImage(img, 0, 0, work.width, work.height);
      pushSnapshot();
      renderDisplay();
      emitComposite();
    };
    img.src = initialCutoutUrl;
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
      clientX: e.clientX - rect.left,
      clientY: e.clientY - rect.top,
      scaleRatio: rect.width / canvas.width,
    };
  };

  const stampBrushAt = (x: number, y: number) => {
    const work = workCanvasRef.current;
    const src = sourceCanvasRef.current;
    const ctx = work?.getContext('2d', { willReadFrequently: true });
    if (!work || !src || !ctx) return;

    const radius = Math.max(2, brushSize / 2);

    if (tool === 'erase') {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      const grad = ctx.createRadialGradient(x, y, radius * 0.72, x, y, radius);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(src, 0, 0);
      ctx.restore();
    }
  };

  const paintSegment = (
    from: { x: number; y: number },
    to: { x: number; y: number }
  ) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(1.5, brushSize * 0.18);
    const steps = Math.max(1, Math.ceil(dist / step));

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      stampBrushAt(from.x + dx * t, from.y + dy * t);
    }
    renderDisplay();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    lastPointRef.current = { x: pt.x, y: pt.y };
    paintSegment({ x: pt.x, y: pt.y }, { x: pt.x, y: pt.y });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);
    if (!pt) return;
    setDisplayScale(pt.scaleRatio);
    setCursorPos({ x: pt.clientX, y: pt.clientY, visible: true });

    if (!isDrawingRef.current || !lastPointRef.current) return;
    paintSegment(lastPointRef.current, { x: pt.x, y: pt.y });
    lastPointRef.current = { x: pt.x, y: pt.y };
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    pushSnapshot();
    emitComposite();
  };

  const cursorDiameterPx = Math.max(6, Math.round(brushSize * displayScale));

  return (
    <div className="flex flex-col flex-1">
      {/* Touch-up Brush Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50/70 px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Brush tool"
            className="inline-flex items-center gap-1 rounded-lg bg-zinc-200/70 p-0.5"
          >
            <button
              type="button"
              onClick={() => setTool('erase')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                tool === 'erase'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Erase</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('restore')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                tool === 'restore'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Paintbrush className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restore</span>
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-700">
            <span className="font-medium">Size</span>
            <input
              type="range"
              min={6}
              max={80}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              aria-label="Brush size"
              className="w-24 accent-blue-600 cursor-pointer"
            />
            <span className="font-mono text-[11px] text-zinc-500 tabular-nums w-10">
              {brushSize}px
            </span>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => (z === 1 ? 2 : 1))}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap cursor-pointer"
            title={zoom === 1 ? 'Zoom in 2×' : 'Fit to canvas'}
          >
            {zoom === 1 ? (
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="font-mono tabular-nums">{zoom === 1 ? '100%' : '200%'}</span>
          </button>

          <button
            type="button"
            onClick={() => applyHistoryIndex(historyIndex - 1)}
            disabled={historyIndex <= 0}
            aria-label="Undo brush stroke"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => applyHistoryIndex(historyIndex + 1)}
            disabled={historyIndex >= historyLength - 1}
            aria-label="Redo brush stroke"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Canvas Painting Surface */}
      <div
        className={`relative flex-1 min-h-[420px] max-h-[520px] overflow-auto flex items-center justify-center p-6 ${
          background === 'transparent' ? 'checker-surface' : 'bg-white'
        }`}
      >
        <div className="relative inline-block">
          <canvas
            ref={displayCanvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() =>
              setCursorPos((prev) => ({ ...prev, visible: false }))
            }
            style={{
              maxHeight: zoom === 1 ? '460px' : '920px',
              maxWidth: zoom === 1 ? '100%' : 'none',
              width: zoom === 2 && imgDims.w > 0 ? `${Math.min(imgDims.w, 1200)}px` : 'auto',
              height: 'auto',
              touchAction: 'none',
            }}
            className="block rounded cursor-none border border-zinc-200/70"
          />

          {cursorPos.visible && (
            <div
              aria-hidden="true"
              style={{
                width: `${cursorDiameterPx}px`,
                height: `${cursorDiameterPx}px`,
                transform: `translate(${cursorPos.x - cursorDiameterPx / 2}px, ${
                  cursorPos.y - cursorDiameterPx / 2
                }px)`,
              }}
              className={`pointer-events-none absolute top-0 left-0 rounded-full border ${
                tool === 'erase'
                  ? 'border-red-600 bg-red-500/10'
                  : 'border-blue-600 bg-blue-500/10'
              } shadow-[0_0_0_1px_rgba(255,255,255,0.85)]`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
