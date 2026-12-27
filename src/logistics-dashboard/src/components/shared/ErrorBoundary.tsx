import { Component, type ErrorInfo, type ReactNode } from 'react';
import { PageNotLoaded } from '../../lib/pageNotLoaded';
import EmptySpot from './EmptySpot';
import NotLoaded from './NotLoaded';
import styles from './ErrorBoundary.module.css';

interface Props {
  children: ReactNode;
  /** The page inside. An error ends when this changes. */
  page?: string;
}

interface State {
  hasError: boolean;
  /** The page never arrived, so there is nothing here to try again with. */
  notLoaded?: boolean;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: unknown): State {
    return { hasError: true, notLoaded: error instanceof PageNotLoaded };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  componentDidUpdate(before: Props, { hasError }: State) {
    // Only an error from before the change. The new page can have failed in the same step.
    if (hasError && this.state.hasError && before.page !== this.props.page) this.setState({ hasError: false });
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError && this.state.notLoaded) return <NotLoaded />;
    if (this.state.hasError) {
      return (
        <div className={styles.container}>
          <div className={styles.icon}><EmptySpot /></div>
          <h2 className={styles.title}>Something went wrong</h2>
          <p className={styles.message}>
            An unexpected error occurred on this page. Try again, or go to another page.
          </p>
          <button className={styles.retryButton} onClick={this.handleRetry}>
            Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
