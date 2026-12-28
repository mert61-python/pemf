# -*- coding: utf-8 -*-
"""KA (istem 112) test yardımcısı — `backend/ai/tests/fixtures/ka/` gerçek tezgâh kareleri (09-12 `kamera_veri`, `tools/dev/ka_fixture.py`) ve
kalibrasyon fikstürü (`cal_ref.json`: kalibrasyon kopyasının iç parametre / boyut / kabin / düzlem / işaret alanları + KA1 REF pozu).
Kamera / veri kökü / ProgramData YOK — testler yalnız bu dosyaları okur."""

from __future__ import annotations

import json
from functools import lru_cache

from pemf_testkit import kok

KOK = kok() / "backend" / "ai" / "tests" / "fixtures" / "ka"

#: KA1 ölçümü (REF poz): doğru plaka dörtgenleri (köşe hatası ≤ 5 mm) ve yanlışlar (≥ 16,9 mm).
DOGRU = ("05_plate_mid_N__a_auto_4", "13_plate_ringedge_N__b_focus_150", "08_shift_K_to_N__flow_0100")
YANLIS = ("06_plate_mid_P__b_focus_150", "05_plate_mid_N__d_turn_04", "09_shift_N_P_N__flow_0009")
SICRAMA = ("09_shift_N_P_N__flow_0038", "08_shift_K_to_N__flow_0042")
KARANLIK = "07_plate_mid_K__a_auto_0"
PARLAK = "06_plate_mid_P__0_start_0"


def kare(ad: str):
    import cv2

    bgr = cv2.imread(str(KOK / f"{ad}.jpg"), cv2.IMREAD_COLOR)
    assert bgr is not None, ad
    return bgr


@lru_cache(maxsize=1)
def _kal_ham() -> str:
    return (KOK / "cal_ref.json").read_text(encoding="utf-8")


def kal_ref() -> dict:
    return json.loads(_kal_ham())


def kal_sozlugu(poz: str = "ref") -> dict:
    """`DuzlemHaritasi` / `sd.kaydet` için kalibrasyon sözlüğü — duruş `ref` (KA1 boş kabin REF) ya da `kayitli` (kopyadaki)."""
    d = kal_ref()
    p = d["ref_poz"] if poz == "ref" else d["kayitli_poz"]
    out = {
        k: d[k] for k in ("kaynak", "surum", "kamera", "ic_parametre", "kabin_ext_cm", "plaka", "duzlem_y_mm", "isaret")
    }
    out.update({k: p[k] for k in ("R", "t_mm", "kamera_konumu_mm")})
    return out


def harita(poz: str = "ref"):
    from pemf_ai.cv_common import fixed_plane as sd

    return sd.DuzlemHaritasi(kal_sozlugu(poz))


def intr():
    import numpy as np
    from pemf_ai.cv_common.coord_transform import CameraIntrinsics

    ip = kal_ref()["ic_parametre"]
    k = kal_ref()["kamera"]
    return CameraIntrinsics(
        np.asarray(ip["K"], np.float64).reshape(3, 3),
        np.asarray(ip["D"], np.float64).ravel(),
        (int(k["genislik"]), int(k["yukseklik"])),
        float("nan"),
    )


def duzelt(bgr):
    from pemf_ai.cv_common.coord_transform import undistort_image

    return undistort_image(bgr, intr())
