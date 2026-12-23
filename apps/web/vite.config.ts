import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { assetsInlineLimit: 0, outDir: "../../dist/web", emptyOutDir: true },
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: [".e2b.app", ".trycloudflare.com"],
    // changeOrigin stays false so the API sees the browser's Host and accepts its Origin.
    proxy: { "/api": { target: "http://127.0.0.1:3000", changeOrigin: false } },
    fs: { allow: ["../.."] },
  },
});
