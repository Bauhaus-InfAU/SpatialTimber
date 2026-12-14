---
license: other
license_name: not-stated
base_model: black-forest-labs/FLUX.1-schnell
base_model_relation: adapter
library_name: pytorch
pipeline_tag: image-to-image
tags:
  - architecture
  - floor-plan
  - apartment-layout
  - layout-generation
  - flux
  - lora
---

# SpatialTimber Layout Generator

A conditional image model that paints the room layout of one apartment.
Given the outline of the apartment (its outer and inner walls, its entrance and, optionally, support points on the facade) and the number of bedrooms, it returns a room label for every 0.625 m cell of the apartment in eight denoising steps.

It is the model behind Layout Generator, one of the demonstrators of the research project SpatialTimber (Bauhaus-Universität Weimar and TU Dresden, funded by the Zukunft Bau research programme), and the apartment layout step of the project's design studio.
It is the Final Model v1 (training step 23,805) of the engine SpatialTimber Apartment_Generators 0.5.0.

## The files

| File | Size | sha256 | What it is |
|---|---|---|---|
| `final/weights.pt` | 535,931,441 bytes | `c99de444e63c4a7b7415f41cf2cbf61473c5e1f9b645258cdf4dffe8837cd263` | the learned weights: 693 tensors, 133,851,904 parameters, float32 (`parameters`), the count encoder's 18 tensors (`numeric_encoder`), and identity records (`version` K4_ILI_inference_weights_v1, `step` 23805, `parameter_hashes`, `frozen`, `initial`); no optimizer state |
| `final/initial_adapter.pt` | 71,800,593 bytes | `cb8e991d770232d5c32ccd1c186e06f78f33b3b774916258bc423e5fecc7ef6f` | the starting values of the count token MLP and the global adapter (7 tensors); the engine builds the model from them before it copies in the learned weights |
| `count/numeric_initializer.pt` | 564,593 bytes | `2398e397dae14099f6ec3ee0620c4ebd2e26182d9f60a16c8a593282a8e83f30` | the count encoder (iCCDM `model_y2h`, embedding 128, 67,328 parameters) after its own pre-training of 500 epochs, with that run's optimizer state, random number generator state and configuration |

Not in this repository, and needed: the base model and the training adapter, both from their own repositories at the revisions the engine pins.

| Model | Hugging Face id | Revision | Licence | Role |
|---|---|---|---|---|
| FLUX.1-schnell, Black Forest Labs | `black-forest-labs/FLUX.1-schnell` | `741f7c3ce8b383c54771c7003378a50191e9efe9` | Apache-2.0 (its model card) | the frozen base: transformer, VAE and scheduler; no text encoder is used |
| FLUX.1-schnell-training-adapter, ostris | `ostris/FLUX.1-schnell-training-adapter` | `2715e8057d640acb4519b99f1d138ed3f1ac227c` | Apache-2.0 (its model card) | frozen; switched on during training, switched off when painting, but the engine's model builder needs the file |

## Are they pickles?

All three files are PyTorch zip archives, which store their contents with pickle.

- `final/weights.pt` and `final/initial_adapter.pt` hold only tensors, strings, numbers and dicts: they load with `torch.load(..., weights_only=True)`, the safe loader. The engine loads `weights.pt` that way.
- `count/numeric_initializer.pt` does not: its random number generator state contains numpy arrays, so it needs `weights_only=False`, which can run code. Check its sha256 before you load it. The engine loads it, and `initial_adapter.pt`, with `weights_only=False` after checking every file's sha256 against its manifest.

A safetensors copy would hold the same tensors without pickle, but the engine would not read it: it loads these three files by name, checks their sha256 and their exact keys, and refuses anything else. A safetensors copy would therefore be an extra for other code, with the `.pt` files kept for the engine.

## How the engine loads them

The engine (`spatialtimber_apartments.inference.load_model`) takes a resource root with a `resources.json` that says where the three kinds of files are:

```json
{
  "schema": "spatialtimber-resource-locations-v1",
  "project_root": "project",
  "flux_root": "FLUX.1-schnell",
  "assistant_file": "FLUX.1-schnell-training-adapter/pytorch_lora_weights.safetensors"
}
```

`project_root` holds this repository's `final/` and `count/` folders; `flux_root` the FLUX.1-schnell `scheduler/`, `transformer/` and `vae/` files; `assistant_file` the training adapter.
Before it touches the GPU the engine checks every file's size and sha256 against its manifest (`resources/model.json`).
It then builds the model, copies in the learned weights, and checks the parameter count (133,851,904), the group hashes and the frozen hashes.
It needs a CUDA GPU with bfloat16; on an NVIDIA RTX PRO 6000 the model takes about 25 GB of memory and about 52 s to load.

```python
from spatialtimber_apartments import load_model                   # the engine's documented low-level route
from spatialtimber_apartments.inference.sampling import sample
model = load_model("path/to/resources")                          # the folder with resources.json
```

## Inputs

- **The picture**: the apartment drawn on a 64 by 64 grid of 0.625 m cells (40 by 40 m), as an RGB image enlarged eight times to 512 by 512: outside black, the apartment white, the entrance red, each support point a blue mark of 2 by 2 cells on a grid point of the facade.
- **The count**: the number of bedrooms, 0 to 4 (the rooms asked for, less the living room).
- Outline corners lie on the 0.625 m grid; walls at right angles only.
- Support points mark where inner walls may meet the facade. They are optional.

## Outputs

A room label for every cell of the apartment on the 64 by 64 grid, one of 12 labels: living room, kitchen, bathrooms 1 to 3 and bedrooms 1 to 4 (each ranked by size), corridor, storeroom and balcony. The codebook also has a 4th bathroom and 5th and 6th bedrooms; the engine does not allow them.
The model paints a 512 by 512 image; the engine decodes it, takes the nearest colour of the 12 allowed labels and keeps the majority of each 8 by 8 block.
There are no walls, doors, windows or furniture in the output. In the SpatialTimber tools separate code, with no learning, turns the labels into a plan with walls, doors and windows, repairs it, checks it against the plan rules and furnishes it.

## Architecture

| Part | What it is | Learned |
|---|---|---|
| FLUX.1-schnell | the image model, 12 billion parameters (its model card) | frozen |
| Spatial Condition-LoRA | reads the outline picture as 1,024 condition tokens; rank 32, alpha 32; the condition routing comes from UniCombine | yes |
| K4 Count | the bedroom count as 4 tokens: periodic embedding 256, MLP 256 to 4,096 to 4,096; after AttriCtrl | yes |
| ILI Global | the count through the frozen iCCDM `model_y2h` (128) and a learned projection 128 to 768 into the pooled embedding | the projection |
| Training adapter | ostris FLUX.1-schnell-training-adapter | frozen, training only |

Learned in all: 133,851,904 parameters in 693 tensors.
Painting: 8 Euler steps from noise, then the VAE decoder.

## Training data

| | |
|---|---|
| Source | a manually cleaned subset of Swiss Dwellings by Archilyse AG; no licence is stated here |
| Floors | 500 whole floors, adapted to the 0.625 m grid, with support points added on the facade |
| Apartments | 2,000 cut out, 13 excluded, 1,987 kept from 499 floors |
| Split | 1,587 training, 200 validation, 200 test (399, 50 and 50 floors) |
| Bedrooms | 0: 8.71 %, 1: 24.21 %, 2: 39.41 %, 3: 23.65 %, 4: 4.03 % |
| Size | 21 to 275 m², mean 92.2 m² |
| Support points | a fixed rule: 5 to 6.25 m apart along the facade, first where a room wall meets it, then at returns, turns and ends of the facade |

The training data is not published.

## Training

| | |
|---|---|
| Updates | 23,805, batch 1 with 4 gradient accumulation steps |
| Schedule | 40 epochs, then 7,935 updates balanced by count |
| Optimiser | AdamW, learning rate 1e-4 |
| Loss | flow-matching mean squared error, counted only inside the apartment |

## Speed

About 3.4 s per layout on an NVIDIA RTX PRO 6000 GPU, measured in Layout Generator.

## Limits

- One apartment at a time, at most 40 by 40 m, right angles on the 0.625 m grid only.
- 0 to 4 bedrooms; 4 bedrooms were 4 % of the training apartments.
- Not every layout is valid: the model can paint the wrong number of rooms, rooms without access or broken pieces. The SpatialTimber tools check every result and show which ones pass.
- Support points guide the model as it learned them; it is not bound to put a wall at each one.
- Apartments unlike the Swiss training floors are outside what it has seen.
- No walls, doors, windows or furniture: only a label per cell.

## Credits

Trained in the research project SpatialTimber (Bauhaus-Universität Weimar and TU Dresden), funded by the Zukunft Bau research programme.
The model adapts FLUX.1-schnell by Black Forest Labs and uses the FLUX.1-schnell-training-adapter by ostris. The condition routing follows UniCombine, the count tokens AttriCtrl, the count encoder iCCDM.

## Licence

Not stated.
The engine repository's `LICENSE` is GPL-3.0, for the code it inherits from UniCombine, and its `licenses/` folder holds the MIT notice of the iCCDM encoder code.
Its `NOTICE` says the project's model files are external and pending release, and names no licence for them; it says that the official model card terms of FLUX.1-schnell and of the training adapter (Apache-2.0) apply to those two.

## Related papers

- "Modular Cross-scale Residential Layout Generation with Performance-aware Control", eCAADe 2026, https://doi.org/10.52842/conf.ecaade.2026.1.261.
- "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions", CAADRIA 2027, accepted; no DOI yet.
