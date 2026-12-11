import express from "express";
import path from "node:path";
import app from "./app.mjs";
import { db } from "./database.mjs";

let viteServer = null;
const distDir = path.resolve("dist");

if (process.env.NODE_ENV === "production") {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.path.startsWith("/api")) return res.status(404).json({ error: "API route not found." });
    if (req.method !== "GET") return next();
    res.sendFile(path.join(distDir, "index.html"));
  });
} else {
  const { createServer: createViteServer } = await import("vite");
  viteServer = await createViteServer({
    server: {
      middlewareMode: true,
      hmr: false,
      ws: false,
    },
    appType: "spa",
  });
  app.use(async (req, res, next) => {
    if (req.path.startsWith("/api")) return res.status(404).json({ error: "API route not found." });
    if (req.path === "/@vite/client") {
      try {
        const result = await viteServer.transformRequest("/@vite/client");
        if (result?.code) {
          const code = result.code.replace(
            "transport.connect(createHMRHandler(handleMessage));",
            "/* HMR WebSocket disabled */",
          );
          res.setHeader("Content-Type", "application/javascript; charset=utf-8");
          res.setHeader("Cache-Control", "no-cache");
          return res.send(code);
        }
      } catch {
        // Fall back to default Vite middleware if transform fails
      }
    }
    return viteServer.middlewares(req, res, next);
  });
}

const port = Number(process.env.PORT || process.env.ASMS_API_PORT || 3000);
const host = process.env.NODE_ENV === "production"
  ? "0.0.0.0"
  : process.env.ASMS_API_HOST || "0.0.0.0";
const server = app.listen(port, host, () => console.log(`ASMS server listening on http://${host}:${port}`));

async function shutdown() {
  if (viteServer) {
    await viteServer.close().catch(() => {});
  }
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
