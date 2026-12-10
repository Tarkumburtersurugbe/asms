import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    hmr: false,
    ws: false,
    proxy: {
      "/api": `http://127.0.0.1:${process.env.PORT || 3000}`,
    },
  },
});
