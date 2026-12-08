// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeDb, type Fake } from './testing/fakeDb';

const GB = 1024 ** 3;
const h = vi.hoisted(() => ({
  db: null as unknown as Fake,
  status: null as unknown,
  upload: vi.fn(), remove: vi.fn(), url: vi.fn(), urls: vi.fn(), rpc: vi.fn(),
}));
vi.mock('./lib/supabase', () => ({ supabase: {
  from: (t: string) => (h.db.client.from as (t: string) => unknown)(t),
  rpc: (n: string, a: unknown) => { h.rpc(n, a); return Promise.resolve(n === 'storage_status' ? { data: h.status ? [h.status] : null, error: h.status ? null : { message: 'no' } } : { error: null }); },
  storage: { from: () => ({ upload: h.upload, remove: h.remove, createSignedUrl: h.url, createSignedUrls: h.urls }) },
} }));
vi.mock('./auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1', slug: 'g', name: 'Greenfield' } }) }));
const status = (used: number, allowance = GB) => ({ used, allowance, proofs: used / 2, documents: used / 4, photos: used / 4 });
const file = (name: string, type: string, size = 1000) => { const f = new File(['x'], name, { type }); Object.defineProperty(f, 'size', { value: size }); return f; };
const pick = (el: HTMLElement, f: File) => fireEvent.change(el, { target: { files: [f] } });

beforeEach(() => {
  h.db = fakeDb({}); h.status = status(100_000);
  h.upload.mockReset().mockResolvedValue({ error: null }); h.remove.mockReset().mockResolvedValue({ error: null });
  h.url.mockReset().mockResolvedValue({ data: { signedUrl: 'https://signed/x' } }); h.urls.mockReset().mockResolvedValue({ data: [] }); h.rpc.mockReset();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const doc = (id: string, kind: string, name = id + '.pdf', size = 2048) => ({ id, school_id: 's1', student_id: 'p1', kind, file_name: name, path: `s1/p1/${kind === 'photo' ? 'photo' : 'doc'}-${id}.x`, size_bytes: size, created_at: '2026-12-01T10:00:00Z' });
async function openDocs() {
  const { PupilDocuments } = await import('./storage/PupilDocuments');
  render(<PupilDocuments schoolId="s1" studentId="p1" pupilName="Amaka Eze" />);
  await waitFor(() => screen.getByText('Photo and documents'));
}

// ---------- pupil documents ----------
it('documents: lists what is stored with type, size and a download', async () => {
  h.db.store.pupil_documents = [doc('d1', 'birth_certificate', 'birth.pdf', 412 * 1024)];
  await openDocs();
  expect(within(screen.getByRole('table')).getByText('Birth certificate')).toBeTruthy(); expect(screen.getByText(/birth.pdf · 412 KB/)).toBeTruthy();
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  fireEvent.click(screen.getByLabelText('Download birth.pdf')); await waitFor(() => expect(open).toHaveBeenCalledWith('https://signed/x', '_blank', 'noopener,noreferrer'));
});
it('documents: a good file is uploaded to the school and pupil folder, then recorded', async () => {
  await openDocs();
  fireEvent.change(screen.getByLabelText('Document type'), { target: { value: 'immunisation' } });
  pick(screen.getByLabelText('Document file'), file('card.pdf', 'application/pdf'));
  await waitFor(() => screen.getByText('File uploaded.'));
  const [path, , opts] = h.upload.mock.calls[0]; expect(path).toMatch(/^s1\/p1\/doc-[0-9a-f-]{36}\.pdf$/); expect(opts).toMatchObject({ upsert: false, contentType: 'application/pdf' });
  const row = h.db.calls.find((c) => c.table === 'pupil_documents' && c.op === 'insert')!.payload as Record<string, string>;
  expect(row).toMatchObject({ school_id: 's1', student_id: 'p1', kind: 'immunisation', file_name: 'card.pdf', path });
});
it('documents: a file that is too big or the wrong kind is refused before anything is sent', async () => {
  await openDocs();
  pick(screen.getByLabelText('Document file'), file('huge.pdf', 'application/pdf', 6 * 1024 * 1024));
  expect(screen.getByRole('alert').textContent).toMatch(/5 MB/);
  pick(screen.getByLabelText('Document file'), file('x.zip', 'application/zip'));
  expect(screen.getByRole('alert').textContent).toMatch(/PDF, JPG or PNG/);
  expect(h.upload).not.toHaveBeenCalled(); expect(h.db.calls.some((c) => c.table === 'pupil_documents')).toBe(false);
});
it('documents: if the record is refused (storage full) the file is taken out again and the person is told what to do', async () => {
  h.db.fail['pupil_documents.insert'] = 'storage is full: delete files or buy a storage pack';
  await openDocs();
  pick(screen.getByLabelText('Document file'), file('a.pdf', 'application/pdf'));
  await waitFor(() => screen.getByRole('alert'));
  expect(screen.getByRole('alert').textContent).toMatch(/Storage and AI/); expect(h.remove).toHaveBeenCalledWith([h.upload.mock.calls[0][0]]);
});
it('documents: if the upload itself is refused nothing is recorded', async () => {
  h.upload.mockResolvedValue({ error: { message: 'new row violates row-level security policy' } });
  await openDocs();
  pick(screen.getByLabelText('Document file'), file('a.pdf', 'application/pdf'));
  await waitFor(() => screen.getByRole('alert')); expect(h.db.calls.some((c) => c.table === 'pupil_documents')).toBe(false); expect(h.remove).not.toHaveBeenCalled();
});
it('documents: when the school is full the upload boxes are off and the notice explains', async () => {
  h.status = status(GB);
  await openDocs();
  await waitFor(() => screen.getByText(/used all its storage/));
  expect((screen.getByLabelText('Document file') as HTMLInputElement).disabled).toBe(true); expect((screen.getByLabelText('Photo file') as HTMLInputElement).disabled).toBe(true);
});
it('documents: deleting asks first, removes the record and then the file', async () => {
  h.db.store.pupil_documents = [doc('d1', 'other', 'note.pdf')];
  await openDocs();
  const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(screen.getByLabelText('Delete note.pdf')); expect(h.db.store.pupil_documents).toHaveLength(1); expect(h.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Delete note.pdf'));
  await waitFor(() => expect(h.db.store.pupil_documents).toHaveLength(0)); expect(h.remove).toHaveBeenCalledWith(['s1/p1/doc-d1.x']); expect(ask).toHaveBeenCalledTimes(2);
});
it('photo: replacing keeps one photo only. The old record and file go after the new one is safe', async () => {
  h.db.store.pupil_documents = [doc('old', 'photo', 'old.jpg')];
  await openDocs();
  expect(screen.getByText('Replace photo')).toBeTruthy();
  pick(screen.getByLabelText('Photo file'), file('new.jpg', 'image/jpeg', 500_000));
  await waitFor(() => screen.getByText('Photo saved.'));
  expect(h.db.store.pupil_documents.map((r) => r.file_name)).toEqual(['new.jpg']);
  expect(h.remove).toHaveBeenCalledWith(['s1/p1/photo-old.x']); expect(h.upload.mock.calls[0][0]).toMatch(/\/photo-/);
});
it('photo: if the new photo cannot be recorded the old one is put back', async () => {
  h.db.store.pupil_documents = [doc('old', 'photo', 'old.jpg')]; h.db.fail['pupil_documents.insert'] = 'storage is full';
  await openDocs();
  pick(screen.getByLabelText('Photo file'), file('new.jpg', 'image/jpeg'));
  await waitFor(() => screen.getByRole('alert'));
  expect(h.remove).toHaveBeenCalledWith([h.upload.mock.calls[0][0]]); // the new file is removed
  expect(h.remove).not.toHaveBeenCalledWith(['s1/p1/photo-old.x']); // the old file is untouched
  const restores = h.db.calls.filter((c) => c.table === 'pupil_documents' && c.op === 'insert'); expect(restores).toHaveLength(2); expect((restores[1].payload as { path: string }).path).toBe('s1/p1/photo-old.x');
});
it('photo: a PDF or a 3 MB picture is refused', async () => {
  await openDocs();
  pick(screen.getByLabelText('Photo file'), file('a.pdf', 'application/pdf')); expect(screen.getByRole('alert').textContent).toMatch(/JPG or PNG/);
  pick(screen.getByLabelText('Photo file'), file('big.jpg', 'image/jpeg', 3 * 1024 * 1024)); expect(screen.getByRole('alert').textContent).toMatch(/2 MB/); expect(h.upload).not.toHaveBeenCalled();
});

// ---------- Storage and AI page ----------
async function openPage() { const { StoragePage } = await import('./storage/StoragePage'); render(<StoragePage />); await waitFor(() => screen.getByText('Plan storage and packs')); }
const packs = () => [{ id: 'k1', kind: 'storage', name: 'Storage pack 1', amount: 5, price_naira: 4000, active: true, sort: 1 }, { id: 'k2', kind: 'ai', name: 'AI pack 1', amount: 5000, price_naira: 0, active: true, sort: 2 }, { id: 'k3', kind: 'ai', name: 'Hidden', amount: 1, price_naira: 1, active: false, sort: 3 }];

it('storage page: shows used against allowance, the breakdown, the AI plan credit and honest coming-soon text', async () => {
  h.status = status(0.5 * GB, 6 * GB); h.db.store.schools = [{ id: 's1', plans: { ai_credit_naira: 10000 } }]; h.db.store.packs = packs();
  await openPage();
  expect(screen.getByText(/512 MB/)).toBeTruthy(); expect(screen.getByText(/of 6 GB used/)).toBeTruthy(); expect(screen.getByText('₦10,000')).toBeTruthy();
  expect(screen.getByLabelText('Payment proofs').getAttribute('aria-valuenow')).toBe(String(Math.round((0.25 * GB / (6 * GB)) * 100)));
  expect(screen.getByText(/AI features are coming soon/)).toBeTruthy(); expect(screen.queryByText(/used all its storage/)).toBeNull();
});
it('storage page: warns near the limit and says full at the limit, and says parents can still pay', async () => {
  h.status = status(0.9 * GB); await openPage(); expect(screen.getByText(/nearly out of storage/)).toBeTruthy(); cleanup();
  h.status = status(GB); await openPage(); expect(screen.getByText(/used all its storage/).textContent).toMatch(/Parents can still send proofs/);
});
it('storage page: only active packs are offered, an unset price is not shown as free, and requesting records it', async () => {
  h.db.store.packs = packs(); await openPage();
  expect(screen.queryByText('Hidden')).toBeNull(); expect(screen.getByText('₦4,000')).toBeTruthy(); expect(screen.getByText('Price to be confirmed')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Request Storage pack 1'));
  await waitFor(() => screen.getByText(/Requested\. We will confirm/));
  expect(h.db.calls.find((c) => c.table === 'pack_requests')!.payload).toEqual({ school_id: 's1', pack_id: 'k1', status: 'requested' });
  expect(screen.queryByLabelText('Request Storage pack 1')).toBeNull(); expect(screen.getByLabelText('Request AI pack 1')).toBeTruthy();
});
it('storage page: a failed request says so', async () => {
  h.db.store.packs = packs(); h.db.fail['pack_requests.insert'] = 'duplicate'; await openPage();
  fireEvent.click(screen.getByLabelText('Request Storage pack 1')); await waitFor(() => screen.getByRole('alert'));
});
it('storage page: clearing old proofs only touches confirmed payments before the date, removes files first, then clears the record', async () => {
  h.db.store.payments = [
    { id: 'a', school_id: 's1', status: 'confirmed', proof_path: 's1/p1/a.png', created_at: '2026-01-10T10:00:00' },
    { id: 'b', school_id: 's1', status: 'awaiting', proof_path: 's1/p1/b.png', created_at: '2026-01-10T10:00:00' },
    { id: 'c', school_id: 's1', status: 'confirmed', proof_path: 's1/p1/c.png', created_at: '2026-12-01T10:00:00' },
    { id: 'd', school_id: 's1', status: 'confirmed', proof_path: null, created_at: '2026-01-02T10:00:00' }];
  await openPage();
  fireEvent.change(screen.getByLabelText('Older than'), { target: { value: '2026-06-01' } });
  const btn = await screen.findByRole('button', { name: 'Delete 1 proof file(s)' });
  vi.spyOn(window, 'confirm').mockReturnValue(true); fireEvent.click(btn);
  await waitFor(() => screen.getByText('1 proof file(s) deleted.'));
  expect(h.remove).toHaveBeenCalledWith(['s1/p1/a.png']);
  expect(h.db.store.payments.map((p) => [p.id, p.proof_path])).toEqual([['a', null], ['b', 's1/p1/b.png'], ['c', 's1/p1/c.png'], ['d', null]]);
});
it('storage page: if the files cannot be deleted the payment records are left alone', async () => {
  h.db.store.payments = [{ id: 'a', school_id: 's1', status: 'confirmed', proof_path: 's1/p1/a.png', created_at: '2026-01-10T10:00:00' }];
  h.remove.mockResolvedValue({ error: { message: 'denied' } }); await openPage();
  fireEvent.change(screen.getByLabelText('Older than'), { target: { value: '2026-06-01' } });
  const btn = await screen.findByRole('button', { name: 'Delete 1 proof file(s)' }); vi.spyOn(window, 'confirm').mockReturnValue(true); fireEvent.click(btn);
  await waitFor(() => screen.getByText(/Nothing was changed/)); expect(h.db.store.payments[0].proof_path).toBe('s1/p1/a.png');
});
it('storage page: an unreadable status shows an error, never zeros', async () => {
  h.status = null; const { StoragePage } = await import('./storage/StoragePage'); render(<StoragePage />);
  await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/Could not load/);
});

// ---------- Admin: pack requests ----------
it('admin: pack requests list the school and pack, and deciding calls the platform-only function', async () => {
  h.db.store.pack_requests = [{ id: 'r1', status: 'requested', created_at: '2026-12-02', schools: { name: 'Alpha School' }, packs: { name: 'Storage pack 1', kind: 'storage', amount: 5, price_naira: 4000 } }];
  const { PackRequests } = await import('./admin/AdminPages');
  render(<PackRequests canEdit />); await waitFor(() => screen.getByText('Alpha School'));
  expect(screen.getByText('5 GB')).toBeTruthy(); expect(screen.getByText('₦4,000')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Add to school' })); await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('decide_pack_request', { p_request: 'r1', p_grant: true }));
  cleanup(); render(<PackRequests canEdit={false} />); await waitFor(() => screen.getByText('Alpha School')); expect(screen.queryByRole('button', { name: 'Add to school' })).toBeNull();
});

// ---------- ID cards use the photo ----------
it('id cards: a pupil with a photo shows it, others show initials', async () => {
  vi.doMock('./people/api', () => ({ loadStudents: async () => [
    { id: 'p1', admission_no: 'A-1', full_name: 'Amaka Eze', class_id: 'c3', user_id: null, status: 'active', classes: { name: 'Primary 3' }, student_parents: [] },
    { id: 'p2', admission_no: 'A-2', full_name: 'Bayo Ade', class_id: 'c3', user_id: null, status: 'active', classes: { name: 'Primary 3' }, student_parents: [] }] }));
  h.db.store.schools = [{ id: 's1', name: 'Greenfield', state: 'Anambra', motto: null, logo_url: null, current_session: '2026/2027' }];
  h.db.store.pupil_documents = [doc('x', 'photo')]; h.urls.mockResolvedValue({ data: [{ path: 's1/p1/photo-x.x', signedUrl: 'https://signed/photo.jpg' }] });
  const { IdCards } = await import('./idcards/IdCards'); const { container } = render(<IdCards />);
  await waitFor(() => screen.getByAltText('Photo of Amaka Eze'));
  expect((screen.getByAltText('Photo of Amaka Eze') as HTMLImageElement).src).toBe('https://signed/photo.jpg');
  const fronts = container.querySelectorAll('.idcard.front'); expect(within(fronts[1] as HTMLElement).getByText('BA')).toBeTruthy(); vi.doUnmock('./people/api');
});
