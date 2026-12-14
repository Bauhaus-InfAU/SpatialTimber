---
license: apache-2.0
library_name: pytorch
pipeline_tag: image-to-image
tags:
  - structural-engineering
  - timber
  - cross-laminated-timber
  - finite-element-surrogate
  - u-net
  - architecture
---

# SpatialTimber Structure Surrogate

A neural network that estimates how a multi-storey timber building of walls and slabs carries a vertical load.
Given where the walls, slabs and supports are on a grid, it returns at once how much of its capacity every piece of wall and slab uses (utilisation) and how far every slab moves (displacement).
It was trained on finite element simulations and stands in for them during early design: it compares options in milliseconds, it does not verify a structure.

It is the model behind Structure Check, one of the demonstrators of the research project SpatialTimber (Bauhaus-Universität Weimar and TU Dresden, funded by the Zukunft Bau research programme), and the structure step of the project's design studio.

## The files

Both are in this repository, [Bauhaus-InfAU/SpatialTimber-StructureSurrogate](https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate).

| File | Size | sha256 | What it is |
|---|---|---|---|
| `model.safetensors` | 55,751,880 bytes | `dee521aa5ecad09b37d6b5199541f590dfcc160605a71b0559c1bf711d8376e7` | the weights alone (`model_state_dict`, 195 tensors); **load this one** |
| `best_model.pth` | 167,273,983 bytes | `275f0c2155149b5335e9782db9f764ce7f6d3e134c701f0bbd77f6138a1471df` | the original training checkpoint (pickle): the same weights plus `optimizer_state_dict`, `epoch` (422), `val_loss` (0.004906) and the loss history |

The model has 13,922,282 parameters.
`model.safetensors` was exported from `best_model.pth`; every tensor is equal bit for bit, and both give exactly the same prediction on the code repository's example, on the CPU and on the GPU.
The checkpoint is a pickle and loads only with `weights_only=False`: use it only if you need the optimizer state, and check its sha256 first.

## How to load it

The inference code is the `surrogate` package of the model's code repository (two files, `model.py` and `inference.py`; needs `torch>=2.0`, `numpy>=1.24`, `scipy>=1.10`, and `safetensors` for the safetensors file).
A byte-identical copy is in the SpatialTimber repository under `stc/src/stc/structure/vendor/surrogate`.

```python
import numpy as np
import torch
from safetensors.torch import load_file
from surrogate import FEMSurrogate
from surrogate.model import ResNetUNet

net = ResNetUNet(in_channels=20, out_channels=22, cbam_bridge=True, cbam_decoder=True)
net.load_state_dict(load_file("model.safetensors"), strict=True)

model = FEMSurrogate.__new__(FEMSurrogate)           # the wrapper's preprocessing and scaling, with these weights
model.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
model.model = net.to(model.device).float().eval()

geometry = np.zeros((17, 32, 96), dtype=np.float32)  # the 17 input layers below, 0 or 1
# ... fill slabs, walls and supports ...
raw = model.predict(geometry)                      # (1, 22, 32, 96)
out = model.to_real(raw)                           # utilisation x 85, displacement x 10
utilisation = out[0, :16]                          # 1.0 is the limit
displacement = out[0, 16:]                         # relative only, see "The displacement unit"
```

`FEMSurrogate("best_model.pth")` loads the checkpoint instead, in one line. Without the wrapper, add the three helper layers yourself (below) before calling the network.

## Inputs

A building is drawn on a fixed grid of 32 by 96 nodes, one node every 0.625 m, so at most 19.375 by 59.375 m.
The long side runs along the 96 columns; the SpatialTimber tools centre the building in the grid.

17 layers of 0 and 1, shape (17, 32, 96) or (32, 96, 17):

| Layers | Meaning |
|---|---|
| 0, 1, 2 | storey 1: slab, walls along X, walls along Y |
| 3, 4, 5 | storey 2: the same |
| 6 to 14 | storeys 3, 4 and 5: the same |
| 15 | the slab over storey 5 |
| 16 | the supports: one pixel per support node |

- A slab pixel is a cell whose centre lies inside the outline.
- A wall pixel is one side of a cell, from its node to the next node: a 5 m wall along X sets 8 pixels in a row of its storey's X-wall layer.
- The roof of an n-storey building goes into the slab layer of level n: a three-storey building fills layers 0 to 9 and leaves 10 to 15 at zero.
- Not inputs: wall thickness, material, openings, loads. They were fixed in every training simulation (see below).

`FEMSurrogate.preprocess` adds three layers before the network: the position along and across the grid (0 to 1), and the nearness to the closest support, exp(-0.2 x the distance in pixels).
The network therefore takes 20 layers.

## Outputs

22 layers, shape (22, 32, 96):

| Layers | Meaning | After `to_real` |
|---|---|---|
| 0 to 15 | utilisation of the element in the same input layer: the share of its capacity in use | raw x 85; 1.0 is the limit, above it overloaded |
| 16 to 21 | displacement of the slabs of levels 1 to 6 (input layers 0, 3, 6, 9, 12, 15) | raw x 10; unit not settled |

The network multiplies its output by the input: utilisation is zero where there is no material, displacement zero where there is no slab.

## The displacement unit

The code repository documents the displacement as millimetres.
On a 40 by 13.75 m three-storey example with no inner walls (13.75 m slab spans) the model returns a largest displacement of 0.335, and 0.081 after four inner walls are added.
Read as millimetres this is far too stiff for 150 mm cross-laminated timber; a comparison with simple beam estimates gives factors between about 140 and 1,400, not a constant.
The unit is therefore not settled. Use the displacement only relative, to compare options of the same building; the SpatialTimber tools show it as a percentage of the same building without inner walls and print no unit.

## Architecture

A U-Net with a ResNet-style encoder and CBAM attention (`ResNetUNet`):

| Part | Build |
|---|---|
| Start | 7 x 7 convolution, 20 to 64 layers, on the full 32 x 96 grid; max pooling to 16 x 48 |
| Going down | 4 stages of 2 residual blocks: 64, 128, 256 (stride 2, to 8 x 24), 512 layers |
| Bridge | the two deepest stages joined, 3 x 3 convolution to 256 layers, CBAM attention |
| Going up | 3 steps, each upsampling, joining the skip connection, CBAM, two 3 x 3 convolutions: 128, 64, 64 layers |
| Head | 3 x 3 convolution, then 1 x 1 convolution to 22 layers; multiplied by the input mask |

## Training data

| | |
|---|---|
| Simulations | finite elements, linear elastic, Karamba3D in Grasshopper; the version is not documented |
| Walls and slabs | cross-laminated timber 150 mm, 5 layers, as shells with an equivalent stiffness after Eurocode 5; the stiffness values are not documented |
| Load | one vertical load case, 1.35 x dead load + 1.5 x live load; no wind; the loads in kN/m² are not documented |
| Joints | line joints between walls and slabs; how the supports were modelled is not documented |
| Stair cores | not modelled: one continuous slab |
| Layouts | 184,550 synthetic layouts for training (110 shards), 21,000 for testing |
| Augmentation | shifting, turning by 180 degrees, mirroring |
| Failures | layouts without walls added after an earlier model missed that such buildings fail |
| Ranges | the footprints, wall counts and storeys of the final set are not documented |

The training data is not published.

## Training

| | |
|---|---|
| Loss | relative squared error, counted only where material is; utilisation weighted 10 to 1 over displacement |
| Optimisation | batch 128, learning rate 1e-5, halved after 15 epochs without progress |
| Precision | bfloat16 |
| Length | 424 epochs; these weights are epoch 422, validation loss 0.004906 |

## Evaluation

R² 0.749 over all output layers, utilisation layers 0.686 to 0.881, displacement layers 0.690 to 0.947, from the training repository's evaluation notebook; the notebook does not name the set it used.
Mirroring a building changes 95 of 100 predicted wall values by less than 0.11: read single values to about plus or minus 0.1.
Values next to supports and at wall ends are the least reliable.

## Speed

About 5 ms per prediction on an NVIDIA RTX PRO 6000 GPU, measured in Structure Check.
On a CPU one sample alone takes about 185 ms, about 25 to 30 ms per sample when batched.

## Limits

- Not a structural verification: an estimate of one simulation setup, for comparing options early in design. An engineer designs and checks the real building.
- One build-up only: 150 mm cross-laminated timber everywhere.
- One load case: vertical loads only; no wind, earthquake or point loads.
- No openings, no stair cores.
- At most five storeys and 19.375 by 59.375 m; walls on the 0.625 m grid and at right angles.
- Buildings unlike the synthetic training layouts are outside what it has seen; the range of those layouts is not documented.
- Displacement only relative (see above).

## Credits

The model was trained by Patrick Schäferling, TU Dresden, in the research project SpatialTimber (Bauhaus-Universität Weimar and TU Dresden), funded by the Zukunft Bau research programme.

## Licence

Apache License 2.0, the same as the SpatialTimber code.

## Related paper

"Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions", CAADRIA 2027, accepted; no DOI yet.
