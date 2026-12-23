/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_ROOT_DOMAIN?: string;
  readonly VITE_LOGIN_DOMAIN?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}
