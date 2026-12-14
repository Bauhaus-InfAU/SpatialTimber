import { defineConfig } from "vite";
import { appConfig } from "@spatialtimber/ui/vite";

// Apartment Mix: the server listens on 8772 and serves web/dist; `npm run dev` serves the page on 9772.
export default defineConfig(appConfig(8772));