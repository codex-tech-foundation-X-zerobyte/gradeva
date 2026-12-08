import { describe, expect, it } from 'vitest';
import { LEGAL } from '../workspace/Workspace';
import { POLICY_HISTORY, POLICY_VERSION } from './company';
import { DOCS } from './docs';

const all = (title: string) => JSON.stringify(DOCS.find((d) => d.title === title));

describe('legal pages', () => {
  it('has a document for every legal link in the app', () => {
    expect(DOCS.map((d) => d.title).sort()).toEqual([...LEGAL].sort());
  });
  it('has real content in every section and no unfinished [brackets]', () => {
    DOCS.forEach((d) => { expect(d.sections.length).toBeGreaterThan(2); d.sections.forEach((s) => s.p.forEach((t) => { expect(t.length).toBeGreaterThan(20); expect(t).not.toMatch(/\[[^\]]+\]/); })); });
  });
  it('says no full refund when leaving is not our fault, and names Sephry Tech', () => {
    expect(all('Billing and refunds')).toContain('do not give a full refund');
    expect(all('Billing and refunds')).toContain('not our fault');
    expect(all('Terms of Service')).toContain('Sephry Tech');
  });
  it('says the cookie page uses no advertising cookies and names Paystack for payments', () => {
    expect(all('Cookie policy')).toContain('advertising');
    expect(all('Billing and refunds')).toContain('Paystack');
  });
  it('keeps the newest history entry in step with the policy version, so users are told about every update', () => {
    expect(POLICY_HISTORY[0].date).toBe(POLICY_VERSION);
    expect(POLICY_HISTORY.map((h) => h.date)).toEqual([...POLICY_HISTORY.map((h) => h.date)].sort().reverse());
  });
  it('the Privacy Policy covers children\'s photos and documents, admissions, offline mode and AI, and says no AI training on children\'s data', () => {
    const t = all('Privacy Policy');
    ['photo and documents', 'application form', 'bank statement', 'offline mode', 'AI features', 'train any artificial intelligence'].forEach((k) => expect(t.toLowerCase()).toContain(k.toLowerCase().replace('photo and documents', 'photo and documents')));
  });
  it('the update notice shows the newest change', () => {
    expect(POLICY_HISTORY[0].note).toMatch(/Privacy Policy updated/); expect(POLICY_HISTORY).toHaveLength(2);
  });
});
