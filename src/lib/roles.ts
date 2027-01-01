export type StaffRole = 'owner' | 'principal' | 'bursar' | 'registrar' | 'teacher';
export type WorkspaceKey = StaffRole | 'parent' | 'student' | 'super';

export const ROLE_LABEL: Record<WorkspaceKey, string> = {
  owner: 'Proprietor', principal: 'Principal', bursar: 'Bursar', registrar: 'Registrar',
  teacher: 'Teacher', parent: 'Parent', student: 'Student', super: 'Super admin',
};

/** Sidebar and tab items per workspace. Matches the approved design. */
export const NAV: Record<WorkspaceKey, string[]> = {
  owner: ['Overview', 'Finance summary', 'Daily collection', 'Bank reconciliation', 'Invoices', 'Results', 'Promotion', 'Report layout', 'Broadsheet', 'Print report cards', 'Attendance', 'Staff attendance', 'Staff leave', 'Lesson plans', 'CBT exams', 'Entrance exam', 'Birthdays', 'Students', 'ID cards', 'Admissions', 'Timetable', 'Reports', 'Staff and roles', 'Payment settings', 'Messages', 'Audit log', 'Start a new term', 'Storage and AI', 'Modules', 'School settings'],
  principal: ['Result approvals', 'Class overview', 'Report card comments', 'Promotion', 'Report layout', 'Broadsheet', 'Print report cards', 'Timetable', 'Attendance', 'Staff attendance', 'Staff leave', 'Lesson plans', 'CBT exams', 'Entrance exam', 'Birthdays', 'Reports', 'Notices'],
  bursar: ['Fees overview', 'Awaiting confirmation', 'Bank reconciliation', 'Record payment', 'Debtors', 'Discounts and carry-forward', 'Instalments', 'Messages', 'Receipts', 'Reports', 'Staff leave', 'Fee structure'],
  registrar: ['Students', 'Add student', 'Import from Excel', 'Admissions', 'Entrance exam', 'ID cards', 'Parents', 'Classes', 'Reports', 'Staff leave', 'Notices'],
  teacher: ['My classes', 'Enter scores', 'Behaviour', 'Homework', 'Timetable', 'Attendance', 'Staff leave', 'Lesson plans', 'CBT exams', 'Comments', 'Notices'],
  parent: ['Home', 'Fees', 'Results', 'Homework', 'Timetable', 'Attendance', 'Notices', 'Receipts'],
  student: ['Home', 'Exam', 'Results', 'Homework', 'Timetable', 'Attendance', 'Notices'],
  super: ['Overview', 'Schools', 'Approvals', 'Plans and billing', 'Billing payments', 'Trials', 'Support tickets', 'Analytics', 'Announcements', 'Audit log', 'Platform settings'],
};

export const toPath = (label: string) => label.toLowerCase().replace(/\s+/g, '-');
