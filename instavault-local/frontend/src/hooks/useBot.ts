import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/client';
import type { BotSettings, BotSettingsUpdate, BotStatus } from '@/types';

export function useBotSettings() {
  return useQuery({
    queryKey: ['bot', 'settings'],
    queryFn: async () => {
      const { data } = await apiClient.get<BotSettings>('/settings');
      return data;
    },
  });
}

export function useUpdateBotSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: BotSettingsUpdate) => {
      const { data } = await apiClient.put<BotSettings>('/settings', payload);
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bot'] });
    },
  });
}

export function useBotStatus() {
  return useQuery({
    queryKey: ['bot', 'status'],
    queryFn: async () => {
      const { data } = await apiClient.get<BotStatus>('/bot/status');
      return data;
    },
    refetchInterval: (query) => (query.state.data?.is_running ? 2500 : 12000),
  });
}

export function useRunBotNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post<{ started: boolean; message: string }>('/bot/run');
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bot', 'status'] });
    },
  });
}

export function useStopBot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post<{ stopping: boolean; message: string }>('/bot/stop');
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bot', 'status'] });
    },
  });
}
