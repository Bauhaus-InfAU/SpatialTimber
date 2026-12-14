import { defineConfig } from "vite";
import { appConfig } from "@spatialtimber/ui/vite";

// Furnisher: the server listens on 8774 and serves web/dist; `npm run dev` serves the page on 9774 and sends /api there.
// The engine runs in a module worker (src/engine/worker.ts). base "./": the build works from any folder (the preview).
export default defineConfig({ ...appConfig(8774), base: "./", worker: { format: "es" } });
