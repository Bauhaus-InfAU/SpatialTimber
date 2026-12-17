// The Furnisher's own links, on About and under "Sources and links" on How it works (template of ui, 2026-12-13).
// The engine repository is public on GitHub (checked 2026-12-14).
import type { Link } from "@spatialtimber/ui";

export const FURNISHER_LINKS: Link[] = [
  { kind: "code", title: "Furnisher engine: source code", titleDe: "Furnisher-Engine: Quellcode", url: "https://github.com/Bauhaus-InfAU/SpatialTimber-Furnisher", state: "live" },
];

/** The planning catalogue the rules come from: cited, not online. */
export const RULE_SOURCE: Link = { kind: "rules", title: "Das Wohnungsbewertungssystem für Neubauprojekte · HOWOGE 2016", state: "reference" };

/** The public dataset the engine's own benchmark runs over (neufert-benchmark/README.md at 8130eaf). */
export const BENCHMARK_DATA: Link = { kind: "data", title: "Neufert 4.0: 20,419 Swiss apartments · Zenodo", titleDe: "Neufert 4.0: 20.419 Schweizer Wohnungen · Zenodo", url: "https://zenodo.org/records/14223942", state: "live" };
