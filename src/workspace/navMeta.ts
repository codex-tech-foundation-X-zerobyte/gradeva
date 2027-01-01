import {
  Banknote, BadgeCheck, Blocks, BookOpen, Cake, CalendarCheck, CalendarDays, CalendarOff, CalendarPlus, ChartColumn, ChartLine, ChartPie,
  CircleAlert, CreditCard, DoorOpen, FilePen, FileSpreadsheet, GraduationCap, HandCoins, HeartHandshake, Hourglass, House, IdCard,
  Landmark, Layers, LayoutDashboard, LayoutGrid, LayoutTemplate, LifeBuoy, ListChecks, Megaphone, MessageSquare, MessageSquareText,
  MonitorCheck, NotebookPen, NotebookText, PenLine, Printer, Receipt, ReceiptText, ScrollText, School, Settings, Settings2, Smile,
  Sparkles, Table2, TrendingUp, UserCheck, UserCog, UserPlus, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import type { WorkspaceKey } from '../lib/roles';

/** One icon per screen. Anything unlisted falls back to a plain list icon, so a new screen never breaks the menu. */
export const ICON: Record<string, LucideIcon> = {
  'Setup': ListChecks, 'Overview': LayoutDashboard, 'Home': House, 'My classes': School, 'Class overview': LayoutGrid, 'Fees overview': Wallet,
  'Finance summary': ChartPie, 'Daily collection': HandCoins, 'Bank reconciliation': Landmark, 'Invoices': ReceiptText, 'Awaiting confirmation': Hourglass,
  'Record payment': Banknote, 'Debtors': CircleAlert, 'Discounts and carry-forward': HandCoins, 'Instalments': CalendarDays, 'Receipts': Receipt, 'Fee structure': Layers, 'Payment settings': CreditCard, 'Messages': MessageSquare, 'Fees': Wallet,
  'Results': GraduationCap, 'Result approvals': BadgeCheck, 'Enter scores': PenLine, 'Comments': MessageSquareText, 'Report card comments': MessageSquareText, 'Behaviour': Smile,
  'Promotion': TrendingUp, 'Report layout': LayoutTemplate, 'Broadsheet': Table2, 'Print report cards': Printer, 'Exam': FilePen,
  'Attendance': CalendarCheck, 'Timetable': CalendarDays, 'Homework': NotebookText, 'Lesson plans': NotebookPen, 'CBT exams': MonitorCheck, 'Entrance exam': DoorOpen, 'Birthdays': Cake,
  'Students': Users, 'Add student': UserPlus, 'Import from Excel': FileSpreadsheet, 'ID cards': IdCard, 'Admissions': UserPlus, 'Parents': HeartHandshake, 'Classes': School,
  'Staff and roles': UserCog, 'Staff attendance': UserCheck, 'Staff leave': CalendarOff,
  'Notices': Megaphone, 'Reports': ChartColumn, 'Start a new term': CalendarPlus, 'Modules': Blocks, 'Storage and AI': Sparkles, 'School settings': Settings, 'Audit log': ScrollText,
  'Schools': School, 'Approvals': BadgeCheck, 'Plans and billing': CreditCard, 'Billing payments': Banknote, 'Trials': Hourglass, 'Support tickets': LifeBuoy, 'Analytics': ChartLine,
  'Announcements': Megaphone, 'Platform settings': Settings2,
};
export const iconFor = (label: string): LucideIcon => ICON[label] ?? BookOpen;

const GROUP: Record<string, string> = {
  'Setup': 'Today', 'Overview': 'Today', 'My classes': 'Today', 'Class overview': 'Today', 'Fees overview': 'Today',
  'Finance summary': 'Money', 'Daily collection': 'Money', 'Bank reconciliation': 'Money', 'Invoices': 'Money', 'Awaiting confirmation': 'Money', 'Record payment': 'Money',
  'Debtors': 'Money', 'Discounts and carry-forward': 'Money', 'Instalments': 'Money', 'Receipts': 'Money', 'Fee structure': 'Money', 'Payment settings': 'Money', 'Messages': 'Money',
  'Results': 'Results', 'Result approvals': 'Results', 'Enter scores': 'Results', 'Comments': 'Results', 'Report card comments': 'Results', 'Behaviour': 'Results',
  'Promotion': 'Results', 'Report layout': 'Results', 'Broadsheet': 'Results', 'Print report cards': 'Results',
  'Attendance': 'Classroom', 'Timetable': 'Classroom', 'Homework': 'Classroom', 'Lesson plans': 'Classroom', 'CBT exams': 'Classroom', 'Entrance exam': 'Classroom', 'Birthdays': 'Classroom',
  'Students': 'People', 'Add student': 'People', 'Import from Excel': 'People', 'ID cards': 'People', 'Admissions': 'People', 'Parents': 'People', 'Classes': 'People',
  'Staff and roles': 'People', 'Staff attendance': 'People', 'Staff leave': 'People',
  'Notices': 'School', 'Reports': 'School', 'Start a new term': 'School', 'Modules': 'School', 'Storage and AI': 'School', 'School settings': 'School', 'Audit log': 'School',
};
const SUPER_GROUP: Record<string, string> = {
  'Overview': 'Today', 'Schools': 'Schools', 'Approvals': 'Schools', 'Trials': 'Schools', 'Plans and billing': 'Money', 'Billing payments': 'Money',
  'Support tickets': 'Support', 'Announcements': 'Support', 'Analytics': 'Platform', 'Audit log': 'Platform', 'Platform settings': 'Platform',
};
const ORDER = ['Today', 'Money', 'Results', 'Classroom', 'People', 'Schools', 'Support', 'Platform', 'School', 'More'];
/** Parent and student apps are short and flat. Staff and admin menus are grouped. */
const FLAT: WorkspaceKey[] = ['parent', 'student'];

export type NavGroup = { label: string | null; items: string[] };

export function groupNav(role: WorkspaceKey, items: string[]): NavGroup[] {
  if (FLAT.includes(role)) return [{ label: null, items }];
  const table = role === 'super' ? SUPER_GROUP : GROUP;
  const by = new Map<string, string[]>();
  for (const i of items) { const g = table[i] ?? 'More'; by.set(g, [...(by.get(g) ?? []), i]); }
  const groups = ORDER.filter((g) => by.has(g)).map((g) => ({ label: g, items: by.get(g)! }));
  // A menu with a single group does not need a heading.
  return groups.length === 1 ? [{ label: null, items: groups[0].items }] : groups;
}

/** Group heading for a screen, shown above the page title as a breadcrumb. */
export function groupOf(role: WorkspaceKey, label: string): string | null {
  if (FLAT.includes(role)) return null;
  return (role === 'super' ? SUPER_GROUP : GROUP)[label] ?? null;
}
