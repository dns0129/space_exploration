#!/usr/bin/env python3
"""Bake the three fictional Gargantua worlds from their analytic sphere fields.

Requires a C++17 compiler, Python, NumPy and Pillow. These are build-time tools
only. The height pass runs separately from JPEG encoding so that bright foam,
pale dunes or dark mineral bands can never change height through compression.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image


SOURCE = Path(__file__).resolve().with_suffix(".cpp")
ROOT = SOURCE.parents[1]
TEXTURES = ROOT / "public" / "textures"
JPEG_QUALITY = 83
DESCRIPTIONS = {
    "miller": "Sand banks, tidal fronts and advected foam tracers in a shallow ocean",
    "mann": "Exposed blue ice, pressure fractures and snow-covered bedrock",
    "edmunds": "Sedimentary basins, erosion channels, oxidized mesas and pale dunes",
}


def render(executable, key, width):
    raw = subprocess.check_output([executable, key, str(width)])
    return np.frombuffer(raw, dtype=np.uint8).reshape(width // 2, width, 4)


def write_heights(executable):
    # Supersample each 512x256 gameplay cell 4x4 using the same continuous
    # functions as the 8K artwork. The fourth channel does not ship in JPEG.
    fields = {}
    for key in DESCRIPTIONS:
        heights = render(executable, key, 2048)[:, :, 3]
        fields[key] = heights.reshape(256, 4, 512, 4).mean(axis=(1, 3)) / 255
    np.savez(sys.stdout.buffer, **fields)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def update_json(path, content):
    path.write_text(json.dumps(content, indent=2, ensure_ascii=False) + "\n")


def spherical_albedo(rgba):
    """Resolve the two poles of the native grid before filtering smaller maps."""
    if rgba.shape != (4096, 8192, 4):
        raise ValueError("Expected a native 8192 by 4096 albedo and elevation field")
    rgb = rgba[:, :, :3].copy()
    # A pixel-centred texture samples the first ring before it reaches the
    # actual pole. Clamp-to-edge would give that one point many colours. Use
    # the ring mean for the first 1.5 low-resolution texels and ease back
    # into the analytical field over the next 1.5 texels.
    for rows in (rgb, rgb[::-1]):
        pole = rows[0].mean(axis=0)
        for i in range(12):
            t = max(i - 5, 0) / 7
            blend = t * t * (3 - 2 * t)
            rows[i] = np.rint(pole * (1 - blend) + rows[i] * blend)
    return Image.fromarray(rgb)


def publish(key, rgba):
    full = spherical_albedo(rgba)
    records = {}
    for suffix, width in [("8k", 8192), ("4k", 4096)]:
        image = full if width == 8192 else full.resize((width, width // 2), Image.Resampling.LANCZOS)
        path = TEXTURES / f"{key}-{suffix}.jpg"
        image.save(path, quality=JPEG_QUALITY, optimize=True, subsampling=2)
        resolution = "Native spherical 8K" if width == 8192 else "Lanczos-filtered 4K from uncompressed 8K"
        records[path.name] = {
            "source": "scripts/generate-gargantua-textures.cpp",
            "credit": "Voyager project original procedural artwork (2026)",
            "license": "Project original artwork",
            "kind": "concept",
            "changes": DESCRIPTIONS[key],
            "processing": f"{resolution}, JPEG quality {JPEG_QUALITY}, chroma 4:2:0",
            "width": width,
            "height": width // 2,
            "sha256": sha256(path),
        }
        print(f"{path.name} {path.stat().st_size/1048576:.2f} MiB", flush=True)

    # Match prepare-low-textures.py without re-encoding other bodies.
    compact = TEXTURES / f"{key}-4k.jpg"
    low = TEXTURES / "low" / compact.name
    with Image.open(compact) as image:
        image.resize((2048, 1024), Image.Resampling.LANCZOS).save(low, quality=88, optimize=True)
    print(f"low/{low.name} {low.stat().st_size/1048576:.2f} MiB", flush=True)

    catalog = TEXTURES / "provenance.json"
    update_json(catalog, {**json.loads(catalog.read_text()), **records})
    manifest = low.parent / "provenance.json"
    metadata = json.loads(manifest.read_text())
    entries = {e["derivedFrom"]: e for e in metadata["files"]}
    entries[compact.name] = {
        "file": f"low/{low.name}", "derivedFrom": compact.name,
        "sha256": sha256(low), "sourceSha256": sha256(compact),
    }
    metadata["files"] = [entries[k] for k in sorted(entries)]
    update_json(manifest, metadata)
    update_json(ROOT / "shared" / "texture-variants.json", sorted(entries))


def check_assets():
    """Check all three runtime choices without compiling or rewriting any files."""
    catalog = json.loads((TEXTURES / "provenance.json").read_text())
    files = json.loads((TEXTURES / "low" / "provenance.json").read_text())["files"]
    compact = {record["derivedFrom"]: record for record in files}
    variants = json.loads((ROOT / "shared" / "texture-variants.json").read_text())
    total = 0
    for key in DESCRIPTIONS:
        for width in (8192, 4096, 2048):
            name = f"{key}-8k.jpg" if width == 8192 else f"{key}-4k.jpg"
            path = TEXTURES / name
            record = catalog[name]
            if width == 2048:
                path = TEXTURES / "low" / name
                record = compact[name]
                if (name not in variants or record["file"] != f"low/{name}"
                        or record["sourceSha256"] != catalog[name]["sha256"]):
                    raise ValueError(f"Invalid low-resolution source for {path}")
            elif (record["width"], record["height"]) != (width, width // 2):
                raise ValueError(f"Invalid manifest dimensions for {path}")
            if sha256(path) != record["sha256"]:
                raise ValueError(f"Checksum mismatch for {path}")
            with Image.open(path) as image:
                if image.size != (width, width // 2) or image.mode != "RGB" or image.format != "JPEG":
                    raise ValueError(f"Unexpected image format for {path}")
                image.load()
            total += path.stat().st_size
    print(f"Verified {3 * len(DESCRIPTIONS)} textures ({total / 1048576:.2f} MiB)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--height-fields", action="store_true",
                        help="send normalized 512x256 height arrays to prepare-canonical-terrain.py")
    action.add_argument("--bodies", nargs="+", choices=list(DESCRIPTIONS), default=list(DESCRIPTIONS))
    action.add_argument("--check", action="store_true", help="validate published assets and manifests")
    args = parser.parse_args()
    if args.check:
        check_assets()
        sys.exit(0)
    with tempfile.TemporaryDirectory() as directory:
        binary = Path(directory) / "renderer"
        subprocess.run([os.environ.get("CXX", "c++"), "-std=c++17", "-O3", "-ffp-contract=off",
                        SOURCE, "-o", binary], check=True)
        if args.height_fields:
            write_heights(binary)
        else:
            for body in args.bodies:
                publish(body, render(binary, body, 8192))
