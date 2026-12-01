// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: { input: { rgl: "rgl.html", dockview: "dockview.html", baseline: "baseline.html" } },
  },
});
