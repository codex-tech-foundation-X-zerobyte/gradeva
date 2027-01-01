import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { loadStudents } from '../people/api';
import { photoUrls } from '../storage/api';
import type { StudentRowData } from '../people/logic';
import { cardsFor, pages, qrPayload, type IdCard } from './logic';

interface Info { name: string; state: string; motto: string | null; logo_url: string | null; current_session: string | null }

const qrImage = async (text: string) => `data:image/svg+xml;utf8,${encodeURIComponent(await QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }))}`;

function Front({ c, info, photo }: { c: IdCard; info: Info; photo?: string }) {
  return (
    <div className="idcard front">
      <div className="id-photo">{photo ? <img src={photo} alt={`Photo of ${c.name}`} /> : <span aria-hidden="true">{c.initials}</span>}</div>
      <div>
        <p className="id-school">{info.logo_url && <img src={info.logo_url} alt="" />}{info.name}</p>
        <p className="id-name">{c.name}</p>
        <p className="id-line">Class: {c.className || '-'}<br />Adm. no: {c.admissionNo}{info.current_session && <><br />Session: {info.current_session}</>}</p>
      </div>
    </div>
  );
}

function Back({ c, info, qr }: { c: IdCard; info: Info; qr: string | null }) {
  return (
    <div className="idcard back">
      {qr && <img className="id-qr" src={qr} alt={`QR code for ${c.admissionNo}`} />}
      <p className="id-line">If found, please return to:<br /><strong>{info.name}</strong>, {info.state} State{info.motto && <><br /><em>{info.motto}</em></>}{c.parentPhone && <><br />Parent: {c.parentPhone}</>}</p>
    </div>
  );
}

export function IdCards() {
  const { school } = useSchool();
  const [students, setStudents] = useState<StudentRowData[] | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [classId, setClassId] = useState('');
  const [one, setOne] = useState('');
  const [withQr, setWithQr] = useState(true);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [qrs, setQrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!school) return;
    Promise.all([loadStudents(school.id), supabase.from('schools').select('name,state,motto,logo_url,current_session').eq('id', school.id).single()])
      .then(([s, i]) => { setStudents(s); setInfo(i.data as Info); photoUrls(school.id).then(setPhotos); }).catch(() => setError('Could not load the pupils. Check your connection and try again.'));
  }, [school]);

  const classes = students ? [...new Map(students.filter((s) => (s.status ?? 'active') === 'active' && s.class_id).map((s) => [s.class_id!, s.classes?.name ?? ''])).entries()].sort((a, b) => a[1].localeCompare(b[1])) : [];
  const inClass = students ? cardsFor(students, classId) : [];
  const shown = one ? inClass.filter((c) => c.id === one) : inClass;

  useEffect(() => {
    if (!withQr || !school) return;
    let live = true;
    Promise.all(shown.filter((c) => !qrs[c.id]).map(async (c) => [c.id, await qrImage(qrPayload(school.slug, c.admissionNo))] as const))
      .then((pairs) => { if (live && pairs.length) setQrs((q) => ({ ...q, ...Object.fromEntries(pairs) })); }).catch(() => { /* cards still print without the QR code */ });
    return () => { live = false; };
  }, [withQr, shown, school, qrs]);

  if (error) return <p role="alert" className="error">{error}</p>;
  if (!students || !info) return <p>Loading...</p>;

  return (
    <div>
      <section className="card no-print">
        <div className="row">
          <label>Class<select value={classId} onChange={(e) => { setClassId(e.target.value); setOne(''); }} className="minw-220"><option value="">Whole school</option>{classes.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
          <label>One pupil<select value={one} onChange={(e) => setOne(e.target.value)} className="minw-220"><option value="">All pupils shown</option>{inClass.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </div>
        <label className="check"><input type="checkbox" checked={withQr} onChange={(e) => setWithQr(e.target.checked)} />Back with QR code and return details</label>
        <p className="muted small">{shown.length} card(s). Five pupils per A4 page, front and back side by side. Choose Save as PDF in the print window. Only pupils who are still in school get cards. The card shows the pupil's photo when one has been uploaded on the pupil's page, otherwise the initials.</p>
        <button className="btn primary" onClick={() => window.print()} disabled={shown.length === 0}>{one ? 'Print this pupil' : 'Print these cards'}</button>
      </section>
      {shown.length === 0 && <p className="notice">No pupils to show. Add pupils to a class first.</p>}
      <div className="idsheet" aria-label="Cards to print">
        {pages(shown).map((pg, i) => (
          <div key={i} className="idpage">{pg.map((c) => (<div key={c.id} className="idrow"><Front c={c} info={info} photo={photos[c.id]} />{withQr ? <Back c={c} info={info} qr={qrs[c.id] ?? null} /> : <div />}</div>))}</div>
        ))}
      </div>
    </div>
  );
}
