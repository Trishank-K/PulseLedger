import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const CHART_PACKAGES =
  /\/node_modules\/(recharts|recharts-scale|react-smooth|victory-vendor|d3-[^/]+|internmap|decimal\.js-light|lodash|eventemitter3|tiny-invariant)\//;
const REACT_PACKAGES = /\/node_modules\/(react|react-dom|scheduler)\//;

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.split("\\").join("/");
          if (!normalized.includes("/node_modules/")) return undefined;
          if (REACT_PACKAGES.test(normalized)) return "react";
          if (CHART_PACKAGES.test(normalized)) return "charts";
          return "vendor";
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://localhost:8000",
        ws: true,
      },
    },
  },
});
