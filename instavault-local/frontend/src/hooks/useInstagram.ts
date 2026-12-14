import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/client';
import type { IGAuthActionResponse, IGStatus } from '@/types';

export function useInstagramStatus() {
  return useQuery({
    queryKey: ['instagram', 'status'],
    queryFn: async () => {
      const { data } = await apiClient.get<IGStatus>('/instagram/status');
      return data;
    },
    refetchInterval: 30_000,
  });
}

export function useInstagramLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      username: string;
      password: string;
      verification_code?: string;
    }) => {
      const { data } = await apiClient.post<IGAuthActionResponse>('/instagram/login', payload);
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['instagram', 'status'] });
      void queryClient.invalidateQueries({ queryKey: ['bot', 'status'] });
    },
  });
}

export function useVerify2FA() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => {
      const { data } = await apiClient.post<IGAuthActionResponse>('/instagram/verify-2fa', {
        code,
      });
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['instagram', 'status'] });
      void queryClient.invalidateQueries({ queryKey: ['bot', 'status'] });
    },
  });
}

export function useVerifyChallenge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => {
      const { data } = await apiClient.post<IGAuthActionResponse>('/instagram/verify-challenge', {
        code,
      });
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['instagram', 'status'] });
      void queryClient.invalidateQueries({ queryKey: ['bot', 'status'] });
    },
  });
}

export function useInstagramLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post<{ status: string; message: string }>(
        '/instagram/logout'
      );
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['instagram', 'status'] });
      void queryClient.invalidateQueries({ queryKey: ['bot', 'status'] });
      void queryClient.invalidateQueries({ queryKey: ['live'] });
    },
  });
}
