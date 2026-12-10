'use client';

import { useState } from 'react';
import { ApiError, createApiClient } from '@/lib/api-client';
import { Button } from '@/ui/button';
import { useToast } from '@/ui/toast';
import { waitMessage } from './rules';

const api = createApiClient();

/** Sends a new verification link to one of the signed-in person's emails. */
export function ResendButton({ email }: { email: string }) {
  const toast = useToast();
  const [sending, setSending] = useState(false);

  async function resend() {
    setSending(true);
    try {
      await api.post('/api/v1/auth/emails/resend', { email });
      toast({ title: 'Link sent', description: `Check ${email}. The link works for 24 hours.` });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      toast({
        title: "We couldn't send a new link",
        description:
          error.code === 'TOO_MANY_REQUESTS' ? waitMessage(error.retryAfterSeconds) : error.message,
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <Button size="sm" loading={sending} onClick={() => void resend()}>
      Send a new link
    </Button>
  );
}
