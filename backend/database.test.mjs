import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const loadDatabase = (databasePath) => spawnSync(
  process.execPath,
  ["--input-type=module", "-e", 'await import("./backend/database.mjs")'],
  {
    cwd: projectRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_ENV: "production",
      VERCEL: "",
      VERCEL_ENV: "",
      ASMS_DB_PATH: databasePath,
    },
  },
);

test("production startup requires an explicit persistent database path", () => {
  const result = loadDatabase("");

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /ASMS_DB_PATH must point to the persistent production database/);
});

test("production startup does not create a missing database directory", () => {
  const missingDirectory = path.join(os.tmpdir(), `asms-db-test-${randomUUID()}`);
  const result = loadDatabase(path.join(missingDirectory, "asms.sqlite"));

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /The production database directory does not exist/);
  assert.equal(fs.existsSync(missingDirectory), false);
});
