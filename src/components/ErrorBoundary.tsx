import React from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('JanSathi UI ErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed?.error) {
          friendly = `${parsed.error}${parsed.path ? ` (${parsed.operationType || 'access'} on ${parsed.path})` : ''}`;
        }
      } catch {
        // plain error message
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F5F7FA] dark:bg-[#101B2B] px-4 py-12">
          <div className="max-w-md w-full js-card p-6 sm:p-8 text-center">
            <div className="w-12 h-12 mx-auto rounded-full bg-[#D94B4B]/10 text-[#D94B4B] flex items-center justify-center mb-4">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
              Something went wrong
            </h1>
            <p className="mt-2 text-xs text-[#66758A] dark:text-[#AAB8C8] break-words">
              {friendly}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.href = '/';
              }}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" /> Reload JanSathi AI
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
