import { render } from '@solidjs/web';
import './app/base.css'; // shared buttons first, so feature styles can build on them
import { App } from './app/App';
import { startP2P } from './p2p/start';

// Inter (self-hosted, no Google Fonts request)
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

render(() => <App />, root);
startP2P(); // phones share with each other first (src/p2p/)
