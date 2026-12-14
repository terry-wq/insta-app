import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  LogOut,
  Menu,
  Play,
  Radio,
  Settings,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBotStatus, useRunBotNow, useStopBot } from '@/hooks/useBot';
import { useInstagramStatus } from '@/hooks/useInstagram';
import type { IGConnectionStatus } from '@/types';

const PAGE_TITLES: Record<string, string> = {
  '/': 'Galería Local',
  '/live': 'Modo En Vivo',
  '/settings': 'Configuración y Bot',
};

function getIgStatusLabel(status: IGConnectionStatus | undefined): {
  text: string;
  tone: 'ok' | 'warn' | 'err' | 'muted';
} {
  switch (status) {
    case 'connected':
      return { text: 'Sesión conectada', tone: 'ok' };
    case '2fa_required':
      return { text: 'Requiere 2FA', tone: 'warn' };
    case 'challenge_required':
      return { text: 'Desafío pendiente', tone: 'warn' };
    case 'session_expired':
      return { text: 'Sesión expirada', tone: 'err' };
    case 'rate_limited':
      return { text: 'Rate-limit activo', tone: 'err' };
    default:
      return { text: 'Bot desconectado', tone: 'muted' };
  }
}

export function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const { data: igStatus } = useInstagramStatus();
  const { data: botStatus } = useBotStatus();
  const runBot = useRunBotNow();
  const stopBot = useStopBot();

  const currentTitle = PAGE_TITLES[location.pathname] ?? 'Panel';
  const igMeta = getIgStatusLabel(igStatus?.status);
  const isRunning = Boolean(botStatus?.is_running);

  const navItems = [
    { to: '/', label: 'Galería Local', icon: Archive, end: true },
    { to: '/live', label: 'Modo En Vivo', icon: Radio, end: false },
    { to: '/settings', label: 'Configuración', icon: Settings, end: false },
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between px-4 py-5">
      <div className="space-y-6">
        <div className="px-2">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            InstaVault Local
          </span>
        </div>

        <nav aria-label="Navegación principal" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                    isActive
                      ? 'bg-[#161F30] text-white border border-slate-700/70'
                      : 'text-slate-400 hover:bg-[#161F30]/60 hover:text-slate-100 border border-transparent'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 pt-4 px-2 space-y-2.5">
          <div className="text-xs font-medium text-slate-400">Cuenta Bot de Instagram</div>
          <div className="flex items-center gap-2 text-xs">
            {igMeta.tone === 'ok' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
            )}
            {igMeta.tone === 'warn' && (
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            )}
            {igMeta.tone === 'err' && (
              <ShieldAlert className="h-4 w-4 shrink-0 text-rose-500" aria-hidden="true" />
            )}
            {igMeta.tone === 'muted' && (
              <ShieldAlert className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            )}
            <span
              className={
                igMeta.tone === 'ok'
                  ? 'text-emerald-400 font-medium'
                  : igMeta.tone === 'warn'
                    ? 'text-amber-400 font-medium'
                    : igMeta.tone === 'err'
                      ? 'text-rose-400 font-medium'
                      : 'text-slate-400'
              }
            >
              {igMeta.text}
            </span>
          </div>
          {igStatus?.username && (
            <div className="text-xs text-slate-400 truncate font-mono">@{igStatus.username}</div>
          )}
        </div>
      </div>

      <div className="border-t border-slate-800/80 pt-4 px-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs text-slate-400">Panel Admin</div>
          <div className="text-sm font-medium text-slate-200 truncate">{user?.username}</div>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          title="Cerrar sesión"
          aria-label="Cerrar sesión del panel"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:bg-[#161F30] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 shrink-0"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const handlePrimarySyncClick = () => {
    if (isRunning) {
      stopBot.mutate();
    } else {
      runBot.mutate();
    }
  };

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-slate-800/80 bg-[#0D1320] sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-[#0D1320] border-r border-slate-800 h-full">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Cerrar menú"
              className="absolute right-3 top-4 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-[#090D16]/90 backdrop-blur border-b border-slate-800/80 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir navegación"
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 text-slate-300 hover:bg-[#161F30]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 whitespace-nowrap">
              <span className="text-slate-500 hidden sm:inline">InstaVault</span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display text-base font-semibold text-white truncate">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {isRunning && botStatus?.current_username && (
              <span className="hidden md:inline text-xs font-mono text-amber-400 tabular-nums whitespace-nowrap">
                Procesando @{botStatus.current_username}
              </span>
            )}
            <button
              type="button"
              onClick={handlePrimarySyncClick}
              disabled={
                (!isRunning && igStatus?.status !== 'connected') ||
                runBot.isPending ||
                stopBot.isPending
              }
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-45 disabled:cursor-not-allowed ${
                isRunning
                  ? 'bg-rose-600 text-white hover:bg-rose-500'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              }`}
            >
              {isRunning ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>{botStatus?.stop_requested ? 'Deteniendo...' : 'Detener Bot'}</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Ejecutar Ahora</span>
                </>
              )}
            </button>
          </div>
        </header>

        {(runBot.isError || stopBot.isError) && (
          <div className="bg-rose-950/60 border-b border-rose-800/70 px-6 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-4">
            <span>
              {(runBot.error as Error | null)?.message ||
                (stopBot.error as Error | null)?.message}
            </span>
          </div>
        )}

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1400px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
