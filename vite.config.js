import { defineConfig } from "vite";

const proxyBase = "/proxy/8446/";

export default defineConfig({
  base: proxyBase,
  server: {
    host: "0.0.0.0",
    port: 8446,
    strictPort: true,
    proxy: {
      [`${proxyBase}api`]: {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
        rewrite: (path) => path.replace(proxyBase.slice(0, -1), ""),
      },
    },
  },
  plugins: [
    {
      name: "proxy-prefix-rewrite",
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          if (request.url?.startsWith("/") && !request.url.startsWith(proxyBase)) {
            request.url = `${proxyBase.slice(0, -1)}${request.url}`;
          }
          next();
        });
      },
    },
  ],
});