import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import agents from "agents/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    agents(),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    // TanStack Start must come before the React plugin.
    tanstackStart(),
    react(),
  ],
});
