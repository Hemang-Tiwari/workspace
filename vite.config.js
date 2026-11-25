import { defineConfig } from "vite";

const appPort = Number(process.env.APP_PORT || 5173);

export default defineConfig({
  base: "/",
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    hmr: process.env.APP_PORT ? { clientPort: appPort } : undefined,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
    },
  },
});