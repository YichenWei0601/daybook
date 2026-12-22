import { createRoot } from 'react-dom/client';
import '../../core/src/tokens.css';
import '../../core/src/markdown.css';
import './styles.css';
import App from './App';

const container = document.getElementById('root');
if (!container) throw new Error('Root element not found');

createRoot(container).render(<App />);
