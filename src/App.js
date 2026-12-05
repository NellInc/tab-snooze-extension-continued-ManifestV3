import 'sanitize.css';
import React, { Component } from 'react';
import { muiTheme, styledComponentsTheme } from './theme';
import GlobalStyles from './GlobalStyles';
import { ThemeProvider as StyledThemeProvider } from 'styled-components';
import { ThemeProvider } from '@mui/material/styles';
import Router from './Router';

class App extends Component {
  render() {
    return (
      <ThemeProvider theme={muiTheme}>
        <StyledThemeProvider theme={styledComponentsTheme}>
          <React.Fragment>
            <GlobalStyles />
            <Router />
          </React.Fragment>
        </StyledThemeProvider>
      </ThemeProvider>
    );
  }
}

export default App;
