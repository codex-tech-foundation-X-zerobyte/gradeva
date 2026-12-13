import type { ReactNode } from 'react';
import { ADMIN_BUILT, AdminSection } from '../admin/AdminPages';
import { BursarSection } from '../fees/BursarPages';
import { ParentSection } from '../fees/ParentPages';
import { PEOPLE_BUILT, PeopleSection } from '../people/PeoplePages';
import type { WorkspaceKey } from '../lib/roles';
import { SetupWizard } from '../setup/SetupWizard';
import { PrincipalResults } from '../results/PrincipalPages';
import { ResultsPage } from '../results/ReportCard';
import * as Attendance from '../attendance/Pages';
import { NoticesPage } from '../notices/Pages';
import { MyClasses, OwnerOverview, PaymentSettings, SchoolAuditLog, SchoolSettings, StaffAndRoles, StudentHome } from '../school/SchoolPages';
import { BroadsheetPage, PrintReportCards } from '../results/Printing';
import { FamilyHomework, TeacherHomework } from '../homework/HomeworkPages';
import { FamilyTimetable, MyTimetable, TimetableEditor } from '../timetable/TimetablePages';
import { AdmissionsPage } from '../admissions/AdmissionsPage';
import { Behaviour, Promotion, ReportLayout } from '../results/ReportSuite';
import { Messages } from '../fees/Messages';
import { IdCards } from '../idcards/IdCards';
import { ReportsCentre } from '../reports/ReportsCentre';
import { ModulesPage } from '../school/ModulesPage';
import { BirthdaysPage } from '../birthdays/BirthdaysPage';
import { LessonPlans } from '../staff/LessonPlans';
import { StaffLeave } from '../staff/StaffLeave';
import { CbtExams } from '../cbt/CbtExams';
import { CbtLab } from '../cbt/CbtLab';
import { EntranceExams } from '../entrance/EntranceExams';
import { StartTerm } from '../school/StartTerm';
import { StoragePage } from '../storage/StoragePage';
import { StaffAttendance } from '../staff/StaffAttendance';
import { Comments, EnterScores } from '../results/TeacherPages';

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
    if (key === 'teacher') return <Attendance.Register />;
    if (key === 'parent' || key === 'student') return <Attendance.MyAttendance />;
    if (key === 'owner' || key === 'principal' || key === 'registrar') return <Attendance.Overview />;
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
