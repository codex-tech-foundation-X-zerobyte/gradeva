import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { AdminSchool } from './logic';

export function useSchools() {
  const [list, setList] = useState<AdminSchool[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('admin_schools');
    if (e) setError('Could not load schools.'); else { setList(data as AdminSchool[]); setError(null); }
  }, []);
  useEffect(() => { load(); }, [load]);
  return { list, error, reload: load };
}
