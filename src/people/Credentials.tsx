import { toCsv } from '../results/logic';
export type Cred = { id: string; login: string; secret: string };

/** Passwords and PINs are shown once, here, so the school can share them privately. */
export function CredentialTable({ title, creds }: { title: string; creds: Cred[] }) {
  if (!creds.length) return null;
  const csv = toCsv([['login', 'password'], ...creds.map((c) => [c.login, c.secret])]);
  return (
    <div className="notice">
      <strong>{title}</strong>
      <p className="small">Passwords are shown once. Share each with its owner privately, then ask them to keep it safe.</p>
      <div className="scroll-x"><table className="table"><tbody>{creds.map((c, i) => <tr key={`${c.id || c.login}-${i}`}><td>{c.login}</td><td><code>{c.secret}</code></td></tr>)}</tbody></table></div>
      <a className="btn" download="logins.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`}>Download list</a>
    </div>
  );
}
