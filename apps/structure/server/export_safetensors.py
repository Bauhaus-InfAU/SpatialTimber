"""Writes the structure model's weights alone as model.safetensors, next to the checkpoint, and checks it.

    python server/export_safetensors.py [path/to/best_model.pth]     (the structure environment's Python)

The checkpoint `best_model.pth` is a pickle holding the weights, the optimizer state and the loss history; loading it
needs `weights_only=False`. `model.safetensors` holds only `model_state_dict` (195 tensors, float32 and the int64 batch
norm counters) in the safetensors format (an 8-byte little-endian header length, a JSON header, then the raw tensors),
written here directly so the export needs no extra package; the official `safetensors` package reads it.

Checks, all must pass or nothing is kept: the file is read back with a strict reader of the format; every tensor equals
the checkpoint's bit for bit; the engine's ResNetUNet loads it with strict=True; the engine's example input gives the same
prediction from both on the CPU (exactly) and on the GPU when there is one.
"""
from __future__ import annotations

import hashlib
import json
import os
import struct
import sys
from pathlib import Path

import numpy as np
import torch

HERE = Path(__file__).resolve().parent
HUB = HERE.parents[2]
SURROGATE_DIR = HUB / "stc" / "src" / "stc" / "structure" / "vendor"   # the engine's surrogate package, byte for byte
EXAMPLE = HUB / "repos" / "SpatialTimber-FEM_Surrogate" / "examples" / "example_input.npy"
DTYPES = {torch.float32: "F32", torch.int64: "I64", torch.float16: "F16", torch.bfloat16: "BF16"}
BACK = {"F32": torch.float32, "I64": torch.int64, "F16": torch.float16, "BF16": torch.bfloat16}


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def write(state: dict, out: Path, metadata: dict) -> None:
    header, blobs, off = {"__metadata__": {k: str(v) for k, v in metadata.items()}}, [], 0
    for name, t in state.items():
        t = t.detach().cpu().contiguous()
        data = t.numpy().astype(t.numpy().dtype.newbyteorder("<"), copy=False).tobytes(order="C")
        header[name] = {"dtype": DTYPES[t.dtype], "shape": list(t.shape), "data_offsets": [off, off + len(data)]}
        blobs.append(data)
        off += len(data)
    h = json.dumps(header, separators=(",", ":")).encode("utf-8")
    h += b" " * (-len(h) % 8)
    tmp = out.with_suffix(".tmp")
    with open(tmp, "wb") as f:
        f.write(struct.pack("<Q", len(h)))
        f.write(h)
        for b in blobs:
            f.write(b)
    os.replace(tmp, out)


def read(p: Path) -> tuple[dict, dict]:
    raw = p.read_bytes()
    (n,) = struct.unpack("<Q", raw[:8])
    header = json.loads(raw[8:8 + n].decode("utf-8"))
    buf, meta, out, end = raw[8 + n:], header.pop("__metadata__", {}), {}, 0
    for name, d in sorted(header.items(), key=lambda kv: kv[1]["data_offsets"][0]):
        a, b = d["data_offsets"]
        assert a == end, f"{name}: gap or overlap at {a}"
        dt = BACK[d["dtype"]]
        count = int(np.prod(d["shape"])) if d["shape"] else 1
        assert b - a == count * torch.tensor([], dtype=dt).element_size(), f"{name}: size"
        out[name] = torch.frombuffer(bytearray(buf[a:b]), dtype=dt).reshape(d["shape"])
        end = b
    assert end == len(buf), "trailing bytes"
    return out, meta


def main() -> int:
    pth = Path(sys.argv[1]) if len(sys.argv) > 1 else HUB / "local" / "models" / "fem_surrogate" / "best_model.pth"
    out = pth.with_name("model.safetensors")
    ck = torch.load(pth, map_location="cpu", weights_only=False)
    state = ck["model_state_dict"]
    write(state, out, {"format": "pt", "source": pth.name, "source_sha256": sha256(pth), "epoch": ck.get("epoch"),
                       "val_loss": ck.get("val_loss"), "architecture": "ResNetUNet(in_channels=20, out_channels=22, "
                       "cbam_bridge=True, cbam_decoder=True)"})
    try:
        back, meta = read(out)
        assert list(back) == list(state) or sorted(back) == sorted(state), "tensor names differ"
        for k, t in state.items():
            assert back[k].dtype == t.dtype and back[k].shape == t.shape and torch.equal(back[k], t), k
        print(f"tensors: {len(back)} equal bit for bit; metadata {meta}")

        sys.path.insert(0, str(SURROGATE_DIR))
        from surrogate.model import ResNetUNet
        from surrogate.inference import FEMSurrogate
        x = np.load(EXAMPLE)
        for dev in ["cpu"] + (["cuda"] if torch.cuda.is_available() else []):
            a = FEMSurrogate(str(pth), device=dev)
            b = FEMSurrogate.__new__(FEMSurrogate)
            b.device = torch.device(dev)
            b.model = ResNetUNet(in_channels=20, out_channels=22, cbam_bridge=True, cbam_decoder=True)
            b.model.load_state_dict(back, strict=True)
            b.model.to(b.device).float().eval()
            pa, pb = a.predict(x), b.predict(x)
            diff = float(np.abs(pa - pb).max())
            print(f"{dev}: prediction {pa.shape}, max util {a.get_max_utilization(a.to_real(pa)):.4f}, "
                  f"largest difference {diff}")
            assert diff == 0.0, f"{dev}: predictions differ"
    except BaseException:
        out.unlink(missing_ok=True)
        raise
    print(f"{out}\n  size {out.stat().st_size} bytes\n  sha256 {sha256(out)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
