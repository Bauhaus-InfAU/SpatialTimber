import { defineConfig } from "vite";
import { appConfig } from "@spatialtimber/ui/vite";

// Layout Generator: the server listens on 8773 and serves web/dist; `npm run dev` serves the page on 9773.
export default defineConfig(appConfig(8773));