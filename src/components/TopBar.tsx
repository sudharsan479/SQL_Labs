import {
  Cloud,
  LogIn,
  LogOut,
  Moon,
  PanelLeft,
  RefreshCw,
  Sun,
} from 'lucide-react';
import type { CloudUser } from '../cloud/supabaseClient';
import type { ThemeMode } from '../engine/types';
import { SqlLabsLogo } from './SqlLabsLogo';

export type SyncStatus = 'local' | 'syncing' | 'synced' | 'error';

interface TopBarProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  activeDbName: string;
  tableCount: number;
  tempTableCount: number;
  isReady: boolean;
  user: CloudUser | null;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  onOpenAuthModal: () => void;
  onSignOut: () => void;
  onManualSync: () => void;
}

function formatSyncTime(ts: number | null): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function TopBar({
  theme,
  onToggleTheme,
  sidebarOpen,
  onToggleSidebar,
  activeDbName,
  tableCount,
  tempTableCount,
  isReady,
  user,
  syncStatus,
  lastSyncedAt,
  onOpenAuthModal,
  onSignOut,
  onManualSync,
}: TopBarProps) {
  return (
    <header className="h-12 shrink-0 flex items-center justify-between gap-4 px-4 border-b border-slate-300 dark:border-slate-800/90 bg-[#E9EEF5] dark:bg-[#0E131D]">
      {/* Zone 1: Brand */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Hide explorer' : 'Show explorer'}
          aria-label={sidebarOpen ? 'Hide explorer' : 'Show explorer'}
          className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-700 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 hover:bg-slate-300/60 dark:hover:bg-slate-800/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
          <SqlLabsLogo className="w-6 h-6 shrink-0" />
          <span
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            SQL Labs
          </span>
        </div>
      </div>

      {/* Zone 2: Minimal active workspace context */}
      <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap overflow-hidden">
        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
          {activeDbName}
        </span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">
          {isReady
            ? `${tableCount} ${tableCount === 1 ? 'table' : 'tables'}${
                tempTableCount > 0 ? `, ${tempTableCount} temp` : ''
              }`
            : 'Loading'}
        </span>
        {user && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Cloud
                className={`w-3.5 h-3.5 ${
                  syncStatus === 'error'
                    ? 'text-red-600 dark:text-red-400'
                    : syncStatus === 'syncing'
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              />
              <span>
                {syncStatus === 'syncing'
                  ? 'Syncing'
                  : syncStatus === 'error'
                    ? 'Sync error'
                    : lastSyncedAt
                      ? `Synced ${formatSyncTime(lastSyncedAt)}`
                      : 'Synced'}
              </span>
            </span>
          </>
        )}
      </div>

      {/* Zone 3: Theme & Account */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-medium text-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700/80 bg-white dark:bg-[#141B29] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Light</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-slate-700" />
              <span className="hidden sm:inline">Dark</span>
            </>
          )}
        </button>

        {user ? (
          <div className="flex items-center gap-1.5 pl-1 border-l border-slate-300 dark:border-slate-700">
            <button
              type="button"
              onClick={onManualSync}
              disabled={syncStatus === 'syncing' || !isReady}
              title="Sync now"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700/80 bg-white dark:bg-[#141B29] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin text-blue-600 dark:text-blue-400' : ''}`}
              />
              <span className="hidden md:inline">Sync</span>
            </button>

            <span
              className="hidden sm:inline max-w-[120px] truncate text-xs font-medium text-slate-700 dark:text-slate-300 px-1"
              title={user.email}
            >
              {user.displayName}
            </span>

            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700/80 bg-white dark:bg-[#141B29] hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
}
