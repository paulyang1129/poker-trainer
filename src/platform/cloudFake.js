// A stand-in for the bits of Supabase that cloud save uses (auth by emailed
// code, one table with own-row access), for unit tests and the Playwright
// specs (cloudSave test override). Never used by a real visitor: the app only
// loads it when a test asks for it.
//
// The sign-in code is always 123456. With persist, the "server" and the
// sign-in live in localStorage keys the app never syncs, so a reload keeps
// both and a test can clear the app's own data to play a new device.

export const FAKE_CODE = '123456';
const SERVER_KEY = '__POKER_FAKE_CLOUD__';
const SESSION_KEY = '__POKER_FAKE_CLOUD_SESSION__';

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const idFor = (email) => `user-${email.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;

export function fakeServer() {
  return { rows: {}, offline: false, sentCodes: [], users: {} };
}

export function fakeCloudClient({ server = null, persist = false, google = false } = {}) {
  const srv = server || (persist ? null : fakeServer());
  const loadSrv = () => {
    if (srv) return srv;
    try { return JSON.parse(localStorage.getItem(SERVER_KEY)) || fakeServer(); } catch { return fakeServer(); }
  };
  const saveSrv = (s) => { if (!srv) localStorage.setItem(SERVER_KEY, JSON.stringify(s)); };

  let session = null;
  if (persist) { try { session = JSON.parse(localStorage.getItem(SESSION_KEY)); } catch {} }
  const setSession = (s) => {
    session = s;
    if (persist) { if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY); }
  };
  const authCbs = [];
  const emit = (event) => authCbs.forEach(cb => setTimeout(() => cb(event, clone(session)), 0));
  const offlineError = () => ({ message: 'Failed to fetch', code: 'offline' });
  const tick = () => new Promise(r => setTimeout(r, 1));

  // Accounts the stand-in knows: email → when it was made. A sign-in to a new
  // email makes one (as Supabase does), so created_at tells a new account.
  const accountFor = (email, name = '') => {
    const s = loadSrv();
    s.users = s.users || {};
    const key = email.toLowerCase();
    if (!s.users[key]) { s.users[key] = new Date().toISOString(); saveSrv(s); }
    return { created_at: s.users[key], user_metadata: name ? { full_name: name } : {} };
  };
  const signInAs = (email, provider = 'email', name = '') => {
    const acct = accountFor(email, name);
    setSession({ user: { id: idFor(email), email, is_anonymous: false, ...acct, app_metadata: { provider, providers: [provider] } }, access_token: 'fake' });
    emit('SIGNED_IN');
    return clone(session);
  };

  const auth = {
    async getSession() { await tick(); return { data: { session: clone(session) }, error: null }; },
    onAuthStateChange(cb) {
      authCbs.push(cb);
      setTimeout(() => cb('INITIAL_SESSION', clone(session)), 0);
      return { data: { subscription: { unsubscribe() { authCbs.splice(authCbs.indexOf(cb), 1); } } } };
    },
    async signInWithOtp({ email, options = {} }) {
      await tick();
      const s = loadSrv();
      if (s.offline) return { error: offlineError() };
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: { message: 'Unable to validate email address: invalid format' } };
      if (options.shouldCreateUser === false && !(s.users || {})[email.toLowerCase()]) {
        return { error: { message: 'Signups not allowed for otp', code: 'otp_disabled', status: 422 } };
      }
      s.sentCodes.push(email);
      saveSrv(s);
      return { data: {}, error: null };
    },
    async verifyOtp({ email, token }) {
      await tick();
      if (token !== FAKE_CODE) return { data: {}, error: { message: 'Token has expired or is invalid' } };
      const sess = signInAs(email);
      return { data: { user: sess.user, session: sess }, error: null };
    },
    async signInWithOAuth({ provider }) {
      await tick();
      if (provider !== 'google' || !google) return { error: { message: 'Unsupported provider: provider is not enabled' } };
      signInAs('google.player@example.com', 'google', 'Google Player');
      return { data: {}, error: null };
    },
    async signOut() { await tick(); setSession(null); emit('SIGNED_OUT'); return { error: null }; },
  };

  // Row Level Security: only the signed-in user's own row is visible.
  const mine = (s, filters) => {
    const uid = session?.user?.id;
    if (!uid) return null;
    if (filters.user_id !== undefined && filters.user_id !== uid) return null;
    const row = s.rows[uid];
    if (!row) return null;
    for (const [k, v] of Object.entries(filters)) if (row[k] !== v) return null;
    return row;
  };
  const pick = (row, cols) => {
    if (!row) return null;
    const keys = cols.split(',').map(c => c.trim()).filter(Boolean);
    return Object.fromEntries(keys.map(k => [k, clone(row[k])]));
  };

  function from(table) {
    // Feedback (Help → Send feedback): kept in the fake server's list.
    if (table === 'feedback') {
      return {
        async insert(row) {
          await tick();
          const s = loadSrv();
          if (s.offline) return { error: offlineError() };
          s.feedback = [...(s.feedback || []), clone(row)];
          saveSrv(s);
          return { error: null };
        },
      };
    }
    if (table !== 'cloud_saves') throw new Error(`fake cloud has no table ${table}`);
    return {
      // Delete account: the signed-in user's own row only (cloud_saves_delete_own).
      delete() {
        const filters = {};
        const b = {
          eq(k, v) { filters[k] = v; return b; },
          then(resolve, reject) {
            return (async () => {
              await tick();
              const s = loadSrv();
              if (s.offline) return { error: offlineError() };
              const row = mine(s, filters);
              if (row) { delete s.rows[session.user.id]; saveSrv(s); }
              return { error: null };
            })().then(resolve, reject);
          },
        };
        return b;
      },
      select(cols) {
        const filters = {};
        const b = {
          eq(k, v) { filters[k] = v; return b; },
          async maybeSingle() {
            await tick();
            const s = loadSrv();
            if (s.offline) return { data: null, error: offlineError() };
            return { data: pick(mine(s, filters), cols), error: null };
          },
        };
        return b;
      },
      async insert(row) {
        await tick();
        const s = loadSrv();
        if (s.offline) return { error: offlineError() };
        const uid = session?.user?.id;
        if (!uid || row.user_id !== uid) return { error: { message: 'new row violates row-level security policy', code: '42501' } };
        if (s.rows[uid]) return { error: { message: 'duplicate key value violates unique constraint', code: '23505' } };
        s.rows[uid] = clone(row);
        saveSrv(s);
        return { error: null };
      },
      update(vals) {
        const filters = {};
        const b = {
          eq(k, v) { filters[k] = v; return b; },
          async select(cols) {
            await tick();
            const s = loadSrv();
            if (s.offline) return { data: null, error: offlineError() };
            const row = mine(s, filters);
            if (!row) return { data: [], error: null };
            Object.assign(row, clone(vals));
            saveSrv(s);
            return { data: [pick(row, cols)], error: null };
          },
        };
        return b;
      },
    };
  }

  // Edge functions: delete-account removes the signed-in user (and marks it,
  // so a test can see the sign-in itself was deleted).
  const functions = {
    async invoke(name) {
      await tick();
      const s = loadSrv();
      if (s.offline) return { data: null, error: offlineError() };
      if (name !== 'delete-account' || !session?.user) return { data: null, error: { message: 'not found' } };
      s.deletedUsers = [...(s.deletedUsers || []), session.user.id];
      delete s.rows[session.user.id];
      saveSrv(s);
      return { data: { deleted: true }, error: null };
    },
  };

  return { auth, from, functions, google, _server: loadSrv };
}
