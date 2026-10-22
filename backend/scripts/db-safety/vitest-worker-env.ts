// Runs in each Vitest worker after globalSetup has verified cluster identity.
// Prisma test clients must use only the disposable-test URLs, while the
// global safety check must retain the original DIRECT_DATABASE_URL/DATABASE_URL
// values to compare development and test identities independently.
const testUrl = process.env.TEST_DATABASE_URL;
const testDirectUrl = process.env.TEST_DIRECT_DATABASE_URL;

if (!testUrl || !testDirectUrl) {
  throw new Error("TEST_DATABASE_URL and TEST_DIRECT_DATABASE_URL are required for backend test workers.");
}

process.env.DATABASE_URL = testUrl;
process.env.DIRECT_DATABASE_URL = testDirectUrl;
