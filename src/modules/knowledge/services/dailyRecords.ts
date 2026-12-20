import type { SupabaseClient } from '@supabase/supabase-js'
import { getMonthStartKey, shiftMonthDate } from './dailyCalendar'

export const DAILY_RECORD_MAX_LENGTH = 100000

export type DailyRecord = {
  id: string
  user_id: string
  record_date: string
  content: string
  version: number
  created_at: string
  updated_at: string
}

export type DailyRecordSaveResult =
  | { status: 'saved'; record: DailyRecord }
  | { status: 'empty' }
  | { status: 'conflict'; current: DailyRecord | null }

const DAILY_RECORD_COLUMNS = 'id,user_id,record_date,content,version,created_at,updated_at'

async function getDailyRecord(
  client: SupabaseClient,
  userId: string,
  recordDate: string,
): Promise<DailyRecord | null> {
  const { data, error } = await client.from('daily_records')
    .select(DAILY_RECORD_COLUMNS)
    .eq('user_id', userId)
    .eq('record_date', recordDate)
    .maybeSingle()
  if (error) throw error
  return data as DailyRecord | null
}

export async function listDailyRecords(
  client: SupabaseClient,
  userId: string,
  monthDate: Date,
): Promise<DailyRecord[]> {
  const start = getMonthStartKey(monthDate)
  const nextMonth = getMonthStartKey(shiftMonthDate(monthDate, 1))
  const { data, error } = await client.from('daily_records')
    .select(DAILY_RECORD_COLUMNS)
    .eq('user_id', userId)
    .gte('record_date', start)
    .lt('record_date', nextMonth)
    .order('record_date', { ascending: true })
  if (error) throw error
  return (data ?? []) as DailyRecord[]
}

export async function saveDailyRecord(
  client: SupabaseClient,
  userId: string,
  recordDate: string,
  content: string,
  baseVersion: number,
): Promise<DailyRecordSaveResult> {
  if (content.length > DAILY_RECORD_MAX_LENGTH) {
    throw new Error('每日记录不能超过 100,000 个字符。')
  }
  if (content.trim().length === 0) {
    if (baseVersion === 0) return { status: 'empty' }
    const { data, error } = await client.from('daily_records')
      .delete()
      .eq('user_id', userId)
      .eq('record_date', recordDate)
      .eq('version', baseVersion)
      .select('id')
      .maybeSingle()
    if (error) throw error
    return data
      ? { status: 'empty' }
      : { status: 'conflict', current: await getDailyRecord(client, userId, recordDate) }
  }

  if (baseVersion === 0) {
    const { data, error } = await client.from('daily_records')
      .insert({ user_id: userId, record_date: recordDate, content })
      .select(DAILY_RECORD_COLUMNS)
      .single()
    if (error?.code === '23505') {
      return { status: 'conflict', current: await getDailyRecord(client, userId, recordDate) }
    }
    if (error) throw error
    return { status: 'saved', record: data as DailyRecord }
  }

  const { data, error } = await client.from('daily_records')
    .update({ content })
    .eq('user_id', userId)
    .eq('record_date', recordDate)
    .eq('version', baseVersion)
    .select(DAILY_RECORD_COLUMNS)
    .maybeSingle()
  if (error) throw error
  if (data) return { status: 'saved', record: data as DailyRecord }
  return { status: 'conflict', current: await getDailyRecord(client, userId, recordDate) }
}

export async function deleteDailyRecord(
  client: SupabaseClient,
  userId: string,
  record: DailyRecord,
): Promise<{ deleted: boolean; current: DailyRecord | null }> {
  const { data, error } = await client.from('daily_records')
    .delete()
    .eq('id', record.id)
    .eq('user_id', userId)
    .eq('version', record.version)
    .select('id')
    .maybeSingle()
  if (error) throw error
  if (data) return { deleted: true, current: null }
  return { deleted: false, current: await getDailyRecord(client, userId, record.record_date) }
}
