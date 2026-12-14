import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  ImageOff,
  Trash2,
  X,
} from 'lucide-react';
import type { MediaItem } from '@/types';
import { formatBytes, formatDateTime } from '@/utils/format';

interface MediaModalProps {
  item: MediaItem | null;
  hasPrev: boolean;
  hasNext: boolean;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleFavorite: (id: number) => void;
  onDelete: (id: number) => Promise<void>;
  isDeleting?: boolean;
}

export function MediaModal({
  item,
  hasPrev,
  hasNext,
  onClose,
  onPrev,
  onNext,
  onToggleFavorite,
  onDelete,
  isDeleting = false,
}: MediaModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mediaError, setMediaError] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setMediaError(false);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && hasPrev) onPrev();
      if (e.key === 'ArrowRight' && hasNext) onNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, hasPrev, hasNext, onClose, onPrev, onNext]);

  if (!item) return null;

  const sourceLabel =
    item.source_type === 'story'
      ? 'Historia'
      : item.source_type === 'highlight'
        ? 'Destacada'
        : item.source_type === 'reel'
          ? 'Reel'
          : 'Publicación';

  const handleConfirmDelete = async () => {
    await onDelete(item.id);
    setConfirmDelete(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Visor de contenido de @${item.username}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-6xl h-[90vh] max-h-[820px] bg-[#0F1623] border border-slate-800 rounded-xl overflow-hidden flex flex-col lg:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left: Media Canvas */}
        <div className="relative flex-1 bg-black flex items-center justify-center min-h-[320px] overflow-hidden">
          {mediaError ? (
            <div className="flex flex-col items-center gap-3 text-slate-400 p-6 text-center">
              <ImageOff className="h-10 w-10 text-slate-600" />
              <p className="text-sm">No se pudo cargar el archivo desde el servidor.</p>
            </div>
          ) : item.media_type === 'video' ? (
            <video
              key={item.id}
              src={item.file_url}
              controls
              autoPlay
              playsInline
              onError={() => setMediaError(true)}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <img
              key={item.id}
              src={item.file_url}
              alt={item.caption ?? `Contenido de @${item.username}`}
              referrerPolicy="no-referrer"
              onError={() => setMediaError(true)}
              className="max-h-full max-w-full object-contain select-none"
            />
          )}

          {hasPrev && (
            <button
              type="button"
              onClick={onPrev}
              aria-label="Anterior"
              className="absolute left-3 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-black/60 border border-white/15 text-white flex items-center justify-center hover:bg-black/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          {hasNext && (
            <button
              type="button"
              onClick={onNext}
              aria-label="Siguiente"
              className="absolute right-3 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-black/60 border border-white/15 text-white flex items-center justify-center hover:bg-black/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Right: Metadata & Actions Panel */}
        <aside className="w-full lg:w-88 xl:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-800 flex flex-col justify-between bg-[#0F1623] max-h-[42vh] lg:max-h-none">
          <div className="p-5 space-y-4 overflow-y-auto thin-scrollbar">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-white truncate">
                  @{item.username}
                </h2>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                  <span>{sourceLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.media_type === 'video' ? 'Video' : 'Foto'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatBytes(item.file_size_bytes)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar visor"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-white hover:bg-[#161F30] shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {item.caption && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-400">Descripción</div>
                <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
                  {item.caption}
                </p>
              </div>
            )}

            <dl className="space-y-2.5 text-xs pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-400">Publicado</dt>
                <dd className="text-slate-200 tabular-nums">{formatDateTime(item.taken_at)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-400">Archivado</dt>
                <dd className="text-slate-200 tabular-nums">{formatDateTime(item.downloaded_at)}</dd>
              </div>
              <div className="flex items-start justify-between gap-2">
                <dt className="text-slate-400 shrink-0">Ruta local</dt>
                <dd className="text-slate-300 font-mono text-[11px] text-right break-all">
                  {item.file_rel_path}
                </dd>
              </div>
            </dl>
          </div>

          <div className="p-4 border-t border-slate-800 space-y-3 bg-[#0D1320]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleFavorite(item.id)}
                className={`flex-1 inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold border transition-colors whitespace-nowrap ${
                  item.is_favorite
                    ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                    : 'bg-[#161F30] border-slate-700 text-slate-200 hover:border-slate-600'
                }`}
              >
                <Heart
                  className={`h-4 w-4 ${item.is_favorite ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
                <span>{item.is_favorite ? 'En favoritos' : 'Favorito'}</span>
              </button>

              <a
                href={item.file_url}
                download
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold bg-[#161F30] border border-slate-700 text-slate-200 hover:border-slate-600 transition-colors whitespace-nowrap"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Descargar</span>
              </a>
            </div>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-rose-400 border border-rose-900/60 hover:bg-rose-950/50 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Eliminar del disco y BD</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  disabled={isDeleting}
                  className="flex-1 rounded-lg px-3 py-2 text-xs font-medium bg-slate-800 text-slate-300 hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDelete()}
                  disabled={isDeleting}
                  className="flex-1 rounded-lg px-3 py-2 text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {isDeleting ? 'Eliminando...' : 'Confirmar borrado'}
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
