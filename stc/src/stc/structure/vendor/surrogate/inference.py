"""
FEM Surrogate Model — Inference API

Loads the trained ResNetUNet and predicts per-pixel stress utilization
and displacement fields for timber wall elements.

Usage:
    from surrogate import FEMSurrogate
    model = FEMSurrogate("surrogate/weights/best_model.pth")
    output = model.predict(geometry)       # geometry: np.ndarray (32, 96, 17)
    real_values = model.to_real(output)    # denormalize to engineering units
"""

import numpy as np
import torch
from scipy.ndimage import distance_transform_edt

from .model import ResNetUNet

# Scale factors determined from training data (constant across all training runs)
SCALE_UTILIZATION = 85.0   # channels 0–15
SCALE_DISPLACEMENT = 10.0  # channels 16–21

INPUT_CHANNELS = [
    "EG Boden",        # 0  — Ground floor slab
    "EG X-Wand",       # 1  — Ground floor wall (X direction)
    "EG Y-Wand",       # 2  — Ground floor wall (Y direction)
    "OG1 Boden",       # 3  — 1st upper floor slab
    "OG1 X-Wand",      # 4
    "OG1 Y-Wand",      # 5
    "OG2 Boden",       # 6  — 2nd upper floor slab
    "OG2 X-Wand",      # 7
    "OG2 Y-Wand",      # 8
    "OG3 Boden",       # 9  — 3rd upper floor slab
    "OG3 X-Wand",      # 10
    "OG3 Y-Wand",      # 11
    "OG4 Boden",       # 12 — 4th upper floor slab
    "OG4 X-Wand",      # 13
    "OG4 Y-Wand",      # 14
    "OG5 Decke",       # 15 — Top ceiling / roof slab
    "Auflager",        # 16 — Supports (boundary conditions)
]

OUTPUT_CHANNELS = [
    # Stress utilization per element type (0.0 – 1.0 after denormalization/85)
    "Utilization EG Boden",     # 0
    "Utilization EG X-Wand",    # 1
    "Utilization EG Y-Wand",    # 2
    "Utilization OG1 Boden",    # 3
    "Utilization OG1 X-Wand",   # 4
    "Utilization OG1 Y-Wand",   # 5
    "Utilization OG2 Boden",    # 6
    "Utilization OG2 X-Wand",   # 7
    "Utilization OG2 Y-Wand",   # 8
    "Utilization OG3 Boden",    # 9
    "Utilization OG3 X-Wand",   # 10
    "Utilization OG3 Y-Wand",   # 11
    "Utilization OG4 Boden",    # 12
    "Utilization OG4 X-Wand",   # 13
    "Utilization OG4 Y-Wand",   # 14
    "Utilization OG5 Decke",    # 15
    # Displacement fields (mm after denormalization*10)
    "Displacement EG X",        # 16
    "Displacement EG Y",        # 17
    "Displacement EG Z",        # 18
    "Displacement OG1 X",       # 19 (only at slab levels: 0,3,6,9,12,15)
    "Displacement OG1 Y",       # 20
    "Displacement OG1 Z",       # 21
]


class FEMSurrogate:
    """High-level wrapper for loading and running the FEM surrogate model."""

    def __init__(self, weights_path: str, device: str = None):
        if device is None:
            device = "cuda" if torch.cuda.is_available() else "cpu"
        self.device = torch.device(device)

        self.model = ResNetUNet(
            in_channels=20, out_channels=22,
            cbam_bridge=True, cbam_decoder=True,
        )

        checkpoint = torch.load(weights_path, map_location=self.device, weights_only=False)
        self.model.load_state_dict(checkpoint["model_state_dict"])
        self.model.to(self.device).float()
        self.model.eval()

    # ------------------------------------------------------------------
    # Preprocessing helpers
    # ------------------------------------------------------------------

    @staticmethod
    def add_gps_channels(x: np.ndarray) -> np.ndarray:
        """Add 2 normalized coordinate channels (X 0→1, Y 0→1).

        Args:
            x: array of shape (C, H, W) with C=17 base channels.
        Returns:
            array of shape (C+2, H, W).
        """
        c, h, w = x.shape
        xv = np.linspace(0, 1, w, dtype=np.float32)[np.newaxis, np.newaxis, :]
        yv = np.linspace(0, 1, h, dtype=np.float32)[np.newaxis, :, np.newaxis]
        xv = np.broadcast_to(xv, (1, h, w))
        yv = np.broadcast_to(yv, (1, h, w))
        return np.concatenate([x, xv, yv], axis=0)

    @staticmethod
    def add_proximity_map(x: np.ndarray) -> np.ndarray:
        """Add 1 proximity-to-supports channel (exponential decay).

        Expects channel 16 to be the support mask.

        Args:
            x: array of shape (C, H, W) where C >= 17.
        Returns:
            array of shape (C+1, H, W).
        """
        support_mask = (x[16] > 0.5).astype(np.float32)
        if support_mask.max() == 0:
            proximity = np.zeros_like(support_mask)
        else:
            dist = distance_transform_edt(1 - support_mask)
            proximity = np.exp(-0.2 * dist).astype(np.float32)
        return np.concatenate([x, proximity[np.newaxis]], axis=0)

    def preprocess(self, geometry: np.ndarray) -> torch.Tensor:
        """Full preprocessing pipeline: permute + GPS + proximity + batch.

        Args:
            geometry: numpy array in one of these formats:
                - (H, W, C) with C=17  — single sample, channels last
                - (C, H, W) with C=17  — single sample, channels first
                - (B, H, W, C) with C=17  — batch, channels last
                - (B, C, H, W) with C=17  — batch, channels first
        Returns:
            Tensor of shape (B, 20, 32, 96) ready for inference.
        """
        g = geometry.astype(np.float32)

        # Handle batch vs single
        if g.ndim == 3:
            g = g[np.newaxis]

        # Detect channels-last and permute to (B, C, H, W)
        if g.shape[-1] == 17 and g.shape[1] != 17:
            g = np.transpose(g, (0, 3, 1, 2))

        results = []
        for i in range(g.shape[0]):
            x = g[i]  # (17, H, W)
            x = self.add_gps_channels(x)     # (19, H, W)
            x = self.add_proximity_map(x)    # (20, H, W)
            results.append(x)

        batch = np.stack(results, axis=0)
        return torch.from_numpy(batch).to(self.device)

    # ------------------------------------------------------------------
    # Inference
    # ------------------------------------------------------------------

    @torch.no_grad()
    def predict(self, geometry: np.ndarray) -> np.ndarray:
        """Run inference on raw 17-channel geometry.

        Args:
            geometry: see ``preprocess`` for accepted shapes.
        Returns:
            Normalized model output, shape (B, 22, 32, 96).
            Use ``to_real()`` to convert to engineering units.
        """
        x = self.preprocess(geometry)
        out = self.model(x)
        return out.cpu().float().numpy()

    @staticmethod
    def to_real(prediction: np.ndarray) -> np.ndarray:
        """Denormalize model output to engineering units.

        - Channels  0–15 (utilization): multiply by 85
        - Channels 16–21 (displacement): multiply by 10

        Returns:
            Array of same shape with real-world values.
        """
        result = prediction.copy()
        result[..., :16, :, :] *= SCALE_UTILIZATION
        result[..., 16:, :, :] *= SCALE_DISPLACEMENT
        return result

    @staticmethod
    def get_max_utilization(real_output: np.ndarray) -> float:
        """Peak utilization across all channels and pixels (single sample)."""
        return float(real_output[0, :16].max())

    @staticmethod
    def get_max_displacement(real_output: np.ndarray) -> float:
        """Peak displacement in mm across all channels and pixels (single sample)."""
        return float(np.abs(real_output[0, 16:]).max())
