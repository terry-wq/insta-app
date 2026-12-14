import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, LogOut, Save, ShieldAlert } from 'lucide-react';
import { ApiError, apiClient } from '@/api/client';
import { LogConsole } from '@/components/LogConsole';
import { useBotSettings, useUpdateBotSettings } from '@/hooks/useBot';
import {
  useInstagramLogin,
  useInstagramLogout,
  useInstagramStatus,
  useVerify2FA,
  useVerifyChallenge,
} from '@/hooks/useInstagram';
import { formatDateTime } from '@/utils/format';

export function SettingsPage() {
  const { data: igStatus } = useInstagramStatus();
  const igLogin = useInstagramLogin();
  const verify2FA = useVerify2FA();
  const verifyChallenge = useVerifyChallenge();
  const igLogout = useInstagramLogout();

  const { data: botSettings } = useBotSettings();
  const updateSettings = useUpdateBotSettings();

  // Instagram Account Form State
  const [igUsername, setIgUsername] = useState('');
  const [igPassword, setIgPassword] = useState('');
  const [igInitial2FA, setIgInitial2FA] = useState('');
  const [pendingStep, setPendingStep] = useState<'none' | '2fa' | 'challenge'>('none');
  const [challengeChannel, setChallengeChannel] = useState<string>('email/sms');
  const [verificationCode, setVerificationCode] = useState('');
  const [igNotice, setIgNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Bot Settings Form State
  const [botEnabled, setBotEnabled] = useState(false);
  const [intervalHours, setIntervalHours] = useState(4);
  const [downloadStories, setDownloadStories] = useState(true);
  const [downloadPosts, setDownloadPosts] = useState(true);
  const [downloadReels, setDownloadReels] = useState(true);
  const [minDelay, setMinDelay] = useState(4);
  const [maxDelay, setMaxDelay] = useState(12);
  const [maxPostsPerUser, setMaxPostsPerUser] = useState(12);
  const [targetUsernamesText, setTargetUsernamesText] = useState('');
  const [excludeUsernamesText, setExcludeUsernamesText] = useState('');
  const [botSavedMsg, setBotSavedMsg] = useState<string | null>(null);
  const [botErrMsg, setBotErrMsg] = useState<string | null>(null);

  // Admin Password Change State
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [changingPw, setChangingPw] = useState(false);

  useEffect(() => {
    if (igStatus?.username && !igUsername) {
      setIgUsername(igStatus.username);
    }
    if (igStatus?.status === '2fa_required') {
      setPendingStep('2fa');
    } else if (igStatus?.status === 'challenge_required') {
      setPendingStep('challenge');
    } else if (igStatus?.status === 'connected') {
      setPendingStep('none');
    }
  }, [igStatus]);

  useEffect(() => {
    if (!botSettings) return;
    setBotEnabled(botSettings.bot_enabled);
    setIntervalHours(botSettings.interval_hours);
    setDownloadStories(botSettings.download_stories);
    setDownloadPosts(botSettings.download_posts);
    setDownloadReels(botSettings.download_reels);
    setMinDelay(botSettings.min_delay_seconds);
    setMaxDelay(botSettings.max_delay_seconds);
    setMaxPostsPerUser(botSettings.max_posts_per_user);
    setTargetUsernamesText(botSettings.target_usernames.join(', '));
    setExcludeUsernamesText(botSettings.exclude_usernames.join(', '));
  }, [botSettings]);

  const handleIgLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIgNotice(null);
    try {
      const res = await igLogin.mutateAsync({
        username: igUsername.trim(),
        password: igPassword,
        verification_code: igInitial2FA.trim() || undefined,
      });
      if (res.status === '2fa_required') {
        setPendingStep('2fa');
        setIgNotice({ type: 'ok', text: res.message });
      } else if (res.status === 'challenge_required') {
        setPendingStep('challenge');
        setChallengeChannel(res.challenge_channel ?? 'email/sms');
        setIgNotice({ type: 'ok', text: res.message });
      } else {
        setPendingStep('none');
        setIgPassword('');
        setIgInitial2FA('');
        setIgNotice({ type: 'ok', text: res.message });
      }
    } catch (err) {
      setIgNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Error conectando con Instagram.',
      });
    }
  };

  const handleVerifyPendingCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setIgNotice(null);
    try {
      const res =
        pendingStep === '2fa'
          ? await verify2FA.mutateAsync(verificationCode.trim())
          : await verifyChallenge.mutateAsync(verificationCode.trim());
      setVerificationCode('');
      setPendingStep('none');
      setIgPassword('');
      setIgNotice({ type: 'ok', text: res.message });
    } catch (err) {
      setIgNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Código inválido o expirado.',
      });
    }
  };

  const handleSaveBotSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBotSavedMsg(null);
    setBotErrMsg(null);

    const parseCsv = (raw: string) =>
      raw
        .split(',')
        .map((s) => s.trim().replace(/^@/, ''))
        .filter(Boolean);

    try {
      await updateSettings.mutateAsync({
        bot_enabled: botEnabled,
        interval_hours: Number(intervalHours),
        download_stories: downloadStories,
        download_posts: downloadPosts,
        download_reels: downloadReels,
        min_delay_seconds: Number(minDelay),
        max_delay_seconds: Number(maxDelay),
        max_posts_per_user: Number(maxPostsPerUser),
        target_usernames: parseCsv(targetUsernamesText),
        exclude_usernames: parseCsv(excludeUsernamesText),
      });
      setBotSavedMsg('Configuración guardada y programador actualizado.');
    } catch (err) {
      setBotErrMsg(
        err instanceof ApiError ? err.message : 'No se pudo guardar la configuración.'
      );
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setChangingPw(true);
    try {
      await apiClient.post('/auth/change-password', {
        current_password: currentPw,
        new_password: newPw,
      });
      setCurrentPw('');
      setNewPw('');
      setPwMsg({ type: 'ok', text: 'Contraseña del panel actualizada.' });
    } catch (err) {
      setPwMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo actualizar la contraseña.',
      });
    } finally {
      setChangingPw(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {/* Card 1: Instagram Bot Account */}
        <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Cuenta Bot de Instagram
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Credenciales cifradas con Fernet y sesión persistente en storage/db/session.json.
              </p>
            </div>

            {igStatus?.status === 'connected' && (
              <button
                type="button"
                onClick={() => void igLogout.mutateAsync()}
                disabled={igLogout.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-900/60 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-950/50 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Desconectar</span>
              </button>
            )}
          </div>

          {/* Current IG Status Summary */}
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Estado de sesión</span>
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  igStatus?.status === 'connected'
                    ? 'text-emerald-400'
                    : igStatus?.status === 'rate_limited' || igStatus?.status === 'session_expired'
                      ? 'text-rose-400'
                      : 'text-amber-400'
                }`}
              >
                {igStatus?.status === 'connected' ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                <span>{igStatus?.status ?? 'disconnected'}</span>
              </span>
            </div>
            {igStatus?.username && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Usuario activo</span>
                <span className="font-mono text-slate-200">@{igStatus.username}</span>
              </div>
            )}
            {igStatus?.last_verified_at && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Última verificación</span>
                <span className="tabular-nums text-slate-300">
                  {formatDateTime(igStatus.last_verified_at)}
                </span>
              </div>
            )}
            {igStatus?.last_error && (
              <div className="pt-1 text-rose-300 break-words">{igStatus.last_error}</div>
            )}
          </div>

          {igNotice && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs ${
                igNotice.type === 'ok'
                  ? 'border-emerald-800/70 bg-emerald-950/40 text-emerald-200'
                  : 'border-rose-800/70 bg-rose-950/50 text-rose-200'
              }`}
            >
              {igNotice.text}
            </div>
          )}

          {pendingStep !== 'none' ? (
            <form onSubmit={(e) => void handleVerifyPendingCode(e)} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="ig-code" className="block text-xs font-medium text-slate-200">
                  {pendingStep === '2fa'
                    ? 'Código 2FA (App autenticadora o SMS)'
                    : `Código de desafío de seguridad (${challengeChannel})`}
                </label>
                <input
                  id="ig-code"
                  type="text"
                  required
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value)}
                  placeholder="Ej. 123456"
                  className="w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2.5 text-sm font-mono text-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingStep('none')}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-[#161F30]"
                >
                  Volver
                </button>
                <button
                  type="submit"
                  disabled={verify2FA.isPending || verifyChallenge.isPending}
                  className="flex-1 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  {verify2FA.isPending || verifyChallenge.isPending
                    ? 'Verificando...'
                    : 'Verificar código'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleIgLogin(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="ig-user" className="block text-xs font-medium text-slate-300">
                    Usuario de Instagram
                  </label>
                  <input
                    id="ig-user"
                    type="text"
                    required
                    value={igUsername}
                    onChange={(e) => setIgUsername(e.target.value)}
                    placeholder="cuenta_bot"
                    className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="ig-pass" className="block text-xs font-medium text-slate-300">
                    Contraseña
                  </label>
                  <input
                    id="ig-pass"
                    type="password"
                    required
                    value={igPassword}
                    onChange={(e) => setIgPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ig-2fa-opt" className="block text-xs font-medium text-slate-400">
                  Código 2FA (opcional, si ya lo tienes)
                </label>
                <input
                  id="ig-2fa-opt"
                  type="text"
                  value={igInitial2FA}
                  onChange={(e) => setIgInitial2FA(e.target.value)}
                  placeholder="6 dígitos"
                  className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm font-mono text-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={igLogin.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>
                  {igLogin.isPending ? 'Iniciando sesión...' : 'Conectar cuenta Instagram'}
                </span>
              </button>
            </form>
          )}
        </section>

        {/* Card 2: Automation & Downloader Settings */}
        <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-5">
          <div className="border-b border-slate-800/80 pb-4">
            <h2 className="font-display text-base font-semibold text-white">
              Automatización y Descargas
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Controla el intervalo de APScheduler, contenido a archivar y retrasos anti-bloqueo.
            </p>
          </div>

          {botSavedMsg && (
            <div className="rounded-lg border border-emerald-800/70 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
              {botSavedMsg}
            </div>
          )}
          {botErrMsg && (
            <div className="rounded-lg border border-rose-800/70 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200">
              {botErrMsg}
            </div>
          )}

          <form onSubmit={(e) => void handleSaveBotSettings(e)} className="space-y-4">
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] p-3.5 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-white">
                  Activar descargas automáticas
                </div>
                <div className="text-xs text-slate-400">
                  Ejecuta sincronizaciones periódicas en segundo plano.
                </div>
              </div>
              <input
                type="checkbox"
                checked={botEnabled}
                onChange={(e) => setBotEnabled(e.target.checked)}
                className="h-4 w-4 accent-amber-500"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="interval-hours" className="block text-xs font-medium text-slate-300">
                  Intervalo (horas)
                </label>
                <input
                  id="interval-hours"
                  type="number"
                  step="0.25"
                  min="0.25"
                  max="168"
                  value={intervalHours}
                  onChange={(e) => setIntervalHours(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm tabular-nums text-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="max-posts" className="block text-xs font-medium text-slate-300">
                  Máximo posts por usuario/ciclo
                </label>
                <input
                  id="max-posts"
                  type="number"
                  min="1"
                  max="100"
                  value={maxPostsPerUser}
                  onChange={(e) => setMaxPostsPerUser(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm tabular-nums text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadStories}
                  onChange={(e) => setDownloadStories(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Historias</span>
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadPosts}
                  onChange={(e) => setDownloadPosts(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Posts</span>
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadReels}
                  onChange={(e) => setDownloadReels(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Reels</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="min-delay" className="block text-xs font-medium text-slate-300">
                  Jitter mínimo (segundos)
                </label>
                <input
                  id="min-delay"
                  type="number"
                  min="1"
                  max="120"
                  value={minDelay}
                  onChange={(e) => setMinDelay(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm tabular-nums text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="max-delay" className="block text-xs font-medium text-slate-300">
                  Jitter máximo (segundos)
                </label>
                <input
                  id="max-delay"
                  type="number"
                  min="1"
                  max="300"
                  value={maxDelay}
                  onChange={(e) => setMaxDelay(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm tabular-nums text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="targets" className="block text-xs font-medium text-slate-300">
                Solo descargar de estas cuentas (opcional, separadas por coma)
              </label>
              <input
                id="targets"
                type="text"
                value={targetUsernamesText}
                onChange={(e) => setTargetUsernamesText(e.target.value)}
                placeholder="Vacío = todas las cuentas seguidas"
                className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="excludes" className="block text-xs font-medium text-slate-300">
                Excluir cuentas (opcional, separadas por coma)
              </label>
              <input
                id="excludes"
                type="text"
                value={excludeUsernamesText}
                onChange={(e) => setExcludeUsernamesText(e.target.value)}
                placeholder="usuario1, usuario2"
                className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={updateSettings.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>
                {updateSettings.isPending ? 'Guardando...' : 'Guardar configuración'}
              </span>
            </button>
          </form>
        </section>
      </div>

      {/* Real-time Log Console */}
      <LogConsole />

      {/* Admin Password Change */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Seguridad del Panel Web
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Cambia la contraseña de acceso del administrador local.
          </p>
        </div>

        {pwMsg && (
          <div
            className={`rounded-lg border px-4 py-2.5 text-xs ${
              pwMsg.type === 'ok'
                ? 'border-emerald-800/70 bg-emerald-950/40 text-emerald-200'
                : 'border-rose-800/70 bg-rose-950/50 text-rose-200'
            }`}
          >
            {pwMsg.text}
          </div>
        )}

        <form
          onSubmit={(e) => void handleChangePassword(e)}
          className="flex flex-col sm:flex-row items-end gap-3"
        >
          <div className="w-full sm:w-64 space-y-1.5">
            <label htmlFor="curr-pw" className="block text-xs font-medium text-slate-300">
              Contraseña actual
            </label>
            <input
              id="curr-pw"
              type="password"
              required
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div className="w-full sm:w-64 space-y-1.5">
            <label htmlFor="new-pw" className="block text-xs font-medium text-slate-300">
              Nueva contraseña (mín. 8)
            </label>
            <input
              id="new-pw"
              type="password"
              required
              minLength={8}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={changingPw}
            className="rounded-lg border border-slate-700 bg-[#161F30] px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            {changingPw ? 'Actualizando...' : 'Actualizar contraseña'}
          </button>
        </form>
      </section>
    </div>
  );
}
