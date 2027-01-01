import { createClient } from '@supabase/supabase-js';
import { installSessionRevive } from './sessionRevive';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && key);
export const supabase = createClient(url || 'http://localhost:54321', key || 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
installSessionRevive(supabase);

export const ROOT_DOMAIN = import.meta.env.VITE_ROOT_DOMAIN || '';
export const LOGIN_DOMAIN = import.meta.env.VITE_LOGIN_DOMAIN || 'login.gradeva.example';
