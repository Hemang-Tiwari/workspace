import { defineConfig } from "vite";

const proxyBase = "/proxy/8446/";

export default defineConfig({
  base: proxyBase,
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