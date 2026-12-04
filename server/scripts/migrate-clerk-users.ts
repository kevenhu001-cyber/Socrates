/**
 * Deliberately manual import. Default is a local dry run (counts only).
 * Run from the server workspace after configuring the intended Clerk instance.
 * Never emit email addresses, password hashes, or tokens in logs.
 */
import { createClerkClient } from '@clerk/backend';
import { isNotNull, eq, and } from 'drizzle-orm';
import { initDb, closeDb } from '../src/db/index.js';
import { users } from '../src/db/schema/index.js';

const execute = process.argv.includes('--execute');
const secretKey = process.env.CLERK_SECRET_KEY;
const issuer = process.env.CLERK_ISSUER;
if (
  execute &&
  (!secretKey?.startsWith('sk_live_') ||
    !issuer?.startsWith('https://') ||
    !process.argv.includes('--confirm-import'))
) {
  throw new Error(
    'Set the intended Clerk instance credentials and pass --execute --confirm-import',
  );
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL must be supplied by the operator');
const db = initDb(databaseUrl);
const rows = await db
  .select({
    id: users.id,
    email: users.email,
    passwordHash: users.passwordHash,
    clerkUserId: users.clerkUserId,
  })
  .from(users)
  .where(and(eq(users.isGuest, false), isNotNull(users.verifiedAt)));
const candidates = rows.filter((row) => !row.clerkUserId);
const compatible = candidates.filter((row) =>
  /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(row.passwordHash),
);
console.log(
  JSON.stringify({
    eligible: candidates.length,
    bcryptCompatible: compatible.length,
    needsReview: candidates.length - compatible.length,
    dryRun: !execute,
  }),
);
if (execute && secretKey) {
  const clerk = createClerkClient({ secretKey });
  let imported = 0;
  let review = 0;
  for (const row of compatible) {
    try {
      const existing = await clerk.users.getUserList({ externalId: [row.id] });
      if (existing.data.length === 0) {
        await clerk.users.createUser({
          externalId: row.id,
          emailAddress: [row.email],
          passwordDigest: row.passwordHash,
          passwordHasher: 'bcrypt',
        });
      } else if (
        existing.data.length !== 1 ||
        !existing.data[0].emailAddresses.some(
          (address) =>
            address.emailAddress.toLowerCase() === row.email.toLowerCase() &&
            address.verification?.status === 'verified',
        )
      ) {
        review++;
        continue;
      }
      // The bridge links the UUID on the next verified sign-in. This avoids
      // touching the live user table during bulk import.
      imported++;
    } catch {
      review++;
    }
  }
  console.log(JSON.stringify({ imported, review }));
  if (review) process.exitCode = 1;
}
await closeDb();
