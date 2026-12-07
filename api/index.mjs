import app from "../backend/index.mjs";

export default function handler(req, res) {
  if (typeof req.url === "string" && (req.url === "/api/index" || req.url.startsWith("/api/index?"))) {
    const parsed = new URL(req.url, "http://localhost");
    const rewrittenPath = parsed.searchParams.get("__path");
    if (rewrittenPath !== null) {
      parsed.searchParams.delete("__path");
      const query = parsed.searchParams.toString();
      req.url = `/api/${rewrittenPath.replace(/^\/+/, "")}${query ? `?${query}` : ""}`;
    }
  }
  return app(req, res);
}
