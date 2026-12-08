import { fetchAll } from '../lib/fetchAll';
import { supabase } from '../lib/supabase';
import type { Cred } from './Credentials';
import type { StudentRowData } from './logic';

export async function loadStudents(schoolId: string): Promise<StudentRowData[]> {
  const data = await fetchAll((a, b) => supabase
    .from('students')
    .select('id,admission_no,full_name,class_id,user_id,status,date_of_birth,classes(name),student_parents(parents(id,full_name,phone,user_id))')
    .eq('school_id', schoolId)
    .order('full_name').order('id')
    .range(a, b));
  return data as unknown as StudentRowData[];
}

export async function loadClasses(schoolId: string): Promise<{ id: string; name: string; section: string }[]> {
  const { data } = await supabase.from('classes').select('id,name,section').eq('school_id', schoolId).order('name');
  return data ?? [];
}

/** Asks the server to create or reset logins. Returns the one-time passwords, or an error message. */
export async function makeLogins(
  action: 'create' | 'reset', kind: 'parent' | 'student', schoolId: string, ids: string[],
): Promise<{ creds: Cred[]; error: string | null }> {
  const { data, error } = await supabase.functions.invoke('create-login', { body: { action, kind, school_id: schoolId, target_ids: ids } });
  if (error || data?.error) return { creds: [], error: data?.error ?? 'Could not create the logins.' };
  return { creds: data.results as Cred[], error: null };
}
