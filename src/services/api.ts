/**
 * Browser API boundary for AICMS.
 *
 * Authentication cookies are sent with credentials: 'include'. The server is
 * the source of truth for identity and authorization; this client only
 * normalizes requests, attaches the double-submit CSRF token for state-changing
 * calls, and normalizes API error envelopes.
 */

const configuredBase = (import.meta.env.VITE_API_BASE_URL || '/api/v1').trim();
const API_BASE = configuredBase.replace(/\/+$/, '');

export interface ApiErrorPayload {
  code: string;
  message: string;
  requestId?: string;
  fieldErrors?: Record<string, string[]>;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = payload.code;
    this.requestId = payload.requestId;
    this.fieldErrors = payload.fieldErrors;
  }
}

type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  body?: BodyInit | null;
  json?: unknown;
};

const normalizePath = (path: string): string => (path.startsWith('/') ? path : `/${path}`);

const readCookie = (name: string): string | null => {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const raw = trimmed.slice(prefix.length);
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
};

/**
 * The CSRF cookie mirrors the session cookie prefix (default `aicms_csrf`, or
 * `__Host-aicms_csrf` when the deployment uses a `__Host-` session cookie).
 */
const readCsrfToken = (): string | null => {
  for (const name of ['aicms_csrf', '__Host-aicms_csrf']) {
    const value = readCookie(name);
    if (value) return value;
  }
  return null;
};

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { json, headers: inputHeaders, body: rawBody, ...init } = options;
  const headers = new Headers(inputHeaders);
  const method = (init.method ?? 'GET').toString().toUpperCase();

  if (!SAFE_METHODS.has(method) && !headers.has('X-CSRF-Token')) {
    const csrfToken = readCsrfToken();
    if (csrfToken) headers.set('X-CSRF-Token', csrfToken);
  }

  let body = rawBody;
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(json);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${normalizePath(path)}`, {
      ...init,
      method,
      body,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiClientError(0, {
      code: 'NETWORK_ERROR',
      message: 'Could not reach the AICMS service. Check your connection and try again.',
    });
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const envelope =
      payload && typeof payload === 'object' && 'error' in payload
        ? (payload as { error?: Partial<ApiErrorPayload> }).error
        : undefined;

    throw new ApiClientError(response.status, {
      code: typeof envelope?.code === 'string' ? envelope.code : 'REQUEST_FAILED',
      message:
        typeof envelope?.message === 'string'
          ? envelope.message
          : `The request failed with status ${response.status}.`,
      requestId: typeof envelope?.requestId === 'string' ? envelope.requestId : undefined,
      fieldErrors:
        envelope?.fieldErrors && typeof envelope.fieldErrors === 'object'
          ? envelope.fieldErrors
          : undefined,
    });
  }

  if (!payload || typeof payload !== 'object' || !('data' in payload)) {
    return undefined as T;
  }
  return (payload as { data: T }).data;
}

/** User-facing message for a failed API call, preferring field-level detail. */
export const getApiErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof ApiClientError) {
    if (error.fieldErrors) {
      const first = Object.values(error.fieldErrors).flat().find((entry) => entry);
      if (first) return first;
    }
    if (error.message) return error.message;
  }
  return fallback;
};

// ---------------------------------------------------------------------------
// Service metadata
// ---------------------------------------------------------------------------

export interface ApiInfo {
  service: string;
  version: string;
  apiVersion: string;
  endpoints: Record<string, string>;
  oauthProviders?: string[];
}

export const getApiInfo = (): Promise<ApiInfo> => apiRequest<ApiInfo>('/', { method: 'GET' });

export interface ApiHealth {
  status: 'ok' | 'ready';
  service: string;
  version: string;
  database?: 'reachable';
}

export const getApiHealth = (): Promise<ApiHealth> =>
  apiRequest<ApiHealth>('/health/ready', { method: 'GET' });

export interface MailOutboxMessage {
  id: string;
  to: string;
  subject: string;
  body: string;
  date: string;
}/**
 * Development-only server outbox (file mail transport). Returns an empty list
 * when the endpoint is not available (production, SMTP, or another machine).
 */
export const getMailOutbox = async (): Promise<MailOutboxMessage[]> => {
  try {
    const data = await apiRequest<{ messages: MailOutboxMessage[] }>('/dev/mail-outbox', {
      method: 'GET',
    });
    return data.messages ?? [];
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) return [];
    throw error;
  }
};

export interface DevUserConferenceRole {
  conferenceId: string;
  conference: string;
  name: string;
  status: string;
  roles: string[];
}

export interface DevUserSummary {
  id: string;
  name: string;
  email: string;
  isTestAccount: boolean;
  systemRoles: string[];
  conferenceRoles: DevUserConferenceRole[];
}

/**
 * Development-only user switcher. Returns null when the feature is not
 * available (production, flag off, or a non-local caller).
 */
export const getDevUsers = async (): Promise<DevUserSummary[] | null> => {
  try {
    const data = await apiRequest<{ users: DevUserSummary[] }>('/dev/users', { method: 'GET' });
    return data.users ?? [];
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) return null;
    throw error;
  }
};

/** Ends the current session and signs in as another user (development only). */
export const switchDevUser = (userId: string): Promise<{ user: AuthUser }> =>
  apiRequest<{ user: AuthUser }>('/dev/switch-user', { method: 'POST', json: { userId } });

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

/** Identity payload returned by the server. Never contains password material. */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  affiliation: string;
  country: string;
  interests: string[];
  orcid: string | null;
  bio: string | null;
  avatarUrl: string | null;
  coiInstitutions: string[];
  twoFactorEnabled: boolean;
  emailVerified: boolean;
  systemRoles: string[];
  createdAt: string;
}

export type OAuthProvider = 'google' | 'microsoft';

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  affiliation?: string;
  country?: string;
  interests?: string[];
}

export interface LoginResponse {
  requiresTwoFactor: boolean;
  user?: AuthUser;
  expiresAt?: string;
}

export interface TwoFactorVerifyInput {
  code?: string;
  recoveryCode?: string;
}

export interface UpdateProfileInput {
  name?: string;
  affiliation?: string;
  country?: string;
  interests?: string[];
  coiInstitutions?: string[];
  orcid?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
}

export interface AuthSessionInfo {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  userAgent: string | null;
  current: boolean;
}

export const authRegister = (
  input: RegisterInput
): Promise<{
  user: AuthUser;
  verificationRequired: boolean;
  verificationExpiresInSeconds: number;
  resendAvailableInSeconds: number;
}> => apiRequest('/auth/register', { method: 'POST', json: input });

export const authLogin = (email: string, password: string): Promise<LoginResponse> =>
  apiRequest('/auth/login', { method: 'POST', json: { email, password } });

export const authVerifyTwoFactor = (
  input: TwoFactorVerifyInput
): Promise<{ requiresTwoFactor: false; user: AuthUser }> =>
  apiRequest('/auth/two-factor/verify', { method: 'POST', json: input });

export const authVerifyEmail = (
  email: string,
  code: string
): Promise<{ verified: boolean; user: AuthUser }> =>
  apiRequest('/auth/email/verify', { method: 'POST', json: { email, code } });

export const authResendVerification = (
  email: string
): Promise<{ message: string; retryAfterSeconds: number }> =>
  apiRequest('/auth/email/resend', { method: 'POST', json: { email } });

export const authForgotPassword = (email: string): Promise<{ message: string }> =>
  apiRequest('/auth/password/forgot', { method: 'POST', json: { email } });

export const authResetPassword = (
  token: string,
  newPassword: string
): Promise<{ reset: boolean }> =>
  apiRequest('/auth/password/reset', { method: 'POST', json: { token, newPassword } });

export const authMe = (): Promise<{ user: AuthUser }> =>
  apiRequest('/auth/me', { method: 'GET' });

export const authUpdateMe = (input: UpdateProfileInput): Promise<{ user: AuthUser }> =>
  apiRequest('/auth/me', { method: 'PATCH', json: input });

export const authChangePassword = (
  currentPassword: string,
  newPassword: string
): Promise<{ changed: boolean }> =>
  apiRequest('/auth/password/change', {
    method: 'POST',
    json: { currentPassword, newPassword },
  });

export const authLogout = (): Promise<{ loggedOut: boolean }> =>
  apiRequest('/auth/logout', { method: 'POST' });

export const authSetupTwoFactor = (): Promise<{ secret: string; otpauthUri: string }> =>
  apiRequest('/auth/2fa/setup', { method: 'POST' });

export const authEnableTwoFactor = (code: string): Promise<{ enabled: boolean; recoveryCodes: string[] }> =>
  apiRequest('/auth/2fa/enable', { method: 'POST', json: { code } });

export const authDisableTwoFactor = (
  password: string,
  code: string
): Promise<{ enabled: boolean }> =>
  apiRequest('/auth/2fa/disable', { method: 'POST', json: { password, code } });

export const authListSessions = (): Promise<{ sessions: AuthSessionInfo[] }> =>
  apiRequest('/auth/sessions', { method: 'GET' });

export const authRevokeSession = (
  sessionId: string
): Promise<{ revoked: boolean; revokedCurrent: boolean }> =>
  apiRequest(`/auth/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });

export const authRevokeOtherSessions = (): Promise<{ revokedCount: number }> =>
  apiRequest('/auth/sessions/revoke-others', { method: 'POST' });

/** Browser navigation target that starts the server-side OAuth authorization-code flow. */
export const getOAuthStartUrl = (provider: OAuthProvider): string =>
  `${API_BASE}/auth/oauth/${provider}`;
