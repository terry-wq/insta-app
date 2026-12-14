import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Heart,
  ImageOff,
  Play,
  RotateCcw,
  Search,
  Terminal,
} from 'lucide-react';
import { LogConsole } from '@/components/LogConsole';
import { MediaModal } from '@/components/MediaModal';
import { StoryBar } from '@/components/StoryBar';
import { useBotStatus } from '@/hooks/useBot';
import {
  useDeleteMedia,
  useMediaList,
  useMediaStats,
  useToggleFavorite,
  useTrackedUsers,
} from '@/hooks/useMedia';
import type { MediaFileType, MediaFilterParams, MediaItem, MediaSourceType } from '@/types';
import { formatBytes, formatDateTime, formatRelativeDate } from '@/utils/format';

function MediaThumbnail({ item }: { item: MediaItem }) {
  const [errored, setErrored] = useState(false);

  if (errored) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center bg-[#11192A] text-slate-500 p-4 text-center">
        <ImageOff className="h-6 w-6 mb-1.5" />
        <span className="text-[11px] truncate max-w-full">@{item.username}</span>
      </div>
    );
  }

  if (item.media_type === 'video') {
    return (
      <video
        src={item.file_url}
        muted
        playsInline
        preload="metadata"
        onError={() => setErrored(true)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    );
  }

  return (
    <img
      src={item.file_url}
      alt={item.caption ?? `Contenido de @${item.username}`}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
}

export function DashboardPage() {
  const [selectedUsername, setSelectedUsername] = useState('');
  const [sourceType, setSourceType] = useState<MediaSourceType | ''>('');
  const [mediaType, setMediaType] = useState<MediaFileType | ''>('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [showConsole, setShowConsole] = useState(false);
  const [activeMediaId, setActiveMediaId] = useState<number | null>(null);

  const filters: MediaFilterParams = useMemo(
    () => ({
      username: selectedUsername || undefined,
      source_type: sourceType,
      media_type: mediaType,
      favorites_only: favoritesOnly,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
      search: search || undefined,
      page,
      page_size: 36,
    }),
    [selectedUsername, sourceType, mediaType, favoritesOnly, dateFrom, dateTo, search, page]
  );

  const { data: stats } = useMediaStats();
  const { data: users = [], isLoading: loadingUsers } = useTrackedUsers();
  const { data: mediaData, isLoading: loadingMedia } = useMediaList(filters);
  const { data: botStatus } = useBotStatus();
  const toggleFav = useToggleFavorite();
  const deleteMedia = useDeleteMedia();

  const items = mediaData?.items ?? [];
  const activeIndex = items.findIndex((i) => i.id === activeMediaId);
  const activeItem = activeIndex >= 0 ? items[activeIndex] : null;

  const hasActiveFilters = Boolean(
    selectedUsername || sourceType || mediaType || favoritesOnly || dateFrom || dateTo || search
  );

  const resetFilters = () => {
    setSelectedUsername('');
    setSourceType('');
    setMediaType('');
    setFavoritesOnly(false);
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setPage(1);
  };

  const handleDelete = async (id: number) => {
    await deleteMedia.mutateAsync(id);
    if (activeIndex >= 0 && items.length > 1) {
      const nextItem = items[activeIndex + 1] ?? items[activeIndex - 1];
      setActiveMediaId(nextItem ? nextItem.id : null);
    } else {
      setActiveMediaId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Stats Strip */}
      <section
        aria-label="Resumen del archivo"
        className="grid grid-cols-2 lg:grid-cols-4 border border-slate-800/80 rounded-xl bg-[#0F1623] divide-y lg:divide-y-0 lg:divide-x divide-slate-800/80"
      >
        <div className="p-4">
          <div className="text-xs text-slate-400">Elementos archivados</div>
          <div className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
            {stats?.total_items ?? 0}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {(stats?.stories_count ?? 0) + (stats?.highlights_count ?? 0)} historias/destacadas · {(stats?.posts_count ?? 0) + (stats?.reels_count ?? 0)} posts/reels
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-400">Cuentas con archivo</div>
          <div className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
            {stats?.tracked_users_count ?? 0}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {stats?.favorites_count ?? 0} favoritos marcados
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-400">Almacenamiento en disco</div>
          <div className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
            {formatBytes(stats?.storage_usage_bytes ?? 0)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono truncate">storage/media</div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-400">Automatización</div>
          <div className="mt-1 font-display text-lg font-semibold text-white">
            {botStatus?.is_running
              ? 'Sincronizando ahora'
              : botStatus?.bot_enabled
                ? 'Programada'
                : 'Manual'}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums truncate">
            {botStatus?.next_run_at
              ? `Próx: ${formatDateTime(botStatus.next_run_at)}`
              : botStatus?.last_run_at
                ? `Última: ${formatRelativeDate(botStatus.last_run_at)}`
                : 'Sin ejecuciones previas'}
          </div>
        </div>
      </section>

      {/* Horizontal Stories / Tracked Users Bar */}
      <StoryBar
        users={users}
        selectedUsername={selectedUsername}
        onSelectUser={(uname) => {
          setSelectedUsername(uname);
          setPage(1);
        }}
        isLoading={loadingUsers}
      />

      {/* Filter Toolbar */}
      <section aria-label="Filtros de galería" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Source Type Segmented Control */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0F1623] border border-slate-800">
              {(
                [
                  { value: '', label: 'Todo' },
                  { value: 'story', label: 'Historias' },
                  { value: 'highlight', label: 'Destacadas' },
                  { value: 'post', label: 'Posts' },
                  { value: 'reel', label: 'Reels' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setSourceType(opt.value);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    sourceType === opt.value
                      ? 'bg-[#161F30] text-white border border-slate-700/70'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Media File Type Segmented Control */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0F1623] border border-slate-800">
              {(
                [
                  { value: '', label: 'Fotos y videos' },
                  { value: 'photo', label: 'Fotos' },
                  { value: 'video', label: 'Videos' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setMediaType(opt.value);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    mediaType === opt.value
                      ? 'bg-[#161F30] text-white border border-slate-700/70'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setFavoritesOnly((f) => !f);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                favoritesOnly
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-[#0F1623] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
              <span>Favoritos</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowConsole((s) => !s)}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                showConsole
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#0F1623] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>{showConsole ? 'Ocultar logs' : 'Logs en vivo'}</span>
            </button>
          </div>
        </div>

        {/* Search + Date Filters Row */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por usuario o texto..."
              className="w-full rounded-lg border border-slate-800 bg-[#0F1623] pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <label htmlFor="date-from" className="sr-only">
              Desde
            </label>
            <input
              id="date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-800 bg-[#0F1623] px-2.5 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            />
            <span aria-hidden="true">—</span>
            <label htmlFor="date-to" className="sr-only">
              Hasta
            </label>
            <input
              id="date-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-800 bg-[#0F1623] px-2.5 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 border border-slate-800 bg-[#0F1623] hover:text-white whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Limpiar filtros</span>
            </button>
          )}
        </div>
      </section>

      {showConsole && <LogConsole />}

      {/* Media Grid */}
      {loadingMedia ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[3/4] rounded-xl bg-[#0F1623] border border-slate-800 animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-12 text-center space-y-3">
          <Film className="h-9 w-9 text-slate-600 mx-auto" />
          <h2 className="font-display text-base font-semibold text-white">
            {hasActiveFilters
              ? 'No hay archivos que coincidan con los filtros'
              : 'Tu archivo local aún está vacío'}
          </h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            {hasActiveFilters
              ? 'Prueba ajustando las fechas, el usuario o el tipo de contenido.'
              : 'Conecta tu cuenta bot de Instagram en Configuración y ejecuta la primera descarga o guarda historias desde el Modo En Vivo.'}
          </p>
          <div className="pt-2">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
              >
                Restablecer filtros
              </button>
            ) : (
              <Link
                to="/settings"
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                Configurar cuenta bot
              </Link>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
            {items.map((item) => {
              const sourceLabel =
                item.source_type === 'story'
                  ? 'Historia'
                  : item.source_type === 'highlight'
                    ? 'Destacada'
                    : item.source_type === 'reel'
                      ? 'Reel'
                      : 'Post';
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveMediaId(item.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveMediaId(item.id);
                    }
                  }}
                  className="group relative aspect-[3/4] rounded-xl overflow-hidden bg-[#0F1623] border border-slate-800/80 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                >
                  <MediaThumbnail item={item} />

                  {/* Top overlay controls */}
                  <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                    {item.media_type === 'video' ? (
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white">
                        <Play className="h-3.5 w-3.5 fill-current" />
                      </span>
                    ) : (
                      <span />
                    )}

                    <button
                      type="button"
                      aria-label={
                        item.is_favorite ? 'Quitar de favoritos' : 'Marcar como favorito'
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFav.mutate(item.id);
                      }}
                      className={`pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                        item.is_favorite
                          ? 'bg-rose-600/90 text-white'
                          : 'bg-black/55 text-white/80 opacity-0 group-hover:opacity-100 hover:bg-black/80'
                      }`}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${item.is_favorite ? 'fill-current' : ''}`}
                      />
                    </button>
                  </div>

                  {/* Measured bottom contrast scrim */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pt-8 pb-2.5">
                    <div className="text-xs font-semibold text-white truncate">
                      @{item.username}
                    </div>
                    <div className="text-[11px] text-slate-300 tabular-nums truncate">
                      {sourceLabel} · {formatRelativeDate(item.taken_at)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {mediaData && mediaData.total_pages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-800/80 pt-4 text-xs text-slate-400">
              <span className="tabular-nums">
                Página {mediaData.page} de {mediaData.total_pages} · {mediaData.total} archivos
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2 text-slate-200 hover:bg-[#161F30] disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>Anterior</span>
                </button>
                <button
                  type="button"
                  disabled={page >= mediaData.total_pages}
                  onClick={() => setPage((p) => p + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2 text-slate-200 hover:bg-[#161F30] disabled:opacity-40"
                >
                  <span>Siguiente</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <MediaModal
        item={activeItem}
        hasPrev={activeIndex > 0}
        hasNext={activeIndex >= 0 && activeIndex < items.length - 1}
        onClose={() => setActiveMediaId(null)}
        onPrev={() => {
          if (activeIndex > 0) setActiveMediaId(items[activeIndex - 1].id);
        }}
        onNext={() => {
          if (activeIndex >= 0 && activeIndex < items.length - 1) {
            setActiveMediaId(items[activeIndex + 1].id);
          }
        }}
        onToggleFavorite={(id) => toggleFav.mutate(id)}
        onDelete={handleDelete}
        isDeleting={deleteMedia.isPending}
      />
    </div>
  );
}
