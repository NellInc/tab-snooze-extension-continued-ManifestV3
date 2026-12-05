// @flow
// Bugsnag is disabled for Manifest V3 service worker compatibility.
// This module provides a stub ErrorBoundary to avoid breaking the app.

import React, { Component } from 'react';

type Props = {
  children: React$Node,
};

type State = {
  hasError: boolean,
};

// Simple ErrorBoundary replacement that logs errors to console
export class ErrorBoundary extends Component<Props, State> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: { componentStack: string }) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return <div>Something went wrong.</div>;
    }
    return this.props.children;
  }
}

// Stub bugsnag client that does nothing
const bugsnagClient = {
  notify: (error: Error) => console.error('Error:', error),
};

export default bugsnagClient;
