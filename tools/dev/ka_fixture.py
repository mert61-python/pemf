# -*- coding: utf-8 -*-
"""KA (istem 108 / 112) test fikstürü üreticisi — TEST DIŞI geliştirici aracı (testler yalnız ürettiği dosyaları okur).

Tezgâh günü 09-12 `kamera_veri` klasöründen (17 sahne; BENIOKU'da GT profil cm) seçilmiş kareleri `backend/ai/tests/fixtures/ka/` altına
`<sahne>__<dosya>.jpg` adıyla yazar ve `cal_ref.json`ı (kalibrasyon kopyasının iç parametre / boyut / kabin / düzlem / işaret
alanları + KA1'in boş kabin REF pozu) üretir. ÖLÇÜLDÜ (KA1): 1280'e küçültmek ızgara kararını DEĞİŞTİRİR → kareler 1920×1080
kalır; PNG kaynak JPEG q95'e çevrilir (sekiz örnekte karar korundu), JPEG kaynak BAYT BAYT kopyalanır. Kalite fikstürleri
(karanlık / parlak) 960×540 (kalite ölçümü zaten 960 genişlikte).

Kullanım: python tools/dev/ka_fixture.py <kamera_veri klasörü> <ka_ref_poz.json> [--hedef backend/ai/tests/fixtures/ka]
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

#: (sahne, dosya, genişlik) — genişlik None = özgün boyut (1920).
KARELER = (
    ("05_plaka_orta_N", "a_oto_4.png", None),
    ("13_plaka_halkakenari_N", "b_odak_150.png", None),
    ("08_gecis_K_to_N", "akis_0100.jpg", None),
    ("06_plaka_orta_P", "b_odak_150.png", None),
    ("05_plaka_orta_N", "d_donus_04.jpg", None),
    ("09_gecis_N_P_N", "akis_0009.jpg", None),
    ("09_gecis_N_P_N", "akis_0038.jpg", None),
    ("08_gecis_K_to_N", "akis_0042.jpg", None),
    ("07_plaka_orta_K", "a_oto_0.png", 960),
    ("06_plaka_orta_P", "0_acilis_0.jpg", 960),
)

#: cal_ref.json'a kalibrasyon kopyasından alınan alanlar (sır / kimlik yolu YOK; aygıt yolu çıkarılır).
KAL_ALANLARI = (
    "kaynak",
    "surum",
    "kamera",
    "ic_parametre",
    "kabin_ext_cm",
    "plaka",
    "duzlem_y_mm",
    "isaret",
    "gorus_alani",
)


#: Tezgâh klasöründeki Türkçe sahne / kare adı → fikstür dosyası adı (C12: depodaki dosya adları İngilizce).
_FIKSTUR_ADI = (
    ("plaka_orta", "plate_mid"),
    ("plaka_halkakenari", "plate_ringedge"),
    ("gecis", "shift"),
    ("akis", "flow"),
    ("a_oto", "a_auto"),
    ("b_odak", "b_focus"),
    ("d_donus", "d_turn"),
    ("acilis", "start"),
)


def ad(sahne: str, dosya: str) -> str:
    cikti = f"{sahne}__{Path(dosya).stem}.jpg"
    for eski, yeni in _FIKSTUR_ADI:
        cikti = cikti.replace(eski, yeni)
    return cikti


def uret(veri: Path, ref_poz: Path, hedef: Path) -> list[Path]:
    import cv2

    hedef.mkdir(parents=True, exist_ok=True)
    yazilan = []
    for sahne, dosya, genislik in KARELER:
        kaynak = veri / sahne / dosya
        cikti = hedef / ad(sahne, dosya)
        if kaynak.suffix.lower() == ".jpg" and genislik is None:
            shutil.copyfile(kaynak, cikti)
        else:
            bgr = cv2.imread(str(kaynak), cv2.IMREAD_COLOR)
            if bgr is None:
                raise SystemExit(f"okunamadı: {kaynak}")
            if genislik is not None:
                yuk = int(round(bgr.shape[0] * genislik / bgr.shape[1]))
                bgr = cv2.resize(bgr, (genislik, yuk), interpolation=cv2.INTER_AREA)
            ok, tampon = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 95])
            if not ok:
                raise SystemExit(f"kodlanamadı: {kaynak}")
            cikti.write_bytes(tampon.tobytes())
        yazilan.append(cikti)
    kal = json.loads((veri / "kalibrasyon_kopyasi" / "duzlem_kalibrasyonu.json").read_text(encoding="utf-8"))
    ref = json.loads(ref_poz.read_text(encoding="utf-8"))
    d = {a: kal[a] for a in KAL_ALANLARI if a in kal}
    d["kamera"] = {k: v for k, v in d["kamera"].items() if k != "kimlik"}
    d["kayitli_poz"] = {a: kal[a] for a in ("R", "t_mm", "kamera_konumu_mm")}
    d["ref_poz"] = {a: ref["poz"][a] for a in ("R", "t_mm", "kamera_konumu_mm")}
    d["kaynak_bilgi"] = {"ref_poz": ref.get("kaynak"), "kayitli_ile_fark_mm": ref.get("kayitli_ile_fark_mm")}
    yol = hedef / "cal_ref.json"
    yol.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    yazilan.append(yol)
    return yazilan


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("veri", type=Path)
    ap.add_argument("ref_poz", type=Path)
    ap.add_argument(
        "--hedef",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "backend" / "ai" / "tests" / "fixtures" / "ka",
    )
    a = ap.parse_args(argv)
    for p in uret(a.veri, a.ref_poz, a.hedef):
        print(f"{p.stat().st_size:>9} {p.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
