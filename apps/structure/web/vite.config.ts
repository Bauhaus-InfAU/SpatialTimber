import { defineConfig } from "vite";
import { appConfig } from "@spatialtimber/ui/vite";

// Structure Check: the server listens on 8775 and serves web/dist; `npm run dev` serves the page on 9775.
export default defineConfig(appConfig(8775));