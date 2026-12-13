import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSchool } from '../auth/SchoolContext';
import { toPath } from '../lib/roles';
import { COMPANY, formatPolicyDate, POLICY_HISTORY, POLICY_VERSION } from './company';
import { DOCS } from './docs';

const KEY = 'gradeva-policy-seen';
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };

/** Shown to every signed-in person until they tick "Got it" for the current POLICY_VERSION. Bump the version and everyone sees it again. */
export function PolicyNotice() {
  const { school } = useSchool();
  const [seen, setSeen] = useState(read);
  const [more, setMore] = useState(false);
  if (seen === POLICY_VERSION || school?.is_demo) return null; // demo visitors do not need the policy notice
  const latest = POLICY_HISTORY[0];
  const done = () => { try { localStorage.setItem(KEY, POLICY_VERSION); } catch { /* storage blocked: it will show again */ } setSeen(POLICY_VERSION); };
  return (
    <div className="policy-notice" role="status">
      <div className="grow">
        <p><strong>We updated our policies on {formatPolicyDate(POLICY_VERSION)}.</strong>{' '}
          <button type="button" className="linkish" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide details' : 'What changed'}</button></p>
        {more && (
          <>
            <p className="muted" style={{ marginTop: 6 }}>{latest?.note}</p>
            <p className="small" style={{ marginTop: 6 }}>{DOCS.map((d, i) => <span key={d.title}>{i > 0 && ' · '}<Link to={`/legal/${toPath(d.title)}`}>{d.title}</Link></span>)}
              <span className="muted"> · {COMPANY.product} is built by {COMPANY.legalName}.</span></p>
          </>
        )}
      </div>
      <button className="btn" onClick={done}>Got it</button>
    </div>
  );
}
