// Tiny shared Postgres pool module (pattern duplicated per-service — each
// Next.js service is an independent package with no shared node_modules
// resolution across `services/*`). No ORM: plain `pg` with parameterized
// queries only.
import { Pool } from "pg";

// Reuse the pool across Next.js dev hot-reloads so we don't leak connections.
const globalForPg = globalThis as unknown as { pgPool?: Pool };

const pool =
  globalForPg.pgPool ??
  new Pool({
    connectionString:
      process.env.DATABASE_URL ||
      "postgres://airasia:airasia@localhost:5432/airasia",
  });

if (process.env.NODE_ENV !== "production") {
  globalForPg.pgPool = pool;
}

export default pool;
