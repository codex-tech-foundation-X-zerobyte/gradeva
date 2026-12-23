export interface ApplicationRow { id: string; child_name: string; date_of_birth: string | null; class_wanted: string; parent_name: string; parent_phone: string; note: string | null; status: 'new' | 'waitlist' | 'admitted' | 'declined'; decision_note: string | null; created_at: string }
export const STATUS_WORD: Record<ApplicationRow['status'], string> = { new: 'New', waitlist: 'Waiting list', admitted: 'Admitted', declined: 'Declined' };
export const STATUS_DOT: Record<ApplicationRow['status'], string> = { new: 'warn', waitlist: 'warn', admitted: 'ok', declined: 'bad' };

export interface ApplyForm { child: string; dob: string; className: string; parent: string; phone: string; note: string }
/** The same checks the database makes, so a parent hears about a mistake before sending. */
export function validateApplication(f: ApplyForm, today = new Date().toISOString().slice(0, 10)): string | null {
  if (f.child.trim().length < 2) return "Enter the child's full name.";
  if (f.dob && (f.dob > today || f.dob < '1990-01-01')) return 'Check the date of birth.';
  if (!f.className.trim()) return 'Choose the class you are applying for.';
  if (f.parent.trim().length < 2) return "Enter the parent's name.";
  const d = f.phone.replace(/\D/g, '');
  const n = d.startsWith('234') ? d : d.startsWith('0') ? '234' + d.slice(1) : d.length === 10 ? '234' + d : d;
  if (!/^234\d{10}$/.test(n)) return 'Enter a valid phone number, for example 08031234567.';
  if (f.note.length > 500) return 'Keep the note under 500 characters.';
  return null;
}

/** Messages the database sends on purpose are safe to show. Anything else becomes a plain sentence. */
const KNOWN = ['This school is not taking', "Enter the child", "Enter the parent", 'Choose the class', 'Check the date', 'Keep the note', 'Enter a valid phone', 'This phone number has applied', 'The school has many applications', 'The school has had a lot of applications', 'Please complete the check'];
export const friendlyApplyError = (message: string | undefined): string => (message && KNOWN.some((k) => message.startsWith(k)) ? message : 'Could not send your application. Please try again, or call the school.');
