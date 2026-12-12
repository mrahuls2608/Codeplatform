'use client';

import { useEffect } from 'react';

/**
 * Sets `data-ready` on <html> once React has hydrated the page, so browser
 * tests wait for working buttons instead of the server-rendered HTML alone.
 */
export function ReadyMark() {
  useEffect(() => {
    document.documentElement.dataset.ready = 'true';
  }, []);
  return null;
}
