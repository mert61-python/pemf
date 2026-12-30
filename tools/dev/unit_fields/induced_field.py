# Author: mertaygn, cglrgrkn
"""Kedinin içindeki indüklenen elektrik alanı: ikinci derece dörtyüzlü sonlu eleman, yalnız kedi ağında.

Doku zayıf iletkendir (ω μ0 σ L² ~ 1e-6): içindeki akım bobinin vektör potansiyelini değiştirmez. Bu yüzden A bobinden kapalı biçimle gelir,
bilinmeyen yalnız φ'dir:

    E = −jω e,   e = A + ∇φ,   div e = 0 (düzgün iletkenlik),   e·n = 0 (deriden akım çıkmaz)

`e` frekanstan ve iletkenlikten bağımsızdır (düzgün doku). Tam A-V Elmer çözümüyle (`elmer_check.py`) ve CST ile karşılaştırılır.
"""

from __future__ import annotations

import numpy as np
from cat_model import cat_solid
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import cg

EDGES = np.array([(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)])
RULE = np.full((4, 4), 0.1381966011250105)  # ikinci derece, dört nokta
np.fill_diagonal(RULE, 0.5854101966249685)


def mesh_cat(cat: dict, body: float, surface: float) -> tuple[np.ndarray, np.ndarray]:
    """(düğümler mm, dörtyüzlüler); `surface` deride, `body` içeride kenar uzunluğu."""
    import gmsh

    gmsh.initialize()
    for name, value in (("General.Terminal", 0), ("General.NumThreads", 1)):
        gmsh.option.setNumber(name, value)
    cat_solid(gmsh, cat)
    gmsh.model.occ.synchronize()
    field = gmsh.model.mesh.field
    distance, size = field.add("Distance"), field.add("MathEval")
    field.setNumbers(distance, "SurfacesList", [tag for _, tag in gmsh.model.getEntities(2)])
    field.setNumber(distance, "Sampling", 60)
    field.setString(size, "F", f"min({body}, {surface} + 0.3 * F{distance})")
    field.setAsBackgroundMesh(size)
    options = {
        "MeshSizeExtendFromBoundary": 0,
        "MeshSizeFromPoints": 0,
        "MeshSizeFromCurvature": 0,
        "Algorithm": 6,
        "Optimize": 1,
    }
    for name, value in options.items():
        gmsh.option.setNumber(f"Mesh.{name}", value)
    gmsh.model.mesh.generate(3)
    tags, xyz, _ = gmsh.model.mesh.getNodes()
    index = np.zeros(int(tags.max()) + 1, np.int64)
    index[tags] = np.arange(len(tags))
    used, tets = np.unique(index[np.concatenate(gmsh.model.mesh.getElements(3)[2])], return_inverse=True)
    gmsh.finalize()
    return xyz.reshape(-1, 3)[used], tets.reshape(-1, 4)


class Body:
    def __init__(self, nodes_mm: np.ndarray, tets: np.ndarray):
        self.nodes, self.tets = nodes_mm / 1000, tets
        q = self.nodes[tets]
        jacobian = q[:, 1:] - q[:, :1]
        inverse = np.linalg.inv(jacobian)
        self.volume = np.abs(np.linalg.det(jacobian)) / 6
        #: köşe ağırlıklarının gradyanı [dörtyüzlü, köşe, 3]
        self.slope = np.concatenate([-inverse.sum(2)[:, None], np.swapaxes(inverse, 1, 2)], 1)
        edges, where = np.unique(np.sort(tets[:, EDGES].reshape(-1, 2), 1), axis=0, return_inverse=True)
        self.dofs = np.concatenate([tets, len(nodes_mm) + where.reshape(-1, 6)], 1)
        self.count = len(nodes_mm) + len(edges)
        self.quadrature_mm = np.einsum("ql,tlc->tqc", RULE, q) * 1000
        stiffness = np.zeros((len(tets), 10, 10))
        for weights in RULE:
            G = self._gradients(np.broadcast_to(weights, (len(tets), 4)))
            stiffness += np.einsum("tic,tjc->tij", G, G) * (self.volume / 4)[:, None, None]
        rows, columns = self.dofs.repeat(10, 1).ravel(), np.tile(self.dofs, (1, 10)).ravel()
        self.matrix = coo_matrix((stiffness.ravel(), (rows, columns)), (self.count,) * 2).tocsr()

    def _gradients(self, weights, cells=slice(None)):
        """On ikinci derece şekil işlevinin gradyanı [dörtyüzlü, 10, 3]."""
        g, (i, j) = self.slope[cells], EDGES.T
        return np.concatenate(
            [(4 * weights - 1)[..., None] * g, 4 * (weights[:, i, None] * g[:, j] + weights[:, j, None] * g[:, i])], 1
        )

    def solve(self, A: np.ndarray) -> np.ndarray:
        """A: `quadrature_mm` noktalarında [dörtyüzlü, 4, 3] → φ."""
        load = np.zeros(self.count)
        for i, weights in enumerate(RULE):
            G = self._gradients(np.broadcast_to(weights, (len(self.tets), 4)))
            np.add.at(load, self.dofs, -np.einsum("tic,tc->ti", G, A[:, i]) * (self.volume / 4)[:, None])
        phi, failed = cg(self.matrix, load - load.mean(), rtol=1e-9, maxiter=5000, M=diags(1 / self.matrix.diagonal()))
        if failed:
            raise ArithmeticError("φ yakınsamadı")
        return phi

    def locate(self, points_mm) -> tuple[np.ndarray, np.ndarray]:
        """Noktanın dörtyüzlüsü ve köşe ağırlıkları; yüzlü derinin az dışında kalan nokta en yakın yere çekilir (`moved_mm`)."""
        import vtk
        from vtk.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray

        grid, points, cells = vtk.vtkUnstructuredGrid(), vtk.vtkPoints(), vtk.vtkCellArray()
        points.SetData(numpy_to_vtk(self.nodes, deep=True))
        cells.SetData(4, numpy_to_vtkIdTypeArray(self.tets.ravel().astype(np.int64), deep=True))
        grid.SetPoints(points)
        grid.SetCells(vtk.VTK_TETRA, cells)
        locator = vtk.vtkStaticCellLocator()
        locator.SetDataSet(grid)
        locator.BuildLocator()
        wanted = np.asarray(points_mm, float) / 1000
        found, near = np.empty(len(wanted), np.int64), np.empty_like(wanted)
        cell, sub, distance, spot, number = (
            vtk.vtkGenericCell(),
            vtk.reference(0),
            vtk.reference(0.0),
            [0.0] * 3,
            vtk.reference(0),
        )
        for i, point in enumerate(wanted):
            locator.FindClosestPoint(point, spot, cell, number, sub, distance)
            found[i], near[i] = number.get(), spot
        self.moved_mm = np.linalg.norm(near - wanted, axis=1) * 1000
        weights = np.einsum("tvc,tc->tv", self.slope[found], near - self.nodes[self.tets[found, 0]])
        weights[:, 0] += 1
        return found, weights

    def gradient(self, phi, found, weights) -> np.ndarray:
        return np.einsum("tic,ti->tc", self._gradients(weights, found), phi[self.dofs[found]])
