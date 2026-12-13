import { useInstall } from '../lib/pwa';

/** "Install the app" button on Android and desktop, and a hint for iPhone. Hidden once the app is installed. */
export function InstallCard({ name, dark = false }: { name: string; dark?: boolean }) {
  const { canInstall, install, standalone, ios } = useInstall();
  if (standalone) return null;
  return (
    <div className={dark ? 'install dark' : 'install'}>
      {canInstall && <button className="btn primary" onClick={install}>Install the {name} app</button>}
      {!canInstall && ios && <p className="small">To install on iPhone: tap Share, then Add to Home Screen.</p>}
      {!canInstall && !ios && <p className="small muted">You can install this as an app from your browser menu (Install app).</p>}
    </div>
  );
}
