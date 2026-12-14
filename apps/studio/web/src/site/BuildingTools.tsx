// Which of the building's inputs is selected on the plan (H290, H308). The tool list that floated on the plan went in
// IN88 (H320): its rows are the sections of the brief's Building tab (ui/BuildingTab.tsx), and this is what is left of
// it: the item whose element is selected, so the tab opens that section.
import type { Building } from "../ui/useBuilding";
import type { ToolItemId } from "./tools";

/** The item whose element is selected on the plan, if any. */
export function selectedItem(s: Pick<Building, "picked" | "selection" | "building">): ToolItemId | null {
  if (s.picked?.kind === "roof") return "building";
  if (s.picked?.kind === "grid") return "grid";
  const sel = s.selection;
  if (!sel.length) return null;
  const kinds = new Set(sel.map((id) => s.building.shapes.find((x) => x.id === id)?.kind ?? (s.building.supportPoints.some((p) => p.id === id) ? "support" : "")));
  if (kinds.size !== 1) return null;
  const k = [...kinds][0];
  return k === "contour" ? "outline" : k === "core" ? "cores" : k === "support" ? "supports" : null;
}
