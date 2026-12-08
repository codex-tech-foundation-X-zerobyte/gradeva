export type LoginKind = 'staff' | 'parent' | 'student' | 'super';

/** Nigerian phone numbers become 234XXXXXXXXXX so 0801..., +234801... and 801... match. */
export function normalizePhone(input: string): string {
  const d = input.replace(/\D/g, '');
  if (d.startsWith('234')) return d;
  if (d.startsWith('0')) return '234' + d.slice(1);
  if (d.length === 10) return '234' + d;
  return d;
}

/**
 * Parents and students have no email, so each gets a private login address built
 * from their phone number or admission number. They never see or type it.
 * Staff and the super admin use their real email when they have one.
 */
export function toAuthEmail(kind: LoginKind, slug: string | null, identifier: string, loginDomain: string): string {
  const id = identifier.trim();
  if ((kind === 'staff' || kind === 'super') && id.includes('@')) return id.toLowerCase();
  const school = slug ?? 'platform';
  if (kind === 'student') {
    return `${id.toLowerCase().replace(/[^a-z0-9]/g, '')}.student.${school}@${loginDomain}`;
  }
  return `${normalizePhone(id)}.${kind}.${school}@${loginDomain}`;
}
