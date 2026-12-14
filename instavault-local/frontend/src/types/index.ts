export type IGConnectionStatus =
  | 'disconnected'
  | 'connected'
  | '2fa_required'
  | 'challenge_required'
  | 'session_expired'
  | 'rate_limited';

export type MediaSourceType = 'story' | 'post' | 'reel' | 'highlight';
export type MediaFileType = 'photo' | 'video';
export type LogLevel = 'INFO' | 'WARNING' | 'ERROR' | 'SUCCESS';

export interface UserMe {
  id: number;
  username: string;
  is_active: boolean;
  created_at: string;
}

export interface SetupStatus {
  needs_setup: boolean;
  admin_username: string;
  env_password_configured: boolean;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in_minutes: number;
  user: UserMe;
}

export interface IGStatus {
  status: IGConnectionStatus;
  username: string | null;
  ig_user_id: string | null;
  last_error: string | null;
  last_verified_at: string | null;
}

export interface IGAuthActionResponse {
  status: IGConnectionStatus;
  username: string;
  ig_user_id?: string | null;
  challenge_channel?: string | null;
  message: string;
}

export interface BotSettings {
  bot_enabled: boolean;
  interval_hours: number;
  download_stories: boolean;
  download_posts: boolean;
  download_reels: boolean;
  min_delay_seconds: number;
  max_delay_seconds: number;
  max_posts_per_user: number;
  target_usernames: string[];
  exclude_usernames: string[];
  updated_at: string;
}

export interface BotSettingsUpdate {
  bot_enabled: boolean;
  interval_hours: number;
  download_stories: boolean;
  download_posts: boolean;
  download_reels: boolean;
  min_delay_seconds: number;
  max_delay_seconds: number;
  max_posts_per_user: number;
  target_usernames: string[];
  exclude_usernames: string[];
}

export interface BotRunSummary {
  trigger: string;
  users_processed: number;
  stories_downloaded: number;
  posts_downloaded: number;
  skipped_existing: number;
  errors: number;
  status: string;
}

export interface BotStatus {
  is_running: boolean;
  stop_requested: boolean;
  bot_enabled: boolean;
  ig_status: IGConnectionStatus;
  current_username: string | null;
  started_at: string | null;
  last_run_at: string | null;
  next_run_at: string | null;
  last_summary: BotRunSummary | null;
}

export interface TrackedUserSummary {
  id: number;
  ig_user_id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  story_count: number;
  post_count: number;
  total_count: number;
  last_media_at: string | null;
}

export interface MediaItem {
  id: number;
  ig_media_id: string;
  ig_parent_pk: string;
  ig_code: string | null;
  username: string;
  source_type: MediaSourceType;
  media_type: MediaFileType;
  file_url: string;
  file_rel_path: string;
  file_size_bytes: number;
  mime_type: string;
  duration_seconds: number | null;
  caption: string | null;
  taken_at: string;
  downloaded_at: string;
  is_favorite: boolean;
}

export interface MediaListResponse {
  items: MediaItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface MediaStats {
  total_items: number;
  stories_count: number;
  highlights_count: number;
  posts_count: number;
  reels_count: number;
  favorites_count: number;
  tracked_users_count: number;
  storage_usage_bytes: number;
}

export interface MediaFilterParams {
  username?: string;
  source_type?: MediaSourceType | '';
  media_type?: MediaFileType | '';
  favorites_only?: boolean;
  date_from?: string;
  date_to?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface LiveFollowingUser {
  ig_user_id: string;
  username: string;
  full_name: string;
  profile_pic_url: string | null;
  is_private: boolean;
}

export interface LiveStoryItem {
  story_pk: string;
  ig_code: string | null;
  username: string;
  user_pk: string;
  media_type: MediaFileType;
  media_url: string;
  proxy_url: string;
  thumbnail_url: string | null;
  duration_seconds: number | null;
  taken_at: string;
  already_saved: boolean;
}

export interface ActivityLogEntry {
  id: number | null;
  level: LogLevel;
  category: string;
  message: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface ActivityLogListResponse {
  items: ActivityLogEntry[];
  total: number;
}

export interface LiveProfileLookup {
  ig_user_id: string;
  username: string;
  full_name: string;
  profile_pic_url: string | null;
  is_private: boolean;
  biography: string | null;
  media_count: number | null;
}

export interface LivePostResource {
  ig_media_id: string;
  media_type: MediaFileType;
  media_url: string;
  proxy_url: string;
  thumbnail_url: string | null;
  proxy_thumbnail_url: string | null;
  duration_seconds: number | null;
  already_saved: boolean;
}

export interface LivePostItem {
  post_pk: string;
  ig_code: string | null;
  username: string;
  user_pk: string;
  avatar_url: string | null;
  source_type: 'post' | 'reel' | 'highlight';
  media_type: 'photo' | 'video' | 'carousel';
  caption: string | null;
  taken_at: string;
  resources: LivePostResource[];
  already_saved: boolean;
}

export interface SavePostResult {
  saved_items: MediaItem[];
  newly_saved_count: number;
  already_existed_count: number;
}

export interface LiveHighlightSummary {
  highlight_pk: string;
  title: string;
  cover_url: string | null;
  proxy_cover_url: string | null;
  media_count: number;
  username: string;
  user_pk: string;
}

export interface LiveHighlightItem {
  story_pk: string;
  ig_code: string | null;
  username: string;
  user_pk: string;
  media_type: MediaFileType;
  media_url: string;
  proxy_url: string;
  thumbnail_url: string | null;
  duration_seconds: number | null;
  taken_at: string;
  already_saved: boolean;
}

export interface LiveHighlightDetail {
  highlight_pk: string;
  title: string;
  username: string;
  user_pk: string;
  items: LiveHighlightItem[];
  all_saved: boolean;
}

