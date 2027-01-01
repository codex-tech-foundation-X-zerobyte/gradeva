import { Link } from 'react-router-dom';

/** Branded full-page loading state, so a slow connection never shows a bare word on an empty page. */
export function LoadingScreen() {
  return (
    <div className="center loading-screen" role="status" aria-label="Loading">
      <img src="/mark.png" alt="" width={44} height={50} />
      <p>Loading Gradeva...</p>
    </div>
  );
}

export function NotFound({ message }: { message: string }) {
  return (
    <div className="center not-found">
      <img src="/mark.png" alt="" width={52} height={59} />
      <h1>Gradeva</h1>
      <p>{message}</p>
      <p><Link className="btn primary" to="/">Back to home</Link></p>
    </div>
  );
}

export function SetupNotice() {
  return (
    <div className="center">
      <h1>Almost ready</h1>
      <p>Add your Supabase details to a <code>.env</code> file (see <code>.env.example</code>), then restart.</p>
    </div>
  );
}
