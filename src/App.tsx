import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ProcessResult, StudioBackground, StudioModel } from './types';
import StudioHeader from './components/StudioHeader';
import CompareStage, { type StageViewMode } from './components/CompareStage';
import ApiConsoleSection from './components/ApiConsoleSection';

import sneakerImg from './assets/images/sample_sneaker_concrete_1797272829201.jpg';
import kettleImg from './assets/images/sample_kettle_counter_1797272830662.jpg';
import headphonesImg from './assets/images/sample_headphones_desk_1797272830119.jpg';
import serumImg from './assets/images/sample_serum_stone_1797272829792.jpg';

interface SampleItem {
  id: string;
  label: string;
  category: string;
  image: string;
}

const SAMPLES: SampleItem[] = [
  {
    id: 'sneaker',
    label: 'Suede Sneaker',
    category: 'Footwear',
    image: sneakerImg,
  },
  {
    id: 'kettle',
    label: 'Gooseneck Kettle',
    category: 'Kitchenware',
    image: kettleImg,
  },
  {
    id: 'headphones',
    label: 'Studio Headphones',
    category: 'Audio',
    image: headphonesImg,
  },
  {
    id: 'serum',
    label: 'Botanical Serum',
    category: 'Skincare',
    image: serumImg,
  },
];

interface HistoryItem {
  id: string;
  label: string;
  originalUrl: string | null;
  result: ProcessResult;
  background: StudioBackground;
  createdAt: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function App() {
  const [inputMode, setInputMode] = useState<'url' | 'file'>('url');
  const [imageUrl, setImageUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileObjectUrl, setFileObjectUrl] = useState<string | null>(null);
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>('sneaker');

  const [model, setModel] = useState<StudioModel>('medium');
  const [background, setBackground] = useState<StudioBackground>('white');
  const [edgeRefine, setEdgeRefine] = useState(true);
  const [shadow, setShadow] = useState(true);
  const [sharpen, setSharpen] = useState(true);
  const [upscale, setUpscale] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [elapsedTick, setElapsedTick] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessResult | null>(null);
  const [editedDataUrl, setEditedDataUrl] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<StageViewMode>('split');
  const [copiedLink, setCopiedLink] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (fileObjectUrl) {
        URL.revokeObjectURL(fileObjectUrl);
      }
    };
  }, [fileObjectUrl]);

  useEffect(() => {
    if (!isProcessing) return;
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      setElapsedTick((performance.now() - startedAt) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isProcessing]);

  const activeSample = useMemo(
    () => SAMPLES.find((s) => s.id === selectedSampleId) ?? null,
    [selectedSampleId]
  );

  const previewSourceUrl = useMemo(() => {
    if (selectedFile && fileObjectUrl) return fileObjectUrl;
    if (selectedSampleId && activeSample) return activeSample.image;
    if (imageUrl.trim()) return imageUrl.trim();
    return null;
  }, [selectedFile, fileObjectUrl, selectedSampleId, activeSample, imageUrl]);

  const sourceLabel = useMemo(() => {
    if (selectedFile) return selectedFile.name;
    if (activeSample) return `${activeSample.label} · ${activeSample.category}`;
    if (imageUrl.trim()) {
      try {
        const parsed = new URL(imageUrl.trim());
        return parsed.hostname + parsed.pathname.slice(0, 28);
      } catch {
        return imageUrl.trim();
      }
    }
    return 'No source selected';
  }, [selectedFile, activeSample, imageUrl]);

  const handleSelectFile = useCallback(
    (file: File | null) => {
      setErrorMsg(null);
      setResult(null);
      setEditedDataUrl(null);
      if (fileObjectUrl) {
        URL.revokeObjectURL(fileObjectUrl);
      }
      if (!file) {
        setSelectedFile(null);
        setFileObjectUrl(null);
        return;
      }
      if (!file.type.startsWith('image/')) {
        setErrorMsg('Please choose a PNG, JPEG, or WebP image file.');
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        setErrorMsg('File exceeds the 12 MB limit.');
        return;
      }
      setSelectedSampleId(null);
      setImageUrl('');
      setInputMode('file');
      setSelectedFile(file);
      setFileObjectUrl(URL.createObjectURL(file));
    },
    [fileObjectUrl]
  );

  const handleSelectSample = (sampleId: string) => {
    setErrorMsg(null);
    setResult(null);
    setEditedDataUrl(null);
    if (fileObjectUrl) {
      URL.revokeObjectURL(fileObjectUrl);
      setFileObjectUrl(null);
    }
    setSelectedFile(null);
    setImageUrl('');
    setSelectedSampleId(sampleId);
  };

  const handleUrlChange = (value: string) => {
    setImageUrl(value);
    setErrorMsg(null);
    if (value.trim()) {
      setSelectedSampleId(null);
      setSelectedFile(null);
      if (fileObjectUrl) {
        URL.revokeObjectURL(fileObjectUrl);
        setFileObjectUrl(null);
      }
    }
  };

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            handleSelectFile(blob);
            return;
          }
        }
      }
    },
    [handleSelectFile]
  );

  const handleProcess = async (overrideSampleId?: string) => {
    const sampleToRun = overrideSampleId ?? selectedSampleId;
    const trimmedUrl = imageUrl.trim();

    if (!selectedFile && !trimmedUrl && !sampleToRun) {
      setErrorMsg('Paste an image URL, upload a photo, or choose a sample first.');
      return;
    }

    setErrorMsg(null);
    setEditedDataUrl(null);
    setIsProcessing(true);
    setElapsedTick(0);

    try {
      let response: Response;

      if (selectedFile && !overrideSampleId) {
        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('model', model);
        formData.append('background', background);
        formData.append('edgeRefine', String(edgeRefine));
        formData.append('shadow', String(background === 'white' ? shadow : false));
        formData.append('sharpen', String(sharpen));
        formData.append('upscale', String(upscale));

        response = await fetch('/api/process', {
          method: 'POST',
          body: formData,
        });
      } else {
        response = await fetch('/api/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: sampleToRun ? undefined : trimmedUrl,
            sampleId: sampleToRun || undefined,
            model,
            background,
            edgeRefine,
            shadow: background === 'white' ? shadow : false,
            sharpen,
            upscale,
          }),
        });
      }

      const data = (await response.json()) as ProcessResult & { error?: string };
      if (!response.ok || !data.ok) {
        throw new Error(data.error || 'Could not process that image.');
      }

      setResult(data);
      setEditedDataUrl(null);
      setViewMode('split');

      const labelForHistory = overrideSampleId
        ? SAMPLES.find((s) => s.id === overrideSampleId)?.label || 'Sample'
        : sourceLabel;

      const origForHistory = overrideSampleId
        ? SAMPLES.find((s) => s.id === overrideSampleId)?.image || null
        : previewSourceUrl;

      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          label: labelForHistory,
          originalUrl: origForHistory,
          result: data,
          background,
          createdAt: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
        ...prev.slice(0, 7),
      ]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Processing failed. Please try again.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCopyResultUrl = async () => {
    if (!result?.url) return;
    try {
      await navigator.clipboard.writeText(result.url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleTriggerUpload = () => {
    setInputMode('file');
    fileInputRef.current?.click();
  };

  const handleRestoreHistory = (item: HistoryItem) => {
    setErrorMsg(null);
    setResult(item.result);
    setEditedDataUrl(null);
    setBackground(item.background);
    setViewMode('split');
    const studioEl = document.getElementById('studio');
    studioEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCommitEdit = useCallback((compositeUrl: string) => {
    setEditedDataUrl(compositeUrl);
  }, []);

  const activeOutputUrl = editedDataUrl || result?.data_url || null;

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-zinc-900" onPaste={handlePaste}>
      <StudioHeader onUploadClick={handleTriggerUpload} />

      <main className="mx-auto max-w-[1360px] px-6 pt-10 pb-20 space-y-14">
        <section id="studio" className="scroll-mt-24 space-y-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-2">
              <h1
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900"
                style={{ textWrap: 'balance' }}
              >
                Studio-grade white backgrounds in seconds.
              </h1>
              <p className="text-sm sm:text-base leading-relaxed text-zinc-600">
                Paste a direct public image URL or upload a product shot to isolate the subject, add a grounded contact shadow on pure white, sharpen details, and export ready-to-list assets.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-zinc-500 whitespace-nowrap">
              <span>Max 12 MB</span>
              <span aria-hidden="true">·</span>
              <span>Up to 1,600 px inference</span>
              <span aria-hidden="true">·</span>
              <span>JPEG Q92 or Alpha PNG</span>
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch"
          >
            {/* Left Control Rail */}
            <div className="lg:col-span-4 rounded-xl border border-zinc-200 bg-white p-5 flex flex-col justify-between gap-6">
              <div className="space-y-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800">
                      Source Image
                    </span>
                    <div
                      role="tablist"
                      aria-label="Input source method"
                      className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 p-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={inputMode === 'url'}
                        onClick={() => setInputMode('url')}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          inputMode === 'url'
                            ? 'bg-white text-zinc-900 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        Image URL
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={inputMode === 'file'}
                        onClick={() => setInputMode('file')}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          inputMode === 'file'
                            ? 'bg-white text-zinc-900 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        Upload File
                      </button>
                    </div>
                  </div>

                  {inputMode === 'url' ? (
                    <div className="space-y-2">
                      <div className="relative flex items-center">
                        <Link2
                          className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-400"
                          aria-hidden="true"
                        />
                        <input
                          type="url"
                          value={imageUrl}
                          onChange={(e) => handleUrlChange(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleProcess();
                            }
                          }}
                          placeholder="https://example.com/product.jpg"
                          aria-label="Public image URL"
                          className="h-10 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-9 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
                        />
                        {imageUrl && (
                          <button
                            type="button"
                            onClick={() => handleUrlChange('')}
                            aria-label="Clear URL"
                            className="absolute right-2.5 rounded p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500">
                        Paste a direct HTTP(S) image link, or paste an image from your clipboard.
                      </p>
                    </div>
                  ) : (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(true);
                      }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOver(false);
                        const dropped = e.dataTransfer.files?.[0];
                        if (dropped) handleSelectFile(dropped);
                      }}
                      className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
                        dragOver
                          ? 'border-blue-600 bg-blue-50/50'
                          : 'border-zinc-300 bg-zinc-50/60 hover:border-zinc-400'
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) =>
                          handleSelectFile(e.target.files?.[0] || null)
                        }
                        className="sr-only"
                        aria-label="Upload product image"
                      />
                      {selectedFile ? (
                        <div className="flex items-center justify-between gap-3 text-left">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-zinc-900">
                              {selectedFile.name}
                            </p>
                            <p className="font-mono text-[11px] text-zinc-500 tabular-nums mt-0.5">
                              {formatBytes(selectedFile.size)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectFile(null)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex w-full flex-col items-center gap-1.5 py-2 cursor-pointer"
                        >
                          <Upload
                            className="h-5 w-5 text-zinc-500"
                            aria-hidden="true"
                          />
                          <span className="text-xs font-medium text-zinc-800">
                            Drop product image or click to browse
                          </span>
                          <span className="text-[11px] text-zinc-500">
                            PNG, JPEG, or WebP up to 12 MB
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Sample Product Presets */}
                <div className="border-t border-zinc-100 pt-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-800">
                      Sample Studio Frames
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      Click to preview
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {SAMPLES.map((sample) => {
                      const active = selectedSampleId === sample.id;
                      return (
                        <button
                          key={sample.id}
                          type="button"
                          onClick={() => handleSelectSample(sample.id)}
                          className={`group flex items-center gap-2.5 rounded-lg border p-1.5 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-blue-600 bg-blue-50/40'
                              : 'border-zinc-200 bg-white hover:border-zinc-300'
                          }`}
                        >
                          <div className="h-10 w-12 shrink-0 overflow-hidden rounded bg-zinc-100">
                            <img
                              src={sample.image}
                              alt={sample.label}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-zinc-900">
                              {sample.label}
                            </p>
                            <p className="truncate text-[11px] text-zinc-500">
                              {sample.category}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Studio Settings */}
                <div className="border-t border-zinc-100 pt-4 space-y-4">
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-zinc-800">
                      Segmentation Model
                    </span>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1">
                      {(
                        [
                          { id: 'small', label: 'Fast' },
                          { id: 'medium', label: 'Balanced' },
                          { id: 'large', label: 'Precision' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setModel(opt.id)}
                          className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            model === opt.id
                              ? 'bg-white text-zinc-900 shadow-xs'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-zinc-800">
                      Output Surface
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1">
                      <button
                        type="button"
                        onClick={() => setBackground('white')}
                        className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          background === 'white'
                            ? 'bg-white text-zinc-900 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        Pure White (#FFFFFF)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBackground('transparent')}
                        className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          background === 'transparent'
                            ? 'bg-white text-zinc-900 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        Transparent PNG
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                      <span className="text-zinc-700 font-medium">
                        Crisp edge & hole cleanup
                      </span>
                      <input
                        type="checkbox"
                        checked={edgeRefine}
                        onChange={(e) => setEdgeRefine(e.target.checked)}
                        className="h-4 w-4 rounded border-zinc-300 accent-blue-600 cursor-pointer"
                      />
                    </label>

                    <label
                      className={`flex items-center justify-between gap-3 text-xs ${
                        background === 'transparent'
                          ? 'opacity-45 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <span className="text-zinc-700 font-medium">
                        Soft contact shadow
                      </span>
                      <input
                        type="checkbox"
                        checked={background === 'white' && shadow}
                        disabled={background === 'transparent'}
                        onChange={(e) => setShadow(e.target.checked)}
                        className="h-4 w-4 rounded border-zinc-300 accent-blue-600 cursor-pointer"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                      <span className="text-zinc-700 font-medium">
                        Crisp detail sharpening
                      </span>
                      <input
                        type="checkbox"
                        checked={sharpen}
                        onChange={(e) => setSharpen(e.target.checked)}
                        className="h-4 w-4 rounded border-zinc-300 accent-blue-600 cursor-pointer"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                      <span className="text-zinc-700 font-medium">
                        2× Lanczos upscale
                      </span>
                      <input
                        type="checkbox"
                        checked={upscale}
                        onChange={(e) => setUpscale(e.target.checked)}
                        className="h-4 w-4 rounded border-zinc-300 accent-blue-600 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-zinc-100">
                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => handleProcess()}
                  disabled={isProcessing}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {isProcessing
                    ? `Processing (${elapsedTick.toFixed(1)}s)…`
                    : 'Remove background'}
                </button>
              </div>
            </div>

            {/* Right Proof Stage */}
            <div className="lg:col-span-8 rounded-xl border border-zinc-200 bg-white overflow-hidden flex flex-col">
              <CompareStage
                originalUrl={previewSourceUrl}
                processedUrl={activeOutputUrl}
                sourceDataUrl={result?.source_data_url ?? null}
                initialCutoutUrl={result?.cutout_data_url ?? null}
                background={background}
                shadow={shadow}
                isProcessing={isProcessing}
                elapsedTick={elapsedTick}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                onCommitEdit={handleCommitEdit}
                sourceLabel={sourceLabel}
              />

              <div className="border-t border-zinc-200 bg-zinc-50/70 px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
                {result && activeOutputUrl ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 font-mono tabular-nums">
                      <span className="font-sans font-semibold text-emerald-700">
                        {editedDataUrl ? 'Brush Refined' : 'Ready'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{result.elapsed_seconds.toFixed(2)}s</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {result.width}×{result.height}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(result.size_bytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {result.hosted === 'imgbb' ? 'ImgBB Hosted' : 'Studio Hosted'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleCopyResultUrl}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedLink ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 text-emerald-600"
                              aria-hidden="true"
                            />
                            <span>Copied URL</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy URL</span>
                          </>
                        )}
                      </button>

                      <a
                        href={result.display_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Open</span>
                      </a>

                      <a
                        href={activeOutputUrl}
                        download={
                          result.mime_type === 'image/png'
                            ? 'whitestudio-cutout.png'
                            : 'whitestudio-cutout.jpg'
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 text-xs font-medium text-white hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Download {result.mime_type === 'image/png' ? 'PNG' : 'JPEG'}
                        </span>
                      </a>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center justify-between w-full gap-2 text-xs text-zinc-500">
                    <span>
                      Output preview and download links appear here after processing.
                    </span>
                    <span className="font-mono tabular-nums">
                      Model: {model} · Edge cap: 1,600 px
                    </span>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </section>

        {/* Session Recent Cuts */}
        <section id="history" className="scroll-mt-24 border-t border-zinc-200 pt-10">
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900">
                Recent Cuts
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Processed outputs from this studio session — click any frame to reopen
              </p>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                className="text-xs font-medium text-zinc-500 hover:text-zinc-900 transition-colors whitespace-nowrap cursor-pointer"
              >
                Clear Session
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-300 bg-white/70 px-6 py-8 text-center">
              <p className="text-sm font-medium text-zinc-700">
                No cutouts processed in this session yet
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                Click Remove background on the selected sample above to verify your first studio output.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleRestoreHistory(item)}
                  className="group rounded-xl border border-zinc-200 bg-white overflow-hidden text-left transition-colors hover:border-zinc-400 cursor-pointer"
                >
                  <div
                    className={`relative h-40 w-full flex items-center justify-center p-3 border-b border-zinc-100 ${
                      item.background === 'transparent'
                        ? 'checker-surface'
                        : 'bg-white'
                    }`}
                  >
                    <img
                      src={item.result.data_url}
                      alt={item.label}
                      referrerPolicy="no-referrer"
                      className="max-h-full w-auto max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  </div>
                  <div className="p-3.5 space-y-1">
                    <p className="truncate text-xs font-semibold text-zinc-900">
                      {item.label}
                    </p>
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 font-mono tabular-nums">
                      <span>
                        {item.result.width}×{item.result.height}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.result.elapsed_seconds.toFixed(2)}s</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.createdAt}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <ApiConsoleSection />
      </main>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-zinc-500">
          <span>WhiteStudio — Product Photo Background Removal & REST API</span>
          <div className="flex items-center gap-5">
            <a href="#studio" className="hover:text-zinc-900 transition-colors">
              Studio
            </a>
            <a href="#api" className="hover:text-zinc-900 transition-colors">
              REST API
            </a>
            <a href="#specs" className="hover:text-zinc-900 transition-colors">
              Specifications
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
