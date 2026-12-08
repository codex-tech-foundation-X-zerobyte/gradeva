/**
 * The facts the legal pages depend on. Leave a contact field empty ('') and the pages point people to the Support tab in the app instead.
 * When ANY legal text changes: edit it, then add a line to POLICY_HISTORY with today's date and set POLICY_VERSION to that date.
 * Every signed-in user then sees "We updated our policies" until they tick "Got it".
 */
export const COMPANY = {
  legalName: 'Sephry Tech',
  product: 'Gradeva',
  registration: '',   // CAC registration number, if you want it shown
  address: '',        // office address in Nigeria, if you want it shown
  supportEmail: '',   // e.g. support@yourdomain.com
  supportPhone: '',   // e.g. +234...
  privacyEmail: '',   // leave empty to use the support email
  governingState: 'Nigeria',
  ndpcRegistration: 'We will register with the Nigeria Data Protection Commission where the law requires it.',
  dataRegion: 'data centres run by our service providers, which may be outside Nigeria',
  retention: '12 months',
  refundDays: '7 days',
};

export const POLICY_VERSION = '2026-12-07';
export const POLICY_HISTORY: { date: string; note: string }[] = [
  { date: '2026-12-07', note: 'Privacy Policy updated: pupil photos and documents, dates of birth, staff leave and lesson plans, admissions applications, bank statement matching, offline mode and the optional AI features.' },
  { date: '2026-11-21', note: 'First published version of the Terms of Service, Privacy Policy, Data protection notice, Billing and refunds and Cookie policy. Refunds: no full refund when you leave for a reason that is not our fault.' },
];

export const hasPlaceholders = (text: string) => /\[[^\]]+\]/.test(text);
export const formatPolicyDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
