import type { ApiResponse } from '@/lib/api-client';

export type ChatMessage = ApiResponse<'get', '/api/v1/chat/{room}/messages'>['items'][number];

/** Joins two runs of messages without repeats, oldest first (ids are time-ordered UUIDv7). */
export function mergeMessages(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of [...a, ...b]) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) =>
    x.createdAt === y.createdAt ? x.id.localeCompare(y.id) : x.createdAt.localeCompare(y.createdAt),
  );
}
