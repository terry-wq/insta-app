import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Eye,
  Film,
  Grid,
  ImageOff,
  Layers,
  Link2,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  UserSearch,
} from 'lucide-react';
import { ApiError } from '@/api/client';
import { LiveHighlightViewer } from '@/components/LiveHighlightViewer';
import { LivePostModal } from '@/components/LivePostModal';
import { LiveStoryViewer } from '@/components/LiveStoryViewer';
import { useInstagramStatus } from '@/hooks/useInstagram';
import {
  useInspectPostUrl,
  useLiveFollowing,
  useLiveHighlightDetail,
  useLiveUserHighlights,
  useLiveUserPosts,
  useLiveUserStories,
  useLookupLiveProfile,
  useRefreshLiveFollowing,
  useSaveLiveHighlight,
  useSaveLivePost,
  useSaveLiveStory,
  useSavePostByUrl,
} from '@/hooks/useLive';
import type { LiveFollowingUser, LiveHighlightSummary, LivePostItem } from '@/types';
import { formatRelativeDate } from '@/utils/format';

function ProxyAvatar({
  username,
  picUrl,
  sizeClass = 'h-12 w-12',
}: {
  username: string;
  picUrl: string | null;
  sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!picUrl || failed) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-[#090D16] flex items-center justify-center font-display text-sm font-semibold uppercase text-slate-300`}
      >
        {username.slice(0, 2)}
      </div>
    );
  }

  return (
    <img
      src={`/api/v1/live/proxy?url=${encodeURIComponent(picUrl)}`}
      alt={`Avatar de @${username}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded-full object-cover bg-[#090D16]`}
    />
  );
}

function HighlightCoverAvatar({
  title,
  proxyCoverUrl,
}: {
  title: string;
  proxyCoverUrl: string | null;
}) {
  const [failed, setFailed] = useState(false);

  if (!proxyCoverUrl || failed) {
    return (
      <div className="h-full w-full rounded-full bg-[#090D16] flex items-center justify-center text-amber-400">
        <Layers className="h-5 w-5" aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src={proxyCoverUrl}
      alt={title}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full rounded-full object-cover bg-[#090D16]"
    />
  );
}

function LivePostThumb({ post }: { post: LivePostItem }) {
  const [failed, setFailed] = useState(false);
  const first = post.resources[0];
  const thumbSrc = first?.proxy_thumbnail_url || first?.proxy_url || '';

  if (!first || failed) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center bg-[#11192A] text-slate-500 p-4">
        <ImageOff className="h-6 w-6 mb-1" />
        <span className="text-[11px]">Sin vista previa</span>
      </div>
    );
  }

  if (first.media_type === 'video' && !first.proxy_thumbnail_url) {
    return (
      <video
        src={first.proxy_url}
        muted
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <img
      src={thumbSrc}
      alt={post.caption ?? `Publicación de @${post.username}`}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
}

export function LiveFeedPage() {
  const { data: igStatus, isLoading: loadingIg } = useInstagramStatus();
  const isConnected = igStatus?.status === 'connected';

  const {
    data: following = [],
    isLoading: loadingFollowing,
    error: followingError,
  } = useLiveFollowing(isConnected);
  const refreshFollowing = useRefreshLiveFollowing();

  // Direct URL Post/Reel Downloader
  const [postUrlInput, setPostUrlInput] = useState('');
  const [urlNotice, setUrlNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const inspectUrl = useInspectPostUrl();
  const saveByUrl = useSavePostByUrl();

  // Direct Profile Lookup (any username or IG profile URL, not just followers)
  const [profileQuery, setProfileQuery] = useState('');
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const lookupProfile = useLookupLiveProfile();

  // Filter within followed list
  const [searchFollowing, setSearchFollowing] = useState('');

  // Selected Profile Explorer (Posts + Stories + Highlights)
  const [selectedProfile, setSelectedProfile] = useState<LiveFollowingUser | null>(null);
  const [storyModalOpen, setStoryModalOpen] = useState(false);
  const [selectedHighlight, setSelectedHighlight] = useState<LiveHighlightSummary | null>(null);
  const [previewPost, setPreviewPost] = useState<LivePostItem | null>(null);
  const [savingStoryPk, setSavingStoryPk] = useState<string | null>(null);
  const [savingPostPk, setSavingPostPk] = useState<string | null>(null);
  const [savingHighlightAction, setSavingHighlightAction] = useState<'single' | 'all' | null>(null);

  const storiesQuery = useLiveUserStories(selectedProfile?.ig_user_id ?? null);
  const highlightsQuery = useLiveUserHighlights(selectedProfile?.ig_user_id ?? null);
  const highlightDetailQuery = useLiveHighlightDetail(selectedHighlight?.highlight_pk ?? null);
  const postsQuery = useLiveUserPosts(selectedProfile?.ig_user_id ?? null, 18);
  const saveStory = useSaveLiveStory();
  const savePost = useSaveLivePost();
  const saveHighlight = useSaveLiveHighlight();

  const filteredFollowing = useMemo(() => {
    const q = searchFollowing.trim().toLowerCase();
    if (!q) return following;
    return following.filter(
      (u) => u.username.toLowerCase().includes(q) || u.full_name.toLowerCase().includes(q)
    );
  }, [following, searchFollowing]);

  const handleSaveUrlDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postUrlInput.trim()) return;
    setUrlNotice(null);
    try {
      const res = await saveByUrl.mutateAsync(postUrlInput.trim());
      setUrlNotice({
        type: 'ok',
        text:
          res.newly_saved_count > 0
            ? `Guardado en el servidor: ${res.newly_saved_count} archivo(s) nuevo(s) (${res.already_existed_count} ya existente(s)).`
            : 'Esta publicación ya estaba guardada en el servidor.',
      });
      setPostUrlInput('');
    } catch (err) {
      setUrlNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo guardar la URL.',
      });
    }
  };

  const handleInspectUrl = async () => {
    if (!postUrlInput.trim()) return;
    setUrlNotice(null);
    try {
      const post = await inspectUrl.mutateAsync(postUrlInput.trim());
      setPreviewPost(post);
    } catch (err) {
      setUrlNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo obtener la publicación.',
      });
    }
  };

  const handleLookupProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileQuery.trim()) return;
    setProfileNotice(null);
    try {
      const profile = await lookupProfile.mutateAsync(profileQuery.trim());
      setSelectedHighlight(null);
      setSelectedProfile({
        ig_user_id: profile.ig_user_id,
        username: profile.username,
        full_name: profile.full_name,
        profile_pic_url: profile.profile_pic_url,
        is_private: profile.is_private,
      });
      setProfileQuery('');
    } catch (err) {
      setProfileNotice(
        err instanceof ApiError ? err.message : 'No se encontró el perfil solicitado.'
      );
    }
  };

  const handleSaveStory = async (userPk: string, storyPk: string) => {
    setSavingStoryPk(storyPk);
    try {
      await saveStory.mutateAsync({ user_pk: userPk, story_pk: storyPk });
    } finally {
      setSavingStoryPk(null);
    }
  };

  const handleSavePost = async (postPk: string) => {
    setSavingPostPk(postPk);
    try {
      if (previewPost?.post_pk === postPk && previewPost.source_type === 'highlight') {
        await saveHighlight.mutateAsync({ highlight_pk: postPk });
      } else {
        await savePost.mutateAsync({
          post_pk: postPk,
          user_pk: selectedProfile?.ig_user_id,
        });
      }
      setPreviewPost((prev) =>
        prev && prev.post_pk === postPk
          ? {
              ...prev,
              already_saved: true,
              resources: prev.resources.map((r) => ({ ...r, already_saved: true })),
            }
          : prev
      );
    } finally {
      setSavingPostPk(null);
    }
  };

  const handleSaveHighlight = async (highlightPk: string, storyPk?: string) => {
    setSavingHighlightAction(storyPk ? 'single' : 'all');
    try {
      await saveHighlight.mutateAsync({ highlight_pk: highlightPk, story_pk: storyPk });
    } finally {
      setSavingHighlightAction(null);
    }
  };

  if (loadingIg) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-8 text-center text-sm text-slate-400">
        Verificando conexión con Instagram...
      </div>
    );
  }

  if (!isConnected) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-12 text-center space-y-3">
        <ShieldAlert className="h-10 w-10 text-amber-500 mx-auto" />
        <h2 className="font-display text-lg font-semibold text-white">
          Conecta tu cuenta bot para usar el Modo En Vivo
        </h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Necesitas una sesión activa de Instagram para consultar perfiles, historias activas o guardar publicaciones por URL.
        </p>
        <div className="pt-2">
          <Link
            to="/settings"
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            Ir a Configuración
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Dual Action Tools: Direct Post URL Downloader + Any Profile Explorer */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Tool 1: Save by Post / Reel URL */}
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-white">
              Guardar publicación, Reel o Destacada por URL
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Pega el enlace de cualquier publicación, carrusel, Reel o destacada (<span className="font-mono">/p/...</span>, <span className="font-mono">/reel/...</span> o <span className="font-mono">/stories/highlights/...</span>) aunque no sigas la cuenta.
          </p>

          <form onSubmit={(e) => void handleSaveUrlDirect(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              required
              value={postUrlInput}
              onChange={(e) => setPostUrlInput(e.target.value)}
              placeholder="https://www.instagram.com/p/..."
              className="flex-1 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleInspectUrl()}
                disabled={!postUrlInput.trim() || inspectUrl.isPending || saveByUrl.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161F30] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                {inspectUrl.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                <span>Previsualizar</span>
              </button>
              <button
                type="submit"
                disabled={!postUrlInput.trim() || saveByUrl.isPending || inspectUrl.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
              >
                {saveByUrl.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Bookmark className="h-3.5 w-3.5" />
                )}
                <span>Guardar</span>
              </button>
            </div>
          </form>

          {urlNotice && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                urlNotice.type === 'ok'
                  ? 'border-emerald-800/70 bg-emerald-950/40 text-emerald-200'
                  : 'border-rose-800/70 bg-rose-950/50 text-rose-200'
              }`}
            >
              {urlNotice.text}
            </div>
          )}
        </div>

        {/* Tool 2: Open Any Profile by @username or URL */}
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <UserSearch className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-white">
              Explorar cualquier perfil en vivo
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Ingresa un <span className="font-mono">@usuario</span> o URL de perfil para ver sus publicaciones, Reels, destacadas e historias activas y guardarlas en el servidor.
          </p>

          <form onSubmit={(e) => void handleLookupProfile(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              required
              value={profileQuery}
              onChange={(e) => setProfileQuery(e.target.value)}
              placeholder="@usuario o https://www.instagram.com/usuario/"
              className="flex-1 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!profileQuery.trim() || lookupProfile.isPending}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#161F30] border border-slate-700 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {lookupProfile.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>Abrir perfil</span>
            </button>
          </form>

          {profileNotice && (
            <div className="rounded-lg border border-rose-800/70 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {profileNotice}
            </div>
          )}
        </div>
      </section>

      {/* Selected Profile View (Stories + Live Posts Grid) OR Following List */}
      {selectedProfile ? (
        <section className="space-y-5">
          {/* Profile Header Bar */}
          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedHighlight(null);
                  setSelectedProfile(null);
                }}
                aria-label="Volver a seguidos"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 bg-[#090D16] text-slate-300 hover:text-white hover:bg-[#161F30] shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>

              <div className="h-12 w-12 rounded-full bg-gradient-to-tr from-amber-500/70 to-rose-500/70 p-0.5 shrink-0">
                <ProxyAvatar
                  username={selectedProfile.username}
                  picUrl={selectedProfile.profile_pic_url}
                  sizeClass="h-full w-full"
                />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display text-base font-semibold text-white truncate">
                    @{selectedProfile.username}
                  </h2>
                  {selectedProfile.is_private && (
                    <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-label="Privada" />
                  )}
                </div>
                <div className="text-xs text-slate-400 truncate">
                  {selectedProfile.full_name} · {postsQuery.data?.length ?? 0} publicaciones recientes
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setStoryModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>
                  Ver historias activas
                  {storiesQuery.data ? ` (${storiesQuery.data.length})` : ''}
                </span>
              </button>
            </div>
          </div>

          {/* Profile Highlights Strip */}
          {highlightsQuery.isLoading ? (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 space-y-3">
              <div className="text-xs font-medium text-slate-400">Historias destacadas</div>
              <div className="flex items-center gap-4 overflow-x-auto pb-1 thin-scrollbar">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="flex flex-col items-center gap-2 shrink-0">
                    <div className="h-16 w-16 rounded-full bg-slate-800/80 animate-pulse" />
                    <div className="h-2.5 w-14 rounded bg-slate-800/80 animate-pulse" />
                  </div>
                ))}
              </div>
            </div>
          ) : highlightsQuery.error ? (
            <div className="rounded-lg border border-rose-800/70 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200">
              No se pudieron cargar las historias destacadas: {(highlightsQuery.error as ApiError).message}
            </div>
          ) : (highlightsQuery.data?.length ?? 0) > 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <div className="flex items-center gap-2 font-medium">
                  <Layers className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  <span>Historias destacadas</span>
                </div>
                <span className="tabular-nums text-[11px] text-slate-500">
                  {highlightsQuery.data?.length ?? 0} álbumes
                </span>
              </div>

              <div className="flex items-start gap-4 overflow-x-auto pb-1 thin-scrollbar">
                {highlightsQuery.data?.map((hl) => (
                  <button
                    key={hl.highlight_pk}
                    type="button"
                    onClick={() => setSelectedHighlight(hl)}
                    className="group flex flex-col items-center gap-1.5 w-20 shrink-0 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-lg p-1"
                  >
                    <div className="h-16 w-16 rounded-full border border-slate-700 group-hover:border-amber-500/80 p-0.5 transition-colors bg-[#090D16]">
                      <HighlightCoverAvatar
                        title={hl.title}
                        proxyCoverUrl={hl.proxy_cover_url}
                      />
                    </div>
                    <span className="w-full truncate text-xs font-medium text-slate-200 group-hover:text-white">
                      {hl.title || 'Destacada'}
                    </span>
                    {hl.media_count > 0 && (
                      <span className="text-[10px] text-slate-500 tabular-nums">
                        {hl.media_count} elem.
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Profile Posts & Reels Grid */}
          {postsQuery.error && (
            <div className="rounded-lg border border-rose-800/70 bg-rose-950/50 p-4 text-sm text-rose-200">
              {(postsQuery.error as ApiError).message}
            </div>
          )}

          {postsQuery.isLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-[3/4] rounded-xl border border-slate-800 bg-[#0F1623] animate-pulse"
                />
              ))}
            </div>
          ) : (postsQuery.data?.length ?? 0) === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-10 text-center space-y-2">
              <Film className="h-8 w-8 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-400">
                No hay publicaciones visibles para @{selectedProfile.username} (puede ser una cuenta privada sin acceso).
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
                <Grid className="h-3.5 w-3.5" />
                <span>Publicaciones y Reels en directo</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
                {postsQuery.data?.map((post) => (
                  <div
                    key={post.post_pk}
                    role="button"
                    tabIndex={0}
                    onClick={() => setPreviewPost(post)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setPreviewPost(post);
                      }
                    }}
                    className="group relative aspect-[3/4] rounded-xl overflow-hidden bg-[#0F1623] border border-slate-800/80 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <LivePostThumb post={post} />

                    {/* Top badges & direct save */}
                    <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2">
                      {post.media_type === 'carousel' ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-1 text-[11px] text-white tabular-nums">
                          <Layers className="h-3 w-3" />
                          <span>{post.resources.length}</span>
                        </span>
                      ) : post.media_type === 'video' ? (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white">
                          <Play className="h-3.5 w-3.5 fill-current" />
                        </span>
                      ) : (
                        <span />
                      )}

                      <button
                        type="button"
                        disabled={post.already_saved || savingPostPk === post.post_pk}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleSavePost(post.post_pk);
                        }}
                        title={post.already_saved ? 'Ya guardado en servidor' : 'Guardar en servidor'}
                        aria-label={
                          post.already_saved ? 'Ya guardado en servidor' : 'Guardar en servidor'
                        }
                        className={`inline-flex h-8 px-2.5 items-center gap-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          post.already_saved
                            ? 'bg-emerald-600/90 text-white cursor-default'
                            : 'bg-black/75 text-white hover:bg-amber-500 hover:text-slate-950'
                        }`}
                      >
                        {savingPostPk === post.post_pk ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : post.already_saved ? (
                          <BookmarkCheck className="h-3.5 w-3.5" />
                        ) : (
                          <Bookmark className="h-3.5 w-3.5" />
                        )}
                        <span>{post.already_saved ? 'Guardado' : 'Guardar'}</span>
                      </button>
                    </div>

                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pt-8 pb-2.5">
                      <div className="text-[11px] text-slate-200 tabular-nums truncate">
                        {post.source_type === 'reel' ? 'Reel' : 'Post'} ·{' '}
                        {formatRelativeDate(post.taken_at)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Followed Accounts Directory */
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Cuentas seguidas ({following.length})
              </h2>
              <p className="text-xs text-slate-400">
                Selecciona una cuenta para explorar sus historias activas y sus publicaciones recientes.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchFollowing}
                  onChange={(e) => setSearchFollowing(e.target.value)}
                  placeholder="Filtrar seguidos..."
                  className="w-full rounded-lg border border-slate-800 bg-[#0F1623] pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => refreshFollowing.mutate()}
                disabled={refreshFollowing.isPending}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-[#161F30] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshFollowing.isPending ? 'animate-spin' : ''}`}
                />
                <span>Actualizar</span>
              </button>
            </div>
          </div>

          {followingError && (
            <div className="rounded-lg border border-rose-800/70 bg-rose-950/50 p-4 text-sm text-rose-200">
              {(followingError as ApiError).message}
            </div>
          )}

          {loadingFollowing ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-20 rounded-xl border border-slate-800 bg-[#0F1623] animate-pulse"
                />
              ))}
            </div>
          ) : filteredFollowing.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-10 text-center text-sm text-slate-400">
              No se encontraron cuentas seguidas con ese filtro.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredFollowing.map((u) => (
                <button
                  key={u.ig_user_id}
                  type="button"
                  onClick={() => {
                    setSelectedHighlight(null);
                    setSelectedProfile(u);
                  }}
                  className="group text-left rounded-xl border border-slate-800/80 bg-[#0F1623] p-3.5 hover:border-amber-500/50 hover:bg-[#161F30] transition-colors flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-12 w-12 rounded-full bg-gradient-to-tr from-amber-500/70 to-rose-500/70 p-0.5 shrink-0">
                      <ProxyAvatar
                        username={u.username}
                        picUrl={u.profile_pic_url}
                        sizeClass="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-white truncate">
                          @{u.username}
                        </span>
                        {u.is_private && (
                          <Lock className="h-3 w-3 text-slate-500 shrink-0" aria-label="Privada" />
                        )}
                      </div>
                      <div className="text-xs text-slate-400 truncate">{u.full_name}</div>
                    </div>
                  </div>

                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 text-slate-400 group-hover:text-amber-400 group-hover:border-amber-500/40 shrink-0">
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Stories Modal for Selected Profile */}
      {selectedProfile && storyModalOpen && (
        <LiveStoryViewer
          user={selectedProfile}
          stories={storiesQuery.data ?? []}
          isLoading={storiesQuery.isLoading}
          errorMessage={
            storiesQuery.error ? (storiesQuery.error as ApiError).message : null
          }
          onClose={() => setStoryModalOpen(false)}
          onSaveStory={handleSaveStory}
          savingStoryPk={savingStoryPk}
        />
      )}

      {/* Post / Reel / Carousel Inspection & Save Modal */}
      <LivePostModal
        post={previewPost}
        onClose={() => setPreviewPost(null)}
        onSavePost={handleSavePost}
        isSaving={savingPostPk === previewPost?.post_pk}
      />

      {/* Profile Highlight Viewer & Save Modal */}
      <LiveHighlightViewer
        highlightSummary={selectedHighlight}
        detail={highlightDetailQuery.data}
        isLoading={highlightDetailQuery.isLoading}
        errorMessage={
          highlightDetailQuery.error ? (highlightDetailQuery.error as ApiError).message : null
        }
        onClose={() => setSelectedHighlight(null)}
        onSaveHighlight={handleSaveHighlight}
        savingAction={savingHighlightAction}
      />
    </div>
  );
}
