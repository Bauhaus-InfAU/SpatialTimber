// The Layout Generator's own links on the About sheet and the How it works page (ui Link). The project's code moves to
// one joint GitHub repository (github.com/Bauhaus-InfAU/SpatialTimber, to be
// confirmed when it exists), so it stays "coming"; the trained model too. The project's own links come from ui (PROJECT_LINKS).
import type { Link } from "@spatialtimber/ui";

export const LAYOUT_LINKS: Link[] = [
  { kind: "code", title: "Layout model, its training and this app", address: "github.com/Bauhaus-InfAU/SpatialTimber", state: "coming" },
  { kind: "model", title: "Trained weights, Final Model v1", address: "[MODEL REPOSITORY]", state: "coming" },
];

/** Published works the model builds on (engine docs/references.md; the data: Swiss Dwellings on Zenodo; no licence stated here):
 *  not ours, so "reference" (design system, 2026-12-13): shown with their address, apart from the project's own work. */
export const LAYOUT_REFERENCES: Link[] = [
  { kind: "data", title: "Swiss Dwellings, the source of the training floors · Archilyse AG", url: "https://doi.org/10.5281/zenodo.7070951", state: "reference" },
  { kind: "model", title: "FLUX.1-schnell, the image model it adapts · Black Forest Labs", url: "https://huggingface.co/black-forest-labs/FLUX.1-schnell", state: "reference" },
  { kind: "paper", title: "UniCombine: Unified Multi-Conditional Combination with Diffusion Transformer · arXiv 2025", url: "https://arxiv.org/abs/2503.09277", state: "reference" },
  { kind: "paper", title: "AttriCtrl: Fine-Grained Control of Aesthetic Attribute Intensity in Diffusion Models · arXiv 2025", url: "https://arxiv.org/abs/2508.02151", state: "reference" },
  { kind: "paper", title: "Enhancing Diffusion-Based Quantitatively Controllable Image Generation (iCCDM) · arXiv 2026", url: "https://arxiv.org/abs/2602.02114", state: "reference" },
];
