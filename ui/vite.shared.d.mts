import type { Plugin, UserConfig } from "vite";
import type { FaviconApp } from "./favicons.mjs";
export declare function appConfig(port: number): UserConfig;
export declare function buildVersion(date?: Date): string;
export declare function faviconPlugin(app: FaviconApp): Plugin;
