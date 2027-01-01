# Author: mertaygn, cglrgrkn
"""Yedi bobinin kapalı biçim alanı ve kedinin içinde indüklenen elektrik alanı (ikinci derece dörtyüzlü sonlu eleman, yalnız kedi ağında).

Doku zayıf iletkendir (ω μ0 σ L² ~ 1e-6): içindeki akım bobinin vektör potansiyelini değiştirmez. Bu yüzden A bobinden kapalı biçimle gelir,
bilinmeyen yalnız φ'dir:

    E = −jω e,   e = A + ∇φ,   div e = 0 (düzgün iletkenlik),   e·n = 0 (deriden akım çıkmaz)

`e` frekanstan ve iletkenlikten bağımsızdır (düzgün doku). Alan dosyasının üreticisi (`tools/dev/unit_fields/`) ile «Kedimin ölçüsü» hesabı
(`own_cat.py`) aynı kodu kullanır. Kabin: Adnan Kaya, PEMF / DEMA Studio (MIT). Uzunluklar mm, alanlar SI (1 A tepe, `turns` sarım).
"""

from __future__ import annotations

import math

import numpy as np
from scipy.sparse import coo_matrix, csr_matrix, identity, vstack
from scipy.sparse.linalg import splu
from scipy.special import ellipe, ellipk

MU0 = 4e-7 * math.pi
PLACEMENTS = ("frame", "coils")  # Konum 1, Konum 2
EDGES = np.array([(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)])
RULE = np.full((4, 4), 0.1381966011250105)  # ikinci derece, dört nokta
np.fill_diagonal(RULE, 0.5854101966249685)
MAX_STEPS = 200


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
    inside = shrink < 1
    if inside.any():
        offset, edge, s = offset[inside], edge[inside], shrink[inside]
        opposite = _ring(radius - offset * edge, -z[inside] * edge, radius)[2]
        a[inside] = (a[inside] + opposite) / 2 + s * (a[inside] - opposite) / 2 + MU0 / (4 * np.pi) * (1 - s**2)
    return br * shrink, bz * shrink, a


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


class Body:
    """Kedinin ağı ve φ çözücüsü."""

    def __init__(self, nodes_mm: np.ndarray, tets: np.ndarray):
        self.nodes, self.tets = np.asarray(nodes_mm, float) / 1000, np.asarray(tets, np.int64)
        q = self.nodes[self.tets]
        jacobian = q[:, 1:] - q[:, :1]
        inverse = np.linalg.inv(jacobian)
        self.volume = np.abs(np.linalg.det(jacobian)) / 6
        #: köşe ağırlıklarının gradyanı [dörtyüzlü, köşe, 3]
        self.slope = np.concatenate([-inverse.sum(2)[:, None], np.swapaxes(inverse, 1, 2)], 1)
        self.edges, where = np.unique(np.sort(self.tets[:, EDGES].reshape(-1, 2), 1), axis=0, return_inverse=True)
        self.dofs = np.concatenate([self.tets, len(self.nodes) + where.reshape(-1, 6)], 1)
        self.count = len(self.nodes) + len(self.edges)
        self.quadrature_mm = np.einsum("ql,tlc->tqc", RULE, q) * 1000
        self._shapes = [self._gradients(np.broadcast_to(weights, (len(self.tets), 4))) for weights in RULE]
        stiffness = sum(np.einsum("tic,tjc->tij", G, G) for G in self._shapes) * (self.volume / 4)[:, None, None]
        rows, columns = self.dofs.repeat(10, 1).ravel(), np.tile(self.dofs, (1, 10)).ravel()
        self.matrix = coo_matrix((stiffness.ravel(), (rows, columns)), (self.count,) * 2).tocsr()
        self._prepare()

    def _gradients(self, weights, cells=slice(None)):
        """On ikinci derece şekil işlevinin gradyanı [dörtyüzlü, 10, 3]."""
        g, (i, j) = self.slope[cells], EDGES.T
        return np.concatenate(
            [(4 * weights - 1)[..., None] * g, 4 * (weights[:, i, None] * g[:, j] + weights[:, j, None] * g[:, i])], 1
        )

    def _prepare(self) -> None:
        """İki katmanlı ön koşul: ince katmanda (köşe + kenar) Chebyshev yumuşatması, kaba katmanda (yalnız köşeler) doğrudan çözüm.

        Yalnız köşegenle ön koşullanan çözüm aynı ağda 50 kat çok adım atar (690'a karşı 11–14).
        """
        corners, middles = len(self.nodes), len(self.edges)
        half = csr_matrix(
            (np.full(2 * middles, 0.5), (np.arange(middles).repeat(2), self.edges.ravel())), (middles, corners)
        )
        self._spread = vstack([identity(corners, format="csr"), half]).tocsr()
        self._gather = self._spread.T.tocsr()
        coarse = (self._gather @ self.matrix @ self._spread).tocsc()
        # φ bir sabite kadar belirsizdir: çok küçük bir kayma kaba matrisi tekil olmaktan çıkarır.
        coarse = coarse + 1e-9 * coarse.diagonal().max() * identity(corners, format="csc")
        self._coarse = splu(coarse, permc_spec="MMD_AT_PLUS_A", diag_pivot_thresh=0.0, options={"SymmetricMode": True})
        self._scale = 1 / self.matrix.diagonal()[:, None]
        v, top = np.random.default_rng(0).standard_normal((self.count, 1)), 1.0
        for _ in range(20):
            v = self._scale * (self.matrix @ v)
            top = float(np.linalg.norm(v))
            v /= top
        self._band = (1.1 * top, top / 8)

    def _smooth(self, r: np.ndarray) -> np.ndarray:
        high, low = self._band
        theta, delta = (high + low) / 2, (high - low) / 2
        rho = delta / theta
        first = self._scale * r / theta
        after = 1 / (2 * theta / delta - rho)
        return first + after * rho * first + 2 * after / delta * (self._scale * (r - self.matrix @ first))

    def _precondition(self, r: np.ndarray) -> np.ndarray:
        x = self._smooth(r)
        x += self._spread @ self._coarse.solve(np.asarray(self._gather @ (r - self.matrix @ x)))
        return x + self._smooth(r - self.matrix @ x)

    def load(self, A: np.ndarray) -> np.ndarray:
        """A: `quadrature_mm` noktalarında [dörtyüzlü, 4, 3] → denklemin sağ yanı."""
        cells = -sum(np.einsum("tic,tc->ti", G, A[:, i]) for i, G in enumerate(self._shapes))
        load = np.bincount(self.dofs.ravel(), (cells * (self.volume / 4)[:, None]).ravel(), self.count)
        return load - load.mean()

    def solve(self, loads: np.ndarray, tolerance: float = 1e-9) -> np.ndarray:
        """`load` sütunları [bilinmeyen, alan] → φ sütunları (eşlenik gradyan, bütün alanlar birlikte)."""
        x, r = np.zeros_like(loads), loads.copy()
        z = self._precondition(r)
        p, rz = z.copy(), (r * z).sum(0)
        target = tolerance * np.linalg.norm(loads, axis=0)
        for _ in range(MAX_STEPS):
            q = self.matrix @ p
            step = rz / (p * q).sum(0)
            x += step * p
            r -= step * q
            if (np.linalg.norm(r, axis=0) <= target).all():
                return x
            z = self._precondition(r)
            rz, before = (r * z).sum(0), rz
            p = z + rz / before * p
        raise ArithmeticError("φ yakınsamadı")

    def gradient(self, phi, found, weights) -> np.ndarray:
        """φ'nin gradyanı: nokta başına dörtyüzlüsü (`found`) ve köşe ağırlıkları."""
        return np.einsum("tic,ti->tc", self._gradients(weights, found), phi[self.dofs[found]])
