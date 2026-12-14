import { defineConfig } from "vite";
import { appConfig } from "@spatialtimber/ui/vite";

// SpatialTimber (home): the server listens on 8760 and serves web/dist; `npm run dev` serves the page on 9760.
export default defineConfig(appConfig(8760));