import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { finishDexSignIn, isDexConfigured, startDexSignIn } from '../auth/dex';

/** Black "Sign in with Dex" button (exact wording). Renders nothing until Dex is configured. */
export function DexSignInButton({ returnPath }: { returnPath: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!isDexConfigured) return null;
  async function onClick() {
    setBusy(true);
    setError(null);
    const result = await startDexSignIn(returnPath);
    if (!result.ok) {
      setError(result.message);
      setBusy(false);
    }
  }
  return (
    <div className="dex-wrap">
      <p className="dex-divider" aria-hidden="true">or</p>
      <button type="button" className="dex-button" onClick={onClick} disabled={busy}>
        <span aria-hidden="true" className="dex-mark">D</span>
        {busy ? 'Connecting to Dex…' : 'Sign in with Dex'}
      </button>
      {busy && <p className="muted small ta-center">Connecting to Dex — this can take a moment.</p>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}

/** /auth/callback — finishes the Dex flow, then returns to the workspace. */
export function DexCallbackPage() {
  const navigate = useNavigate();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    finishDexSignIn().then((result) => {
      if (result.ok) navigate(result.returnPath, { replace: true });
      else setError(result.message);
    }).catch(() => setError('Dex sign-in could not finish. Please try again or use the log in form.'));
  }, [navigate]);
  if (!error) return <p className="center" role="status">Finishing Dex sign-in…</p>;
  return (
    <div className="center">
      <h1>Dex sign-in did not finish</h1>
      <p role="alert">{error}</p>
      <Link className="btn primary" to="/">Back to Gradeva</Link>
    </div>
  );
}
