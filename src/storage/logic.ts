export type DocKind = 'birth_certificate' | 'report_card' | 'immunisation' | 'medical' | 'other';
export const DOC_KINDS: { key: DocKind; label: string }[] = [
  { key: 'birth_certificate', label: 'Birth certificate' }, { key: 'report_card', label: 'Last report card' },
  { key: 'immunisation', label: 'Immunisation card' }, { key: 'medical', label: 'Medical note' }, { key: 'other', label: 'Other' },
];
export const kindLabel = (k: string) => (k === 'photo' ? 'Photo' : DOC_KINDS.find((d) => d.key === k)?.label ?? 'Other');

export const MAX_DOC = 5 * 1024 * 1024;
export const MAX_PHOTO = 2 * 1024 * 1024;
const DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const PHOTO_TYPES = ['image/jpeg', 'image/png'];
const GB = 1024 ** 3;

export function formatBytes(n: number): string {
  if (n >= GB) return `${(n / GB).toFixed(2).replace(/\.?0+$/, '')} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export type Level = 'ok' | 'warn' | 'full';
export const percentUsed = (used: number, allowance: number): number => (allowance > 0 ? Math.min(100, Math.round((used / allowance) * 100)) : 100);
/** Full as soon as used reaches the allowance, which is exactly when the database stops new uploads. */
export const levelOf = (used: number, allowance: number): Level => (used >= allowance ? 'full' : used >= allowance * 0.8 ? 'warn' : 'ok');

/** Checks the file before it is sent. The database and the storage bucket check again, this is only the friendly message. */
export function validateUpload(isPhoto: boolean, file: { size: number; type: string }): string | null {
  if (!file.size) return 'That file is empty.';
  if (isPhoto) {
    if (!PHOTO_TYPES.includes(file.type)) return 'A photo must be a JPG or PNG picture.';
    if (file.size > MAX_PHOTO) return `That photo is ${formatBytes(file.size)}. The most allowed is 2 MB.`;
    return null;
  }
  if (!DOC_TYPES.includes(file.type)) return 'Documents must be PDF, JPG or PNG files.';
  if (file.size > MAX_DOC) return `That file is ${formatBytes(file.size)}. The most allowed is 5 MB.`;
  return null;
}

const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
/** school/pupil/doc-<random>.ext or photo-<random>.ext. The database reads the folder and the prefix. */
export const storagePath = (schoolId: string, studentId: string, isPhoto: boolean, type: string, id: string = crypto.randomUUID()): string =>
  `${schoolId}/${studentId}/${isPhoto ? 'photo' : 'doc'}-${id}.${EXT[type] ?? 'bin'}`;

/** Turns a database or storage error into something a proprietor can act on. */
export function friendlyUploadError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('storage is full') || m.includes('row-level security') || m.includes('violates row')) return 'Could not upload. Your school may have used all its storage, or you may not be allowed to add files. Delete files you no longer need or buy a storage pack under Storage and AI.';
  if (m.includes('exceeded') || m.includes('too large') || m.includes('size')) return 'That file is too big.';
  if (m.includes('mime') || m.includes('type')) return 'That kind of file is not allowed.';
  return 'Could not upload the file. Check your connection and try again.';
}
