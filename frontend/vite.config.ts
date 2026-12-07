import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const singleFile = process.env.XL_SINGLEFILE === "1";

export default defineConfig({
  plugins: [react()],
  worker: { format: singleFile ? "iife" : "es" },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 2400,
    ...(singleFile
      ? {
          outDir: "dist-single",
          rollupOptions: { output: { inlineDynamicImports: true } },
        }
      : {}),
  },
});
