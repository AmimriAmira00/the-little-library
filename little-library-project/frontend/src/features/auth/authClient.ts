import { apiFetch } from '../sync/syncEngine';

export interface AuthSession {
  enabled: boolean;
  authenticated: boolean;
}

export async function fetchAuthSession(): Promise<AuthSession> {
  const result = await apiFetch<AuthSession>('/auth/session', { method: 'GET' });
  if (!result.ok || !result.data) return { enabled: false, authenticated: true };
  return { enabled: result.data.enabled === true, authenticated: result.data.authenticated === true };
}

export async function loginWithPassword(password: string): Promise<string | null> {
  const result = await apiFetch<{ authenticated?: boolean; detail?: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  if (result.ok) return null;
  return result.data?.detail ?? 'Sign in failed. Please try again.';
}

export async function logoutSession(): Promise<void> {
  await apiFetch('/auth/logout', { method: 'POST' });
}
