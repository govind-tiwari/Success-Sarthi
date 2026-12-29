import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error && parsed?.operationType) {
        readable = `Database ${parsed.operationType} error at ${parsed.path ?? 'collection'}: ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Application boundary caught error:', error);
    try {
      if (typeof window === 'undefined' || typeof fetch !== 'function') return;
      const payload = {
        source: 'error_boundary',
        errorType: error.name || 'Error',
        message: (error.message || 'Unknown error').slice(0, 1000),
        stackTrace: (error.stack || '').slice(0, 4000),
        component: 'ErrorBoundary',
        route: window.location?.pathname || '',
        contextJson: {
          componentStack: (errorInfo?.componentStack || '').slice(0, 2000),
        },
      };
      void import('../lib/backend/providers/firebase/auth')
        .then(async ({ getFirebaseAuthHeaders }) => {
          const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
          if (!headers.Authorization) return;
          await fetch('/api/developer/errors', {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
            keepalive: true,
          });
        })
        .catch(() => {
          // Best-effort reporting must never disrupt the fallback UI
        });
    } catch {
      // Best-effort reporting must never disrupt the fallback UI
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] p-6">
          <div className="max-w-lg w-full rounded-lg border border-slate-200 bg-white p-8">
            <h2 className="font-display text-2xl font-semibold text-[#0F2942]">
              Something interrupted this view
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 rounded-md bg-[#0F2942] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3D5C]"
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
