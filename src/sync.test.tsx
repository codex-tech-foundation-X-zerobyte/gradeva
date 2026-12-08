// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const upsert = vi.fn();
vi.mock('./lib/supabase', () => ({ supabase: { from: () => ({ upsert }) } }));
vi.mock('./auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));

beforeEach(() => { localStorage.clear(); upsert.mockReset(); Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }); });
afterEach(cleanup);

it('shows nothing when online with nothing waiting', async () => {
  const { SyncStatus } = await import('./components/SyncStatus');
  const { container } = render(<SyncStatus />);
  expect(container.textContent).toBe('');
});

it('shows the waiting count, and Sync now sends it and clears the message', async () => {
  const { enqueue } = await import('./lib/offline');
  const { SyncStatus } = await import('./components/SyncStatus');
  upsert.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } }); // the automatic try on open fails: still offline
  enqueue('u1', 'Register', 'attendance', [{ student_id: 's1' }], 'student_id,day');
  render(<SyncStatus />);
  await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Saved on this phone, 1 waiting to sync/));
  upsert.mockResolvedValue({ error: null });
  fireEvent.click(screen.getByRole('button', { name: /sync now/i }));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  expect(upsert).toHaveBeenLastCalledWith([{ student_id: 's1' }], { onConflict: 'student_id,day' });
});

it('tells the teacher plainly when they are offline', async () => {
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  const { SyncStatus } = await import('./components/SyncStatus');
  render(<SyncStatus />);
  expect(screen.getByRole('status').textContent).toMatch(/You are offline/);
});
