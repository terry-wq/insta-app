import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiClient, getAccessToken } from '@/api/client';
import type { ActivityLogEntry, ActivityLogListResponse } from '@/types';

export function useLogsSocket(enabled = true) {
  const [liveLogs, setLiveLogs] = useState<ActivityLogEntry[]>([]);
  const [wsState, setWsState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const historyQuery = useQuery({
    queryKey: ['logs', 'history'],
    queryFn: async () => {
      const { data } = await apiClient.get<ActivityLogListResponse>('/logs', {
        params: { limit: 150 },
      });
      return data;
    },
    enabled,
    staleTime: 10_000,
  });

  useEffect(() => {
    if (historyQuery.data?.items) {
      setLiveLogs((prev) => {
        if (prev.length === 0) return historyQuery.data.items;
        const seen = new Set(prev.map((l) => `${l.id ?? ''}-${l.created_at}-${l.message}`));
        const merged = [...historyQuery.data.items];
        for (const item of prev) {
          const key = `${item.id ?? ''}-${item.created_at}-${item.message}`;
          if (!seen.has(key)) merged.push(item);
        }
        return merged.slice(-250);
      });
    }
  }, [historyQuery.data]);

  const connect = useCallback(() => {
    if (!enabled) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getAccessToken();
    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    const wsUrl = `${protocol}//${window.location.host}/api/v1/logs/ws${qs}`;

    setWsState((prev) => (prev === 'connected' ? 'connected' : 'connecting'));
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsState('connected');
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type: string;
          data?: ActivityLogEntry;
        };
        if (msg.type === 'log' && msg.data) {
          const entry = msg.data;
          setLiveLogs((prev) => {
            const key = `${entry.id ?? ''}-${entry.created_at}-${entry.message}`;
            const exists = prev.some(
              (item) => `${item.id ?? ''}-${item.created_at}-${item.message}` === key
            );
            if (exists) return prev;
            return [...prev, entry].slice(-250);
          });
        }
      } catch {
        // Ignore malformed non-JSON frame
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      if (!enabled) return;
      setWsState('reconnecting');
      reconnectTimerRef.current = window.setTimeout(() => {
        connect();
      }, 3000);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    connect();
    return () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [connect, enabled]);

  const clearMutation = useMutation({
    mutationFn: async () => {
      await apiClient.delete('/logs');
    },
    onSuccess: () => {
      setLiveLogs([]);
    },
  });

  return {
    logs: liveLogs,
    wsState,
    isLoadingHistory: historyQuery.isLoading,
    clearLogs: () => clearMutation.mutate(),
    isClearing: clearMutation.isPending,
  };
}
