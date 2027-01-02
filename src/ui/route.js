// The app's few pages besides the lobby: /privacy, /terms, /delete-account, and a "not found"
// page for any other path (vercel.json sends every path to index.html). The
// lobby is "/" (and index.html). navigate() changes the address without a
// reload; App listens for ROUTE_EVENT and the browser's back button.
export const ROUTE_EVENT = 'poker-route';
export const PAGES = ['privacy', 'terms', 'delete-account'];

const base = () => {
  try { return (import.meta.env?.BASE_URL || '/').replace(/\/$/, ''); } catch { return ''; }
};

// 'lobby' | 'privacy' | 'terms' | 'delete-account' | 'notfound'
export function pageOf(pathname) {
  let p = String(pathname || '/');
  const b = base();
  if (b && p.startsWith(b)) p = p.slice(b.length);
  p = p.replace(/\/+$/, '') || '/';
  if (p === '/' || p === '/index.html') return 'lobby';
  const name = p.slice(1).toLowerCase();
  return PAGES.includes(name) ? name : 'notfound';
}

export function currentPage() {
  if (typeof window === 'undefined') return 'lobby';
  // The native shells load from a file path: always the lobby there.
  if (window.location.protocol === 'file:' || window.location.protocol === 'capacitor:') return 'lobby';
  return pageOf(window.location.pathname);
}

export function navigate(page) {
  const path = page === 'lobby' ? `${base()}/` : `${base()}/${page}`;
  try {
    window.history.pushState({}, '', path + (page === 'lobby' ? window.location.search : ''));
    window.dispatchEvent(new CustomEvent(ROUTE_EVENT));
    window.scrollTo({ top: 0 });
  } catch {}
}

// A link to a page that changes the address without reloading.
export function pageLinkProps(page) {
  return {
    href: page === 'lobby' ? `${base()}/` : `${base()}/${page}`,
    onClick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); navigate(page); },
  };
}
