/**
 * cloudSync.js — cloud save: your chips, stats and hand history follow your
 * account between devices and survive clearing the browser.
 *
 * Sign-in is Supabase Auth (an emailed sign-in link or code, and Google when it
 * is switched on). Each account has one row in `cloud_saves`
 * (supabase/migrations/…_cloud_save.sql): the save (a snapshot of the synced
 * localStorage keys, rules in engine/cloudSave.js) and a revision number.
 * Row Level Security lets an account read and write only its own row.
 *
 * - The first sign-in on a device links it: an empty cloud save takes this
 *   device's progress, an empty device takes the cloud save, and when both have
 *   progress the player picks which to keep.
 * - While linked, every change to a synced key (storage.js sends
 *   'poker-saved-data-changed') is sent about two seconds later. Each send says
 *   which revision it builds on; if another device saved in between, nothing is
 *   overwritten and the player is offered the newer save.
 * - A linked device loads a newer cloud save before the app draws (main.jsx),
 *   and checks again when the tab comes back to the front.
 *
 * The app's own Supabase client keeps its sign-in under its own storage key,
 * apart from the Friends tables' client (platform/friendNet.js), which stays
 * signed out.
 */
import {
  makeSnapshot, normalizeSnapshot, decideOnLink, fitSnapshot, summarize, sameSnapshot,
  unknownItems, withUnknownItems, snapshotBytes, MAX_SAVE_BYTES,
} from '../engine/cloudSave.js';
import { readSyncedItems, writeSyncedItems, loadCloudMeta, saveCloudMeta, loadCloudUnknown, saveCloudUnknown, clearBotsResume, BOT_CHIPS_KEY } from './storage.js';
import { testOverrides } from '../engine/testOverrides.js';
import { bumpBankEpoch } from './botsSeat.js';
import { stampSave, saveNeedsUpdate, UPDATE_MSG } from '../engine/protocol.js';
import { APP_VERSION } from './appVersion.js';
import { isNativeApp, AUTH_REDIRECT, APP_RESUME_EVENT } from './native.js';

const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY;
// "1" once Google sign-in is set up in Supabase (Vercel env var).
const GOOGLE_ON = import.meta.env?.VITE_GOOGLE_SIGNIN === '1';
const TABLE = 'cloud_saves';
export const PUSH_DELAY_MS = 2000;

let client = null;
let fakeClient = false;
let clientPromise = null;

// Tests (unit, and e2e through the cloudSave test override) use a stand-in.
export function useCloudClientForTests(c) { client = c; fakeClient = !!c; clientPromise = null; }

export function cloudConfigured() {
  return !!client || !!testOverrides().cloudSave || !!(SUPABASE_URL && SUPABASE_KEY);
}
export function googleSignInOn() {
  return GOOGLE_ON || !!testOverrides().cloudSaveGoogle || (fakeClient && !!client?.google);
}

async function getClient() {
  if (client) return client;
  if (!clientPromise) {
    clientPromise = (async () => {
      if (testOverrides().cloudSave) {
        const { fakeCloudClient } = await import('./cloudFake.js');
        client = fakeCloudClient({ persist: true, google: !!testOverrides().cloudSaveGoogle });
        fakeClient = true;
        return client;
      }
      if (!(SUPABASE_URL && SUPABASE_KEY)) return null;
      const { createClient } = await import('@supabase/supabase-js');
      client = createClient(SUPABASE_URL, SUPABASE_KEY, {
        // In the app a sign-in comes back through com.paulyang.pokertrainer://auth
        // with a one-time code (PKCE), handed over by finishAppSignIn; the website
        // keeps reading the sign-in from its own address as before.
        auth: isNativeApp()
          ? { storageKey: 'poker-trainer-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' }
          : { storageKey: 'poker-trainer-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
      return client;
    })();
  }
  return clientPromise;
}

// ── State the profile menu and the pop-ups read ──────────────────────────────
// status: 'off' (not set up) | 'starting' | 'signed-out' | 'linking' | 'synced'
//   | 'saving' | 'offline' | 'choose' (both have progress) | 'newer' (another
//   device saved newer progress) | 'upgrade' (a newer copy of the app wrote the
//   save and says this copy is too old: nothing is loaded or sent until sign-out)
// signInError: why a sign-in that came back to the page (Google, or an emailed
//   link) didn't finish, in plain words; '' when none did.
// providers: how this account can sign in ('email', 'google'), from Supabase.
// justSignedIn: a sign-in that came back to the page (Google, an emailed link)
//   just finished, so the app can say so once.
let state = { status: 'starting', email: '', savedAt: 0, error: '', choice: null, signInError: '', providers: [], justSignedIn: false };
const listeners = new Set();
function setState(patch) {
  // A save from a newer copy of the app said this one may not sync it
  // (engine/protocol.js): syncing stays stopped, whatever comes next, until sign-out.
  if (state.status === 'upgrade' && patch.status && !['signed-out', 'off', 'starting'].includes(patch.status)) patch = { ...patch, status: 'upgrade', error: UPDATE_MSG };
  state = { ...state, ...patch };
  listeners.forEach(cb => { try { cb(state); } catch {} });
}
export function cloudState() { return state; }
export function onCloudState(cb) { listeners.add(cb); cb(state); return () => listeners.delete(cb); }

let user = null;            // the signed-in Supabase user (not anonymous)
let pending = null;         // { cloudRow, metaRev } while the player picks (metaRev: this browser's revision when asked)
let pushTimer = null;
let pushing = null;
let started = false;
let cameBackFromSignIn = false; // this load came back from Google or an emailed link
let appDrawn = false;          // the screens have read storage: a new save needs a restart
let changedDuringPush = false;

// Where a freshly loaded save takes effect: every screen reads storage when it
// mounts, so the page starts over. Tests swap this out.
let reloadPage = () => { try { window.location.reload(); } catch {} };
export function setReloadForTests(fn) { reloadPage = fn; }

const localSnapshot = () => makeSnapshot(readSyncedItems());
const realUser = (u) => (u && !u.is_anonymous ? u : null);

async function fetchRow(c, cols = 'data, rev, updated_at') {
  const { data, error } = await c.from(TABLE).select(cols).eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  // A newer copy of the app wrote this save and says this copy is too old to
  // read or write it: nothing is loaded or sent, and the player is asked to update.
  if (data && saveNeedsUpdate(data.data)) {
    setState({ status: 'upgrade', error: UPDATE_MSG, choice: null });
    throw new Error(UPDATE_MSG);
  }
  // Whatever a newer version of the app saved that this one doesn't know is
  // carried along in this device's next save (writeSave), never dropped.
  if (data && data.data !== undefined) saveCloudUnknown(user.id, unknownItems(data.data));
  return data || null;
}

function applyCloud(row) {
  const snap = normalizeSnapshot(row.data);
  const changedHere = !sameSnapshot(localSnapshot(), snap);
  // A Bots table this tab kept (a reload brings it back) was seated from this
  // device's bank. With another bank in its place it would come back splitting
  // the new bank into the old table's stack and reserve: forget it, so the Bots
  // screen starts at setup with the cloud bank.
  // A table open in another tab of this browser hears it too (botsSeat
  // BANK_EPOCH_KEY) and closes without writing its stack into the new bank.
  if ((readSyncedItems()[BOT_CHIPS_KEY] ?? null) !== (snap.items[BOT_CHIPS_KEY] ?? null)) { clearBotsResume(); bumpBankEpoch(); }
  writeSyncedItems(snap.items);
  saveCloudMeta({ userId: user.id, rev: row.rev, dirty: false });
  setState({ status: 'synced', savedAt: Date.parse(row.updated_at) || Date.now(), choice: null });
  return changedHere;
}

// Sends this device's save. base: the revision it builds on (0 = no row yet).
// A save made since then is never written over: the send reports a conflict.
async function writeSave(c, base) {
  const unknown = loadCloudUnknown(user.id);
  const room = MAX_SAVE_BYTES - snapshotBytes({ items: unknown });
  // The save says which app and protocol wrote it (engine/protocol.js).
  const snap = stampSave(withUnknownItems(fitSnapshot(localSnapshot(), room), unknown), APP_VERSION);
  const now = new Date().toISOString();
  if (base === 0) {
    const { error } = await c.from(TABLE).insert({ user_id: user.id, data: snap, rev: 1, updated_at: now });
    if (error) {
      if (error.code === '23505') return { conflict: true }; // another device made the row first
      throw error;
    }
    return { rev: 1, at: now };
  }
  const { data, error } = await c.from(TABLE)
    .update({ data: snap, rev: base + 1, updated_at: now })
    .eq('user_id', user.id).eq('rev', base)
    .select('rev');
  if (error) throw error;
  if (!data || data.length === 0) return { conflict: true };
  return { rev: base + 1, at: now };
}

async function noteConflict(c) {
  const row = await fetchRow(c);
  if (!row) { await push({ now: true }); return; }
  pending = { cloudRow: row, metaRev: loadCloudMeta()?.rev ?? null };
  setState({ status: 'newer', choice: { local: summarize(localSnapshot()), cloud: summarize(row.data) } });
}

// Sends the save now (or after the short delay that groups quick changes).
export function push({ now = false } = {}) {
  const meta = loadCloudMeta();
  if (!user || !meta || meta.userId !== user.id) return Promise.resolve();
  if (state.status === 'choose' || state.status === 'newer' || state.status === 'upgrade') return Promise.resolve();
  clearTimeout(pushTimer);
  if (!now) {
    pushTimer = setTimeout(() => { push({ now: true }); }, PUSH_DELAY_MS);
    return Promise.resolve();
  }
  if (pushing) return pushing.then(() => (loadCloudMeta()?.dirty ? push({ now: true }) : undefined));
  pushing = withPushLock(async () => {
    const c = await getClient();
    // Under the lock another tab may have signed out or linked another account.
    const m = loadCloudMeta();
    if (!user || !m || m.userId !== user.id) return;
    setState({ status: 'saving' });
    changedDuringPush = false;
    try {
      let res = await writeSave(c, m.rev);
      if (res.conflict) {
        const next = await ownConflict(c);
        if (next == null) return; // another device's save: the player was asked
        if (next.same) {
          saveCloudMeta({ userId: user.id, rev: next.same.rev, dirty: changedDuringPush });
          setState({ status: 'synced', savedAt: Date.parse(next.same.updated_at) || Date.now(), error: '' });
          return;
        }
        res = await writeSave(c, next.base);
        if (res.conflict) {
          // Moved on again in between: look again on the next send.
          if (await ownConflict(c)) { saveCloudMeta({ ...loadCloudMeta(), dirty: true }); push(); }
          return;
        }
      }
      // A change made while this send was on its way stays marked for the next one.
      saveCloudMeta({ userId: user.id, rev: res.rev, dirty: changedDuringPush });
      setState({ status: 'synced', savedAt: Date.parse(res.at) || Date.now(), error: '' });
    } catch (e) {
      setState({ status: 'offline', error: e?.message || 'Could not reach the cloud' });
    }
  }).finally(() => { pushing = null; });
  return pushing;
}

// Tabs of one browser share the save and its revision (localStorage), but each
// sends on its own: one tab at a time, so the second builds on the first's
// revision instead of being refused (Web Locks; without them both still send).
function withPushLock(fn) {
  let started = false;
  const run = () => { started = true; return fn(); };
  try {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
    if (locks && typeof locks.request === 'function') {
      return locks.request('poker-trainer-cloud-push', run).catch((e) => (started ? undefined : run()));
    }
  } catch {}
  return run();
}

// A send was refused: the cloud row isn't at the revision it built on. When the
// row is this device's own (another tab of this browser sent it: the shared
// revision has caught up with the row's, or it already holds exactly this save) there's
// nothing to ask: { same: row } when it holds this save, { base } to send on
// top of it (0: the row is gone). null: another device saved newer progress,
// and the player is asked.
async function ownConflict(c) {
  const row = await fetchRow(c);
  if (!row) return { base: 0 };
  const local = localSnapshot();
  if (sameSnapshot(local, row.data) || sameSnapshot(fitSnapshot(local), row.data)) return { same: row };
  const meta = loadCloudMeta();
  // Only the same revision is this browser's own. A row behind it was made again
  // since (deleted or reset, then saved anew by another device from rev 1): the
  // player is asked, never written over.
  if (meta && meta.userId === user.id && meta.rev === row.rev) return { base: row.rev };
  pending = { cloudRow: row, metaRev: loadCloudMeta()?.rev ?? null };
  setState({ status: 'newer', choice: { local: summarize(local), cloud: summarize(row.data) } });
  return null;
}

function onLocalChange() {
  const meta = loadCloudMeta();
  if (!user || !meta || meta.userId !== user.id) return;
  if (pushing) changedDuringPush = true;
  saveCloudMeta({ ...meta, dirty: true });
  push();
}

// First contact for a signed-in user on this device (or after a restart).
// Returns true when the device's data was replaced and the page should restart.
async function link() {
  const c = await getClient();
  setState({ status: 'linking', email: user.email || '', error: '' });
  let row;
  try { row = await fetchRow(c); } catch (e) {
    setState({ status: 'offline', error: e?.message || 'Could not reach the cloud' });
    return false;
  }
  const meta = loadCloudMeta();
  if (meta && meta.userId === user.id) {
    // Already linked: catch up with the cloud, or send what's new here.
    if (!row) { await push({ now: true }); return false; }
    if (row.rev > meta.rev) {
      if (!meta.dirty) return applyCloud(row);
      pending = { cloudRow: row, metaRev: loadCloudMeta()?.rev ?? null };
      setState({ status: 'newer', choice: { local: summarize(localSnapshot()), cloud: summarize(row.data) } });
      return false;
    }
    setState({ status: 'synced', savedAt: Date.parse(row.updated_at) || 0 });
    if (meta.dirty) await push({ now: true });
    return false;
  }
  const local = localSnapshot();
  const decision = decideOnLink(local, row ? normalizeSnapshot(row.data) : null);
  if (decision === 'download') return applyCloud(row);
  if (decision === 'same') {
    saveCloudMeta({ userId: user.id, rev: row.rev, dirty: false });
    setState({ status: 'synced', savedAt: Date.parse(row.updated_at) || 0 });
    return false;
  }
  if (decision === 'ask') {
    pending = { cloudRow: row, metaRev: loadCloudMeta()?.rev ?? null };
    setState({ status: 'choose', choice: { local: summarize(local), cloud: summarize(row.data) } });
    return false;
  }
  // upload
  saveCloudMeta({ userId: user.id, rev: row ? row.rev : 0, dirty: true });
  await push({ now: true });
  return false;
}

// The player's answer to 'choose' or 'newer'.
// 'cloud': this device takes the cloud save (the page restarts with it).
// 'device': this device's progress becomes the save, over the cloud copy the
//   player was shown. If yet another save landed since, nothing is written
//   over: the player is shown that newer save instead.
export async function resolveChoice(which) {
  if (!pending || !user) return;
  const { cloudRow, metaRev } = pending;
  // Another tab of this browser answered the same question already (it kept
  // this device's save over that row, or took the row): this browser's revision
  // has moved since the question came up, to that row's or past it, with
  // nothing left to send. This question is stale, and acting on it would apply
  // the old cloud save over that answer (or write over the one it kept).
  const m = loadCloudMeta();
  if (m && m.userId === user.id && !m.dirty && m.rev !== metaRev && m.rev >= cloudRow.rev) {
    pending = null;
    setState({ status: 'synced', choice: null, error: '' });
    return;
  }
  const c = await getClient();
  const asked = { status: state.status, choice: state.choice };
  pending = null;
  if (which === 'cloud') {
    if (applyCloud(cloudRow)) reloadPage();
    return;
  }
  setState({ status: 'saving', choice: null, error: '' });
  // This device's progress replaces that save, all of it.
  saveCloudUnknown(user.id, null);
  try {
    const res = await writeSave(c, cloudRow.rev);
    if (res.conflict) { await noteConflict(c); return; }
    saveCloudMeta({ userId: user.id, rev: res.rev, dirty: false });
    setState({ status: 'synced', savedAt: Date.parse(res.at) || Date.now(), error: '' });
  } catch (e) {
    // Couldn't reach the cloud: the question comes back, so the player can try again.
    pending = { cloudRow, metaRev };
    const error = e?.message || 'Could not reach the cloud';
    setState({ status: asked.status, choice: asked.choice && { ...asked.choice, error }, error });
  }
}

// "Try again" after the cloud couldn't be reached: a device that isn't linked
// yet (the first contact failed) links again; a linked one sends its changes.
export async function retryCloud() {
  if (!user) return;
  const meta = loadCloudMeta();
  if (pending) return;
  if (!meta || meta.userId !== user.id) {
    if (await link() && appDrawn) reloadPage();
    return;
  }
  await push({ now: true });
}

// Back at the front: another device may have saved since.
async function checkForNewer() {
  const meta = loadCloudMeta();
  if (!user || !meta || meta.userId !== user.id || pending) return;
  try {
    const c = await getClient();
    const row = await fetchRow(c);
    if (!row) return;
    if (row.rev > meta.rev) {
      pending = { cloudRow: row, metaRev: loadCloudMeta()?.rev ?? null };
      setState({ status: 'newer', choice: { local: summarize(localSnapshot()), cloud: summarize(row.data) } });
    } else if (meta.dirty) {
      push({ now: true });
    }
  } catch { /* offline: try again next time */ }
}

// Every way this account signs in. Supabase joins a Google sign-in to the
// account with the same (verified) email, so one account can have both.
export function providersOf(u) {
  const list = [
    ...(Array.isArray(u?.app_metadata?.providers) ? u.app_metadata.providers : []),
    ...(u?.app_metadata?.provider ? [u.app_metadata.provider] : []),
    ...(Array.isArray(u?.identities) ? u.identities.map(i => i?.provider) : []),
  ].filter(p => typeof p === 'string' && p);
  return [...new Set(list)].sort((a, b) => (a === 'google' ? -1 : b === 'google' ? 1 : a.localeCompare(b)));
}

async function onSignedIn(u) {
  if (user && user.id === u.id) return false;
  user = u;
  setState({ signInError: '', providers: providersOf(u), justSignedIn: cameBackFromSignIn });
  cameBackFromSignIn = false;
  return link();
}

function onSignedOut() {
  user = null;
  pending = null;
  clearTimeout(pushTimer);
  saveCloudMeta(null);
  saveCloudUnknown(null, null);
  setState({ status: 'signed-out', email: '', savedAt: 0, choice: null, error: '', providers: [] });
}

// Called once before the app draws. Resolves when a linked device has caught up
// with its cloud save (or after timeoutMs, so a slow network never blocks play).
export async function startCloud({ timeoutMs = 2500 } = {}) {
  if (started) return;
  started = true;
  if (!cloudConfigured()) { setState({ status: 'off' }); return; }
  if (typeof window !== 'undefined') {
    window.addEventListener('poker-saved-data-changed', onLocalChange);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForNewer();
      else if (loadCloudMeta()?.dirty) push({ now: true });
    });
    // The app back at the front (platform/nativeStart.js).
    window.addEventListener(APP_RESUME_EVENT, () => checkForNewer());
  }
  const work = (async () => {
    const c = await getClient();
    if (!c) { setState({ status: 'off' }); return; }
    c.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return; // getSession below covers it
      const u = realUser(session?.user);
      // Defer: Supabase asks callbacks not to await other calls inside.
      setTimeout(async () => {
        if (u) { if (await onSignedIn(u) && appDrawn) reloadPage(); }
        else if (event === 'SIGNED_OUT' || user) onSignedOut();
        else if (state.status === 'starting') setState({ status: 'signed-out' });
      }, 0);
    });
    const { data } = await c.auth.getSession();
    const u = realUser(data?.session?.user);
    if (!u) { if (state.status === 'starting') setState({ status: 'signed-out' }); return; }
    // Before the app draws a newer save just lands in storage; after (a slow
    // network outlasted the wait) the page restarts with it.
    if (await onSignedIn(u) && appDrawn) reloadPage();
  })().catch(e => setState({ status: 'offline', error: e?.message || 'Could not reach the cloud' }));
  // Only a linked device, or one coming back from a sign-in link, waits; anyone
  // else sees the app straight away while sign-in loads behind it.
  const fromLink = typeof window !== 'undefined'
    && /access_token=|[?&]code=|error_description=/.test(`${window.location.hash}${window.location.search}`);
  const failed = typeof window !== 'undefined' ? takeRedirectError() : '';
  cameBackFromSignIn = fromLink && !failed;
  if (failed) setState({ signInError: failed });
  const wait = loadCloudMeta() || fromLink ? timeoutMs : 0;
  await Promise.race([work, new Promise(r => setTimeout(r, wait))]);
  appDrawn = true;
}

// ── Signing in and out ───────────────────────────────────────────────────────

// A sign-in that went to Google (or an emailed link) and came back without
// finishing returns here with error / error_description in the address (hash
// or query). Turn it into plain words for the profile menu, and take it out of
// the address so a reload doesn't show it again.
export function redirectErrorText(params) {
  const code = String(params.get('error') || '');
  const desc = String(params.get('error_description') || '');
  const errCode = String(params.get('error_code') || '');
  if (!code && !desc) return '';
  if (/access_denied/i.test(code) && !desc) return 'Google sign-in was cancelled.';
  if (/expired|otp_expired/i.test(`${errCode} ${desc}`)) return 'That sign-in link has expired. Ask for a new one.';
  if (/exchange external code|invalid_client|server_error/i.test(`${code} ${desc}`)) {
    return 'Google sign-in didn\u2019t finish. Try again, or use your email instead.';
  }
  return 'Sign-in didn\u2019t finish. Try again, or use the other way to sign in.';
}

const AUTH_ERROR_KEYS = ['error', 'error_code', 'error_description'];

function takeRedirectError() {
  try {
    const { hash, search, pathname } = window.location;
    const h = new URLSearchParams(hash.replace(/^#/, ''));
    const q = new URLSearchParams(search);
    const text = redirectErrorText(h.has('error') || h.has('error_description') ? h : q);
    if (!text) return '';
    AUTH_ERROR_KEYS.forEach(k => { h.delete(k); q.delete(k); });
    const qs = q.toString();
    const hs = h.toString();
    window.history.replaceState(window.history.state, '', `${pathname}${qs ? `?${qs}` : ''}${hs ? `#${hs}` : ''}`);
    return text;
  } catch { return ''; }
}

export function clearSignInError() {
  if (state.signInError || state.justSignedIn) setState({ signInError: '', justSignedIn: false });
}

// Where a sign-in comes back to: this page on the website, the app's own
// address in the app (platform/native.js AUTH_REDIRECT).
const here = () => (isNativeApp() ? AUTH_REDIRECT
  : typeof window === 'undefined' ? undefined : `${window.location.origin}${window.location.pathname}`);

export async function sendSignInLink(email) {
  const c = await getClient();
  const { error } = await c.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: here(), shouldCreateUser: true } });
  if (error) throw error;
}

// The 6-digit code in the same email, for opening the email on another device.
export async function verifySignInCode(email, code) {
  const c = await getClient();
  const { data, error } = await c.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
  if (error) throw error;
  const u = realUser(data?.user);
  if (u && await onSignedIn(u)) reloadPage();
}

export async function signInWithGoogle() {
  const c = await getClient();
  const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } });
  if (error) throw error;
}

// Sign in with Apple (the iPhone app only, Apple's rule 4.8), through
// Supabase's Apple provider in the phone's browser, back through the app's
// address like Google. Needs Paul's Apple and Supabase setup (docs/mobile.md).
export async function signInWithApple() {
  const c = await getClient();
  const { error } = await c.auth.signInWithOAuth({ provider: 'apple', options: { redirectTo: here() } });
  if (error) throw error;
}

// The app was opened at com.paulyang.pokertrainer://auth?code=… (an emailed
// link, Google or Apple): swap the one-time code for the sign-in. Supabase's
// sign-in event then links the save, as on the website. A sign-in that came
// back with an error shows it in the profile menu. Returns true when signed in.
export async function finishAppSignIn(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  const params = new URLSearchParams(u.search);
  const hash = new URLSearchParams(u.hash.replace(/^#/, ''));
  const failed = redirectErrorText(params.has('error') || params.has('error_description') ? params : hash);
  if (failed) { setState({ signInError: failed }); return false; }
  const code = params.get('code');
  if (!code) return false;
  const c = await getClient();
  if (!c) return false;
  cameBackFromSignIn = true;
  const { error } = await c.auth.exchangeCodeForSession(code);
  if (error) {
    cameBackFromSignIn = false;
    setState({ signInError: /expired|invalid/i.test(String(error.message || '')) ? 'That sign-in link has expired. Ask for a new one.' : 'Sign-in didn\u2019t finish. Try again, or use the other way to sign in.' });
    return false;
  }
  return true;
}

// Signing out keeps this device's copy; it just stops sending changes.
export async function signOutCloud() {
  if (pushing) await pushing;
  if (loadCloudMeta()?.dirty && state.status !== 'choose' && state.status !== 'newer') await push({ now: true });
  const c = await getClient();
  await c.auth.signOut();
  onSignedOut();
}

// Is someone signed in to cloud save on this device?
export function cloudSignedIn() { return !!user; }

// Delete account (Profile → Your data): the sign-in itself first, through the
// delete-account Edge Function (it needs the service role), then the save row
// (own row only, cloud_saves_delete_own), then sign out. The caller then
// erases this device's data. Returns { deletedSignIn, deletedSave }: when the
// function isn't deployed yet the save is still deleted and deletedSignIn is
// false, so the screen can say the email sign-in itself is still there.
export async function deleteCloudAccount() {
  const c = await getClient();
  if (!c || !user) return { deletedSignIn: false, deletedSave: false };
  clearTimeout(pushTimer);
  let deletedSignIn = false;
  try {
    const { error } = await c.functions.invoke('delete-account', { method: 'POST' });
    deletedSignIn = !error;
  } catch { deletedSignIn = false; }
  let deletedSave = deletedSignIn;
  if (!deletedSave) {
    const { error } = await c.from(TABLE).delete().eq('user_id', user.id);
    if (error) throw error;
    deletedSave = true;
  }
  saveCloudMeta(null);
  try { await c.auth.signOut(); } catch {}
  onSignedOut();
  return { deletedSignIn, deletedSave };
}

// Help → Send feedback: one row in the feedback table (insert only, nobody can
// read it from the app). Returns true when it was sent.
// true when sent, 'limited' when the database's rate limit refused it (too many
// from this visitor lately), false otherwise.
export async function sendFeedback({ text, kind = 'idea', contact = '', page = '', visitor = '' }) {
  const c = await getClient();
  if (!c) return false;
  const row = { message: String(text).slice(0, 2000), kind, contact: String(contact).slice(0, 200), page: String(page).slice(0, 100), user_agent: (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 300) };
  if (visitor) row.visitor = String(visitor).slice(0, 40);
  try {
    let { error } = await c.from('feedback').insert(row);
    // Until the feedback-limit migration is applied the table has no visitor
    // column: send the same note without it.
    if (error && row.visitor && missingColumn(error, 'visitor')) {
      delete row.visitor;
      ({ error } = await c.from('feedback').insert(row));
    }
    if (error && /rate_limited/.test(String(error.message || ''))) return 'limited';
    return !error;
  } catch { return false; }
}

export function missingColumn(error, column) {
  const msg = String(error?.message || '');
  return error?.code === 'PGRST204' || (msg.includes(column) && /column/i.test(msg));
}

// Until the client_errors migration is applied there's no table: stop asking.
let noErrorTable = false;
export function missingTable(error) {
  const msg = String(error?.message || '');
  return error?.code === 'PGRST205' || error?.code === '42P01' || /could not find the table|does not exist/i.test(msg);
}

// One client error report (platform/errorReports.js); best effort, never throws.
export async function sendClientError(report) {
  try {
    if (noErrorTable) return false;
    const c = await getClient();
    if (!c) return false;
    const { error } = await c.from('client_errors').insert(report);
    if (error && missingTable(error)) noErrorTable = true;
    return !error;
  } catch { return false; }
}

// The app's push token (platform/push.js) into push_tokens (migration
// 20270102180000_push_tokens.sql, not applied yet: then nothing is saved).
let noPushTable = false;
export async function sendPushToken(row) {
  try {
    if (noPushTable) return false;
    const c = await getClient();
    if (!c) return false;
    const { error } = await c.from('push_tokens').upsert(row, { onConflict: 'token', ignoreDuplicates: true });
    if (error && missingTable(error)) noPushTable = true;
    return !error;
  } catch { return false; }
}

// Unit tests start each case fresh.
export function resetCloudForTests() {
  clearTimeout(pushTimer);
  state = { status: 'starting', email: '', savedAt: 0, error: '', choice: null };
  user = null; pending = null; pushing = null; started = false; appDrawn = false; changedDuringPush = false;
  listeners.clear();
}
