import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('QueryLab ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#E9EEF5] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
          <div className="max-w-md rounded-lg border border-red-300 dark:border-red-900/60 bg-white dark:bg-[#111827] p-6 space-y-3">
            <h1 className="text-base font-semibold text-red-600 dark:text-red-400">
              Something went wrong in QueryLab
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-8 px-4 rounded-md text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
