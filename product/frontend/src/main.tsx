import React from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import './styles/theme.css';
import './styles/index.css';

// Mount the React app and load the shared theme first.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
