// friends-table — the server that runs every Play with friends table.
//
// One POST per request from a player's browser (src/platform/friendServerNet.js).
// The table rules are src/engine/friendServer.js, bundled into ./core.js by
// scripts/build-friend-server.mjs. Each table is one row of public.friend_tables
// (supabase/migrations/…_friend_tables.sql), read and written with the service
// role key Supabase gives every function; nobody else can read that table, so
// the deck and hole cards never leave the server except as each player's own
// view. Pushes go out on Supabase Realtime, each to that player's own channel.
//
// Deploy: the Supabase MCP deploy_edge_function or
//   supabase functions deploy friends-table --no-verify-jwt
// (no JWT check: the table's own rules decide who may do what, and the site's
// key may be a publishable key rather than a JWT).

import { handleRequest, newTableCode, playerTopic } from './core.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const REST = `${URL_}/rest/v1/friend_tables`;
// Reports on a player (op 'report'): migration …_friend_reports.sql, RLS on with no
// policies, so only this function (service role) can write or read them.
const REPORTS = `${URL_}/rest/v1/friend_reports`;
const HEADERS = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const MAX_BODY = 8_000;
// Tables nobody has touched for this long are cleared away when someone opens a new one
// (a closed table's row too: it's kept as { closed: true } until then, so someone
// who missed the news is told "The host closed the table." rather than "no such code").
const STALE_MS = 2 * 24 * 60 * 60 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

async function load(code: string) {
  const r = await fetch(`${REST}?code=eq.${encodeURIComponent(code)}&select=rev,record`, { headers: HEADERS });
  if (!r.ok) throw new Error(`load ${r.status}`);
  const rows = await r.json();
  return rows[0] || null;
}

// Saves only if nobody else saved since we read it (rev unchanged). true = saved.
async function save(code: string, prevRev: number, record: unknown) {
  const r = await fetch(`${REST}?code=eq.${encodeURIComponent(code)}&rev=eq.${prevRev}`, {
    method: 'PATCH', headers: { ...HEADERS, Prefer: 'return=representation' },
    body: JSON.stringify({ rev: prevRev + 1, record, updated_at: new Date().toISOString() }),
  });
  if (!r.ok) throw new Error(`save ${r.status}`);
  return (await r.json()).length === 1;
}

async function insert(code: string, record: unknown) {
  const r = await fetch(REST, {
    method: 'POST', headers: { ...HEADERS, Prefer: 'return=minimal' },
    body: JSON.stringify({ code, rev: 0, record }),
  });
  if (r.status === 409) return false;
  if (!r.ok) throw new Error(`insert ${r.status}`);
  return true;
}

// Stores reports the table made (handleRequest's `reports`). true = all stored.
async function storeReports(rows: unknown[]) {
  if (!rows?.length) return true;
  const r = await fetch(REPORTS, { method: 'POST', headers: { ...HEADERS, Prefer: 'return=minimal' }, body: JSON.stringify(rows) });
  if (!r.ok) { console.error('report', r.status, await r.text()); return false; }
  return true;
}

async function clearStale() {
  const before = new Date(Date.now() - STALE_MS).toISOString();
  await fetch(`${REST}?updated_at=lt.${before}`, { method: 'DELETE', headers: HEADERS }).catch(() => {});
}

async function push(code: string, pushes: { to: string; msg: unknown }[]) {
  if (!pushes.length) return;
  const messages = await Promise.all(pushes.map(async (p) => ({
    topic: await playerTopic(code, p.to), event: 'm', payload: p.msg, private: false,
  })));
  const r = await fetch(`${URL_}/realtime/v1/api/broadcast`, { method: 'POST', headers: HEADERS, body: JSON.stringify({ messages }) });
  if (!r.ok) console.error('broadcast', r.status, await r.text());
}

// Sent after the reply, so the player who moved doesn't wait for everyone else's news.
function later(p: Promise<unknown>) {
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p.catch((e) => console.error(e)));
  else p.catch((e) => console.error(e));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ t: 'error', msg: 'POST only.' }, 405);
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ t: 'error', msg: 'Too much at once.' }, 413);
  let body: any;
  try { body = JSON.parse(text); } catch { return json({ t: 'error', msg: 'Something went wrong.' }, 400); }
  if (!body || typeof body !== 'object') return json({ t: 'error', msg: 'Something went wrong.' }, 400);
  const started = Date.now();
  try {
    if (body.op === 'open') {
      for (let i = 0; i < 8; i++) {
        const code = newTableCode(rng);
        const res = handleRequest(null, { ...body, code }, { now: Date.now(), rng });
        if (!res.changed) return json(res.reply);
        if (!(await insert(code, res.record))) continue;   // code taken: try another
        later(clearStale());
        return json({ ...res.reply, ms: Date.now() - started });
      }
      return json({ t: 'error', msg: 'Could not open a table. Try again.' }, 503);
    }
    const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    for (let tries = 0; tries < 6; tries++) {
      const row = await load(code);
      const res = handleRequest(row?.record || null, { ...body, code }, { now: Date.now(), rng });
      if (!row || !res.changed) return json({ ...res.reply, ms: Date.now() - started });
      // (A close's record is just { closed: true }: the table itself is gone.)
      if (await save(code, row.rev, res.record)) {
        later(push(code, res.pushes));
        // A report is stored before the reply says it was sent.
        if (res.reports?.length && !(await storeReports(res.reports))) {
          return json({ t: 'error', msg: 'Could not send the report. Try again later.', state: res.reply, ms: Date.now() - started });
        }
        return json({ ...res.reply, ms: Date.now() - started });
      }
      // Someone else's move got in first: read the table again and redo this one on top.
    }
    return json({ t: 'error', msg: 'The table is busy. Try again.' }, 503);
  } catch (e) {
    console.error(e);
    return json({ t: 'error', msg: 'Something went wrong.' }, 500);
  }
});
