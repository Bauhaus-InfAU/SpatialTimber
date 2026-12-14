export type FaviconApp = "home" | "studio" | "archive" | "mix" | "layout" | "furnisher" | "structure";
export declare const FAVICON_PATHS: Record<FaviconApp, string>;
export declare const FAVICON_INK: { light: string; dark: string };
export declare const FAVICON_COLOURS: Record<FaviconApp, string>;
export declare const FAVICON_TILE: string;
export declare const FAVICON_PORTS: Record<number, FaviconApp>;
export declare function faviconSvg(app: FaviconApp): string;
export declare function faviconDataUrl(app: FaviconApp): string;
