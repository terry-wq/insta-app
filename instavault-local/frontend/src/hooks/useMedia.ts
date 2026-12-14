import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/client';
import type {
  MediaFilterParams,
  MediaListResponse,
  MediaStats,
  TrackedUserSummary,
} from '@/types';

export function useMediaStats() {
  return useQuery({
    queryKey: ['media', 'stats'],
    queryFn: async () => {
      const { data } = await apiClient.get<MediaStats>('/media/stats');
      return data;
    },
    staleTime: 30_000,
  });
}

export function useTrackedUsers() {
  return useQuery({
    queryKey: ['media', 'users'],
    queryFn: async () => {
      const { data } = await apiClient.get<TrackedUserSummary[]>('/media/users');
      return data;
    },
    staleTime: 30_000,
  });
}

export function useMediaList(filters: MediaFilterParams) {
  return useQuery({
    queryKey: ['media', 'list', filters],
    queryFn: async () => {
      const params: Record<string, string | number | boolean> = {
        page: filters.page ?? 1,
        page_size: filters.page_size ?? 36,
      };
      if (filters.username) params.username = filters.username;
      if (filters.source_type) params.source_type = filters.source_type;
      if (filters.media_type) params.media_type = filters.media_type;
      if (filters.favorites_only) params.favorites_only = true;
      if (filters.date_from) params.date_from = filters.date_from;
      if (filters.date_to) params.date_to = filters.date_to;
      if (filters.search?.trim()) params.search = filters.search.trim();

      const { data } = await apiClient.get<MediaListResponse>('/media', { params });
      return data;
    },
    placeholderData: (prev) => prev,
  });
}

export function useToggleFavorite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (mediaId: number) => {
      const { data } = await apiClient.patch<{ id: number; is_favorite: boolean }>(
        `/media/${mediaId}/favorite`
      );
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['media'] });
    },
  });
}

export function useDeleteMedia() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (mediaId: number) => {
      const { data } = await apiClient.delete<{ deleted: boolean; id: number }>(
        `/media/${mediaId}`
      );
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['media'] });
    },
  });
}
