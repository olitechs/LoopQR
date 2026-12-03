import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

export class ErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, message: error instanceof Error ? error.message : null };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error("Unhandled application error:", error, info.componentStack);
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-[100svh] items-center justify-center bg-stone-50 px-4">
        <div className="w-full max-w-md rounded-card border border-stone-200 bg-white p-8 text-center shadow-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger">
            <AlertTriangle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-stone-950">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm leading-6 text-stone-500">
            {this.state.message
              ? `The app hit an unexpected problem. ${this.state.message}`
              : "The app hit an unexpected problem. Reload to continue."}
          </p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button
              type="button"
              variant="outline"
              className="h-11 bg-white"
              onClick={() => window.location.reload()}
            >
              Reload
            </Button>
            <Button type="button" asChild>
              <Link to="/" className="h-11">
                Back to LoopQR
              </Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
