import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
export const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey)

let client: SupabaseClient | null | undefined

/**
 * Construct the cloud client only when the user explicitly opens cloud mode.
 * Local mode can therefore start without Supabase Auth or network activity.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (client !== undefined) return client
  if (!isSupabaseConfigured) {
    client = null
    return client
  }
  client = createClient(supabaseUrl!, supabasePublishableKey!, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
  })
  return client
}
