// A small "What's this?" link beside a word the app uses: opens Help at the
// section that explains it.
import { openHelp } from './welcomeState';

export default function HelpLink({ section, children = "What's this?", className = '' }) {
  return (
    <button type="button" data-testid={`help-link-${section}`} onClick={(e) => { e.stopPropagation(); openHelp(section); }}
      className={`underline text-[11px] font-semibold ${className}`} style={{ color: 'var(--lobby-red-soft)', minHeight: 24 }}>
      {children}
    </button>
  );
}
