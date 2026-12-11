import path from "node:path";
import { tmpdir } from "node:os";

export function resolveDatabasePath(env = process.env, workingDirectory = process.cwd()) {
  const isVercel = Boolean(
    env.VERCEL
    || env.VERCEL_ENV
    || env.VERCEL_URL
    || env.NOW_REGION
    || workingDirectory === "/var/task"
    || workingDirectory.startsWith("/var/task/"),
  );
  const defaultPath = isVercel
    ? path.join(tmpdir(), "asms-data", "asms.sqlite")
    : path.join(workingDirectory, "server/data/asms.sqlite");
  const configuredPath = env.ASMS_DB_PATH;

  if (isVercel && configuredPath && !path.isAbsolute(configuredPath)) {
    return path.resolve(tmpdir(), "asms-data", configuredPath);
  }
  return path.resolve(configuredPath || defaultPath);
}
