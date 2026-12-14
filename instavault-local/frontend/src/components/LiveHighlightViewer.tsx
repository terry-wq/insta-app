import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  Pause,
  Play,
  X,
} from 'lucide-react';
import type { LiveHighlightDetail, LiveHighlightSummary } from '@/types';
import { formatRelativeDate } from '@/utils/format';

interface LiveHighlightViewerProps {
  highlightSummary: LiveHighlightSummary | null;
  detail: LiveHighlightDetail | null | undefined;
  isLoading: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSaveHighlight: (highlightPk: string, storyPk?: string) => Promise<void>;
  savingAction: 'single' | 'all' | null;
}

export function LiveHighlightViewer({
  highlightSummary,
  detail,
  isLoading,
  errorMessage,
  onClose,
  onSaveHighlight,
  savingAction,
}: LiveHighlightViewerProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [useDirectFallback, setUseDirectFallback] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const items = detail?.items ?? [];
  const activeItem = items[index] ?? null;

  useEffect(() => {
    setIndex(0);
    setProgress(0);
    setPaused(false);
    setUseDirectFallback(false);
    setCoverFailed(false);
  }, [highlightSummary?.highlight_pk]);

  useEffect(() => {
    setProgress(0);
    setUseDirectFallback(false);
  }, [activeItem?.story_pk]);

  const goNext = useCallback(() => {
    if (index < items.length - 1) {
      setIndex((i) => i + 1);
    } else {
      onClose();
    }
  }, [index, items.length, onClose]);

  const goPrev = useCallback(() => {
    if (index > 0) {
      setIndex((i) => i - 1);
    }
  }, [index]);

  // Auto-advance timer for photo slides
  useEffect(() => {
    if (!highlightSummary || !activeItem || activeItem.media_type === 'video' || paused) return;
    const durationMs = 6000;
    const intervalMs = 50;
    const step = (intervalMs / durationMs) * 100;

    const timer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev + step >= 100) {
          window.clearInterval(timer);
          goNext();
          return 100;
        }
        return prev + step;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [highlightSummary, activeItem, paused, goNext]);

  useEffect(() => {
    if (!highlightSummary) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
      if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [highlightSummary, onClose, goNext, goPrev]);

  useEffect(() => {
    if (!videoRef.current) return;
    if (paused) {
      videoRef.current.pause();
    } else {
      void videoRef.current.play().catch(() => {});
    }
  }, [paused, activeItem?.story_pk]);

  if (!highlightSummary) return null;

  const title = detail?.title || highlightSummary.title || 'Destacada';
  const username = detail?.username || highlightSummary.username;
  const mediaSrc = activeItem
    ? useDirectFallback
      ? activeItem.media_url
      : activeItem.proxy_url
    : '';
  const allSaved = detail?.all_saved ?? false;
  const isBusy = savingAction !== null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Destacada ${title} de @${username}`}
      className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex items-center justify-center p-2 sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[460px] h-[88vh] max-h-[840px] bg-[#0B0F19] border border-slate-800 rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Segmented Progress + Highlight Header */}
        <div className="relative z-20 p-3.5 bg-gradient-to-b from-black/80 via-black/45 to-transparent space-y-3">
          {items.length > 0 && (
            <div className="flex items-center gap-1.5">
              {items.map((item, idx) => {
                const widthPct = idx < index ? 100 : idx === index ? progress : 0;
                return (
                  <div
                    key={item.story_pk}
                    className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden"
                  >
                    <div
                      className="h-full bg-white transition-all duration-75"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-full bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                {highlightSummary.proxy_cover_url && !coverFailed ? (
                  <img
                    src={highlightSummary.proxy_cover_url}
                    alt={title}
                    referrerPolicy="no-referrer"
                    onError={() => setCoverFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Layers className="h-4 w-4 text-amber-400" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{title}</div>
                <div className="text-xs text-slate-300 tabular-nums truncate">
                  @{username}
                  {activeItem
                    ? ` · ${formatRelativeDate(activeItem.taken_at)} · ${index + 1}/${items.length}`
                    : ''}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {activeItem && (
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  aria-label={paused ? 'Reanudar' : 'Pausar'}
                  className="h-9 w-9 rounded-lg bg-black/40 text-white flex items-center justify-center hover:bg-black/70"
                >
                  {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="h-9 w-9 rounded-lg bg-black/40 text-white flex items-center justify-center hover:bg-black/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Media Viewport */}
        <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
          {isLoading ? (
            <div className="flex flex-col items-center gap-3 text-slate-300">
              <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
              <span className="text-sm">Cargando historia destacada...</span>
            </div>
          ) : errorMessage ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm text-rose-400">{errorMessage}</p>
            </div>
          ) : !activeItem ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm text-slate-300">
                Esta destacada no tiene elementos disponibles en este momento.
              </p>
            </div>
          ) : activeItem.media_type === 'video' ? (
            <video
              ref={videoRef}
              key={activeItem.story_pk}
              src={mediaSrc}
              autoPlay
              playsInline
              onError={() => {
                if (!useDirectFallback) setUseDirectFallback(true);
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration > 0) {
                  setProgress((v.currentTime / v.duration) * 100);
                }
              }}
              onEnded={goNext}
              className="h-full w-full object-contain"
            />
          ) : (
            <img
              key={activeItem.story_pk}
              src={mediaSrc}
              alt={`${title} · elemento ${index + 1}`}
              referrerPolicy="no-referrer"
              onError={() => {
                if (!useDirectFallback) setUseDirectFallback(true);
              }}
              className="h-full w-full object-contain select-none"
            />
          )}

          {activeItem && (
            <>
              <button
                type="button"
                onClick={goPrev}
                disabled={index === 0}
                aria-label="Elemento anterior"
                className="absolute inset-y-0 left-0 w-1/4 z-10 flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition-opacity disabled:pointer-events-none"
              >
                <span className="h-9 w-9 rounded-full bg-black/50 text-white flex items-center justify-center">
                  <ChevronLeft className="h-5 w-5" />
                </span>
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Siguiente elemento"
                className="absolute inset-y-0 right-0 w-1/4 z-10 flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition-opacity"
              >
                <span className="h-9 w-9 rounded-full bg-black/50 text-white flex items-center justify-center">
                  <ChevronRight className="h-5 w-5" />
                </span>
              </button>
            </>
          )}
        </div>

        {/* Bottom Action Bar: Save Current Slide OR Full Highlight Album */}
        {activeItem && (
          <div className="relative z-20 p-3.5 bg-gradient-to-t from-black/95 via-black/85 to-black/60 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={activeItem.already_saved || isBusy}
              onClick={() =>
                void onSaveHighlight(highlightSummary.highlight_pk, activeItem.story_pk)
              }
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeItem.already_saved
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 cursor-default'
                  : 'bg-[#161F30] border border-slate-700 text-slate-100 hover:bg-slate-800 disabled:opacity-60'
              }`}
            >
              {savingAction === 'single' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Guardando...</span>
                </>
              ) : activeItem.already_saved ? (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Guardado</span>
                </>
              ) : (
                <>
                  <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Guardar elemento</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={allSaved || isBusy}
              onClick={() => void onSaveHighlight(highlightSummary.highlight_pk)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                allSaved
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 cursor-default'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-60'
              }`}
            >
              {savingAction === 'all' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Guardando todo...</span>
                </>
              ) : allSaved ? (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Todo guardado ({items.length})</span>
                </>
              ) : (
                <>
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Guardar toda la destacada ({items.length})</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
