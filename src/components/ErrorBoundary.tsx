import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary] Uncaught render error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="w-full min-h-screen bg-[#06090e] text-slate-100 flex items-center justify-center p-6 font-mono"
        >
          <div className="max-w-md w-full border border-rose-500/30 bg-slate-950/90 rounded p-6 text-center space-y-4">
            <h1 className="text-lg font-bold tracking-tight text-white">
              Something went wrong
            </h1>
            <p className="text-xs text-slate-400 font-sans leading-relaxed">
              An unexpected display error interrupted this view. Reload to recover your session.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-[3px] bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer transition-colors"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
