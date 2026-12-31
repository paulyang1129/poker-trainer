// delete-account — deletes the signed-in player's account: their email
// sign-in (auth.users) and, through `on delete cascade`, their cloud save row.
// Called by Profile → Your data → Delete account (src/platform/cloudSync.js
// deleteCloudAccount) with the player's own session token. Deleting a sign-in
// needs the service role, which only a function has; the token is checked with
// Supabase Auth first, so a player can only ever delete themselves.
//
// Deploy (not done by a Vercel build):
//   supabase functions deploy delete-account
// (JWT verification stays on: only a signed-in player can call it.)

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? SERVICE;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: 'Not signed in' }, 401);

  // Who is asking: the user the token belongs to.
  const me = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON, Authorization: auth } });
  if (!me.ok) return json({ error: 'Not signed in' }, 401);
  const user = await me.json();
  if (!user?.id || user.is_anonymous) return json({ error: 'Not signed in' }, 401);

  // Delete exactly that user (their cloud_saves row goes with it).
  const del = await fetch(`${URL_}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
    method: 'DELETE',
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
  });
  if (!del.ok) return json({ error: `Could not delete (${del.status})` }, 500);
  return json({ deleted: true });
});
