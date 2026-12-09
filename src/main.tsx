import { render } from '@solidjs/web';
import { App } from './ui-new/App';

// Inter (self-hosted, no Google Fonts request)
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

render(() => <App />, root);
