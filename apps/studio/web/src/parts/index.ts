// The page's halves of the studio's features (EXTEND.md 3.4, E0; T018 H107). A feature adds its `PagePart`
// (studio/registries.ts: its canvas layers, its chips for the chat, its sheet blocks), written in a file of its own under
// src/parts/, to this list; the canvas, the chat and the sheet take it from here, so no other file of the page changes
// for it. Its server half is a part of the same name in `stc_studio` (`PART_NAMES`). Empty until the first
// feature (windows, AP32) is built through the chat.
import type { PagePart } from "../studio/registries";
// the Structure step on the canvas (T022, H226): the utilisation layer and the walls that do not carry
import { structurePart } from "./structureLayer";

export const PAGE_PARTS: readonly PagePart[] = [structurePart];
