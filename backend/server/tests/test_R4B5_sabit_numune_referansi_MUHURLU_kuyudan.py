# -*- coding: utf-8 -*-
"""R4-B.5 (2.4.2 R4 mercek B, ORTA; 15-12 seans #65'in kökü) — sabit numune REFERANSI mühürlü kuyunun GÖRÜLDÜĞÜ kareden kurulur.

ÖLÇÜLEN (R4 sondası `B_sonda/test_r4b_referans_kilidi.py`, gerçek `localize` + ODAK planı + model): koşulsuz petri seansı, kip KUYUCUK,
hedef C3. Seansın İLK oturan karesinde C3 eşik altında (makullik reddi, 20 kuyu) → referans C3'süz kuruldu; sonraki 5 karede 24 / 24
kuyu görülse de plan REFERANSTAN → "C3 yok" → duty 0, 8 sn sonra duraklar. İleti "kuyuyu yeniden seçmeniz gerekmez … Sürdür'e basın"
diyordu; Sürdür referansı bırakmadığı için seans asla sürmüyordu (çözüm yeni seanstı).

SÖZLEŞME: KUYUCUK kipinde referans YALNIZ mühürdeki kuyunun (etiket büyük / küçük harf ve "Kuyu " öneki farkı gözetmeden) görüldüğü
kareden kurulur; o kare gelene dek her kare kendi ızgarasıyla planlanır (sürme kapısı AYNEN — kuyu yoksa engel, duty 0) → C3 görülen
ilk karede referans kurulur, seans sürer (ileti doğru olur). TÜM PETRİ kipi ve hedef etiketi boş ayar AYNEN (ilk oturan kare referans).
Referans kurulduktan sonra C3'ü görmeyen ama örtüşen kare yine referanstan planlanır (OTB T-8 AYNEN).
"""

from __future__ import annotations

import os
import shutil

from pemf_testkit import kok
from pemf_testkit.ortak import TE16_TE6_izgara_DOGRULANMADI_gercek_neden_ve_surus_BASLAMADI as T
from pemf_testkit.petri_plaka_aparati import plaka_adaylari

KOK = str(kok())


def _gercek_plan(tmp_path, monkeypatch):
    """ODAK alan kalibrasyonu (depodaki r1d v13) + çift yönlü kip — `_odak_predict` GERÇEK plan + model."""
    from pemf_backend.ai import ai_pro_hedef as hedef

    d = tmp_path / "kabin_kalibrasyonu"
    d.mkdir()
    shutil.copyfile(
        os.path.join(KOK, "backend", "server", "tests", "veri", "odak_kalibrasyon_r1d_v13.json"),
        d / "alan_kalibrasyonu.json",
    )
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: str(tmp_path))
    monkeypatch.setattr(hedef, "surus_kipi_maskesi", lambda: 0x60)
    return hedef


def _tur(hedef, s, n):
    out = []
    for _ in range(n):
        r = s.localize(T.KARE, 0)
        D, _P, _e = hedef._odak_predict(s, r[1], r[2], r[3], 0)
        out.append((bool(r[0]), round(max(D), 3), (s.son_odak_engel or {}).get("engel")))
    return out


def test_KRITIK_C3suz_ILK_kareden_REFERANS_kurulmaz_sonraki_TAM_kareler_SURULUR(tmp_path, monkeypatch):
    hedef = _gercek_plan(tmp_path, monkeypatch)
    kareler = [(T._c3siz(), [T.UYARI_MAKULLIK], T._plaus(False, 7))] + [(plaka_adaylari(), [], T._plaus(True, 22))] * 5
    s = T._saglayici(kareler)
    hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu C3")
    ilk = _tur(hedef, s, 1)
    assert ilk[0][1] == 0 and s._sabit_izgara is None, f"C3'süz kare referans OLMAMALI (sürülmez de): {ilk}"
    sonra = _tur(hedef, s, 5)
    assert all(d > 0 and e is None for _ok, d, e in sonra), (
        f"C3 görülen 5 karede de SÜRÜLMELİ (24 / 24 doğrulanmış): {sonra}"
    )
    assert any(k["etiket"] == "C3" for k in s._sabit_izgara), "referans C3'ün göründüğü kareden kurulmalı"


def test_KRITIK_dogrulanmis_C3suz_kare_de_referans_OLMAZ_C3_gelince_kurulur_ve_C3suz_ORTUSEN_kare_referanstan_SURER(
    tmp_path, monkeypatch
):
    hedef = _gercek_plan(tmp_path, monkeypatch)
    kareler = [
        (T._c3siz(), [], T._plaus(True, 20)),
        (plaka_adaylari(), [], T._plaus(True, 22)),
        (T._c3siz(), [], T._plaus(True, 20)),
    ]
    s = T._saglayici(kareler)
    hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu C3")
    sonuc = _tur(hedef, s, 3)
    # 1. kare: ızgara doğrulandı, C3 yok → kendi planı engelli (kuyuYok — "yeniden seçin" burada DOĞRU), referans yok
    assert sonuc[0][1] == 0 and sonuc[0][2] == "kuyuYok", sonuc
    # 2. kare: C3 görüldü → referans + sürüş · 3. kare: C3 eşik altında ama plaka yerinde → plan REFERANSTAN (OTB T-8 AYNEN) → sürer
    assert sonuc[1][1] > 0 and sonuc[2][1] > 0, sonuc


def test_KRITIK_etiket_BUYUK_kucuk_ve_bosluk_farki_kuyuyu_GORULMEDI_saymaz():
    from pemf_backend.ai import ai_pro_hedef as hedef

    s = T._saglayici([])
    hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu c3 ")
    assert s._muhurlu_kuyu_gorunuyor({"odak_adaylar": [{"etiket": " C3"}]}) is True
    assert s._muhurlu_kuyu_gorunuyor({"odak_adaylar": [{"etiket": "C4"}, {"etiket": None}]}) is False


def test_KARSIT_TUM_PETRI_ve_hedefsiz_ayar_ILK_oturan_kare_REFERANS_AYNEN():
    from pemf_backend.ai import ai_pro_hedef as hedef

    for kip, etiket in (("TUM_PETRI", "Kuyu C3"), ("KUYUCUK", "")):
        s = T._saglayici([(T._c3siz(), [], T._plaus(True, 20))])
        hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": kip}, etiket)
        assert s._muhurlu_kuyu_gorunuyor({"odak_adaylar": []}) is True
        s.localize(T.KARE, 0)
        assert s._sabit_izgara is not None and len(s._sabit_izgara) == 20, (kip, etiket)
