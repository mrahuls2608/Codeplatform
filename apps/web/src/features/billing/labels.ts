import type { Tone } from '@/ui/badge';
import type { Order } from './checkout';

export const orderStatus: Record<Order['status'], [string, Tone]> = {
  CREATED: ['Waiting for payment', 'info'],
  PAID: ['Paid', 'success'],
  EXPIRED: ['Closed', 'neutral'],
  REFUNDED: ['Refunded', 'warning'],
};

export const orderKind: Record<Order['kind'], string> = {
  PUBLISH: 'Publishing',
  MORE_PLACES: 'More places',
};

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const money = (paise: number) => rupees.format(paise / 100);

/** "499" or "499.50" → paise; null when it isn't an amount. */
export function toPaise(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
