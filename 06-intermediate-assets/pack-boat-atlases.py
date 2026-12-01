#!/usr/bin/env python3
"""Pack the six boat sheets and the fish skin into two textures.

Run after gen-boat-atlases.py and gen-fish-atlas.py:

    python3 gen-boat-atlases.py && python3 gen-fish-atlas.py && python3 pack-boat-atlases.py

Outputs (the only files harbor/craft.js loads for boats and fish):

  boat-pack-srgb.png  2048x2560, sRGB colour
      colour   rib (0,0)    tender (1024,0)   cabin (0,1024)      1024x1024
      fish     (1024,1024)                                          1024x512
      emissive rib (0,2048) tender (512,2048) cabin (1024,2048)    512x512
  boat-pack-data.png  2048x2048, linear data
      normal   rib (0,0)    tender (1024,0)   cabin (0,1024)      1024x1024
      rough    rib (1024,1024) tender (1536,1024) cabin (1024,1536) 512x512

Regions are in pixels from the top-left of the PNG. craft.js turns each into a
texture offset/repeat, so every material still sees its own 4x4 cell sheet and
the GPU holds two images instead of thirteen.
"""
import os

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
KINDS = ["rib", "tender", "cabin"]


def load(name):
    return Image.open(os.path.join(ROOT, name)).convert("RGB")


def down(im, size):
    return im.resize(size, Image.LANCZOS)


def down_normal(im, size):
    # Average the vectors, then put the length back to 1 so mips stay crisp.
    a = np.asarray(im, dtype=np.float32) / 255.0 * 2.0 - 1.0
    t = Image.fromarray(((a * 0.5 + 0.5) * 255).astype(np.uint8), "RGB").resize(size, Image.BOX)
    v = np.asarray(t, dtype=np.float32) / 255.0 * 2.0 - 1.0
    n = np.linalg.norm(v, axis=2, keepdims=True)
    v = v / np.maximum(n, 1e-4)
    return Image.fromarray(np.clip((v * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8), "RGB")


def main():
    srgb = Image.new("RGB", (2048, 2560), (0, 0, 0))
    data = Image.new("RGB", (2048, 2048), (128, 128, 255))
    color_at = {"rib": (0, 0), "tender": (1024, 0), "cabin": (0, 1024)}
    emit_at = {"rib": (0, 2048), "tender": (512, 2048), "cabin": (1024, 2048)}
    norm_at = color_at
    rough_at = {"rib": (1024, 1024), "tender": (1536, 1024), "cabin": (1024, 1536)}
    for k in KINDS:
        srgb.paste(down(load(f"modern-{k}-atlas.png"), (1024, 1024)), color_at[k])
        srgb.paste(down(load(f"modern-{k}-emissive.png"), (512, 512)), emit_at[k])
        data.paste(down_normal(load(f"modern-{k}-normal.png"), (1024, 1024)), norm_at[k])
        data.paste(down(load(f"modern-{k}-rough.png"), (512, 512)), rough_at[k])
    srgb.paste(down(load("fish-atlas.png"), (1024, 512)), (1024, 1024))
    srgb.save(os.path.join(ROOT, "boat-pack-srgb.png"), optimize=True)
    data.save(os.path.join(ROOT, "boat-pack-data.png"), optimize=True)
    print("wrote boat-pack-srgb.png boat-pack-data.png")


if __name__ == "__main__":
    main()
