import { useRef, useState } from 'react';
import { Download, LogIn, Upload, X } from 'lucide-react';
import {
  getIsSupabaseConfigured,
  signInWithEmail,
  signInWithGoogleOAuth,
  signUpWithEmail,
} from '../cloud/supabaseClient';
import { SqlLabsLogo } from './SqlLabsLogo';

interface AuthModalProps {
  isOpen: boolean;
  supabaseReady: boolean;
  onClose: () => void;
  onExportWorkspaceBackup: () => void;
  onImportWorkspaceBackup: (file: File) => void;
}

export function AuthModal({
  isOpen,
  supabaseReady,
  onClose,
  onExportWorkspaceBackup,
  onImportWorkspaceBackup,
}: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const isConfigured = supabaseReady || getIsSupabaseConfigured();

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email.trim(), password);
        onClose();
      } else {
        const res = await signUpWithEmail(email.trim(), password);
        if (!res.needsEmailConfirmation) {
          onClose();
        } else {
          setNotice('Account created! Check your email inbox to confirm, then sign in.');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleClick = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogleOAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <SqlLabsLogo className="w-5 h-5 shrink-0" />
            <h2
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {isConfigured ? 'Sign in & Cloud Sync' : 'Workspace Sync & Backup'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isConfigured ? (
          <>
            <button
              type="button"
              onClick={() => void handleGoogleClick()}
              disabled={loading}
              className="w-full h-9 rounded-md text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Continue with Google</span>
            </button>

            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              <span>or with email</span>
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-3">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full h-9 px-3 rounded-md text-xs border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
              />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 6 characters)"
                className="w-full h-9 px-3 rounded-md text-xs border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
              />

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
              {notice && <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-9 rounded-md text-xs font-semibold text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'signin'
                    ? 'Sign In'
                    : 'Create Account'}
              </button>
            </form>

            <div className="text-center text-xs text-slate-600 dark:text-slate-400">
              {mode === 'signin' ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('signup');
                  }}
                  className="hover:underline text-blue-700 dark:text-blue-400"
                >
                  Need an account? Create one
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('signin');
                  }}
                  className="hover:underline text-blue-700 dark:text-blue-400"
                >
                  Already have an account? Sign in
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <p>
              Supabase credentials are not detected in this deployment yet. To enable multi-user{' '}
              <strong>Google &amp; Email Sign-In</strong>:
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-700 dark:text-slate-300">
              <li>
                Add <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in Vercel{' '}
                <strong>Settings → Environment Variables</strong> (select All Environments).
              </li>
              <li>
                Open Vercel <strong>Deployments</strong> and click <strong>Redeploy</strong> so the
                live site receives the new variables.
              </li>
              <li>
                In Supabase <strong>Authentication → URL Configuration</strong>, set Site URL to
                your live Vercel URL.
              </li>
            </ol>
          </div>
        )}

        {/* Always-available portable file backup */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Portable Workspace Backup
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportWorkspaceBackup}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Backup</span>
            </button>

            <input
              ref={backupInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onImportWorkspaceBackup(file);
                  e.target.value = '';
                  onClose();
                }
              }}
            />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Backup</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
