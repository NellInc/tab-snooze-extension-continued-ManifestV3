// @flow
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './bugsnag';

const rootEl = document.getElementById('root');

if (!rootEl) {
  throw new Error('React root element is missing');
}

rootEl.style.width = "max-content";

const root = createRoot(rootEl);
root.render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);