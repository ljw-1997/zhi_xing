export type DocumentRefreshRequest = {
  documentId: string
  generation: number
}

export function beginDocumentRefreshRequest(
  requests: Map<string, number>,
  documentId: string,
): DocumentRefreshRequest {
  const generation = (requests.get(documentId) ?? 0) + 1
  requests.set(documentId, generation)
  return { documentId, generation }
}

export function isCurrentDocumentRefreshRequest(
  requests: Map<string, number>,
  request: DocumentRefreshRequest,
): boolean {
  return requests.get(request.documentId) === request.generation
}
