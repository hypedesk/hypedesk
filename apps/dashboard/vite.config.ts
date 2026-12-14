// SPDX-License-Identifier: AGPL-3.0-only
import type { IncomingMessage } from "node:http";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { proxiedOrigin } from "./src/lib/dev-proxy.ts";

const CORE = "http://127.0.0.1:4848";

export default defineConfig({
  plugins: [react()],
  server: {
    // Same-origin in dev: forward /api (HTTP + WS) to the core. Only the dashboard's own origin
    // is rewritten to the core's; any other page keeps its Origin and the core rejects it.
    proxy: {
      "/api": {
        target: CORE,
        ws: true,
        changeOrigin: true,
        configure: (proxy) => {
          const rewrite = (
            out: { setHeader(k: string, v: string): void },
            req: IncomingMessage,
          ) => {
            const origin = proxiedOrigin(req.headers.origin, req.headers.host, CORE);
            if (origin && origin !== req.headers.origin) out.setHeader("origin", origin);
          };
          proxy.on("proxyReq", rewrite);
          proxy.on("proxyReqWs", rewrite);
        },
      },
    },
  },
});
