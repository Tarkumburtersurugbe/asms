export default async function handler(req, res) {
  try {
    const { default: app } = await import("../server/app.mjs");
    const parsed = new URL(req.url || "/", "http://localhost");
    const rewrittenPath = parsed.searchParams.get("__path");
    if (rewrittenPath !== null) {
      parsed.searchParams.delete("__path");
      const query = parsed.searchParams.toString();
      req.url = `/api/${rewrittenPath.replace(/^\/+/, "")}${query ? `?${query}` : ""}`;
    } else if (typeof req.url === "string" && !req.url.startsWith("/api")) {
      req.url = `/api${req.url.startsWith("/") ? "" : "/"}${req.url}`;
    }
    return app(req, res);
  } catch (error) {
    console.error("ASMS serverless handler initialization failed:", error);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        error: "ASMS server initialization failed.",
        detail: error instanceof Error ? error.message : String(error),
      }),
    );
  }
}
