// /delete-account: how to delete your account in the app, and a way to ask for
// it without the app (Google Play asks every app with accounts for such a web
// page). The ask goes to the feedback table (platform/cloudSync.js
// sendFeedback) as kind 'other' with the page 'delete-account', because the
// table only takes idea / problem / other (a 'delete' kind needs a migration,
// listed for Paul in APP_READINESS.md). Paul deletes the account by hand from
// Supabase. Wording is a draft, like the privacy policy (legalText.js).
import { useState } from 'react';
import { DELETE_STEPS, LEGAL_DRAFT } from './legalText';
import { pageLinkProps } from '../../ui/route';
import { sendFeedback } from '../../platform/cloudSync';
import { visitorId } from '../../platform/visitor';
import { looksLikeEmail, deleteRequestText } from './deleteRequest';


export default function DeleteAccountPage() {
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState('idle'); // idle | sending | sent | failed | limited | copied
  const ok = looksLikeEmail(email);
  const send = async () => {
    if (!ok || state === 'sending') return;
    setState('sending');
    const done = await sendFeedback({ text: deleteRequestText(email, note), kind: 'other', contact: email.trim(), page: 'delete-account', visitor: visitorId() });
    setState(done === 'limited' ? 'limited' : done ? 'sent' : 'failed');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(deleteRequestText(email, note)); setState('copied'); } catch { setState('failed'); }
  };
  const field = { width: '100%', minHeight: 40, padding: '8px 10px', borderRadius: 8, background: '#1c1c20', border: '1px solid var(--lobby-line)', color: '#fff', fontSize: 14 };

  return (
    <article data-testid="page-delete-account" className="lobby-panel p-4 sm:p-6 space-y-4 max-w-2xl mx-auto">
      <a {...pageLinkProps('lobby')} data-testid="back-to-lobby" className="text-sm underline" style={{ color: 'var(--lobby-red-soft)' }}>Back to the lobby</a>
      <header>
        <h1 className="lobby-title">Delete your account</h1>
        {LEGAL_DRAFT && <p className="text-xs mt-1" style={{ color: 'var(--lobby-muted)' }}>Draft</p>}
      </header>
      <section className="space-y-1.5">
        <h2 className="text-base font-bold text-white">In the app</h2>
        <ol className="list-decimal pl-5 space-y-1 text-sm text-gray-300 leading-relaxed">
          {DELETE_STEPS.map((t, i) => <li key={i}>{t}</li>)}
        </ol>
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-bold text-white">Without the app</h2>
        <p className="text-sm text-gray-300 leading-relaxed">
          Enter the email you sign in with. We delete that account, its cloud save and its sign-in, and reply to that email when it's done.
        </p>
        {state === 'sent' ? (
          <p data-testid="delete-request-sent" className="text-sm" style={{ color: 'var(--lobby-green)' }}>Thanks, your request was sent.</p>
        ) : (
          <div className="space-y-2" data-testid="delete-request-form">
            <label className="block text-xs" style={{ color: 'var(--lobby-muted)' }} htmlFor="delete-email">Your account's email</label>
            <input id="delete-email" data-testid="delete-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} style={field} />
            <label className="block text-xs" style={{ color: 'var(--lobby-muted)' }} htmlFor="delete-note">Anything else (optional)</label>
            <textarea id="delete-note" data-testid="delete-note" rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} style={{ ...field, minHeight: 72 }} />
            <button data-testid="delete-request-send" type="button" className="lobby-btn px-5 py-2 text-sm" disabled={!ok || state === 'sending'} onClick={send}>
              {state === 'sending' ? 'Sending\u2026' : 'Ask to delete my account'}
            </button>
            {state === 'failed' && (
              <p className="text-sm" style={{ color: '#f08a70' }}>
                That didn't send. <button type="button" className="underline" onClick={copy}>Copy the request</button> and try again later.
              </p>
            )}
            {state === 'limited' && <p className="text-sm" style={{ color: '#f08a70' }}>Too many messages from this browser today. Try again tomorrow.</p>}
            {state === 'copied' && <p className="text-sm" style={{ color: 'var(--lobby-muted)' }}>Copied.</p>}
          </div>
        )}
      </section>
      <p className="text-xs" style={{ color: 'var(--lobby-muted)' }}>
        See also the <a {...pageLinkProps('privacy')} className="underline">privacy policy</a>.
      </p>
    </article>
  );
}
