import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { buildVersion } from "../vite.shared.mjs";
export default defineConfig({ plugins: [react()], define: { __ST_VERSION__: JSON.stringify(buildVersion()) } });
