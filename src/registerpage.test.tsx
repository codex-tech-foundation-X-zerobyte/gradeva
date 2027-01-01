// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Component } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';

vi.mock('./lib/supabase', () => ({
  ROOT_DOMAIN: '', LOGIN_DOMAIN: 'login.example.test',
  supabase: {
    rpc: vi.fn(async (fn: string) => (fn === 'slug_available' ? { data: true, error: null } : { data: 'sid', error: null })),
    auth: {
      signUp: vi.fn(async () => ({ data: { session: { access_token: 'a' } }, error: null })),
      signInWithPassword: vi.fn(async () => ({ data: { session: { access_token: 'a' } }, error: null })),
    },
  },
}));
import { RegisterPage } from './pages/RegisterPage';

describe('school registration', () => {
  it('shows the thank-you screen after the school is created (it used to crash to a blank page: a hook sat after an early return)', async () => {
    const errs = vi.spyOn(console, 'error').mockImplementation(() => {});
    const u = userEvent.setup();
    render(<MemoryRouter><RegisterPage /></MemoryRouter>);
    await u.type(screen.getByLabelText('School name'), 'Test School');
    await u.type(screen.getByLabelText('Your school link'), 'testschool');
    await waitFor(() => expect(screen.getByText('This link is available.')).toBeTruthy());
    await u.type(screen.getByLabelText('State'), 'Enugu');
    await u.type(screen.getByLabelText("Owner's full name"), 'Ada');
    await u.type(screen.getByLabelText('Email'), 'ada@example.com');
    await u.type(screen.getByLabelText(/^Password/), 'green-school-42');
    await u.click(screen.getByRole('checkbox'));
    await u.click(screen.getByRole('button', { name: /create account/i }));
    await waitFor(() => expect(screen.getByText('Thank you')).toBeTruthy());
    expect(screen.getByText(/Your school is registered/)).toBeTruthy();
    expect(errs.mock.calls.some((c) => String(c[0]).includes('fewer hooks'))).toBe(false);
    errs.mockRestore();
  });
});

class Boom extends Component { render(): never { throw new Error('boom'); } }
describe('error boundary', () => {
  it('shows a plain message with a way back instead of a blank page', () => {
    const errs = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    errs.mockRestore();
  });
  it('renders children when nothing is wrong', () => {
    render(<ErrorBoundary><p>fine</p></ErrorBoundary>);
    expect(screen.getByText('fine')).toBeTruthy();
  });
});
