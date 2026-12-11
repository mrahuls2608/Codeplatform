import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);
const time = () => timestamp({ withTimezone: true });

export const userRoles = ['USER', 'REVIEWER', 'ADMIN'] as const;
export type UserRole = (typeof userRoles)[number];

/** People (docs/data-model.md, section 2). Deleted users keep their row. */
export const users = pgTable(
  'users',
  {
    id: id(),
    username: text().notNull(),
    /** Null for people who only sign in with Google or GitHub. */
    passwordHash: text(),
    role: text({ enum: userRoles }).notNull().default('USER'),
    timeZone: text().notNull().default('Asia/Kolkata'),
    rating: integer(),
    ratedContests: integer().notNull().default(0),
    mutedUntil: time(),
    bannedAt: time(),
    deletedAt: time(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_username_key').on(sql`lower(${t.username})`),
    index('users_rating_idx')
      .on(t.rating.desc())
      .where(sql`${t.rating} IS NOT NULL`),
    check('users_role_check', sql`${t.role} IN ('USER','REVIEWER','ADMIN')`),
  ],
);

/** Every address a person has; one is primary. Stored in lower case. */
export const userEmails = pgTable(
  'user_emails',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    isPrimary: boolean().notNull().default(false),
    verifiedAt: time(),
  },
  (t) => [
    uniqueIndex('user_emails_email_key').on(t.email),
    uniqueIndex('user_emails_primary_key')
      .on(t.userId)
      .where(sql`${t.isPrimary}`),
    check('user_emails_email_check', sql`${t.email} = lower(${t.email})`),
  ],
);

/** Sign-in sessions. Only a SHA-256 hash of the token is stored (D-15). */
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: bytea().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: time().notNull(),
    /** When the person signed in; renewing doesn't change it. For "recent sign-in" checks. */
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tokenHash] }), index('sessions_user_idx').on(t.userId)],
);

export const emailTokenPurposes = ['VERIFY', 'RESET'] as const;
export type EmailTokenPurpose = (typeof emailTokenPurposes)[number];

/**
 * Links sent by email (docs/security.md, section 5): random, stored only as a
 * SHA-256 hash, single use. VERIFY proves an address; RESET sets a password.
 */
export const emailTokens = pgTable(
  'email_tokens',
  {
    tokenHash: bytea().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    purpose: text({ enum: emailTokenPurposes }).notNull(),
    expiresAt: time().notNull(),
    usedAt: time(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tokenHash] }),
    index('email_tokens_user_idx').on(t.userId, t.purpose),
    check('email_tokens_purpose_check', sql`${t.purpose} IN ('VERIFY','RESET')`),
  ],
);

export const oauthProviders = ['GOOGLE', 'GITHUB'] as const;
export type OAuthProviderName = (typeof oauthProviders)[number];

/**
 * A Google or GitHub account connected to a person. `providerId` is the
 * provider's own, stable ID (Google `sub`, GitHub user ID), never the email,
 * which can change. One account per provider per person.
 */
export const oauthIdentities = pgTable(
  'oauth_identities',
  {
    provider: text({ enum: oauthProviders }).notNull(),
    providerId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerId] }),
    uniqueIndex('oauth_identities_user_provider_key').on(t.userId, t.provider),
    check('oauth_identities_provider_check', sql`${t.provider} IN ('GOOGLE','GITHUB')`),
  ],
);

/**
 * A first Google or GitHub sign-in waiting for the person to choose a
 * username (AC-AUTH-2.1). The browser holds the token in a cookie; only its
 * hash is stored. Lasts 30 minutes.
 */
export const oauthSignups = pgTable(
  'oauth_signups',
  {
    tokenHash: bytea().notNull(),
    provider: text({ enum: oauthProviders }).notNull(),
    providerId: text().notNull(),
    /** Verified by the provider; lower case. */
    email: text().notNull(),
    suggestedUsername: text(),
    returnTo: text().notNull(),
    expiresAt: time().notNull(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tokenHash] }),
    check('oauth_signups_provider_check', sql`${t.provider} IN ('GOOGLE','GITHUB')`),
  ],
);
