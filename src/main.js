// Entry point: the only place that touches the plain DOM.
// Everything after this is LWC components.
import { createElement } from 'lwc';
import Shell from 'app/shell';

const el = createElement('app-shell', { is: Shell });
document.getElementById('main').appendChild(el);
