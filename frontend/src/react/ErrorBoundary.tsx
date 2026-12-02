import { PageStatus } from './ui/page/PageStatus';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { i18n } from '../ui/legacyI18n.ts';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] caught:', error.message, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <PageStatus
          className="error-boundary-fallback"
          state="error"
          message={i18n('error.generic', 'Something went wrong.')}
          retryLabel={i18n('error.retry', 'Try again')}
          onRetry={() => this.setState({ hasError: false, error: null })}
        />
      );
    }
    return this.props.children;
  }
}
