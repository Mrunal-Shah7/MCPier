// Catches an error thrown while drawing a page, so one broken page (or dialog) never leaves the whole
// dashboard blank: the sidebar stays, and the page says what happened with a way on.
import { Component, type ReactNode } from 'react';
import { ErrorMessage } from '@/components/common';
import { Button } from '@/components/ui/button';

interface Props {
  children: ReactNode;
  /** A new value (the page's path) tries again. */
  resetKey?: string;
}

export class ErrorBoundary extends Component<Props, { error?: Error }> {
  override state: { error?: Error } = {};

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidUpdate(previous: Props): void {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: undefined });
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-lg space-y-3 px-4 py-10">
        <ErrorMessage error={this.state.error} title="This page could not be shown" />
        <Button type="button" variant="outline" onClick={() => this.setState({ error: undefined })}>
          Try again
        </Button>
      </div>
    );
  }
}
