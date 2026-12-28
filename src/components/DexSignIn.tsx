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
    <div style={{ marginTop: 18 }}>
      <p className="muted small" style={{ textAlign: 'center', margin: '0 0 10px' }}>or</p>
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
          width: '100%', minHeight: 48, borderRadius: 10, border: '1px solid #000',
          background: '#000', color: '#fff', fontSize: '1rem', fontWeight: 600, cursor: 'pointer',
        }}
      >
        <span aria-hidden="true" style={{ fontWeight: 800, fontSize: '1.15rem', lineHeight: 1 }}>D</span>
        {busy ? 'Connecting to Dex…' : 'Sign in with Dex'}
      </button>
      {busy && <p className="muted small" style={{ textAlign: 'center' }}>Connecting to Dex — this can take a moment.</p>}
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
    });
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
