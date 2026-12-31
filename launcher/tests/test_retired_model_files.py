# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 #56 — başlatıcının ESKİ ÜRÜN DOSYALARI tablosu (`launcher/core/src/retired_models.json`) paket listeleriyle aynı kalır.

Dosya listesi tutulmaya başlamadan önce kurulan bilgisayarlarda, paketlerden çıkarılmış modeller diskte kalıyordu (38 dosya, 816 MB).
Başlatıcı yalnız bu tabloda adı, boyutu ve özeti olan dosyayı siler. İki yönlü kapı:
  · tablodaki dosya bugünkü bir pakette OLAMAZ (olsaydı profil kurulu olmayan bilgisayarda gerekli dosya silinebilirdi),
  · ürünün kayıtlı bir modeli hiçbir pakete girmiyorsa tabloda OLMALI (yoksa eski kopyası sonsuza dek yer kaplar).
Silme kuralının kendisi Rust testlerinde: `model_list.rs::KRITIK_245_56_*`."""

from __future__ import annotations

import ast
import json

from pemf_testkit import kok
from pemf_testkit.shared.each_model_weight_in_one_package_D427 import _mmz

KOK = kok()
CORE = KOK / "launcher" / "core" / "src"


def _retired() -> dict[str, dict]:
    rows = json.loads((CORE / "retired_models.json").read_text(encoding="utf-8"))
    return {r["yol"].removeprefix("ai_models/"): r for r in rows}


def _packaged() -> set[str]:
    mmz = _mmz()
    return {p for table in (mmz.PROFILLER, mmz.PARCALAR) for paths in table.values() for p in paths}


def missing_rows(
    registry: dict[str, dict], off_package: set[str], packaged: set[str], retired: dict[str, dict]
) -> list[str]:
    """Pakette olmayan ürün modelleri içinden tabloda bulunmayan ya da boyutu / özeti farklı olanlar. `odak` setleri tabloya girmez:
    kalibrasyon başına model seti, onları yalnız dosya listesi (`yetimleri_sil`) yönetir."""
    candidates = {p for p in set(registry) | off_package if p not in packaged and not p.startswith("ai_hub/odak/")}
    bad = [p for p in candidates if p not in retired]
    bad += [
        p
        for p in candidates & set(retired) & set(registry)
        if (retired[p]["boyut"], retired[p]["sha256"]) != (registry[p]["bayt"], registry[p]["sha256"])
    ]
    return sorted(bad)


def test_retired_table_has_no_packaged_file():
    clash = sorted(set(_retired()) & _packaged())
    assert not clash, f"bugünkü pakette olan dosya eski dosya tablosunda, başlatıcı onu silebilir: {clash}"
    assert not [p for p in _retired() if "/odak/" in p or not p.startswith("ai_hub/")], "tabloda ürün klasörü dışı yol"


def test_every_off_package_model_is_in_the_retired_table():
    registry = json.loads((KOK / "assets" / "models" / "ai_models_sha256.json").read_text(encoding="utf-8"))["dosyalar"]
    bad = missing_rows(registry, set(_mmz().PAKET_DISI), _packaged(), _retired())
    assert not bad, f"hiçbir pakette olmayan ürün modeli retired_models.json'da yok ya da farklı: {bad}"


def test_missing_rows_catches_absent_changed_and_skips_packaged_and_focus_sets():
    row = {"bayt": 3, "sha256": "aa"}
    registry = {"ai_hub/a/x.onnx": row, "ai_hub/b/y.onnx": row, "ai_hub/c/z.onnx": row, "ai_hub/odak/veri/m.onnx": row}
    retired = {"ai_hub/b/y.onnx": {"boyut": 3, "sha256": "bb"}}
    got = missing_rows(registry, {"ai_hub/d/w.onnx"}, {"ai_hub/c/z.onnx"}, retired)
    assert got == ["ai_hub/a/x.onnx", "ai_hub/b/y.onnx", "ai_hub/d/w.onnx"]


def test_core_model_folder_is_left_alone_while_the_app_runs():
    """Program paketinin içindeki modelin eski kopyası: çalışan arka uç yolunu bellekte tutabilir → başlatıcı onu yalnız kapalıyken siler."""
    tree = ast.parse((KOK / "tools" / "build" / "make_base_zip.py").read_text(encoding="utf-8"))
    core = next(
        ast.literal_eval(n.value)
        for n in tree.body
        if isinstance(n, ast.Assign) and any(getattr(t, "id", "") == "CORE_MODELS" for t in n.targets)
    )
    folders = tuple("ai_models/" + c.split("/_internal/ai_models/")[1] for c in core)
    source = (CORE / "model_list.rs").read_text(encoding="utf-8")
    assert folders == ("ai_models/ai_hub/inference_cat_organ/",), folders
    assert f'const ACIKKEN_DOKUNULMAZ: &str = "{folders[0]}";' in source, (
        "çekirdek model klasörü değişti, başlatıcı kuralı eski"
    )


def test_CRITICAL_update_end_asks_the_new_backend_before_leaving_the_old_core_models_behind():
    """2.4.5: eski kedi organ modelleri (~209 MB) güncelleme biter bitmez silinir. Üç yerde de karar çalışan arka uca sorulur; sabit bir «açık»
    ya hep bekletir ya da 2.4.4'ün kullandığı modeli siler."""
    main = (KOK / "launcher" / "app" / "src" / "main.rs").read_text(encoding="utf-8").replace("\r\n", "\n")
    shell = (KOK / "launcher" / "app" / "src" / "shell.rs").read_text(encoding="utf-8")
    product = main.split("#[cfg(test)]")[0]
    approved = product.split("flow::guncellemeyi_onayla(&root2, &geri);")[1].split("Ok(GuncellemeSonucu::Hazir(")[0]
    assert "eski_dosyalari_sil(&manifest_raw, &root2, backend::eski_kedi_modelini_tutabilir(port));" in approved
    unchanged = product.split("if !geri.bir_sey_yapildi() {")[1].split("return Ok(GuncellemeSonucu::DegisiklikYok);")[0]
    assert "let kullanimda = backend::eski_kedi_modeli_kullanimda(&root2, install::DEFAULT_PORT);" in unchanged
    assert "eski_dosyalari_sil(&manifest_raw, &root2, kullanimda);" in unchanged
    assert "&|| backend::eski_kedi_modeli_kullanimda(&root, install::DEFAULT_PORT)" in shell
