export type StaffRole = 'owner' | 'principal' | 'bursar' | 'registrar' | 'teacher';
export type WorkspaceKey = StaffRole | 'parent' | 'student' | 'super';

export const ROLE_LABEL: Record<WorkspaceKey, string> = {
  owner: 'Proprietor', principal: 'Principal', bursar: 'Bursar', registrar: 'Registrar',
  teacher: 'Teacher', parent: 'Parent', student: 'Student', super: 'Super admin',
};

/** Sidebar and tab items per workspace. Matches the approved design. */
export const NAV: Record<WorkspaceKey, string[]> = {
  owner: ['Setup', 'Overview', 'Finance summary', 'Daily collection', 'Bank reconciliation', 'Invoices', 'Results', 'Promotion', 'Report layout', 'Broadsheet', 'Print report cards', 'Attendance', 'Staff attendance', 'Staff leave', 'Lesson plans', 'CBT exams', 'Birthdays', 'Students', 'ID cards', 'Admissions', 'Timetable', 'Reports', 'Staff and roles', 'Payment settings', 'Messages', 'Audit log', 'Start a new term', 'Storage and AI', 'Modules', 'School settings'],
  principal: ['Result approvals', 'Class overview', 'Report card comments', 'Promotion', 'Report layout', 'Broadsheet', 'Print report cards', 'Timetable', 'Attendance', 'Staff attendance', 'Staff leave', 'Lesson plans', 'CBT exams', 'Birthdays', 'Reports', 'Notices'],
  bursar: ['Fees overview', 'Awaiting confirmation', 'Bank reconciliation', 'Record payment', 'Debtors', 'Messages', 'Receipts', 'Reports', 'Staff leave', 'Fee structure'],
  registrar: ['Students', 'Add student', 'Import from Excel', 'Admissions', 'ID cards', 'Parents', 'Classes', 'Reports', 'Staff leave', 'Notices'],
  teacher: ['My classes', 'Enter scores', 'Behaviour', 'Homework', 'Timetable', 'Attendance', 'Staff leave', 'Lesson plans', 'CBT exams', 'Comments', 'Notices'],
  parent: ['Home', 'Fees', 'Results', 'Homework', 'Timetable', 'Attendance', 'Notices', 'Receipts'],
  student: ['Home', 'Exam', 'Results', 'Homework', 'Timetable', 'Attendance', 'Notices'],
  super: ['Overview', 'Schools', 'Approvals', 'Plans and billing', 'Billing payments', 'Trials', 'Support tickets', 'Analytics', 'Announcements', 'Audit log', 'Platform settings'],
};

export const toPath = (label: string) => label.toLowerCase().replace(/\s+/g, '-');

/** Grouped sidebar nav: every item in NAV appears exactly once, same label, same order within its group. */
export type NavGroup = { label: string; items: string[] };
export const NAV_GROUPS: Record<WorkspaceKey, NavGroup[]> = {
  owner: [
    { label: 'Overview', items: ['Setup', 'Overview'] },
    { label: 'Money', items: ['Finance summary', 'Daily collection', 'Bank reconciliation', 'Invoices', 'Payment settings'] },
    { label: 'Results', items: ['Results', 'Promotion', 'Report layout', 'Broadsheet', 'Print report cards'] },
    { label: 'Academics', items: ['Attendance', 'Staff attendance', 'Staff leave', 'Lesson plans', 'CBT exams', 'Timetable'] },
    { label: 'People', items: ['Students', 'ID cards', 'Admissions', 'Birthdays', 'Staff and roles'] },
    { label: 'School', items: ['Reports', 'Messages', 'Audit log', 'Start a new term', 'Storage and AI', 'Modules', 'School settings'] },
  ],
  principal: [
    { label: 'Overview', items: ['Result approvals', 'Class overview'] },
    { label: 'Results', items: ['Report card comments', 'Promotion', 'Report layout', 'Broadsheet', 'Print report cards'] },
    { label: 'Academics', items: ['Timetable', 'Attendance', 'Staff attendance', 'Staff leave', 'Lesson plans', 'CBT exams'] },
    { label: 'People', items: ['Birthdays'] },
    { label: 'School', items: ['Reports', 'Notices'] },
  ],
  bursar: [
    { label: 'Money', items: ['Fees overview', 'Awaiting confirmation', 'Bank reconciliation', 'Record payment', 'Debtors', 'Receipts', 'Fee structure'] },
    { label: 'School', items: ['Messages', 'Reports', 'Staff leave'] },
  ],
  registrar: [
    { label: 'People', items: ['Students', 'Add student', 'Import from Excel', 'Admissions', 'ID cards', 'Parents', 'Classes'] },
    { label: 'School', items: ['Reports', 'Staff leave', 'Notices'] },
  ],
  teacher: [
    { label: 'Teaching', items: ['My classes', 'Enter scores', 'Behaviour', 'Homework', 'Lesson plans', 'CBT exams', 'Comments'] },
    { label: 'Academics', items: ['Timetable', 'Attendance'] },
    { label: 'School', items: ['Staff leave', 'Notices'] },
  ],
  parent: [
    { label: 'Overview', items: ['Home'] },
    { label: 'Money', items: ['Fees', 'Receipts'] },
    { label: 'Learning', items: ['Results', 'Homework', 'Timetable', 'Attendance'] },
    { label: 'School', items: ['Notices'] },
  ],
  student: [
    { label: 'Overview', items: ['Home'] },
    { label: 'Learning', items: ['Exam', 'Results', 'Homework', 'Timetable', 'Attendance'] },
    { label: 'School', items: ['Notices'] },
  ],
  super: [
    { label: 'Overview', items: ['Overview', 'Schools', 'Approvals'] },
    { label: 'Billing', items: ['Plans and billing', 'Billing payments', 'Trials'] },
    { label: 'Platform', items: ['Support tickets', 'Analytics', 'Announcements', 'Audit log', 'Platform settings'] },
  ],
};
