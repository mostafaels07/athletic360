import { createRoot } from 'react-dom/client';
import { StoreProvider } from './data/store';
import { RemoteStoreProvider } from './data/remote';
import { backendConfig } from './data/backend';
import { App } from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { SYMBOLS } from './ui/symbols';
import './fonts/fonts.css';
import './styles.css';
import './cobrand.css';

// Live mode when a database is configured (see data/backend.ts); demo mode otherwise.
const Provider = backendConfig() ? RemoteStoreProvider : StoreProvider;

document.body.insertAdjacentHTML('afterbegin', SYMBOLS);
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <Provider>
      <App />
    </Provider>
  </ErrorBoundary>,
);
