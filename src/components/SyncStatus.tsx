import { useAuth } from '../auth/AuthContext';
import { useSync } from '../lib/offline';

/** Shows only when something needs attention: offline, or work saved on this phone waiting to send. */
export function SyncStatus() {
  const { session } = useAuth();
  const { pending, failed, online, syncing, sync } = useSync(session?.user.id);
  if (online && pending === 0) return null;
  return (
    <div className="sync" role="status" aria-live="polite">
      <span className={`dot ${online ? 'warn' : 'bad'}`} />
      {!online && pending === 0 && 'You are offline. Scores and attendance will be saved on this phone.'}
      {pending > 0 && `Saved on this phone, ${pending} waiting to sync${failed ? ` (${failed} refused, check the school rules)` : ''}`}
      {pending > 0 && online && <button className="linkish" onClick={sync} disabled={syncing}>{syncing ? 'Syncing...' : 'Sync now'}</button>}
    </div>
  );
}
