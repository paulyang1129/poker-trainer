// /privacy and /terms: the policy or terms as a lobby page, with Back to the
// lobby. Text in legalText.js (a draft for Paul to review).
import { PRIVACY, TERMS, LEGAL_UPDATED, LEGAL_DRAFT } from './legalText';
import { pageLinkProps } from '../../ui/route';

export default function LegalPage({ page }) {
  const privacy = page === 'privacy';
  const sections = privacy ? PRIVACY : TERMS;
  return (
    <article data-testid={`page-${page}`} className="lobby-panel p-4 sm:p-6 space-y-4 max-w-2xl mx-auto">
      <a {...pageLinkProps('lobby')} data-testid="back-to-lobby" className="text-sm underline" style={{ color: 'var(--lobby-red-soft)' }}>Back to the lobby</a>
      <header>
        <h1 className="lobby-title">{privacy ? 'Privacy policy' : 'Terms of use'}</h1>
        <p className="text-xs mt-1" style={{ color: 'var(--lobby-muted)' }}>
          Last updated {LEGAL_UPDATED}{LEGAL_DRAFT ? ' (draft)' : ''}
        </p>
      </header>
      {sections.map(s => (
        <section key={s.h} className="space-y-1.5" data-draft={s.draft ? '1' : undefined}>
          <h2 className="text-base font-bold text-white">
            {s.h}
            {/* Added Jan 2 2027 and not yet reviewed (legalText.js). */}
            {s.draft && <span data-testid="legal-draft-tag" className="ml-2 align-middle text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
              style={{ background: '#3a2f0b', color: '#fde68a' }}>Draft</span>}
          </h2>
          {s.p.map((t, i) => <p key={i} className="text-sm text-gray-300 leading-relaxed">{t}</p>)}
          {s.steps && (
            <ol className="list-decimal pl-5 space-y-1 text-sm text-gray-300 leading-relaxed">
              {s.steps.map((t, i) => <li key={i}>{t}</li>)}
            </ol>
          )}
        </section>
      ))}
      <p className="text-xs" style={{ color: 'var(--lobby-muted)' }}>
        See also the <a {...pageLinkProps(privacy ? 'terms' : 'privacy')} className="underline">{privacy ? 'terms of use' : 'privacy policy'}</a>
        {' '}and <a {...pageLinkProps('delete-account')} data-testid="link-delete-account" className="underline">delete your account</a>.
      </p>
    </article>
  );
}
