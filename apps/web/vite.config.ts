import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * Lists the npm modules that went into the build, for the licence notices that
 * scripts/package-server.ts writes next to it (it removes this list).
 */
function bundledModules(): Plugin {
  return {
    name: "openkedai-bundled-modules",
    apply: "build",
    generateBundle() {
      const ids = [...this.getModuleIds()].filter((id) => id.includes("/node_modules/"));
      this.emitFile({
        type: "asset",
        fileName: "bundled-modules.json",
        source: JSON.stringify(ids),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), bundledModules()],
  build: {
    // The shared chunk carries three languages (about 340 kB, 100 kB gzipped); it's served from
    // the hub on the shop's own network, so splitting it further isn't worth the requests.
    chunkSizeWarningLimit: 600,
    // Fonts stay files: the guest page's Content-Security-Policy allows fonts from 'self' only,
    // and Vite would otherwise inline a small subset as a data: URL.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
    // Four pages: the back office, the kitchen display the hub serves at /kds (ADR 0026), the
    // guests' QR ordering page at /guest/ (ADR 0028) and the customer display at /display (ADR 0041).
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        kds: resolve(import.meta.dirname, "kds.html"),
        guest: resolve(import.meta.dirname, "guest.html"),
        display: resolve(import.meta.dirname, "display.html"),
      },
    },
  },
  server: {
    // During development, forward API calls to a locally running server.
    proxy: {
      "/api": "http://localhost:8080",
      "/guest/api": "http://localhost:8080",
      "/health": "http://localhost:8080",
    },
  },
});
