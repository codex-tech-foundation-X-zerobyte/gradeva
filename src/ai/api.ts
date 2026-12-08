import { useCallback, useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import type { Feature } from '../../supabase/functions/_shared/ai';

export interface AiStatus { enabled: boolean; remainingKobo: number }
/** Whether AI is switched on for this school, and what is left. Anything that goes wrong means "off", so a button never shows when it cannot work. */
export function useAi(): { status: AiStatus; refresh: () => void } {
  const { school } = useSchool();
  const [status, setStatus] = useState<AiStatus>({ enabled: false, remainingKobo: 0 });
  const refresh = useCallback(() => {
    if (!school) return;
    Promise.resolve(supabase.rpc('ai_status', { p_school: school.id })).then(({ data, error }) => {
      const d = data as { enabled?: boolean; remaining_kobo?: number } | null;
      setStatus(error || !d ? { enabled: false, remainingKobo: 0 } : { enabled: d.enabled === true, remainingKobo: Number(d.remaining_kobo ?? 0) });
    }).catch(() => setStatus({ enabled: false, remainingKobo: 0 }));
  }, [school]);
  useEffect(() => { refresh(); }, [refresh]);
  return { status, refresh };
}

/** Asks the server for a draft. Returns the text, or a message for the teacher. Nothing is saved: the teacher reads it, edits it and saves it. */
export async function askAi(schoolId: string, feature: Feature, input: unknown): Promise<{ text: string } | { error: string }> {
  try {
    const { data, error } = await supabase.functions.invoke('ai-assist', { body: { school_id: schoolId, feature, input } });
    if (error) {
      const body = await (error as { context?: Response }).context?.json?.().catch(() => null) as { error?: string } | null;
      return { error: body?.error ?? 'Could not reach the AI helper. Check your connection and try again.' };
    }
    if (data?.error) return { error: data.error };
    return typeof data?.text === 'string' && data.text.trim() ? { text: data.text.trim() } : { error: 'The AI helper returned nothing. Try again.' };
  } catch { return { error: 'Could not reach the AI helper. Check your connection and try again.' }; }
}
