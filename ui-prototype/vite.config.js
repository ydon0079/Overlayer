import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const isUxpBuild = mode === "uxp";

  return {
    base: "./",
    define: {
      __OVERLAYER_UXP_BUILD__: JSON.stringify(isUxpBuild),
    },
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 4173,
    },
    preview: {
      host: "127.0.0.1",
      port: 4174,
    },
    build: {
      outDir: isUxpBuild ? "../uxp-plugin/webview" : "dist",
      emptyOutDir: true,
    },
  };
});
