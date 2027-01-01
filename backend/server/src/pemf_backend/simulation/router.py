# Author: mertaygn, cglrgrkn
"""Simülasyon hesabı uçları: `/api/simulation/…` (2.4.5, Y812). Hepsi KİMLİKLİ — kimliksiz `/simulator` statik kökünün altında DEĞİL.

  * `GET / DELETE /elmer`, `POST / DELETE /elmer/download` — Elmer'in durumu, indir, vazgeç, kaldır (`elmer_package.py`).
  * `POST /cat-runs` — hocanın kedi kesiti hesabı (Elmer); `POST /own-cat-runs` — ölçüsü yazılan kedide yedi bobinin elektrik alanı (Elmer istemez).
  * `GET / DELETE /cat-runs/{id}`, `GET /cat-runs/{id}/result` — ikisinin ortak sırası (`cat_runs.py`).
Karta / seansa / veritabanına dokunmaz, port açmaz. Hata yanıtı `{"detail": <istek dilinde metin>}` + `X-PEMF-Neden: <kod>`.
D5: POST uçları yalnız `application/json` isteğini yürütür (başka sayfadan ön-uçuşsuz istek indirme ya da hesap başlatamaz).
"""

from __future__ import annotations

from pathlib import Path as FilePath
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from fastapi.responses import JSONResponse

from pemf_backend.common import translate as ceviri
from pemf_backend.common.package_paths import DEMA_DIST
from pemf_backend.common.path_utils import packaged_resource_path
from pemf_backend.security.module_gate import access_required
from pemf_backend.simulation import cat_field, own_cat
from pemf_backend.simulation.cat_runs import DONE, CatRuns, QueueFull
from pemf_backend.simulation.elmer_package import PackageError, package

router = APIRouter(prefix="/api/simulation", tags=["simulation"])
_RunId = Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")]


def _ai_pro_active() -> bool:
    """Hesap ACİL DURDUR'u ve kart haberleşmesini geciktirmiyor (30-12 ölçümü, iki çekirdekte de), bu yüzden olağan seansta serbest.
    AI Pro'da kapalı: konum ölçümünün süre sınırı var, yetişmezse seans duraklar."""
    from pemf_backend.api import ai_router as ai

    return bool(ai._ai_loop_active or ai._ai_hazirlik_active or ai._ai_pro_surus_muhru() is not None)


def cat_mesh() -> FilePath | None:
    """Kedinin hazır ağı: Simülasyon sayfasının paketinde, alan dosyasının yanında durur."""
    path = packaged_resource_path(DEMA_DIST) / "unit-fields" / own_cat.MESH_FILE
    return path if path.is_file() else None


runs = CatRuns(package.verified_solver, _ai_pro_active, mesh=cat_mesh)


def close() -> None:
    """Sunucu kapanışı: süren çözücü öldürülür, geçici klasörü silinir."""
    runs.close()


def _error(status: int, reason: str) -> HTTPException:
    return HTTPException(status, ceviri.t(f"simulasyon.neden.{reason}"), headers={"X-PEMF-Neden": reason})


def _message(reason: str) -> str:
    return ceviri.t(f"simulasyon.neden.{reason}") if reason else ""


def _package_state() -> dict:
    state = package.status()
    blocked = "seans" if _ai_pro_active() else ""
    return {**state, "ileti": _message(state["neden"]), "hesap": blocked, "hesap_ileti": _message(blocked)}


def _run_state(run_id: str) -> dict:
    state = runs.status(run_id)
    if state is None:
        raise _error(404, "hesap_yok")
    return {**state, "ileti": _message(state["neden"])}


@router.get("/elmer")
def elmer_state() -> dict:
    return _package_state()


@router.post("/elmer/download", status_code=202)
def elmer_download(request: Request):
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "application/json")
    try:
        started = package.start()
    except PackageError as e:
        raise _error(409, e.reason) from e
    except OSError as e:
        raise _error(409, "acilamadi") from e
    return JSONResponse(_package_state(), 202 if started else 200)


@router.delete("/elmer/download")
def elmer_cancel() -> dict:
    package.cancel()
    return _package_state()


@router.delete("/elmer")
def elmer_remove() -> dict:
    if runs.busy():
        raise _error(409, "hesap_suruyor")
    try:
        package.remove()
    except OSError as e:
        raise _error(409, "silinemedi") from e
    return _package_state()


@router.post(
    "/cat-runs",
    status_code=202,
    dependencies=[Depends(access_required(module="simulasyon", permission="simulation.run"))],
)
def run_start(body: dict[str, Any]) -> dict:
    try:
        settings = cat_field.cat_settings(body)
    except ValueError as e:
        raise _error(422, "olcu") from e
    if not package.installed():
        raise _error(409, "elmer_yok")
    if _ai_pro_active():
        raise _error(409, "seans")
    try:
        run_id = runs.start(settings)
    except QueueFull as e:
        raise _error(409, "sira_dolu") from e
    return _run_state(run_id)


@router.post(
    "/own-cat-runs",
    status_code=202,
    dependencies=[Depends(access_required(module="simulasyon", permission="simulation.run"))],
)
def own_run_start(body: dict[str, Any]) -> dict:
    try:
        shape = own_cat.cat_shape(body)
    except ValueError as e:
        raise _error(422, "bicim") from e
    if cat_mesh() is None:
        raise _error(409, "ag_yok")
    if _ai_pro_active():
        raise _error(409, "seans")
    try:
        run_id = runs.start_own(shape)
    except QueueFull as e:
        raise _error(409, "sira_dolu") from e
    return _run_state(run_id)


@router.get("/cat-runs/{run_id}")
def run_state(run_id: _RunId) -> dict:
    return _run_state(run_id)


@router.get("/cat-runs/{run_id}/result")
def run_result(run_id: _RunId) -> dict:
    state = _run_state(run_id)
    if state["durum"] != DONE:
        raise _error(409, "bitmedi")
    return runs.result(run_id)


@router.delete("/cat-runs/{run_id}")
def run_cancel(run_id: _RunId) -> dict:
    runs.cancel(run_id)
    return _run_state(run_id)
