import { createRoot } from 'react-dom/client';
import '../../core/src/tokens.css';
import 'katex/dist/katex.min.css';
import '../../core/src/markdown.css';
import './styles.css';
import App from './App';
import { PrefsProvider, applyDocumentPrefs } from './lib/prefs';

const container = document.getElementById('root');
if (!container) throw new Error('Root element not found');

const initialPrefs = window.daily?.initialPrefs || { lang: 'en', theme: 'system' };
const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
const initialTheme =
  initialPrefs.theme === 'system' ? (systemDark ? 'dark' : 'light') : initialPrefs.theme;
applyDocumentPrefs(initialPrefs.lang, initialTheme, initialPrefs.theme);

createRoot(container).render(
  <PrefsProvider>
    <App />
  </PrefsProvider>
);
