// Things only the website does, not the native shells or the test browsers:
//   - registers the service worker (public/sw.js) so the app can be installed
//     and opens offline (production builds over https only);
//   - counts page views with Vercel Web Analytics (no cookies, nothing that
//     identifies anyone; listed in the privacy policy). It does nothing until
//     Web Analytics is switched on for the project in Vercel.
import { isAutomatedBrowser } from '../ui/automation.js';
import { isNativeApp } from './native.js';

const onWebsite = () => typeof window !== 'undefined'
  && window.location.protocol === 'https:'
  && !isNativeApp()
  && !isAutomatedBrowser();

export function startWebApp() {
  if (!import.meta.env.PROD || !onWebsite()) return;
  try {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
    }
  } catch {}
  try {
    window.va = window.va || function va(...a) { (window.vaq = window.vaq || []).push(a); };
    const s = document.createElement('script');
    s.defer = true;
    s.src = '/_vercel/insights/script.js';
    document.head.appendChild(s);
  } catch {}
}
