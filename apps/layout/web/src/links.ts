// The Layout Generator's own links on the About sheet and the How it works page (ui Link): this app's folder in the
// public repository and the trained model on Hugging Face (both live). The project's own links come from ui
// (PROJECT_LINKS).
import type { Link } from "@spatialtimber/ui";

export const LAYOUT_LINKS: Link[] = [
  { kind: "code", title: "This app's code and its model card", url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/apps/layout", state: "live" },
  { kind: "model", title: "Trained weights, Final Model v1 · Hugging Face", url: "https://huggingface.co/Bauhaus-InfAU/SpatialTimber-LayoutGenerator", state: "live" },
];

/** Published works the model builds on (engine docs/references.md; the data: Swiss Dwellings on Zenodo; no licence stated here):
 *  not ours, so "reference": shown with their address, apart from the project's own work. */
export const LAYOUT_REFERENCES: Link[] = [
  { kind: "data", title: "Swiss Dwellings, the source of the training floors · Archilyse AG", url: "https://doi.org/10.5281/zenodo.7070951", state: "reference" },
  { kind: "model", title: "FLUX.1-schnell, the image model it adapts · Black Forest Labs", url: "https://huggingface.co/black-forest-labs/FLUX.1-schnell", state: "reference" },
  { kind: "paper", title: "UniCombine: Unified Multi-Conditional Combination with Diffusion Transformer · arXiv 2025", url: "https://arxiv.org/abs/2503.09277", state: "reference" },
  { kind: "paper", title: "AttriCtrl: Fine-Grained Control of Aesthetic Attribute Intensity in Diffusion Models · arXiv 2025", url: "https://arxiv.org/abs/2508.02151", state: "reference" },
  { kind: "paper", title: "Enhancing Diffusion-Based Quantitatively Controllable Image Generation (iCCDM) · arXiv 2026", url: "https://arxiv.org/abs/2602.02114", state: "reference" },
];
