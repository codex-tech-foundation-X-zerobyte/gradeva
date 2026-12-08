import { supabase } from '../lib/supabase';
import { friendlyUploadError, storagePath, type DocKind } from './logic';

const BUCKET = 'pupil-files';
export interface PupilDoc { id: string; kind: string; file_name: string; path: string; size_bytes: number; created_at: string }
export interface StorageStatus { used: number; allowance: number; proofs: number; documents: number; photos: number }

export async function loadStatus(schoolId: string): Promise<StorageStatus | null> {
  const { data, error } = await supabase.rpc('storage_status', { p_school: schoolId });
  const r = (Array.isArray(data) ? data[0] : data) as StorageStatus | null;
  return error || !r ? null : { used: Number(r.used), allowance: Number(r.allowance), proofs: Number(r.proofs), documents: Number(r.documents), photos: Number(r.photos) };
}

export async function listDocs(studentId: string): Promise<PupilDoc[]> {
  const { data } = await supabase.from('pupil_documents').select('id,kind,file_name,path,size_bytes,created_at').eq('student_id', studentId).order('created_at');
  return (data ?? []) as PupilDoc[];
}

/** Uploads one file. Returns an error message, or null when it worked. A failed record removes the file again so nothing is left behind. */
export async function uploadDoc(o: { schoolId: string; studentId: string; kind: DocKind | 'photo'; file: File; oldPhoto?: PupilDoc }): Promise<string | null> {
  const isPhoto = o.kind === 'photo';
  const path = storagePath(o.schoolId, o.studentId, isPhoto, o.file.type);
  const up = await supabase.storage.from(BUCKET).upload(path, o.file, { contentType: o.file.type, upsert: false });
  if (up.error) return friendlyUploadError(up.error.message);
  if (o.oldPhoto) await supabase.from('pupil_documents').delete().eq('id', o.oldPhoto.id); // one photo per pupil
  const row = { school_id: o.schoolId, student_id: o.studentId, kind: o.kind, file_name: o.file.name.slice(0, 120), path };
  const ins = await supabase.from('pupil_documents').insert(row);
  if (ins.error) {
    await supabase.storage.from(BUCKET).remove([path]);
    if (o.oldPhoto) await supabase.from('pupil_documents').insert({ school_id: o.schoolId, student_id: o.studentId, kind: 'photo', file_name: o.oldPhoto.file_name, path: o.oldPhoto.path });
    return friendlyUploadError(ins.error.message);
  }
  if (o.oldPhoto) await supabase.storage.from(BUCKET).remove([o.oldPhoto.path]);
  return null;
}

export async function deleteDoc(d: PupilDoc): Promise<string | null> {
  const r = await supabase.from('pupil_documents').delete().eq('id', d.id);
  if (r.error) return 'Could not delete that file.';
  await supabase.storage.from(BUCKET).remove([d.path]); // if this fails the record is already gone; the space is freed on the next clean-up
  return null;
}

export async function signedUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}

/** Photo links for the ID cards, keyed by pupil. A failure just means the card shows initials. */
export async function photoUrls(schoolId: string): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.from('pupil_documents').select('student_id,path').eq('school_id', schoolId).eq('kind', 'photo');
    const rows = (data ?? []) as { student_id: string; path: string }[];
    if (!rows.length) return {};
    const signed = await supabase.storage.from(BUCKET).createSignedUrls(rows.map((r) => r.path), 3600);
    const byPath = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl] as const));
    return Object.fromEntries(rows.filter((r) => byPath.get(r.path)).map((r) => [r.student_id, byPath.get(r.path)!]));
  } catch { return {}; }
}
