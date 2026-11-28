import { RecoveryButton } from './ui/RecoveryButton';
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
        <div className="error-boundary-fallback" style={{ padding: 16, color: 'hsl(0 60% 50%)' }}>
          <p>
            {i18n('error.generic', 'Something went wrong.')}{' '}
            <RecoveryButton
              type="button"
              className="text-btn"
              onClick={() => this.setState({ hasError: false, error: null })}
            >
              {i18n('error.retry', 'Try again')}
            </RecoveryButton>
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}
