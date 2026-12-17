// The Structure Check's own links, on About under "This tool" and on How it works. The code: this app's folder in the public
// repository (the repository root is in ui's PROJECT_LINKS); the weights are public on Hugging Face (live). The project's papers are on every About
// sheet through ui's PROJECT_LINKS; How it works lists Rooftop Chess in its own sources (HOW_SOURCES).
import type { Link } from "@spatialtimber/ui";

export const TOOL_LINKS: Link[] = [
  { kind: "code", title: "Structure Check and the model service", titleDe: "Structure Check und der Modelldienst", url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/apps/structure", address: "github.com/Bauhaus-InfAU/SpatialTimber · apps/structure", state: "live" },
  { kind: "model", title: "Trained weights", titleDe: "Trainierte Gewichte", url: "https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate", address: "huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate", state: "live" },
];

export const HOW_SOURCES: Link[] = [
  ...TOOL_LINKS,
  { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027", state: "accepted" },
];
