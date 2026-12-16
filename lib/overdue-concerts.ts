import { normalizeStatus } from "@/lib/concert-status";

import { eventDateString, riyadhDateString } from "./event-date";

/** الحد الأدنى من بيانات الحفلة اللازم لحساب تأخر السداد. */
export type PayableConcert = {
  date: unknown;
  price?: number | null;
  deposit?: number | null;
  status: string;
};

export const localDateKey = riyadhDateString;

export function concertDateKey(value: unknown): string {
  return eventDateString(value);
}

export function remainingAmount(concert: PayableConcert): number {
  return Math.max(0, (concert.price ?? 0) - (concert.deposit ?? 0));
}

/**
 * متأخر السداد = حفلة غير ملغاة، لم يُسدَّد كامل مبلغها، وتاريخها قبل اليوم
 * المحلي. تاريخ اليوم نفسه لا يعد متأخراً حتى ينتهي.
 */
export function isOverdueConcert(concert: PayableConcert, today = localDateKey(new Date())): boolean {
  const date = concertDateKey(concert.date);
  return normalizeStatus(concert.status) !== "cancelled" &&
    remainingAmount(concert) > 0 &&
    Boolean(date) &&
    date < today;
}
