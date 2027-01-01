# Author: mertaygn, cglrgrkn
"""`frontend/dema-simulator/unit-fields/cat-mesh.npz` üretici: «Kedimin ölçüsü» hesabının hazır ağı (standart kedi).

    python make_cat_mesh.py --studio <upstream> --points points.json --out cat-mesh.npz

Ürün bu ağı ölçüye göre taşıyıp çözer (`pemf_backend.simulation.own_cat`). gmsh ve vtk yalnız burada gerekir: ağ üretilir, sahnenin her
noktasının hangi dörtyüzlüde olduğu bulunur. Dosyada kabinin bobinleri ve iki ölçü dosyasının sha256'sı da durur.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from cat_model import load
from induced_field import Body, mesh_cat
from make_unit_fields import sources


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("studio", "points", "out"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    parser.add_argument("--body", type=float, default=11.0)
    parser.add_argument("--surface", type=float, default=6.0)
    options = parser.parse_args(argv)
    cabinet, cat = load(options.studio)
    scene = json.loads(options.points.read_text("utf-8"))
    points = np.concatenate([np.array(scene[name], float) for name in ("surface", "volume")])
    body = Body(*mesh_cat(cat, options.body, options.surface))
    found, _ = body.locate(points)
    if max(len(body.nodes), len(body.tets)) > 0xFFFF:
        raise SystemExit("ağ 16 bitlik numaralara sığmıyor")
    kept = {key: cabinet[key] for key in ("radius", "halfHeight", "turns", "coils")}
    np.savez_compressed(
        options.out,
        nodes=(body.nodes * 1000).astype(np.float32),
        tets=body.tets.astype(np.uint16),
        points=np.rint(points * 100).astype(np.int16),
        found=found.astype(np.uint16),
        surface=len(scene["surface"]),
        cabinet=json.dumps(kept),
        sha256=json.dumps(sources(options.studio)),
    )
    print(
        len(body.nodes),
        "düğüm",
        len(body.tets),
        "dörtyüzlü; deriden en çok",
        round(float(body.moved_mm.max()), 2),
        "mm;",
        options.out.stat().st_size,
        "bayt",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
