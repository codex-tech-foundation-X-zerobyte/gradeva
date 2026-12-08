import { useCallback, useEffect, useState } from 'react';
import { Err } from '../setup/shared';
import { deleteDoc, listDocs, loadStatus, signedUrl, uploadDoc, type PupilDoc, type StorageStatus } from './api';
import { DOC_KINDS, formatBytes, kindLabel, levelOf, validateUpload, type DocKind } from './logic';

/** Documents and the photo for one pupil, inside the pupil's page. Only the proprietor and registrar see this. */
export function PupilDocuments({ schoolId, studentId, pupilName }: { schoolId: string; studentId: string; pupilName: string }) {
  const [docs, setDocs] = useState<PupilDoc[] | null>(null);
  const [status, setStatus] = useState<StorageStatus | null>(null);
  const [kind, setKind] = useState<DocKind>('birth_certificate');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [photoSrc, setPhotoSrc] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [d, s] = await Promise.all([listDocs(studentId), loadStatus(schoolId)]);
    setDocs(d); setStatus(s);
    const photo = d.find((x) => x.kind === 'photo');
    setPhotoSrc(photo ? await signedUrl(photo.path) : null);
  }, [schoolId, studentId]);
  useEffect(() => { reload(); }, [reload]);

  if (!docs) return <p>Loading...</p>;
  const photo = docs.find((x) => x.kind === 'photo');
  const others = docs.filter((x) => x.kind !== 'photo');
  const full = status ? levelOf(status.used, status.allowance) === 'full' : false;

  async function send(file: File | undefined, k: DocKind | 'photo', input: HTMLInputElement) {
    if (!file) return;
    const problem = validateUpload(k === 'photo', file);
    if (problem) { setError(problem); setNote(null); input.value = ''; return; }
    setBusy(true); setError(null); setNote(null);
    const err = await uploadDoc({ schoolId, studentId, kind: k, file, oldPhoto: k === 'photo' ? photo : undefined });
    setBusy(false); input.value = '';
    if (err) setError(err); else { setNote(k === 'photo' ? 'Photo saved.' : 'File uploaded.'); await reload(); }
  }
  async function remove(d: PupilDoc) {
    if (!window.confirm(`Delete ${d.file_name}? This cannot be undone.`)) return;
    const err = await deleteDoc(d); setError(err); if (!err) { setNote('File deleted.'); await reload(); }
  }
  async function open(d: PupilDoc) { const url = await signedUrl(d.path); if (url) window.open(url, '_blank', 'noopener,noreferrer'); else setError('Could not open that file.'); }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3>Photo and documents</h3>
      {full && <p className="notice" role="alert"><strong>Your school has used all its storage.</strong> Delete files you no longer need, or buy a storage pack under Storage and AI. Nothing already uploaded is lost.</p>}
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div>
          <div className="avatar" style={{ width: 96, height: 120, borderRadius: 16, overflow: 'hidden', display: 'grid', placeItems: 'center' }} aria-label={`Photo of ${pupilName}`}>
            {photoSrc ? <img src={photoSrc} alt={`${pupilName}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span>{pupilName.slice(0, 1).toUpperCase()}</span>}
          </div>
          <label className="btn" style={{ display: 'inline-block', marginTop: 8, cursor: full ? 'not-allowed' : 'pointer' }}>{photo ? 'Replace photo' : 'Upload photo'}
            <input type="file" aria-label="Photo file" accept="image/jpeg,image/png" disabled={busy || full} style={{ display: 'none' }} onChange={(e) => send(e.target.files?.[0], 'photo', e.target)} /></label>
          <p className="muted small">JPG or PNG, up to 2 MB. Shown on the ID card.</p>
        </div>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div className="table-wrap"><table className="table"><tbody>
            {others.map((d) => (
              <tr key={d.id}><td><strong>{kindLabel(d.kind)}</strong><div className="muted small">{d.file_name} · {formatBytes(d.size_bytes)} · added {new Date(d.created_at).toLocaleDateString('en-GB')}</div></td>
                <td className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => open(d)} aria-label={`Download ${d.file_name}`}>Download</button><button className="btn" onClick={() => remove(d)} aria-label={`Delete ${d.file_name}`}>Delete</button></td></tr>
            ))}
            {others.length === 0 && <tr><td>No documents yet.</td></tr>}
          </tbody></table></div>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <label>Type<select aria-label="Document type" value={kind} onChange={(e) => setKind(e.target.value as DocKind)}>{DOC_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
            <label>File<input type="file" aria-label="Document file" accept="application/pdf,image/jpeg,image/png" disabled={busy || full} onChange={(e) => send(e.target.files?.[0], kind, e.target)} /></label>
          </div>
          <p className="muted small">PDF, JPG or PNG, up to 5 MB each.{status && ` Your school has used ${formatBytes(status.used)} of ${formatBytes(status.allowance)}.`}</p>
        </div>
      </div>
      <Err msg={error} />{note && <p role="status">{note}</p>}
    </div>
  );
}
