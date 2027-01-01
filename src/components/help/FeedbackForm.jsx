// Send feedback (Help, and the error screen): a few words about an idea or a
// problem, sent to the app's feedback table (platform/cloudSync.js
// sendFeedback). If it can't be sent (offline, or no server set up), the
// message can be copied instead.
import { useState } from 'react';
import { sendFeedback } from '../../platform/cloudSync';
import { visitorId } from '../../platform/visitor';

const KINDS = [
  { id: 'idea', label: 'Idea' },
  { id: 'problem', label: 'Something broke' },
  { id: 'other', label: 'Other' },
];

export default function FeedbackForm({ page = '', startKind = 'idea' }) {
  const [kind, setKind] = useState(startKind);
  const [text, setText] = useState('');
  const [contact, setContact] = useState('');
  const [state, setState] = useState('idle'); // idle | sending | sent | failed | limited | copied
  const ok = text.trim().length > 0;

  const send = async () => {
    if (!ok || state === 'sending') return;
    setState('sending');
    const done = await sendFeedback({ text: text.trim(), kind, contact: contact.trim(), page, visitor: visitorId() });
    setState(done === 'limited' ? 'limited' : done ? 'sent' : 'failed');
  };
  const copy = async () => {
    const body = `${KINDS.find(k => k.id === kind)?.label}: ${text.trim()}\n${page ? `Page: ${page}\n` : ''}${navigator.userAgent}`;
    try { await navigator.clipboard.writeText(body); setState('copied'); } catch { setState('failed'); }
  };

  if (state === 'sent') {
    return <p data-testid="feedback-sent" className="text-sm" style={{ color: 'var(--lobby-green)' }}>Thanks, your message was sent.</p>;
  }
  return (
    <div className="space-y-2" data-testid="feedback-form">
      <div className="flex gap-1.5 flex-wrap" role="radiogroup" aria-label="What is it about?">
        {KINDS.map(k => (
          <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} onClick={() => setKind(k.id)}
            className="rounded-full px-3 text-xs font-bold"
            style={{ minHeight: 30, background: kind === k.id ? 'var(--lobby-red)' : '#2a2a30', color: kind === k.id ? '#fff' : 'var(--lobby-muted)' }}>
            {k.label}
          </button>
        ))}
      </div>
      <label className="sr-only" htmlFor="feedback-text">Your message</label>
      <textarea id="feedback-text" data-testid="feedback-text" value={text} maxLength={2000} rows={4}
        onChange={e => { setText(e.target.value); if (state !== 'idle') setState('idle'); }}
        placeholder={kind === 'problem' ? 'What happened, and what were you doing?' : 'Tell us what you think'}
        className="w-full rounded-lg px-3 py-2 text-sm text-white"
        style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid var(--lobby-line)', fontFamily: 'inherit' }} />
      <label className="sr-only" htmlFor="feedback-contact">Email for a reply (optional)</label>
      <input id="feedback-contact" data-testid="feedback-contact" value={contact} maxLength={200}
        onChange={e => setContact(e.target.value)} placeholder="Email for a reply (optional)"
        className="w-full rounded-lg px-3 py-2 text-sm text-white"
        style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid var(--lobby-line)', fontFamily: 'inherit' }} />
      <div className="flex gap-2 items-center flex-wrap">
        <button type="button" data-testid="feedback-send" disabled={!ok || state === 'sending'} onClick={send}
          className="lobby-btn text-sm px-4" style={{ minHeight: 36, opacity: ok ? 1 : 0.5 }}>
          {state === 'sending' ? 'Sending…' : 'Send'}
        </button>
        {(state === 'failed' || state === 'limited' || state === 'copied') && (
          <button type="button" data-testid="feedback-copy" onClick={copy} className="lobby-btn-outline text-sm px-4" style={{ minHeight: 36 }}>
            Copy message
          </button>
        )}
      </div>
      {state === 'failed' && <p data-testid="feedback-failed" className="text-xs" style={{ color: '#fca5a5' }}>It couldn't be sent just now. You can copy it and send it another way.</p>}
      {state === 'limited' && <p data-testid="feedback-limited" className="text-xs" style={{ color: '#fca5a5' }}>You've sent a few messages in a short time. Try again in a little while, or copy it and send it another way.</p>}
      {state === 'copied' && <p className="text-xs" style={{ color: 'var(--lobby-green)' }}>Copied.</p>}
    </div>
  );
}
