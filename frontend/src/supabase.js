import { createClient } from '@supabase/supabase-js';

// Frontend uses the ANON key only (public, safe in the browser). Auth happens
// here; the resulting JWT is sent to the Express API as a Bearer token.
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
);
