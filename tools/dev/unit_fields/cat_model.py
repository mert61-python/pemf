# Author: mertaygn, cglrgrkn
"""Hocanın kabini ve sfenks kedisi: dosya okuma, kedinin gmsh katıları. Bobinin kapalı biçim alanı ürünün modülündendir (`induced_field`).

Geometri `cabinet.json` ve `cat-sphinx.json`dan gelir (Adnan Kaya, PEMF / DEMA Studio, MIT); ikisi `frontend/dema-simulator/upstream/model/`
altındadır. Uzunluklar mm, alanlar SI (1 A tepe, `turns` sarım).
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[3] / "backend" / "server" / "src"
if str(SOURCE) not in sys.path:
    sys.path.insert(0, str(SOURCE))
from pemf_backend.simulation.induced_field import PLACEMENTS, coil_field, to_cabinet, vector_to_cat  # noqa: E402

__all__ = ["PLACEMENTS", "cat_solid", "coil_field", "load", "to_cabinet", "vector_to_cat"]


def load(studio: Path) -> tuple[dict, dict]:
    """(kabin, kedi)"""
    return tuple(
        json.loads((studio / "model" / name).read_text("utf-8")) for name in ("cabinet.json", "cat-sphinx.json")
    )


def cat_solid(gmsh, cat: dict, placement: str | None = None):
    """Kedinin parçaları tek katı olarak (OpenCASCADE); `placement` verilirse kabin çerçevesine taşınmış."""
    occ, tags = gmsh.model.occ, []
    for _name, kind, parameters, _region in cat["parts"]:
        if kind == "sphere":
            tag = occ.addSphere(*parameters[0], parameters[1])
        elif kind == "spheroid":
            axis, center, across, along = parameters
            tag = occ.addSphere(*center, 1.0)
            occ.dilate([(3, tag)], *center, *(along if letter == axis else across for letter in "xyz"))
        else:
            axis, center, (low, high), r0, r1 = ("y", *parameters) if kind == "cone" else (*parameters, parameters[-1])
            n = "xyz".index(axis)
            start, along = list(center), [0.0, 0.0, 0.0]
            start.insert(n, low)
            along[n] = high - low
            tag = occ.addCone(*start, *along, r0, r1) if r0 != r1 else occ.addCylinder(*start, *along, r0)
        tags.append((3, tag))
    if placement == "coils":  # (x, y, z) → (y + 115, −x, z)
        occ.rotate(tags, 0, 0, 0, 0, 0, 1, -math.pi / 2)
        occ.translate(tags, 115, 0, 0)
    elif placement == "frame":
        occ.translate(tags, -30, 0, 0)
    return occ.fuse(tags[:1], tags[1:])[0]
