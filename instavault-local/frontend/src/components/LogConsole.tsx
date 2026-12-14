import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useLogsSocket } from '@/hooks/useLogsSocket';
import type { LogLevel } from '@/types';
import { formatTimeOnly } from '@/utils/format';

export function LogConsole() {
  const { logs, wsState, clearLogs, isClearing } = useLogsSocket(true);
  const [levelFilter, setLevelFilter] = useState<'ALL' | LogLevel>('ALL');
  const [autoScroll, setAutoScroll] = useState(true);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const filtered =
    levelFilter === 'ALL' ? logs : logs.filter((entry) => entry.level === levelFilter);

  useEffect(() => {
    if (autoScroll && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [filtered.length, autoScroll]);

  const levelColor = (level: LogLevel) => {
    switch (level) {
      case 'SUCCESS':
        return 'text-emerald-400';
      case 'WARNING':
        return 'text-amber-400';
      case 'ERROR':
        return 'text-rose-400';
      default:
        return 'text-sky-400';
    }
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-sm font-semibold text-white">Monitor de Actividad</h2>
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span
              className={`h-2 w-2 rounded-full ${
                wsState === 'connected'
                  ? 'bg-emerald-500'
                  : wsState === 'connecting'
                    ? 'bg-amber-500'
                    : 'bg-rose-500'
              }`}
              aria-hidden="true"
            />
            <span>
              {wsState === 'connected'
                ? 'En directo'
                : wsState === 'connecting'
                  ? 'Conectando...'
                  : 'Reconectando...'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090D16] border border-slate-800">
            {(['ALL', 'INFO', 'SUCCESS', 'WARNING', 'ERROR'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  levelFilter === lvl
                    ? 'bg-[#161F30] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lvl === 'ALL' ? 'Todos' : lvl}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAutoScroll((a) => !a)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
              autoScroll
                ? 'bg-[#161F30] border-slate-700 text-slate-200'
                : 'border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            Auto-scroll: {autoScroll ? 'Sí' : 'No'}
          </button>

          <button
            type="button"
            onClick={clearLogs}
            disabled={isClearing || logs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-800 text-slate-400 hover:text-rose-300 hover:border-rose-900/60 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Limpiar</span>
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="h-72 overflow-y-auto bg-[#070A11] p-4 font-mono text-xs leading-relaxed space-y-1.5 thin-scrollbar"
      >
        {filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center text-slate-500">
            Sin eventos registrados para mostrar.
          </div>
        ) : (
          filtered.map((entry, idx) => (
            <div
              key={`${entry.id ?? 'rt'}-${entry.created_at}-${idx}`}
              className="flex items-start gap-2.5 hover:bg-white/[0.02] px-1.5 py-0.5 rounded"
            >
              <span className="text-slate-500 tabular-nums shrink-0">
                {formatTimeOnly(entry.created_at)}
              </span>
              <span className={`font-semibold w-16 shrink-0 ${levelColor(entry.level)}`}>
                {entry.level}
              </span>
              <span className="text-slate-500 shrink-0 w-20 truncate">[{entry.category}]</span>
              <span className="text-slate-200 break-words flex-1">{entry.message}</span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
