import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import './style.css';
import { render } from 'preact';
import { App } from './ui/app.tsx';

// Versi web: service worker menyimpan aplikasi untuk dipakai tanpa internet dan menyalakan pemakaian banyak inti prosesor.
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  void navigator.serviceWorker.register('./sw.js').then(async () => {
    await navigator.serviceWorker.ready;
    if (!crossOriginIsolated && !sessionStorage.getItem('tt.coi')) { sessionStorage.setItem('tt.coi', '1'); location.reload(); }
  }).catch(() => undefined);
}
render(<App />, document.getElementById('app')!);
