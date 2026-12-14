import { useEffect, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Layers,
  Loader2,
  X,
} from 'lucide-react';
import type { LivePostItem } from '@/types';
import { formatDateTime } from '@/utils/format';

interface LivePostModalProps {
  post: LivePostItem | null;
  onClose: () => void;
  onSavePost: (postPk: string) => Promise<void>;
  isSaving?: boolean;
}

export function LivePostModal({
  post,
  onClose,
  onSavePost,
  isSaving = false,
}: LivePostModalProps) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [useDirectFallback, setUseDirectFallback] = useState(false);
  const [mediaError, setMediaError] = useState(false);

  useEffect(() => {
    setSlideIndex(0);
    setUseDirectFallback(false);
    setMediaError(false);
  }, [post?.post_pk]);

  useEffect(() => {
    setUseDirectFallback(false);
    setMediaError(false);
  }, [slideIndex]);

  useEffect(() => {
    if (!post) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && slideIndex > 0) setSlideIndex((i) => i - 1);
      if (e.key === 'ArrowRight' && slideIndex < post.resources.length - 1) {
        setSlideIndex((i) => i + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [post, slideIndex, onClose]);

  if (!post) return null;

  const activeResource = post.resources[slideIndex] ?? post.resources[0];
  const totalSlides = post.resources.length;
  const mediaSrc = activeResource
    ? useDirectFallback
      ? activeResource.media_url
      : activeResource.proxy_url
    : '';

  const sourceLabel =
    post.source_type === 'reel'
      ? 'Reel'
      : post.source_type === 'highlight'
        ? 'Destacada'
        : 'Publicación';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Vista previa de publicación de @${post.username}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-5xl h-[88vh] max-h-[800px] bg-[#0F1623] border border-slate-800 rounded-xl overflow-hidden flex flex-col lg:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left: Media / Carousel Slide */}
        <div className="relative flex-1 bg-black flex items-center justify-center min-h-[300px] overflow-hidden">
          {!activeResource || mediaError ? (
            <div className="flex flex-col items-center gap-2 text-slate-400 p-6 text-center">
              <ImageOff className="h-9 w-9 text-slate-600" />
              <span className="text-xs">No se pudo previsualizar este elemento.</span>
            </div>
          ) : activeResource.media_type === 'video' ? (
            <video
              key={activeResource.ig_media_id}
              src={mediaSrc}
              controls
              autoPlay
              playsInline
              onError={() => {
                if (!useDirectFallback) {
                  setUseDirectFallback(true);
                } else {
                  setMediaError(true);
                }
              }}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <img
              key={activeResource.ig_media_id}
              src={mediaSrc}
              alt={post.caption ?? `Publicación de @${post.username}`}
              referrerPolicy="no-referrer"
              onError={() => {
                if (!useDirectFallback) {
                  setUseDirectFallback(true);
                } else {
                  setMediaError(true);
                }
              }}
              className="max-h-full max-w-full object-contain select-none"
            />
          )}

          {totalSlides > 1 && (
            <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-lg bg-black/70 border border-white/10 px-2.5 py-1 text-xs font-medium text-white tabular-nums">
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {slideIndex + 1} / {totalSlides}
              </span>
            </div>
          )}

          {slideIndex > 0 && (
            <button
              type="button"
              onClick={() => setSlideIndex((i) => i - 1)}
              aria-label="Elemento anterior del carrusel"
              className="absolute left-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center hover:bg-black/85"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          {slideIndex < totalSlides - 1 && (
            <button
              type="button"
              onClick={() => setSlideIndex((i) => i + 1)}
              aria-label="Siguiente elemento del carrusel"
              className="absolute right-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center hover:bg-black/85"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Right: Caption & Save Action */}
        <aside className="w-full lg:w-88 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-800 flex flex-col justify-between bg-[#0F1623] max-h-[42vh] lg:max-h-none">
          <div className="p-5 space-y-4 overflow-y-auto thin-scrollbar">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-white truncate">
                  @{post.username}
                </h2>
                <div className="mt-1 text-xs text-slate-400 tabular-nums">
                  {sourceLabel} · {totalSlides} archivo{totalSlides === 1 ? '' : 's'} ·{' '}
                  {formatDateTime(post.taken_at)}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar vista previa"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-white hover:bg-[#161F30] shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {post.caption ? (
              <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
                {post.caption}
              </p>
            ) : (
              <p className="text-xs text-slate-500">Sin descripción.</p>
            )}
          </div>

          <div className="p-4 border-t border-slate-800 bg-[#0D1320]">
            <button
              type="button"
              disabled={post.already_saved || isSaving}
              onClick={() => void onSavePost(post.post_pk)}
              className={`w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors ${
                post.already_saved
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 cursor-default'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-60'
              }`}
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Guardando en servidor...</span>
                </>
              ) : post.already_saved ? (
                <>
                  <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Guardado en servidor</span>
                </>
              ) : (
                <>
                  <Bookmark className="h-4 w-4" aria-hidden="true" />
                  <span>
                    Guardar {totalSlides > 1 ? `los ${totalSlides} archivos` : 'en servidor'}
                  </span>
                </>
              )}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
