import { createClient } from '@supabase/supabase-js'

const runtimeEnv = import.meta.env ?? {}
export const supabaseUrl = runtimeEnv.VITE_SUPABASE_URL?.trim()
export const supabasePublishableKey = runtimeEnv.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey)

/**
 * The Publishable Key is intended for browser use. RLS must protect every
 * user-owned table and Storage object. Never use a Secret/service_role key here.
 */
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabasePublishableKey!, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null
