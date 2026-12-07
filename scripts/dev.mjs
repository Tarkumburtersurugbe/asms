import "dotenv/config";
import { spawn } from "node:child_process";

const apiPort = process.env.PORT || process.env.ASMS_API_PORT || "3001";
const apiHost = process.env.ASMS_API_HOST || "127.0.0.1";

const api = spawn(process.execPath, ["backend/index.mjs"], { stdio: "inherit" });

const waitForApi = async () => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (api.exitCode !== null) throw new Error("The ASMS API exited before becoming ready.");
    try {
      const response = await fetch(`http://${apiHost}:${apiPort}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {
      // API not listening yet; keep waiting.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The ASMS API did not become ready in time.");
};

let stopping = false;
const stopProcesses = (children) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child && child.exitCode === null && !child.killed) child.kill("SIGTERM");
  }
};

const watch = (child, siblings) => {
  child.on("error", (error) => {
    console.error("Unable to start an ASMS development service.", error);
    stopProcesses(siblings);
    process.exitCode = 1;
  });
  child.on("exit", (code) => {
    if (!stopping && code !== 0) {
      process.exitCode = code ?? 1;
      stopProcesses(siblings);
    }
  });
};

watch(api, [api]);

let vite = null;
try {
  await waitForApi();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  stopProcesses([api]);
  process.exit(1);
}

vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js"], { stdio: "inherit" });
watch(vite, [api, vite]);

process.on("SIGINT", () => stopProcesses([api, vite]));
process.on("SIGTERM", () => stopProcesses([api, vite]));
