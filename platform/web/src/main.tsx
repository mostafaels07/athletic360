import { createRoot } from 'react-dom/client';
import { StoreProvider } from './data/store';
import { App } from './App';
import { SYMBOLS } from './ui/symbols';
import './styles.css';

document.body.insertAdjacentHTML('afterbegin', SYMBOLS);
createRoot(document.getElementById('root')!).render(
  <StoreProvider>
    <App />
  </StoreProvider>,
);
