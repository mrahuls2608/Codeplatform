import { createApiClient } from '@/lib/api-client';
import type { components } from '@/lib/api-types';

const api = createApiClient();

/** The `workspaceId` the editor uses for weekly contests (admins only). */
export const WEEKLY = 'weekly';

type UpdateBody = components['schemas']['UpdateEvent'];
type QuestionsBody = { questionId: string; points: number }[];

/**
 * One set of calls for the event editor. Club contests and hiring tests live
 * under a workspace; weekly contests under `/admin/weekly-contests`, with the
 * same rules (docs/api-spec.md, section 13).
 */
export function eventApi(workspaceId: string) {
  if (workspaceId === WEEKLY) {
    const p = (id: string) => ({ params: { id } });
    return {
      update: (id: string, body: UpdateBody) =>
        api.patch('/api/v1/admin/weekly-contests/{id}', body, p(id)),
      setQuestions: (id: string, body: QuestionsBody) =>
        api.put('/api/v1/admin/weekly-contests/{id}/questions', body, p(id)),
      publish: (id: string) =>
        api.post('/api/v1/admin/weekly-contests/{id}/publish', undefined, p(id)),
      quote: () => Promise.resolve(null),
      get: (id: string) => api.get('/api/v1/admin/weekly-contests/{id}', p(id)),
      remove: (id: string) => api.delete('/api/v1/admin/weekly-contests/{id}', undefined, p(id)),
      extend: (id: string, endsAt: string) =>
        api.post('/api/v1/admin/weekly-contests/{id}/extend', { endsAt }, p(id)),
      cancel: (id: string) =>
        api.post('/api/v1/admin/weekly-contests/{id}/cancel', undefined, p(id)),
      listHref: '/admin/weekly-contests',
    };
  }
  const p = (id: string) => ({ params: { wid: workspaceId, id } });
  return {
    update: (id: string, body: UpdateBody) =>
      api.patch('/api/v1/workspaces/{wid}/events/{id}', body, p(id)),
    setQuestions: (id: string, body: QuestionsBody) =>
      api.put('/api/v1/workspaces/{wid}/events/{id}/questions', body, p(id)),
    publish: (id: string) =>
      api.post('/api/v1/workspaces/{wid}/events/{id}/publish', undefined, p(id)),
    quote: (id: string) => api.get('/api/v1/workspaces/{wid}/events/{id}/quote', p(id)),
    get: (id: string) => api.get('/api/v1/workspaces/{wid}/events/{id}', p(id)),
    remove: (id: string) => api.delete('/api/v1/workspaces/{wid}/events/{id}', undefined, p(id)),
    extend: (id: string, endsAt: string) =>
      api.post('/api/v1/workspaces/{wid}/events/{id}/extend', { endsAt }, p(id)),
    cancel: (id: string) =>
      api.post('/api/v1/workspaces/{wid}/events/{id}/cancel', undefined, p(id)),
    listHref: `/w/${workspaceId}#events`,
  };
}
