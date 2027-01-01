# Author: mertaygn, cglrgrkn
"""Kedinin gmsh ağı ve ağda nokta bulma (vtk). Çözücü ürünün modülüdür: `pemf_backend.simulation.induced_field`.

Tam A-V Elmer çözümüyle (`elmer_check.py`) ve CST ile karşılaştırılır.
"""

from __future__ import annotations

import numpy as np
from cat_model import cat_solid
from pemf_backend.simulation import induced_field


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


class Body(induced_field.Body):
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
