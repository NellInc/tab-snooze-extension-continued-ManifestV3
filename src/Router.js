// @flow

import React, { Fragment, Suspense, lazy } from 'react';
import { HashRouter, Route } from 'react-router-dom';
import SnoozePanel from './components/SnoozePanel';
import {
  POPUP_PATH,
  OPTIONS_PATH,
  TODO_PATH,
  FIRST_SNOOZE_PATH,
  RATE_TS_PATH,
  BETA_PATH,
  TUTORIAL_PATH,
} from './paths';

const AsyncOptionsPage = lazy(() => import('./components/OptionsPage'));
const AsyncTodoPage = lazy(() => import('./components/TodoPage'));
const AsyncFirstSnoozeDialog = lazy(() => import('./components/dialogs/FirstSnoozeDialog'));
const AsyncRateTSDialog = lazy(() => import('./components/dialogs/RateTSDialog'));
const AsyncBetaDialog = lazy(() => import('./components/dialogs/BetaDialog'));
const AsyncTutorial = lazy(() => import('./components/dialogs/Tutorial'));

const Router = () => (
  // "noslash" - creates hashes like # and #sunshine/lollipops
  <HashRouter hashType="noslash">
    <Suspense fallback={null}>
      <Fragment>
        <Route path={POPUP_PATH} component={SnoozePanel} />
        <Route path={OPTIONS_PATH} component={AsyncOptionsPage} />
        <Route path={TODO_PATH} component={AsyncTodoPage} />
        <Route
          path={FIRST_SNOOZE_PATH}
          component={AsyncFirstSnoozeDialog}
        />
        <Route path={RATE_TS_PATH} component={AsyncRateTSDialog} />
        <Route path={BETA_PATH} component={AsyncBetaDialog} />
        <Route path={TUTORIAL_PATH} component={AsyncTutorial} />
      </Fragment>
    </Suspense>
  </HashRouter>
);

export default Router;
