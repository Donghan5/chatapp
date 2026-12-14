import { Raw } from 'typeorm';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function matchesNormalizedEmail(email: string) {
  return Raw((column) => `LOWER(BTRIM(${column})) = :normalizedEmail`, {
    normalizedEmail: normalizeEmail(email),
  });
}
