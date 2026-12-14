import { defineConfig } from "vite";
import { appConfig } from "@spatialtimber/ui/vite";

// Apartment Archive: the server listens on 8771 and serves web/dist; `npm run dev` serves the page on 9771.
export default defineConfig(appConfig(8771));