# Author: mertaygn, cglrgrkn
"""Hocanın kabini ve sfenks kedisi: dosya okuma, kabin ↔ kedi koordinatı, bobinin kapalı biçim alanı, kedinin gmsh katıları.

Geometri `cabinet.json` ve `cat-sphinx.json`dan gelir (Adnan Kaya, PEMF / DEMA Studio, MIT); ikisi `frontend/dema-simulator/upstream/model/`
altındadır. Uzunluklar mm, alanlar SI (1 A tepe, `turns` sarım).
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from scipy.special import ellipe, ellipk

MU0 = 4e-7 * math.pi
PLACEMENTS = ("frame", "coils")  # Konum 1, Konum 2


def load(studio: Path) -> tuple[dict, dict]:
    """(kabin, kedi)"""
    return tuple(
        json.loads((studio / "model" / name).read_text("utf-8")) for name in ("cabinet.json", "cat-sphinx.json")
    )


def to_cabinet(placement: str, p) -> np.ndarray:
    x, y, z = np.moveaxis(np.asarray(p, float), -1, 0)
    return np.stack([y + 115, -x, z] if placement == "coils" else [x - 30, y, z], -1)


def vector_to_cat(placement: str, v) -> np.ndarray:
    """Kabin bileşenleri → kedi bileşenleri (`to_cabinet` dönüşünün tersi)."""
    x, y, z = np.moveaxis(np.asarray(v), -1, 0)
    return np.stack([-y, x, z], -1) if placement == "coils" else np.asarray(v)


def _ring(rho, z, radius):
    """Bir amper sarımlık ince halka: (B_rho, B_z, A_phi), SI."""
    outer, inner = (radius + rho) ** 2 + z**2, (radius - rho) ** 2 + z**2
    m = np.clip(4 * radius * rho / outer, 0, 1 - 1e-15)
    K, E = ellipk(m), ellipe(m)
    scale = MU0 / (2 * np.pi * np.sqrt(outer))
    bz = scale * (K + (radius**2 - rho**2 - z**2) / inner * E)
    off = np.maximum(rho, 1e-9)
    br = np.where(rho > 1e-9, scale * z / off * (-K + (radius**2 + rho**2 + z**2) / inner * E), 0.0)
    k = np.sqrt(np.maximum(m, 1e-12))
    near_axis = MU0 * radius**2 * rho / (4 * (radius**2 + z**2) ** 1.5)
    a = np.where(m > 1e-6, MU0 / (np.pi * k) * np.sqrt(radius / off) * ((1 - m / 2) * K - E), near_axis)
    return br, bz, a


def _winding(rho, z, radius, half):
    """`_ring`; sarımın içinde (telden < `half`) akım kesite düzgün dağılır: B merkeze doğru sıfıra iner, A sonlu ve sürekli kalır."""
    offset = np.where(np.hypot(rho - radius, z) < 1e-9, 1e-9, rho - radius)
    edge = half / np.hypot(offset, z)
    shrink = np.minimum(1 / edge, 1)
    br, bz, a = _ring(radius + offset / shrink, z / shrink, radius)
    opposite = _ring(radius - offset * edge, -z * edge, radius)[2]
    inside = (a + opposite) / 2 + shrink * (a - opposite) / 2 + MU0 / (4 * np.pi) * (1 - shrink**2)
    return br * shrink, bz * shrink, np.where(shrink < 1, inside, a)


def coil_field(cabinet: dict, k: int, placement: str, points) -> tuple[np.ndarray, np.ndarray]:
    """Bobin `k` (0–6, `cabinet.json` sırası), 1 A: kedi noktalarında (B tesla, A tesla·metre), kedi bileşenleriyle."""
    coil = cabinet["coils"][k]
    n = "xyz".index(coil["axis"])
    u, w = (n + 1) % 3, (n + 2) % 3
    d = (to_cabinet(placement, points) - np.array(coil["center"], float)) / 1000
    rho = np.hypot(d[..., u], d[..., w])
    ring = _winding(rho, d[..., n], cabinet["radius"] / 1000, cabinet["halfHeight"] / 1000)
    br, bz, a = (coil["sign"] * cabinet["turns"] * v for v in ring)
    cos, sin = (d[..., i] / np.maximum(rho, 1e-12) for i in (u, w))
    B, A = np.empty_like(d), np.zeros_like(d)
    B[..., n], B[..., u], B[..., w] = bz, br * cos, br * sin
    A[..., u], A[..., w] = -a * sin, a * cos
    return vector_to_cat(placement, B), vector_to_cat(placement, A)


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
