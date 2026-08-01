import { fileURLToPath } from "node:url";
import { ensureLocalReadToken, localBearerHeader } from "@avirasphere/local-read-auth";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const localReadToken = ensureLocalReadToken(
  fileURLToPath(new URL("../../var/dev-read-token", import.meta.url)),
);

const localSecurityHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

export default defineConfig({
  plugins: [react()],
  server: {
    headers: localSecurityHeaders,
    proxy: {
      "/api/v1/auth": {
        target: "http://127.0.0.1:5175",
      },
      "/api/v1/media": {
        target: "http://127.0.0.1:5175",
      },
      "/media": {
        target: "http://127.0.0.1:5175",
      },
      "/api": {
        target: "http://127.0.0.1:5174",
        configure(proxy) {
          proxy.on("proxyReq", (proxyRequest) => {
            proxyRequest.removeHeader("authorization");
            proxyRequest.removeHeader("x-avirasphere-tenant");
            proxyRequest.removeHeader("x-avirasphere-role");
            proxyRequest.removeHeader("x-avirasphere-subject");
            proxyRequest.setHeader("authorization", localBearerHeader(localReadToken));
            proxyRequest.setHeader("x-avirasphere-tenant", "dykes-synthetic");
            proxyRequest.setHeader("x-avirasphere-role", "operator");
            proxyRequest.setHeader("x-avirasphere-subject", "dealer-studio-dev-gateway");
          });
        },
      },
    },
  },
  preview: {
    headers: localSecurityHeaders,
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
