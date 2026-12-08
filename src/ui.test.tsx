// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const PLANS = [
  { id: '1', name: 'Small', student_limit: 100, price_term: 20000, price_year: 50000, ai_credit_naira: 0, storage_gb: 1, active: true, sort: 1 },
  { id: '2', name: 'Growing', student_limit: 300, price_term: 50000, price_year: 120000, ai_credit_naira: 10000, storage_gb: 10, active: true, sort: 2 },
];
vi.mock('./lib/supabase', () => {
  const chain = (rows: unknown) => { const c: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'order', 'upsert']) c[k] = () => c; c.maybeSingle = () => Promise.resolve({ data: null }); c.then = (f: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(f); return c; };
  return { isConfigured: true, ROOT_DOMAIN: 'gradeva.example', supabase: { from: (t: string) => chain(t === 'plans' ? PLANS : []), auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u' } } }) } } };
});

beforeEach(() => { localStorage.clear(); document.documentElement.removeAttribute('data-theme'); window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia; });
afterEach(cleanup);

describe('theme toggle', () => {
  it('switches light and dark, remembers it, and labels the button', async () => {
    const { ThemeToggle } = await import('./components/ThemeToggle');
    await import('./lib/theme');
    render(<ThemeToggle />);
    const btn = screen.getByRole('button', { name: /dark mode/i });
    fireEvent.click(btn);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('gradeva-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: /light mode/i }).getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.classList.contains('theme-anim')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /light mode/i }));
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});

describe('landing demos', () => {
  it('scores, payment, roles, school link and slider all react', async () => {
    const { Demos } = await import('./pages/Demos');
    render(<Demos plans={PLANS} />);
    const out = (i: number) => document.querySelectorAll('.demo-out')[i].textContent ?? '';
    expect(out(0)).toMatch(/Total 86.*Grade A/);
    fireEvent.change(screen.getByLabelText(/CA \(40\)/), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/Exam \(60\)/), { target: { value: '30' } });
    expect(out(0)).toMatch(/Total 40.*Grade E/);
    fireEvent.change(screen.getByLabelText(/CA \(40\)/), { target: { value: '99' } });
    expect(out(0)).toMatch(/Total 70/); // CA is capped at 40
    fireEvent.change(screen.getByLabelText(/Amount paid/), { target: { value: '100000' } });
    expect(out(1)).toMatch(/100,000/);
    fireEvent.click(screen.getByRole('button', { name: 'Parent' }));
    expect(out(2)).toMatch(/own child/i);
    fireEvent.change(screen.getByLabelText(/School name/), { target: { value: 'Grace & Truth Academy!' } });
    expect(out(3)).toMatch(/gracetruthacademy\./);
    fireEvent.change(screen.getByLabelText(/pupils/), { target: { value: '250' } });
    expect(out(4)).toMatch(/Growing/);
    fireEvent.change(screen.getByLabelText(/pupils/), { target: { value: '5000' } });
    expect(out(4)).toMatch(/Growing/); // above every limit: top plan, no crash
  });
});

describe('landing page', () => {
  it('renders the hero, demos and the plan prices from the database', async () => {
    const { Landing } = await import('./pages/Landing');
    render(<MemoryRouter><Landing /></MemoryRouter>);
    expect(screen.getAllByText(/Register your school/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/See how Gradeva works/i)).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText(/Growing/).length).toBeGreaterThan(0));
  });
});

describe('admin plans screen', () => {
  it('shows AI credit, storage, packs and the commission field', async () => {
    const { PlansAndBilling } = await import('./admin/AdminPages');
    render(<MemoryRouter><PlansAndBilling /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByLabelText('AI credit per term').length).toBe(2));
    expect(screen.getAllByLabelText('Storage in GB').length).toBe(2);
    expect(screen.getByLabelText('Commission percentage')).toBeTruthy();
  });
});
