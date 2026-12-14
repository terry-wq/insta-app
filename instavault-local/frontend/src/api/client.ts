import axios, { AxiosError } from 'axios';

export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(message: string, code = 'API_ERROR', status = 500, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

// Held strictly in JS memory (never persisted to localStorage/sessionStorage)
let accessTokenInMemory: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessTokenInMemory = token;
}

export function getAccessToken(): string | null {
  return accessTokenInMemory;
}

export function registerUnauthorizedHandler(handler: () => void): void {
  onUnauthorizedCallback = handler;
}

export const apiClient = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

apiClient.interceptors.request.use((config) => {
  if (accessTokenInMemory) {
    config.headers.Authorization = `Bearer ${accessTokenInMemory}`;
  }
  return config;
});

interface BackendErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
  detail?: string;
}

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<BackendErrorPayload>) => {
    const status = error.response?.status ?? 500;
    const data = error.response?.data;

    const code = data?.error?.code ?? `HTTP_${status}`;
    const message =
      data?.error?.message ??
      (typeof data?.detail === 'string' ? data.detail : null) ??
      error.message ??
      'Error inesperado de comunicación con el servidor.';
    const details = data?.error?.details;

    const requestUrl = error.config?.url ?? '';
    const isPanelAuthRoute =
      requestUrl.includes('/auth/login') ||
      requestUrl.includes('/auth/setup') ||
      requestUrl.includes('/auth/me');
    const isIgAuthError = code.startsWith('IG_');

    if (status === 401 && !isPanelAuthRoute && !isIgAuthError) {
      accessTokenInMemory = null;
      if (onUnauthorizedCallback) {
        onUnauthorizedCallback();
      }
    }

    return Promise.reject(new ApiError(message, code, status, details));
  }
);
