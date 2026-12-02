// SPDX-License-Identifier: AGPL-3.0-only
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const CORE = "http://127.0.0.1:4848";

export default defineConfig({
  plugins: [react()],
  server: {
    // Same-origin in dev: the core rejects foreign Origins (#22), so forward /api (HTTP + WS)
    // and present the core's own origin.
    proxy: {
      "/api": {
        target: CORE,
        ws: true,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("proxyReq", (req) => req.setHeader("origin", CORE));
          proxy.on("proxyReqWs", (req) => req.setHeader("origin", CORE));
        },
      },
    },
  },
});
