import React from 'react';
import { extractComponentStackNames, reportUnexpectedError } from '../utils/observability';

type State = { hasError: boolean };

export class AppErrorBoundary extends React.Component<React.PropsWithChildren, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportUnexpectedError('react:error-boundary', error, {
      componentNames: extractComponentStackNames(info.componentStack)
    });
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <main className="ui-auth-shell min-h-screen flex items-center justify-center px-6 text-center">
          <div className="ui-surface p-8">
            <h1 className="text-2xl font-bold">Não foi possível carregar esta tela.</h1>
            <p className="ui-owner-help mt-3">Recarregue a página para tentar novamente.</p>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
