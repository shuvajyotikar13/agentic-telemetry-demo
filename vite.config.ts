import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

const input = process.env.INPUT ?? "mcp-app.html";

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: {
    sourcemap: process.env.NODE_ENV === "development" ? "inline" : false,
    minify: process.env.NODE_ENV === "development" ? false : "esbuild",
    cssMinify: process.env.NODE_ENV !== "development",
    emptyOutDir: false,
    outDir: "dist",
    rollupOptions: { input },
  },
});
