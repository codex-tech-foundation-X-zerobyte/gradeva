import { fetchAll } from '../lib/fetchAll';
import { supabase } from '../lib/supabase';
import type { Grading } from '../setup/logic';
import type { Section } from '../setup/logic';

export interface TermInfo { session: string; term: number; grading: Grading; hold: boolean }
export interface ClassLite { id: string; name: string; section: Section }
export interface ScoreRow { id: string; student_id: string; class_id: string; subject: string; ca: number; exam: number; status: 'draft' | 'submitted' | 'approved'; released: boolean; review_note: string | null }
export interface Pupil { id: string; full_name: string; class_id: string | null }

export async function loadTerm(schoolId: string): Promise<TermInfo | null> {
  const { data } = await supabase.from('schools').select('current_session,current_term,grading,hold_results_for_fees').eq('id', schoolId).single();
  if (!data?.current_session || !data.current_term) return null;
  return { session: data.current_session, term: data.current_term, grading: data.grading as Grading, hold: Boolean(data.hold_results_for_fees) };
}

export async function loadClasses(schoolId: string): Promise<ClassLite[]> {
  const { data } = await supabase.from('classes').select('id,name,section').eq('school_id', schoolId).order('name');
  return (data ?? []) as ClassLite[];
}

export async function loadAssignments(schoolId: string, userId: string): Promise<{ class_id: string; subject: string | null }[]> {
  const { data } = await supabase.from('teacher_assignments').select('class_id,subject').eq('school_id', schoolId).eq('user_id', userId);
  return data ?? [];
}

export async function loadSubjects(schoolId: string): Promise<{ section: Section; name: string }[]> {
  const { data } = await supabase.from('subjects').select('section,name').eq('school_id', schoolId).order('name');
  return (data ?? []) as { section: Section; name: string }[];
}

export async function loadPupils(schoolId: string, classId?: string): Promise<Pupil[]> {
  const data = await fetchAll((a, b) => {
    let q = supabase.from('students').select('id,full_name,class_id').eq('school_id', schoolId).order('full_name').order('id').range(a, b);
    if (classId) q = q.eq('class_id', classId);
    return q;
  });
  return data as Pupil[];
}

export async function loadScores(schoolId: string, t: TermInfo, classId?: string): Promise<ScoreRow[]> {
  const data = await fetchAll((a, b) => {
    let q = supabase.from('scores').select('id,student_id,class_id,subject,ca,exam,status,released,review_note').eq('school_id', schoolId).eq('session', t.session).eq('term', t.term).order('id').range(a, b);
    if (classId) q = q.eq('class_id', classId);
    return q;
  });
  return data as ScoreRow[];
}
