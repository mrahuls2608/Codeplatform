import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { buildOpenApiDocument } from './openapi.js';

describe('OpenAPI document', () => {
  const document = buildOpenApiDocument();

  test('describes the health, account and admin endpoints and the shared Error schema', () => {
    expect(Object.keys(document.paths ?? {})).toEqual([
      '/healthz',
      '/readyz',
      '/api/v1/auth/register',
      '/api/v1/auth/login',
      '/api/v1/auth/logout',
      '/api/v1/auth/me',
      '/api/v1/auth/emails/verify',
      '/api/v1/auth/emails/resend',
      '/api/v1/auth/emails',
      '/api/v1/auth/password/forgot',
      '/api/v1/auth/password/reset',
      '/api/v1/auth/oauth/providers',
      '/api/v1/auth/oauth/signup',
      '/api/v1/auth/oauth/complete',
      '/api/v1/auth/oauth/{provider}',
      '/api/v1/auth/oauth/{provider}/callback',
      '/api/v1/users/me',
      '/api/v1/auth/password/change',
      '/api/v1/auth/emails/{email}',
      '/api/v1/users/{username}',
      '/api/v1/admin/users',
      '/api/v1/admin/users/{id}',
      '/api/v1/admin/audit-log',
      '/api/v1/questions',
      '/api/v1/topics',
      '/api/v1/questions/{slug}',
      '/api/v1/questions/{slug}/hints/{number}',
      '/api/v1/questions/{slug}/solution',
      '/api/v1/authoring/questions',
      '/api/v1/authoring/questions/{id}',
      '/api/v1/authoring/questions/{id}/options',
      '/api/v1/authoring/questions/{id}/tests',
      '/api/v1/authoring/questions/{id}/tests/import',
      '/api/v1/authoring/questions/{id}/tests/{testId}',
      '/api/v1/authoring/questions/{id}/propose',
      '/api/v1/review/questions',
      '/api/v1/review/questions/{id}',
      '/api/v1/review/questions/{id}/decision',
      '/api/v1/admin/questions/{id}/publish',
      '/api/v1/admin/questions/{id}/rejudge',
      '/api/v1/admin/submissions/{id}/rejudge',
      '/api/v1/admin/system',
      '/api/v1/admin/questions/{id}/archive',
      '/api/v1/submissions',
      '/api/v1/submissions/{id}',
      '/api/v1/mock-tests/check',
      '/api/v1/mock-tests',
      '/api/v1/attempts/{id}',
      '/api/v1/attempts/{id}/answers/{questionId}',
      '/api/v1/attempts/{id}/activity',
      '/api/v1/attempts/{id}/finish',
      '/api/v1/attempts/{id}/report',
      '/api/v1/attempts/{id}/notes',
      '/api/v1/workspaces',
      '/api/v1/workspaces/{id}',
      '/api/v1/workspaces/{id}/close',
      '/api/v1/admin/workspaces',
      '/api/v1/admin/workspaces/{id}',
      '/api/v1/workspaces/{id}/transfer',
      '/api/v1/transfers/confirm',
      '/api/v1/transfers/object',
      '/api/v1/transfers/accept',
      '/api/v1/admin/transfers',
      '/api/v1/admin/transfers/{id}/decision',
      '/api/v1/workspaces/{wid}/events',
      '/api/v1/workspaces/{wid}/events/{id}',
      '/api/v1/workspaces/{wid}/events/{id}/questions',
      '/api/v1/workspaces/{wid}/events/{id}/quote',
      '/api/v1/workspaces/{wid}/events/{id}/publish',
      '/api/v1/workspaces/{wid}/events/{id}/extend',
      '/api/v1/workspaces/{wid}/events/{id}/cancel',
      '/api/v1/workspaces/{wid}/events/{id}/results',
      '/api/v1/workspaces/{wid}/events/{id}/results.csv',
      '/api/v1/contests',
      '/api/v1/contests/{slug}',
      '/api/v1/contests/{slug}/registration',
      '/api/v1/contests/{slug}/questions',
      '/api/v1/contests/{slug}/questions/{position}',
      '/api/v1/contests/{slug}/leaderboard',
    ]);
    expect(document.components?.schemas).toHaveProperty('Error.properties.error');
  });

  test('openapi.json is up to date; run `pnpm openapi` if this fails', async () => {
    const onDisk: unknown = JSON.parse(
      await readFile(path.join(import.meta.dirname, '../../openapi.json'), 'utf8'),
    );
    expect(onDisk).toEqual(JSON.parse(JSON.stringify(document)));
  });
});
