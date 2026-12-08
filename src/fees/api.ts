import { fetchAll } from '../lib/fetchAll';
import { supabase } from '../lib/supabase';
import type { Section } from '../setup/logic';
import type { SchoolRow } from '../setup/shared';
import type { Adjustment, FeeItem, PayLite, Part, Snapshot } from './logic';

export interface PayInfo { name: string; current_session: string | null; current_term: number | null; payment_methods: SchoolRow['payment_methods']; paystack_enabled?: boolean }
export interface Kid { id: string; full_name: string; class_name: string | null; section: Section | null; status?: string; parents: { id: string; full_name: string; phone: string }[] }
export interface PayRow extends PayLite {
  id: string; method: string; proof_path: string | null; receipt_no: number | null; created_at: string;
  session: string | null; term: number | null; reverse_reason: string | null;
}

export async function loadInfo(schoolId: string): Promise<PayInfo | null> {
  const { data, error } = await supabase.rpc('get_payment_info', { sid: schoolId });
  return error ? null : (data as PayInfo);
}

export async function loadFeeItems(schoolId: string, session: string, term: number): Promise<FeeItem[]> {
  const { data } = await supabase.from('fee_items').select('name,section,amount,required').eq('school_id', schoolId).eq('session', session).eq('term', term);
  return (data ?? []) as FeeItem[];
}

export async function loadKids(schoolId: string): Promise<Kid[]> {
  const data = await fetchAll((a, b) => supabase.from('students').select('id,full_name,status,classes(name,section),student_parents(parents(id,full_name,phone))').eq('school_id', schoolId).order('full_name').order('id').range(a, b));
  type Raw = { id: string; full_name: string; status?: string; classes: { name: string; section: Section } | null; student_parents: { parents: { id: string; full_name: string; phone: string } | null }[] };
  return ((data ?? []) as unknown as Raw[]).map((r) => ({
    id: r.id, full_name: r.full_name, status: r.status, class_name: r.classes?.name ?? null, section: r.classes?.section ?? null,
    parents: r.student_parents.map((x) => x.parents).filter((p): p is NonNullable<typeof p> => Boolean(p)),
  }));
}

export async function loadPayments(schoolId: string): Promise<PayRow[]> {
  const data = await fetchAll((a, b) => supabase.from('payments')
    .select('id,student_id,amount,method,status,proof_path,receipt_no,created_at,session,term,reverse_reason')
    .eq('school_id', schoolId).order('created_at', { ascending: false }).order('id').range(a, b));
  return (data ?? []) as PayRow[];
}

export async function loadAdjustments(schoolId: string, session: string, term: number): Promise<Adjustment[]> {
  const { data } = await supabase.from('fee_adjustments').select('id,student_id,kind,value,reason').eq('school_id', schoolId).eq('session', session).eq('term', term).order('created_at');
  return (data ?? []) as Adjustment[];
}
export async function loadInstalments(schoolId: string, session: string, term: number): Promise<Part[]> {
  const { data } = await supabase.from('instalments').select('due_date,percent').eq('school_id', schoolId).eq('session', session).eq('term', term).order('part');
  return (data ?? []) as Part[];
}

/** The invoices issued for a term. */
export async function loadSnapshots(schoolId: string, session: string, term: number): Promise<Snapshot[]> {
  const data = await fetchAll((a, b) => supabase.from('invoice_snapshots').select('student_id,class_name,section,lines,gross,issued_at').eq('school_id', schoolId).eq('session', session).eq('term', term).order('student_id').range(a, b));
  return (data ?? []) as unknown as Snapshot[];
}
