import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { tmpdir } from "node:os";
import { resolveDatabasePath } from "./database-path.mjs";

test("uses writable temporary storage for Vercel runtimes without Vercel env vars", () => {
  assert.equal(
    resolveDatabasePath({}, "/var/task"),
    path.join(tmpdir(), "asms-data", "asms.sqlite"),
  );
});

test("places relative Vercel database overrides under temporary storage", () => {
  assert.equal(
    resolveDatabasePath({ ASMS_DB_PATH: "server/data/asms.sqlite" }, "/var/task"),
    path.join(tmpdir(), "asms-data", "server/data/asms.sqlite"),
  );
});
