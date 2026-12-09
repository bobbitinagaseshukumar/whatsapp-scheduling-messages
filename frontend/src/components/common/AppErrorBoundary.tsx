import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './Button';
import { Card } from './Card';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
  supportReferenceId: string | null;
}

function generateSupportReferenceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `UI-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    }
  } catch {
    // Ignore crypto fallback in constrained runtimes
  }
  return `UI-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
}

/**
 * Top-level error boundary preventing unexpected render exceptions from blanking the UI.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  public state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
    supportReferenceId: null,
  };

  public static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected rendering error occurred.',
      supportReferenceId: generateSupportReferenceId(),
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('Unhandled React UI exception', error, errorInfo);
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: null, supportReferenceId: null });
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
          <Card className="w-full max-w-md space-y-5 p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-navy-900">Something went wrong</h1>
              <p className="text-sm text-slate-600">
                An unexpected interface error occurred while displaying this view. No unsaved server
                actions were committed.
              </p>
              {this.state.supportReferenceId && (
                <p className="pt-1 font-mono text-xs text-slate-500">
                  Reference ID: {this.state.supportReferenceId}
                </p>
              )}
              {import.meta.env.DEV && this.state.errorMessage && (
                <p className="mt-2 rounded-lg bg-slate-100 p-2 font-mono text-xs text-rose-700">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Button
                type="button"
                variant="outline"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={() => {
                  this.handleReset();
                  window.location.reload();
                }}
              >
                Reload Page
              </Button>
              <a
                href="/"
                onClick={this.handleReset}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-700"
              >
                <Home className="h-4 w-4" />
                Return Home
              </a>
            </div>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
