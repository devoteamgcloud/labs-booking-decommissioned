#!/usr/bin/env node
// db/local.mjs — Docker-free Postgres fallback for the double-booking lab.
//
// Runs a REAL Postgres server locally (via the `embedded-postgres` npm package,
// which ships a real per-platform Postgres binary) instead of docker-compose.
// This matters because the lab depends on real Postgres semantics — concurrent
// connections racing on check-then-insert, `SELECT ... FOR UPDATE`, and the
// partial unique index in migration 002 — which SQLite/PGlite would not
// reproduce faithfully.
//
// Usage:
//   node db/local.mjs up               # init (if needed) + start as a persistent daemon
//   node db/local.mjs reset            # clean DB, apply 001_init.sql, seed (pre-fix)
//   node db/local.mjs reset --with-fix # clean DB, apply 001 + 002_fix_double_booking.sql, seed
//   node db/local.mjs down             # stop the daemon
//
// Honors $DATABASE_URL for host/port/user/password/database (same variable the
// services and the Docker path use). Defaults to matching .env.example /
// docker-compose.yml: postgres://airasia:airasia@localhost:5432/airasia
//
// The data directory defaults to `.pgdata/` at the repo root (gitignored).
// Override with $PG_LOCAL_DATA_DIR, e.g. for isolated test runs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import EmbeddedPostgres from 'embedded-postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const DATA_DIR = process.env.PG_LOCAL_DATA_DIR
  ? path.resolve(process.env.PG_LOCAL_DATA_DIR)
  : path.join(REPO_ROOT, '.pgdata');

const DEFAULT_DATABASE_URL = 'postgres://airasia:airasia@localhost:5432/airasia';

function parseDatabaseUrl(raw) {
  const url = new URL(raw);
  return {
    user: decodeURIComponent(url.username) || 'airasia',
    password: decodeURIComponent(url.password) || 'airasia',
    host: url.hostname || 'localhost',
    port: Number(url.port || 5432),
    database: url.pathname.replace(/^\//, '') || 'airasia',
  };
}

const conn = parseDatabaseUrl(process.env.DATABASE_URL || DEFAULT_DATABASE_URL);

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

// Mirrors embedded-postgres's own dist/binary.js platform/arch switch, since
// that helper isn't part of the package's public API. We need direct access
// to the `pg_ctl` binary (not exposed via the high-level start()/stop() API)
// so `up` can start Postgres as a real detached daemon that survives this
// script's process exit, and `down` can stop it from a *separate* invocation.
async function resolvePgBinaries() {
  const platform = process.platform;
  const arch = process.arch;
  const packageByPlatformArch = {
    darwin: { arm64: '@embedded-postgres/darwin-arm64', x64: '@embedded-postgres/darwin-x64' },
    linux: {
      arm64: '@embedded-postgres/linux-arm64',
      arm: '@embedded-postgres/linux-arm',
      ia32: '@embedded-postgres/linux-ia32',
      ppc64: '@embedded-postgres/linux-ppc64',
      x64: '@embedded-postgres/linux-x64',
    },
    win32: { x64: '@embedded-postgres/windows-x64' },
  };
  const pkg = packageByPlatformArch[platform]?.[arch];
  if (!pkg) {
    throw new Error(
      `No embedded-postgres binary available for platform "${platform}"/arch "${arch}". ` +
      'See https://github.com/leinelissen/embedded-postgres#postgresql-versions for the support matrix.'
    );
  }
  const mod = await import(pkg);
  return { pgCtl: mod.pg_ctl, initdb: mod.initdb, postgres: mod.postgres };
}

function isInitialised() {
  return fs.existsSync(path.join(DATA_DIR, 'PG_VERSION'));
}

function isRunning(bins) {
  if (!isInitialised()) return false;
  const result = spawnSync(bins.pgCtl, ['status', '-D', DATA_DIR], { stdio: 'pipe' });
  return result.status === 0;
}

async function ensureDatabase() {
  const client = new pg.Client({
    host: conn.host,
    port: conn.port,
    user: conn.user,
    password: conn.password,
    database: 'postgres',
  });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [conn.database]);
    if (rows.length === 0) {
      console.log(`Creating database ${conn.database} ...`);
      await client.query(`CREATE DATABASE ${quoteIdent(conn.database)}`);
    }
  } finally {
    await client.end();
  }
}

function readSql(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

async function cmdUp() {
  const bins = await resolvePgBinaries();

  if (!isInitialised()) {
    console.log(`Initialising embedded Postgres data dir at ${DATA_DIR} ...`);
    const cluster = new EmbeddedPostgres({
      databaseDir: DATA_DIR,
      user: conn.user,
      password: conn.password,
      port: conn.port,
      authMethod: 'password',
      persistent: true,
    });
    await cluster.initialise();
  } else {
    console.log(`Data dir ${DATA_DIR} already initialised, skipping initdb.`);
  }

  if (isRunning(bins)) {
    console.log('Embedded Postgres is already running.');
  } else {
    console.log(`Starting embedded Postgres on port ${conn.port} (data dir: ${DATA_DIR}) ...`);
    const logFile = path.join(DATA_DIR, 'postgres.log');
    // pg_ctl start daemonizes postgres and detaches it from this Node process,
    // then exits once the server is ready (-w = wait). This is what makes the
    // server "persistent" across separate `up`/`down` invocations, matching
    // `docker compose up -d`.
    const result = spawnSync(
      bins.pgCtl,
      ['start', '-D', DATA_DIR, '-l', logFile, '-w', '-o', `-p ${conn.port}`],
      { stdio: 'inherit' }
    );
    if (result.status !== 0) {
      throw new Error(`pg_ctl start failed (exit code ${result.status}). See ${logFile} for details.`);
    }
  }

  await ensureDatabase();
  console.log(
    `Embedded Postgres is up: postgres://${conn.user}:***@${conn.host}:${conn.port}/${conn.database}`
  );
}

async function cmdDown() {
  const bins = await resolvePgBinaries();

  if (!isInitialised()) {
    console.log('No embedded Postgres data dir found; nothing to stop.');
    return;
  }
  if (!isRunning(bins)) {
    console.log('Embedded Postgres is not running.');
    return;
  }

  console.log('Stopping embedded Postgres ...');
  const result = spawnSync(bins.pgCtl, ['stop', '-D', DATA_DIR, '-m', 'fast'], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`pg_ctl stop failed (exit code ${result.status}).`);
  }
  console.log('Embedded Postgres stopped.');
}

async function cmdReset(withFix) {
  const bins = await resolvePgBinaries();
  if (!isRunning(bins)) {
    throw new Error('Embedded Postgres is not running. Run `npm run db:up:local` first.');
  }

  await ensureDatabase();

  const client = new pg.Client({
    host: conn.host,
    port: conn.port,
    user: conn.user,
    password: conn.password,
    database: conn.database,
  });
  await client.connect();
  try {
    console.log('Dropping and recreating schema public ...');
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');

    console.log('Applying 001_init.sql ...');
    await client.query(readSql('db/migrations/001_init.sql'));

    if (withFix) {
      console.log('Applying 002_fix_double_booking.sql (THE FIX) ...');
      await client.query(readSql('db/migrations/002_fix_double_booking.sql'));
    }

    console.log('Seeding database ...');
    await client.query(readSql('db/seed/seed.sql'));
  } finally {
    await client.end();
  }

  console.log('Reset complete.');
}

async function main() {
  const [, , cmd, ...rest] = process.argv;
  const withFix = rest.includes('--with-fix');

  switch (cmd) {
    case 'up':
      await cmdUp();
      break;
    case 'reset':
      await cmdReset(withFix);
      break;
    case 'down':
      await cmdDown();
      break;
    default:
      console.error('Usage: node db/local.mjs <up|reset|down> [--with-fix]');
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
