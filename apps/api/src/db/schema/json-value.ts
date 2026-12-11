import { customType } from 'drizzle-orm/pg-core';

/**
 * A jsonb column for any JSON value. node-postgres already parses jsonb, and Drizzle's own
 * jsonb() parses strings a second time, which turns the long value "6" into the number 6.
 * This type parses once. Use it wherever a column can hold a bare string.
 */
export const jsonValue = <T>() =>
  customType<{ data: T; driverData: string }>({
    dataType: () => 'jsonb',
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) => value as unknown as T,
  });
