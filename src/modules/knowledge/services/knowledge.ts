import type { SupabaseClient } from '@supabase/supabase-js'
import {
  plainTextToDocument,
  type KnowledgeDocument,
  type KnowledgeFolder,
} from '../types'

const DOCUMENT_COLUMNS = 'id,user_id,folder_id,title,content_json,summary,tags,is_favorite,is_archived,is_pinned,version,created_at,updated_at'

export async function listKnowledgeFolders(client: SupabaseClient): Promise<KnowledgeFolder[]> {
  const { data, error } = await client
    .from('knowledge_folders')
    .select('id,user_id,name,created_at,updated_at')
    .order('name', { ascending: true })
  if (error) throw error
  return (data ?? []) as KnowledgeFolder[]
}

export async function listKnowledgeDocuments(client: SupabaseClient): Promise<KnowledgeDocument[]> {
  const { data, error } = await client
    .from('knowledge_documents')
    .select(DOCUMENT_COLUMNS)
    .order('is_pinned', { ascending: false })
    .order('updated_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as KnowledgeDocument[]
}

export async function getKnowledgeDocument(
  client: SupabaseClient,
  userId: string,
  documentId: string,
): Promise<KnowledgeDocument | null> {
  const { data, error } = await client
    .from('knowledge_documents')
    .select(DOCUMENT_COLUMNS)
    .eq('user_id', userId)
    .eq('id', documentId)
    .maybeSingle()
  if (error) throw error
  return data as KnowledgeDocument | null
}

export async function createKnowledgeFolder(client: SupabaseClient, userId: string, name: string): Promise<KnowledgeFolder> {
  const { data, error } = await client
    .from('knowledge_folders')
    .insert({ user_id: userId, name: name.trim() })
    .select('id,user_id,name,created_at,updated_at')
    .single()
  if (error) throw error
  return data as KnowledgeFolder
}

export async function removeKnowledgeFolder(client: SupabaseClient, userId: string, folderId: string): Promise<void> {
  const { error } = await client
    .from('knowledge_folders')
    .delete()
    .eq('id', folderId)
    .eq('user_id', userId)
  if (error) throw error
}

export async function updateKnowledgeFolder(
  client: SupabaseClient,
  userId: string,
  folderId: string,
  name: string,
): Promise<KnowledgeFolder> {
  const { data, error } = await client
    .from('knowledge_folders')
    .update({ name: name.trim() })
    .eq('id', folderId)
    .eq('user_id', userId)
    .select('id,user_id,name,created_at,updated_at')
    .single()
  if (error) throw error
  return data as KnowledgeFolder
}

export async function createKnowledgeDocument(client: SupabaseClient, userId: string, folderId: string | null): Promise<KnowledgeDocument> {
  const { data, error } = await client
    .from('knowledge_documents')
    .insert({
      user_id: userId,
      folder_id: folderId,
      title: '未命名笔记',
      content_json: plainTextToDocument(''),
    })
    .select(DOCUMENT_COLUMNS)
    .single()
  if (error) throw error
  return data as KnowledgeDocument
}

export async function updateKnowledgeDocument(
  client: SupabaseClient,
  userId: string,
  document: Pick<KnowledgeDocument, 'id' | 'version'>,
  patch: Partial<Pick<KnowledgeDocument, 'title' | 'content_json' | 'folder_id' | 'tags' | 'is_favorite' | 'is_archived' | 'is_pinned'>>,
): Promise<KnowledgeDocument | null> {
  const { data, error } = await client
    .from('knowledge_documents')
    .update(patch)
    .eq('id', document.id)
    .eq('user_id', userId)
    .eq('version', document.version)
    .select(DOCUMENT_COLUMNS)
    .maybeSingle()
  if (error) throw error
  return data as KnowledgeDocument | null
}

export async function removeKnowledgeDocument(client: SupabaseClient, userId: string, documentId: string): Promise<void> {
  const { error } = await client
    .from('knowledge_documents')
    .delete()
    .eq('id', documentId)
    .eq('user_id', userId)
  if (error) throw error
}


export async function removeKnowledgeDocuments(
  client: SupabaseClient,
  userId: string,
  documentIds: string[],
): Promise<void> {
  const uniqueIds = [...new Set(documentIds.filter(Boolean))]
  if (uniqueIds.length === 0) return
  const { error } = await client
    .from('knowledge_documents')
    .delete()
    .eq('user_id', userId)
    .in('id', uniqueIds)
  if (error) throw error
}
