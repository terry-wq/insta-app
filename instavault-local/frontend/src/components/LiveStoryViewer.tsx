import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Play,
  X,
} from 'lucide-react';
import type { LiveFollowingUser, LiveStoryItem } from '@/types';
import { formatRelativeDate } from '@/utils/format';

interface LiveStoryViewerProps {
  user: LiveFollowingUser;
  stories: LiveStoryItem[];
  isLoading: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSaveStory: (userPk: string, storyPk: string) => Promise<void>;
  savingStoryPk: string | null;
}

export function LiveStoryViewer({
  user,
  stories,
  isLoading,
  errorMessage,
  onClose,
  onSaveStory,
  savingStoryPk,
}: LiveStoryViewerProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [useDirectFallback, setUseDirectFallback] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setIndex(0);
    setProgress(0);
    setPaused(false);
    setUseDirectFallback(false);
  }, [user.ig_user_id]);

  const activeStory = stories[index] ?? null;

  useEffect(() => {
    setProgress(0);
    setUseDirectFallback(false);
  }, [activeStory?.story_pk]);

  const goNext = () => {
    if (index < stories.length - 1) {
      setIndex((i) => i + 1);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    if (index > 0) {
      setIndex((i) => i - 1);
    }
  };

  // Auto-advance timer for photo stories
  useEffect(() => {
    if (!activeStory || activeStory.media_type === 'video' || paused) return;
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
  }, [activeStory?.story_pk, activeStory?.media_type, paused, index, stories.length]);

  useEffect(() => {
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
  }, [index, stories.length]);

  useEffect(() => {
    if (!videoRef.current) return;
    if (paused) {
      videoRef.current.pause();
    } else {
      void videoRef.current.play().catch(() => {});
    }
  }, [paused, activeStory?.story_pk]);

  const mediaSrc = activeStory
    ? useDirectFallback
      ? activeStory.media_url
      : activeStory.proxy_url
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Historias en vivo de @${user.username}`}
      className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex items-center justify-center p-2 sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[460px] h-[88vh] max-h-[840px] bg-[#0B0F19] border border-slate-800 rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Progress Bars + User Header */}
        <div className="relative z-20 p-3.5 bg-gradient-to-b from-black/80 via-black/45 to-transparent space-y-3">
          {stories.length > 0 && (
            <div className="flex items-center gap-1.5">
              {stories.map((st, idx) => {
                const widthPct = idx < index ? 100 : idx === index ? progress : 0;
                return (
                  <div
                    key={st.story_pk}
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
                {user.profile_pic_url ? (
                  <img
                    src={`/api/v1/live/proxy?url=${encodeURIComponent(user.profile_pic_url)}`}
                    alt={user.username}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-xs font-semibold uppercase text-slate-300">
                    {user.username.slice(0, 2)}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">@{user.username}</div>
                {activeStory && (
                  <div className="text-xs text-slate-300 tabular-nums">
                    {formatRelativeDate(activeStory.taken_at)} · {index + 1}/{stories.length}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {activeStory && (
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
              <span className="text-sm">Consultando historias en vivo...</span>
            </div>
          ) : errorMessage ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm text-rose-400">{errorMessage}</p>
            </div>
          ) : !activeStory ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm text-slate-300">
                @{user.username} no tiene historias activas en este momento.
              </p>
            </div>
          ) : activeStory.media_type === 'video' ? (
            <video
              ref={videoRef}
              key={activeStory.story_pk}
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
              key={activeStory.story_pk}
              src={mediaSrc}
              alt={`Historia de @${user.username}`}
              referrerPolicy="no-referrer"
              onError={() => {
                if (!useDirectFallback) setUseDirectFallback(true);
              }}
              className="h-full w-full object-contain select-none"
            />
          )}

          {/* Tap/Click Prev & Next Navigation Zones */}
          {activeStory && (
            <>
              <button
                type="button"
                onClick={goPrev}
                disabled={index === 0}
                aria-label="Historia anterior"
                className="absolute inset-y-0 left-0 w-1/4 z-10 flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition-opacity disabled:pointer-events-none"
              >
                <span className="h-9 w-9 rounded-full bg-black/50 text-white flex items-center justify-center">
                  <ChevronLeft className="h-5 w-5" />
                </span>
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Siguiente historia"
                className="absolute inset-y-0 right-0 w-1/4 z-10 flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition-opacity"
              >
                <span className="h-9 w-9 rounded-full bg-black/50 text-white flex items-center justify-center">
                  <ChevronRight className="h-5 w-5" />
                </span>
              </button>
            </>
          )}
        </div>

        {/* Bottom Action Bar: Save to Server */}
        {activeStory && (
          <div className="relative z-20 p-4 bg-gradient-to-t from-black/90 via-black/75 to-transparent flex items-center justify-between gap-3 border-t border-white/10">
            <div className="text-xs text-slate-300">
              {activeStory.media_type === 'video' ? 'Video' : 'Foto'} temporal en vivo
            </div>

            <button
              type="button"
              disabled={activeStory.already_saved || savingStoryPk === activeStory.story_pk}
              onClick={() => void onSaveStory(activeStory.user_pk, activeStory.story_pk)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeStory.already_saved
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 cursor-default'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-60'
              }`}
            >
              {savingStoryPk === activeStory.story_pk ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Guardando...</span>
                </>
              ) : activeStory.already_saved ? (
                <>
                  <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Guardado en servidor</span>
                </>
              ) : (
                <>
                  <Bookmark className="h-4 w-4" aria-hidden="true" />
                  <span>Guardar en servidor</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
