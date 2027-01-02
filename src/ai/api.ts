import { useCallback, useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import type { DraftComment, Feature, Question } from '../../supabase/functions/_shared/ai';

export interface AiStatus {
  enabled: boolean; remainingKobo: number;
  dailyCap: number; usedToday: number; remainingToday: number;
  teacherCap: number; teacherUsedToday: number; resting: boolean;
}
const OFF: AiStatus = { enabled: false, remainingKobo: 0, dailyCap: 0, usedToday: 0, remainingToday: 0, teacherCap: 0, teacherUsedToday: 0, resting: false };
/** Whether AI is switched on for this school, and today's use against the plan cap. Anything that goes wrong means "off", so a button never shows when it cannot work. */
export function useAi(): { status: AiStatus; refresh: () => void } {
  const { school } = useSchool();
  const [status, setStatus] = useState<AiStatus>(OFF);
  const refresh = useCallback(() => {
    if (!school) return;
    Promise.resolve(supabase.rpc('ai_status', { p_school: school.id })).then(({ data, error }) => {
      const d = data as Record<string, unknown> | null;
      if (error || !d) { setStatus(OFF); return; }
      const n = (k: string) => Number(d[k] ?? 0);
      setStatus({
        enabled: d.enabled === true, remainingKobo: n('remaining_kobo'),
        dailyCap: n('daily_cap'), usedToday: n('used_today'), remainingToday: n('remaining_today'),
        teacherCap: n('teacher_cap'), teacherUsedToday: n('teacher_used_today'), resting: d.resting === true,
      });
    }).catch(() => setStatus(OFF));
  }, [school]);
  useEffect(() => { refresh(); }, [refresh]);
  return { status, refresh };
}

export interface AiDraft {
  text: string;
  comments?: DraftComment[];
  questions?: Question[];
  usable?: number; requested?: number;
  cached?: boolean; backup?: boolean; model?: string;
}
/** Asks the server for a draft. Nothing is saved: the teacher reads it, edits it and approves it. */
export async function askAi(schoolId: string, feature: Feature, input: unknown): Promise<AiDraft | { error: string; resting?: boolean }> {
  try {
    const { data, error } = await supabase.functions.invoke('ai-assist', { body: { school_id: schoolId, feature, input } });
    if (error) {
      const body = await (error as { context?: Response }).context?.json?.().catch(() => null) as { error?: string; resting?: boolean } | null;
      return { error: body?.error ?? 'Could not reach the AI helper. Check your connection and try again.', resting: body?.resting === true };
    }
    if (data?.error) return { error: data.error, resting: data.resting === true };
    if (typeof data?.text === 'string' && data.text.trim()) return data as AiDraft;
    if (Array.isArray(data?.comments) && data.comments.length) return { ...data, text: data.comments[0]?.comment ?? '' } as AiDraft;
    return { error: 'The AI helper returned nothing. Try again.' };
  } catch { return { error: 'Could not reach the AI helper. Check your connection and try again.' }; }
}

