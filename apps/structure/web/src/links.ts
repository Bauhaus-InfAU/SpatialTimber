// The Structure Check's own links, on About under "This tool" and on How it works. Until a link is confirmed public it stays "coming", and About shows no QR code for it. The model's
// code goes to the project's joint repository on GitHub, github.com/Bauhaus-InfAU/SpatialTimber (coming); the weights are public on Hugging Face (live). The project's papers are on every About
// sheet through ui's PROJECT_LINKS; How it works lists Rooftop Chess in its own sources (HOW_SOURCES).
import type { Link } from "@spatialtimber/ui";

export const TOOL_LINKS: Link[] = [
  { kind: "code", title: "Structure model and its training", address: "github.com/Bauhaus-InfAU/SpatialTimber", state: "coming" },
  { kind: "model", title: "Trained weights", url: "https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate", address: "huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate", state: "live" },
];

export const HOW_SOURCES: Link[] = [
  ...TOOL_LINKS,
  { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027", state: "accepted" },
];
