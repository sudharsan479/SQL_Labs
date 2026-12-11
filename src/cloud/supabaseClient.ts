import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function cleanVal(val: string | undefined): string {
  return (val ?? '').trim().replace(/^["']|["']$/g, '');
}

const buildUrl = cleanVal(import.meta.env.VITE_SUPABASE_URL as string | undefined);
const buildAnonKey = cleanVal(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

function isValidConfig(url: string, key: string): boolean {
  return Boolean(url && key && url.startsWith('http') && key.length > 10);
}

let activeClient: SupabaseClient | null = isValidConfig(buildUrl, buildAnonKey)
  ? createClient(buildUrl, buildAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

let initPromise: Promise<SupabaseClient | null> | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  return activeClient;
}

export function getIsSupabaseConfigured(): boolean {
  return activeClient !== null;
}

/**
 * Ensures Supabase client is initialized. Uses Vite build-time env vars first,
 * and falls back to /api/config so Vercel runtime env vars (with or without VITE_
 * prefix) also work seamlessly.
 */
export async function initSupabaseClient(): Promise<SupabaseClient | null> {
  if (activeClient) return activeClient;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const res = await fetch('/api/config', { cache: 'no-store' });
      if (!res.ok) return null;
      const cfg = (await res.json()) as {
        supabaseUrl?: string;
        supabaseAnonKey?: string;
      };
      const url = cleanVal(cfg.supabaseUrl);
      const key = cleanVal(cfg.supabaseAnonKey);
      if (!isValidConfig(url, key)) return null;

      activeClient = createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
      return activeClient;
    } catch {
      return null;
    }
  })();

  return initPromise;
}

export function extractOAuthUrlError(): string | null {
  if (typeof window === 'undefined') return null;

  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  const errorDesc =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error');

  if (!errorDesc) return null;

  // Clean error params from URL bar without losing pathname
  window.history.replaceState({}, document.title, window.location.pathname);
  return errorDesc.replace(/\+/g, ' ');
}

export interface CloudUser {
  id: string;
  email: string;
  displayName: string;
}

export async function signInWithGoogleOAuth(): Promise<void> {
  const client = activeClient ?? (await initSupabaseClient());
  if (!client) {
    throw new Error('Supabase authentication is not configured yet.');
  }
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) throw error;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const client = activeClient ?? (await initSupabaseClient());
  if (!client) {
    throw new Error('Supabase authentication is not configured yet.');
  }
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signUpWithEmail(
  email: string,
  password: string,
): Promise<{ needsEmailConfirmation: boolean }> {
  const client = activeClient ?? (await initSupabaseClient());
  if (!client) {
    throw new Error('Supabase authentication is not configured yet.');
  }
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: window.location.origin,
    },
  });
  if (error) throw error;
  return { needsEmailConfirmation: !data.session };
}

export async function signOutCloud(): Promise<void> {
  const client = activeClient;
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) throw error;
}
