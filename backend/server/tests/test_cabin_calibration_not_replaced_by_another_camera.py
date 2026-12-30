# -*- coding: utf-8 -*-
"""2.4.5 Y-8: kayıtlı kabin kalibrasyonu, kimliği okunamayan ya da başka bir kameradan KENDİLİĞİNDEN değiştirilmez; değişen her dosya yedeklenir.

🔴 Hazırlık / sürüş / kapı kabin işaretlerini görünce dosyayı kendiliğinden yeniliyordu, kameranın kim olduğuna bakmadan: denemede sanal kamera
gerçek kalibrasyonu ezdi. İşaretten yazılmış dosyanın yedeği de alınmıyordu. ÖLÇÜT: otomatik yollarda dosya bayt bayt kalır + neden söylenir;
operatörün "İşaretleri denetle"si (`ekran`) ve dosya yokken ilk yazım bugünkü gibi. Kabin sentetik, veri kökü test kökü."""

from __future__ import annotations

import os
from pathlib import Path

import numpy as np
import pytest

from pemf_testkit import fixed_plane_scene as sh

CABIN_CAM = {"ad": "Kabin Kamerası", "vidpid": "VID_046D&PID_0825"}
OTHER_CAM = {"ad": "Sanal Kamera", "vidpid": "VID_1BCF&PID_2B8A"}
AUTOMATIC = ["surus", "kapi", "hazirlik", "dogrula"]
_FRAMES: dict = {}


def frame(shift_mm: float = 0.0) -> np.ndarray:
    if shift_mm not in _FRAMES:
        from pemf_ai.cv_common import fixed_plane as sd

        K, D = sh.ic_parametre()
        Kn = sd._yeni_K(K, D, (sh.W, sh.H))
        R, t = sh.poz(kamera_mm=sh.ISARET_KAMERA_MM, egim_deg=sh.ISARET_EGIM_DEG)
        _FRAMES[shift_mm] = sh.ham_kare(
            sh.ciz_isaretli(R, t + np.array([shift_mm, 0.0, 0.0]), Kn, sh.isaret_modeli()), K, D, Kn
        )
    return _FRAMES[shift_mm]


@pytest.fixture
def svc(monkeypatch, tmp_path):
    from pemf_ai.cv_common import image_quality
    from pemf_backend.ai import ai_pro_target
    from pemf_backend.cabin import cabin_marker_pos as kik

    monkeypatch.setattr(ai_pro_target, "duzlem_veri_koku", lambda: tmp_path)
    monkeypatch.setattr(
        image_quality, "kare_karari", lambda _bgr: None
    )  # sentetik zemin dokusuz; kalite bu testin konusu değil
    monkeypatch.setattr(kik, "_denetim_izi", lambda *_a: True)
    kik._aday.clear()
    kik.root = tmp_path
    yield kik
    del kik.root
    kik._aday.clear()
    kik._son.clear()


def run(svc, source, camera, shift=0.0, index=1):
    return svc.guncelle([frame(shift)] * 2, {"indeks": index, "kimlik": camera}, kaynak=source)


def stored(svc) -> bytes:
    return (svc.root / "kabin_kalibrasyonu/duzlem_kalibrasyonu.json").read_bytes()


def backups(svc) -> list:
    return sorted((svc.root / "kabin_kalibrasyonu_yedek").glob("*"))


@pytest.mark.parametrize("source", AUTOMATIC)
@pytest.mark.parametrize(
    "camera, reason", [(None, "kamera_kimliksiz"), ({"ad": "?"}, "kamera_kimliksiz"), (OTHER_CAM, "kamera_farkli")]
)
def test_CRITICAL_another_or_unknown_camera_does_not_replace_the_calibration(svc, source, camera, reason):
    assert run(svc, "ekran", CABIN_CAM)["yazildi"] is True
    before = stored(svc)
    for _ in range(2):  # ikinci uyumlu ölçüm de (aday doğrulaması) yazdırmaz
        s = run(svc, source, camera, shift=30.0)
    assert (s["yazildi"], s["neden"], s["kameraOynadi"]) == (False, reason, False), s
    assert stored(svc) == before and backups(svc) == []
    assert s["eylem"] and svc.son_durum()["eylem"] == s["eylem"]


@pytest.mark.parametrize("source", AUTOMATIC)
def test_CRITICAL_the_same_camera_still_follows_a_move_and_the_old_file_is_backed_up(svc, source):
    assert run(svc, "ekran", CABIN_CAM)["yazildi"] is True
    before = stored(svc)
    s = run(svc, source, dict(CABIN_CAM), shift=30.0, index=0)  # aynı kamera başka sırada (MSMF)
    assert (s["yazildi"], s["kameraOynadi"]) == (True, True), s
    assert stored(svc) != before
    (backup,) = backups(svc)
    assert Path(s["yedek"]) == backup and backup.name.endswith("-isaret")
    assert (backup / "duzlem_kalibrasyonu.json").read_bytes() == before and (backup / "duzlem_referans.png").is_file()


def test_the_operator_can_still_replace_it_and_it_is_backed_up(svc):
    run(svc, "ekran", CABIN_CAM)
    before = stored(svc)
    assert run(svc, "ekran", OTHER_CAM, shift=30.0)["yazildi"] is True
    assert (backups(svc)[0] / "duzlem_kalibrasyonu.json").read_bytes() == before


def test_two_backups_in_the_same_second_do_not_overwrite_each_other(svc, monkeypatch):
    monkeypatch.setattr(svc.time, "strftime", lambda *_a: "20261230-120000")
    old = []
    for shift in (0.0, 30.0, 60.0):
        assert run(svc, "ekran", CABIN_CAM, shift=shift)["yazildi"] is True
        old.append(stored(svc))
    assert [b.name for b in backups(svc)] == ["20261230-120000-isaret", "20261230-120000-isaret_2"]
    assert [(b / "duzlem_kalibrasyonu.json").read_bytes() for b in backups(svc)] == old[:2]


def test_the_first_calibration_is_still_written_by_itself(svc):
    s = run(svc, "hazirlik", None)
    assert s["yazildi"] is True and "yedek" not in s and backups(svc) == []


@pytest.mark.parametrize("index, written", [(1, True), (0, False)])
def test_an_old_file_without_a_camera_name_goes_by_the_index_like_the_drive_gate(svc, index, written):
    run(svc, "ekran", None, index=1)
    assert run(svc, "surus", CABIN_CAM, shift=30.0, index=index)["yazildi"] is written


@pytest.mark.parametrize("camera, written", [(CABIN_CAM, True), (None, False)])
def test_a_damaged_file_is_renewed_only_from_a_known_camera(svc, camera, written):
    folder = svc.root / "kabin_kalibrasyonu"
    folder.mkdir()
    (folder / "duzlem_kalibrasyonu.json").write_bytes(b"{bozuk")
    assert run(svc, "kapi", camera)["yazildi"] is written
    assert [b.name.endswith("-elle") for b in backups(svc)] == ([True] if written else [])
    assert written or stored(svc) == b"{bozuk"


def test_only_the_last_marker_backups_are_kept_and_the_manual_one_never_goes(svc, monkeypatch, caplog):
    root = svc.root / "kabin_kalibrasyonu_yedek"
    for i in range(svc.AZAMI_ISARET_YEDEGI + 3):
        d = root / f"2026010{i // 10}-00000{i % 10}-isaret"
        d.mkdir(parents=True)
        os.utime(d, (1000 + i, 1000 + i))
    (root / "20250101-000000-elle").mkdir()
    svc._eski_isaret_yedeklerini_sil(svc.root)
    left = [b.name for b in backups(svc)]
    assert len(left) == svc.AZAMI_ISARET_YEDEGI + 1 and left[0] == "20250101-000000-elle"
    assert "20260100-000002-isaret" not in left and "20260100-000003-isaret" in left

    def locked(_p):
        raise PermissionError("kilitli")

    (root / "20991231-000000-isaret").mkdir()
    monkeypatch.setattr(svc.shutil, "rmtree", locked)
    svc._eski_isaret_yedeklerini_sil(svc.root)  # silinemeyen yedek yazımı düşürmez
    assert "silinemedi" in caplog.text


@pytest.mark.parametrize("lang, word", [("tr", "değiştirilmedi"), ("en", "not changed")])
def test_the_unknown_camera_reason_says_what_to_do_in_both_languages(svc, lang, word):
    from pemf_backend.common import translate as ceviri

    token = ceviri.istek_dili_var.set(lang)
    try:
        assert word in svc.eylem_metni("kamera_kimliksiz")
        assert svc.eylem_metni("kamera_farkli") == ceviri.t("ai.pemf.kapi.kameraFarkli")
    finally:
        ceviri.istek_dili_var.reset(token)
