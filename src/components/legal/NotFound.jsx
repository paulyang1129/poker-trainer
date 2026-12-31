// Any path that isn't a page of the app: a lobby panel with Back to the lobby.
import { pageLinkProps } from '../../ui/route';

export default function NotFound() {
  return (
    <div data-testid="page-notfound" className="lobby-panel p-6 text-center space-y-3 max-w-md mx-auto mt-6">
      <p className="text-xs uppercase tracking-[0.2em]" style={{ color: 'var(--lobby-muted)' }}>404</p>
      <h1 className="lobby-title">This page isn't here</h1>
      <p className="text-sm text-gray-300">The link may be old or mistyped. Everything in the app is one tap away from the lobby.</p>
      <a {...pageLinkProps('lobby')} data-testid="back-to-lobby" className="lobby-btn inline-block px-5 py-2 text-sm">Back to the lobby</a>
    </div>
  );
}
