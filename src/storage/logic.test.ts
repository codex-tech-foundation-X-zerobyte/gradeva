import { describe, expect, it } from 'vitest';
import { formatBytes, friendlyUploadError, levelOf, percentUsed, storagePath, validateUpload } from './logic';

const GB = 1024 ** 3;
describe('sizes and levels', () => {
  it('formats bytes the way a person reads them', () => {
    expect(formatBytes(900)).toBe('900 B'); expect(formatBytes(412 * 1024)).toBe('412 KB'); expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatBytes(GB)).toBe('1 GB'); expect(formatBytes(1.4 * GB)).toBe('1.4 GB'); expect(formatBytes(6 * GB)).toBe('6 GB');
  });
  it('full exactly when used reaches the allowance (when the database stops uploads), warn from 80 percent', () => {
    expect(levelOf(GB - 1, GB)).toBe('warn'); expect(levelOf(GB, GB)).toBe('full'); expect(levelOf(GB + 5, GB)).toBe('full');
    expect(levelOf(0.79 * GB, GB)).toBe('ok'); expect(levelOf(0.8 * GB, GB)).toBe('warn');
  });
  it('a school with no allowance reads as full, never as a divide-by-zero', () => { expect(levelOf(0, 0)).toBe('full'); expect(percentUsed(0, 0)).toBe(100); });
  it('percent never goes past 100', () => { expect(percentUsed(2 * GB, GB)).toBe(100); expect(percentUsed(GB / 4, GB)).toBe(25); });
});

describe('file checks', () => {
  const f = (size: number, type: string) => ({ size, type });
  it('documents: PDF, JPG, PNG up to 5 MB', () => {
    expect(validateUpload(false, f(1000, 'application/pdf'))).toBeNull(); expect(validateUpload(false, f(5 * 1024 * 1024, 'image/png'))).toBeNull();
    expect(validateUpload(false, f(5 * 1024 * 1024 + 1, 'application/pdf'))).toMatch(/5 MB/); expect(validateUpload(false, f(10, 'application/zip'))).toMatch(/PDF, JPG or PNG/); expect(validateUpload(false, f(0, 'application/pdf'))).toMatch(/empty/);
  });
  it('photos: pictures only, up to 2 MB, no PDF', () => {
    expect(validateUpload(true, f(2 * 1024 * 1024, 'image/jpeg'))).toBeNull(); expect(validateUpload(true, f(2 * 1024 * 1024 + 1, 'image/jpeg'))).toMatch(/2 MB/); expect(validateUpload(true, f(100, 'application/pdf'))).toMatch(/JPG or PNG/);
  });
});

describe('paths and errors', () => {
  it('the path carries school and pupil folders and the doc or photo prefix the database checks', () => {
    expect(storagePath('s1', 'p1', false, 'application/pdf', 'abc')).toBe('s1/p1/doc-abc.pdf'); expect(storagePath('s1', 'p1', true, 'image/jpeg', 'abc')).toBe('s1/p1/photo-abc.jpg');
    expect(storagePath('s1', 'p1', true, 'image/png')).toMatch(/^s1\/p1\/photo-[0-9a-f-]{36}\.png$/);
  });
  it('every upload gets its own random name, so two uploads never overwrite each other', () => { expect(storagePath('s', 'p', false, 'image/png')).not.toBe(storagePath('s', 'p', false, 'image/png')); });
  it('errors become plain advice and never show database wording', () => {
    expect(friendlyUploadError('storage is full: delete files or buy a storage pack')).toMatch(/Storage and AI/);
    expect(friendlyUploadError('new row violates row-level security policy for table "objects"')).toMatch(/storage pack/);
    expect(friendlyUploadError('network down')).toMatch(/connection/);
    expect(friendlyUploadError('The object exceeded the maximum allowed size')).toMatch(/too big/);
  });
});
