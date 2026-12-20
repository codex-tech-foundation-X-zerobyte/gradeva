import { lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { ADMIN_BUILT, PEOPLE_BUILT } from './built';
import type { WorkspaceKey } from '../lib/roles';

/**
 * Every screen loads on demand, so a parent opening the fees page does not download the proprietor's whole toolkit.
 * The sidebar and top bar stay on screen while a screen loads (see the Suspense in Workspace).
 */
type Props<T> = T extends ComponentType<infer P> ? P : never;
function screen<M, K extends keyof M>(load: () => Promise<M>, key: K): LazyExoticComponent<ComponentType<Props<M[K]>>> {
  return lazy(async () => ({ default: (await load())[key] as unknown as ComponentType<Props<M[K]>> }));
}

const AdminSection = screen(() => import('../admin/AdminPages'), 'AdminSection');
const BursarSection = screen(() => import('../fees/BursarPages'), 'BursarSection');
const ParentSection = screen(() => import('../fees/ParentPages'), 'ParentSection');
const PeopleSection = screen(() => import('../people/PeoplePages'), 'PeopleSection');
const SetupWizard = screen(() => import('../setup/SetupWizard'), 'SetupWizard');
const PrincipalResults = screen(() => import('../results/PrincipalPages'), 'PrincipalResults');
const ResultsPage = screen(() => import('../results/ReportCard'), 'ResultsPage');
const AttendanceRegister = screen(() => import('../attendance/Pages'), 'Register');
const AttendanceMyAttendance = screen(() => import('../attendance/Pages'), 'MyAttendance');
const AttendanceOverview = screen(() => import('../attendance/Pages'), 'Overview');
const NoticesPage = screen(() => import('../notices/Pages'), 'NoticesPage');
const MyClasses = screen(() => import('../school/SchoolPages'), 'MyClasses');
const OwnerOverview = screen(() => import('../school/SchoolPages'), 'OwnerOverview');
const PaymentSettings = screen(() => import('../school/SchoolPages'), 'PaymentSettings');
const SchoolAuditLog = screen(() => import('../school/SchoolPages'), 'SchoolAuditLog');
const SchoolSettings = screen(() => import('../school/SchoolPages'), 'SchoolSettings');
const StaffAndRoles = screen(() => import('../school/SchoolPages'), 'StaffAndRoles');
const StudentHome = screen(() => import('../school/SchoolPages'), 'StudentHome');
const BroadsheetPage = screen(() => import('../results/Printing'), 'BroadsheetPage');
const PrintReportCards = screen(() => import('../results/Printing'), 'PrintReportCards');
const FamilyHomework = screen(() => import('../homework/HomeworkPages'), 'FamilyHomework');
const TeacherHomework = screen(() => import('../homework/HomeworkPages'), 'TeacherHomework');
const FamilyTimetable = screen(() => import('../timetable/TimetablePages'), 'FamilyTimetable');
const MyTimetable = screen(() => import('../timetable/TimetablePages'), 'MyTimetable');
const TimetableEditor = screen(() => import('../timetable/TimetablePages'), 'TimetableEditor');
const AdmissionsPage = screen(() => import('../admissions/AdmissionsPage'), 'AdmissionsPage');
const Behaviour = screen(() => import('../results/ReportSuite'), 'Behaviour');
const Promotion = screen(() => import('../results/ReportSuite'), 'Promotion');
const ReportLayout = screen(() => import('../results/ReportSuite'), 'ReportLayout');
const Messages = screen(() => import('../fees/Messages'), 'Messages');
const IdCards = screen(() => import('../idcards/IdCards'), 'IdCards');
const ReportsCentre = screen(() => import('../reports/ReportsCentre'), 'ReportsCentre');
const ModulesPage = screen(() => import('../school/ModulesPage'), 'ModulesPage');
const BirthdaysPage = screen(() => import('../birthdays/BirthdaysPage'), 'BirthdaysPage');
const LessonPlans = screen(() => import('../staff/LessonPlans'), 'LessonPlans');
const StaffLeave = screen(() => import('../staff/StaffLeave'), 'StaffLeave');
const CbtExams = screen(() => import('../cbt/CbtExams'), 'CbtExams');
const CbtLab = screen(() => import('../cbt/CbtLab'), 'CbtLab');
const EntranceExams = screen(() => import('../entrance/EntranceExams'), 'EntranceExams');
const StartTerm = screen(() => import('../school/StartTerm'), 'StartTerm');
const StoragePage = screen(() => import('../storage/StoragePage'), 'StoragePage');
const StaffAttendance = screen(() => import('../staff/StaffAttendance'), 'StaffAttendance');
const Comments = screen(() => import('../results/TeacherPages'), 'Comments');
const EnterScores = screen(() => import('../results/TeacherPages'), 'EnterScores');

const BURSAR = ['Fees overview', 'Awaiting confirmation', 'Bank reconciliation', 'Record payment', 'Debtors', 'Discounts and carry-forward', 'Instalments', 'Invoices', 'Daily collection', 'Receipts', 'Fee structure'];
const PARENT = ['Home', 'Fees', 'Receipts'];

/** The screens that exist. Anything not listed shows the "next screen to build" card. */
export function renderSection(key: WorkspaceKey, section: string): ReactNode | null {
  if (key === 'owner' && section === 'Setup') return <SetupWizard />;
  if (key === 'super' && ADMIN_BUILT.includes(section)) return <AdminSection section={section} />;
  if ((key === 'registrar' || key === 'owner') && PEOPLE_BUILT.includes(section)) return <PeopleSection section={section} />;
  if (key === 'bursar' && BURSAR.includes(section)) return <BursarSection section={section} />;
  if (key === 'owner' && ['Finance summary', 'Daily collection', 'Invoices', 'Bank reconciliation'].includes(section)) return <BursarSection section={section} />;
  if (key === 'parent' && PARENT.includes(section)) return <ParentSection section={section} />;
  if (key === 'teacher' && section === 'Enter scores') return <EnterScores />;
  if (key === 'teacher' && section === 'Comments') return <Comments mode="teacher" />;
  if (key === 'principal' && ['Result approvals', 'Class overview'].includes(section)) return <PrincipalResults section={section} />;
  if (key === 'principal' && section === 'Report card comments') return <Comments mode="principal" />;
  if (key === 'owner' && section === 'Results') return <PrincipalResults section={section} />;
  if ((key === 'parent' || key === 'student') && section === 'Results') return <ResultsPage />;
  if ((key === 'owner' || key === 'bursar') && section === 'Messages') return <Messages />;
  if (key === 'owner' && section === 'Overview') return <OwnerOverview />;
  if (key === 'owner' && section === 'Staff and roles') return <StaffAndRoles />;
  if (key === 'owner' && section === 'Audit log') return <SchoolAuditLog />;
  if (key === 'owner' && section === 'Payment settings') return <PaymentSettings />;
  if (key === 'owner' && section === 'School settings') return <SchoolSettings />;
  if (key === 'teacher' && section === 'My classes') return <MyClasses />;
  if (key === 'student' && section === 'Home') return <StudentHome />;
  if (key === 'teacher' && section === 'Behaviour') return <Behaviour />;
  if ((key === 'principal' || key === 'owner') && section === 'Promotion') return <Promotion />;
  if ((key === 'principal' || key === 'owner') && section === 'Report layout') return <ReportLayout />;
  if ((key === 'principal' || key === 'owner') && section === 'Broadsheet') return <BroadsheetPage />;
  if ((key === 'principal' || key === 'owner') && section === 'Print report cards') return <PrintReportCards />;
  if ((key === 'registrar' || key === 'owner') && section === 'Admissions') return <AdmissionsPage />;
  if (section === 'Timetable') { if (key === 'owner' || key === 'principal') return <TimetableEditor />; if (key === 'teacher') return <MyTimetable />; if (key === 'parent' || key === 'student') return <FamilyTimetable />; }
  if (section === 'Homework') { if (key === 'teacher') return <TeacherHomework />; if (key === 'parent' || key === 'student') return <FamilyHomework />; }
  if (section === 'Attendance') {
    if (key === 'teacher') return <AttendanceRegister />;
    if (key === 'parent' || key === 'student') return <AttendanceMyAttendance />;
    if (key === 'owner' || key === 'principal' || key === 'registrar') return <AttendanceOverview />;
  }
  if (section === 'Reports' && ['owner', 'principal', 'bursar', 'registrar'].includes(key)) return <ReportsCentre role={key} />;
  if (section === 'ID cards' && (key === 'owner' || key === 'registrar')) return <IdCards />;
  if (section === 'Staff attendance' && (key === 'owner' || key === 'principal')) return <StaffAttendance />;
  if (section === 'Birthdays' && (key === 'owner' || key === 'principal')) return <BirthdaysPage />;
  if (section === 'Staff leave' && ['owner', 'principal', 'bursar', 'registrar', 'teacher'].includes(key)) return <StaffLeave role={key} />;
  if (section === 'Lesson plans' && ['owner', 'principal', 'teacher'].includes(key)) return <LessonPlans role={key} />;
  if (section === 'CBT exams' && ['owner', 'principal', 'teacher'].includes(key)) return <CbtExams role={key} />;
  if (section === 'Entrance exam' && ['owner', 'principal', 'registrar'].includes(key)) return <EntranceExams role={key} />;
  if (section === 'Exam' && key === 'student') return <CbtLab />;
  if (section === 'Start a new term' && key === 'owner') return <StartTerm />;
  if (section === 'Storage and AI' && key === 'owner') return <StoragePage />;
  if (section === 'Modules' && key === 'owner') return <ModulesPage />;
  if (section === 'Notices') return <NoticesPage canWrite={key === 'registrar' || key === 'principal'} />;
  return null;
}

/**
 * Teachers can work with no internet (scores, attendance and class lists), so their screens are fetched ahead of time.
 * The service worker caches every file the page asks for, which keeps these screens available offline even if the
 * teacher never opened them while online.
 */
export function warmOfflineScreens(key: WorkspaceKey): void {
  if (key !== 'teacher') return;
  void import('../results/TeacherPages');
  void import('../attendance/Pages');
  void import('../school/SchoolPages');
}
