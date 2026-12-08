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
  if (seen === POLICY_VERSION || school?.is_demo) return null; // demo visitors do not need the policy notice
  const latest = POLICY_HISTORY[0];
  const done = () => { try { localStorage.setItem(KEY, POLICY_VERSION); } catch { /* storage blocked: it will show again */ } setSeen(POLICY_VERSION); };
  return (
    <div className="policy-notice" role="status">
      <p><strong>We updated our policies on {formatPolicyDate(POLICY_VERSION)}.</strong> {latest?.note}</p>
      <p className="small">{DOCS.map((d, i) => <span key={d.title}>{i > 0 && ' · '}<Link to={`/legal/${toPath(d.title)}`}>{d.title}</Link></span>)}</p>
      <p className="small muted">{COMPANY.product} is built by {COMPANY.legalName}.</p>
      <button className="btn" onClick={done}>Got it</button>
    </div>
  );
}
