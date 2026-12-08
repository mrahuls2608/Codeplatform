import { z } from 'zod';

export const healthSchema = z
  .object({ status: z.literal('ok') })
  .meta({ id: 'Health', description: 'The process is running.' });

export const readinessSchema = z
  .object({
    status: z.enum(['ok', 'unavailable']),
    database: z.enum(['ok', 'down']),
  })
  .meta({ id: 'Readiness', description: 'The process can serve requests.' });

export type Readiness = z.infer<typeof readinessSchema>;
