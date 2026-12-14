import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/client';
import type {
  LiveFollowingUser,
  LiveHighlightDetail,
  LiveHighlightSummary,
  LivePostItem,
  LiveProfileLookup,
  LiveStoryItem,
  MediaItem,
  SavePostResult,
} from '@/types';

export function useLiveFollowing(enabled = true) {
  return useQuery({
    queryKey: ['live', 'following'],
    queryFn: async () => {
      const { data } = await apiClient.get<LiveFollowingUser[]>('/live/following');
      return data;
    },
    enabled,
    staleTime: 180_000,
    retry: false,
  });
}

export function useRefreshLiveFollowing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.get<LiveFollowingUser[]>('/live/following', {
        params: { refresh: true },
      });
      return data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['live', 'following'], data);
    },
  });
}

export function useLiveUserStories(userPk: string | null) {
  return useQuery({
    queryKey: ['live', 'stories', userPk],
    queryFn: async () => {
      if (!userPk) return [];
      const { data } = await apiClient.get<LiveStoryItem[]>(`/live/stories/${userPk}`);
      return data;
    },
    enabled: Boolean(userPk),
    staleTime: 60_000,
    retry: false,
  });
}

export function useLiveUserPosts(userPk: string | null, amount = 18) {
  return useQuery({
    queryKey: ['live', 'posts', userPk, amount],
    queryFn: async () => {
      if (!userPk) return [];
      const { data } = await apiClient.get<LivePostItem[]>(`/live/posts/${userPk}`, {
        params: { amount },
      });
      return data;
    },
    enabled: Boolean(userPk),
    staleTime: 60_000,
    retry: false,
  });
}

export function useLookupLiveProfile() {
  return useMutation({
    mutationFn: async (query: string) => {
      const { data } = await apiClient.get<LiveProfileLookup>('/live/profile', {
        params: { query },
      });
      return data;
    },
  });
}

export function useInspectPostUrl() {
  return useMutation({
    mutationFn: async (url: string) => {
      const { data } = await apiClient.post<LivePostItem>('/live/inspect-url', { url });
      return data;
    },
  });
}

export function useSaveLiveStory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { user_pk: string; story_pk: string }) => {
      const { data } = await apiClient.post<MediaItem>('/live/save', payload);
      return data;
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<LiveStoryItem[]>(
        ['live', 'stories', variables.user_pk],
        (old) =>
          old?.map((st) =>
            st.story_pk === variables.story_pk ? { ...st, already_saved: true } : st
          ) ?? old
      );
      void queryClient.invalidateQueries({ queryKey: ['media'] });
    },
  });
}

export function useSaveLivePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { post_pk: string; user_pk?: string }) => {
      const { data } = await apiClient.post<SavePostResult>('/live/save-post', {
        post_pk: payload.post_pk,
      });
      return data;
    },
    onSuccess: (_data, variables) => {
      if (variables.user_pk) {
        queryClient.setQueriesData<LivePostItem[]>(
          { queryKey: ['live', 'posts', variables.user_pk] },
          (old) =>
            old?.map((p) =>
              p.post_pk === variables.post_pk
                ? {
                    ...p,
                    already_saved: true,
                    resources: p.resources.map((r) => ({ ...r, already_saved: true })),
                  }
                : p
            ) ?? old
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['media'] });
    },
  });
}

export function useSavePostByUrl() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (url: string) => {
      const { data } = await apiClient.post<SavePostResult>('/live/save-url', { url });
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['media'] });
      void queryClient.invalidateQueries({ queryKey: ['live', 'posts'] });
      void queryClient.invalidateQueries({ queryKey: ['live', 'highlight'] });
    },
  });
}

export function useLiveUserHighlights(userPk: string | null) {
  return useQuery({
    queryKey: ['live', 'highlights', userPk],
    queryFn: async () => {
      if (!userPk) return [];
      const { data } = await apiClient.get<LiveHighlightSummary[]>(`/live/highlights/${userPk}`);
      return data;
    },
    enabled: Boolean(userPk),
    staleTime: 60_000,
    retry: false,
  });
}

export function useLiveHighlightDetail(highlightPk: string | null) {
  return useQuery({
    queryKey: ['live', 'highlight', highlightPk],
    queryFn: async () => {
      if (!highlightPk) return null;
      const { data } = await apiClient.get<LiveHighlightDetail>(`/live/highlight/${highlightPk}`);
      return data;
    },
    enabled: Boolean(highlightPk),
    staleTime: 60_000,
    retry: false,
  });
}

export function useSaveLiveHighlight() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { highlight_pk: string; story_pk?: string }) => {
      const { data } = await apiClient.post<SavePostResult>('/live/save-highlight', payload);
      return data;
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<LiveHighlightDetail | null>(
        ['live', 'highlight', variables.highlight_pk],
        (old) => {
          if (!old) return old;
          const updatedItems = old.items.map((it) =>
            !variables.story_pk || it.story_pk === variables.story_pk
              ? { ...it, already_saved: true }
              : it
          );
          return {
            ...old,
            items: updatedItems,
            all_saved: updatedItems.length > 0 && updatedItems.every((i) => i.already_saved),
          };
        }
      );
      void queryClient.invalidateQueries({ queryKey: ['media'] });
    },
  });
}

