# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DT (istem 100 · Y440) — Kontrol akışları UÇTAN UCA: kullanıcının girdiği değer → HTTP gövdesi → KARTA giden BAYTLAR.

SAHİP (05-12): "yüzde 100 testli olduğu halde kontrol tabındaki o bug nasıl oldu test yakalamıyor mu bobinlerin değerlerinin
karta gitmediğini". KT1'in kök nedeni: Başlat kart değerlerini HİÇ okumuyordu; testler "kod ne yapıyor"a göre yazılmıştı.

ORTAK SÖZLEŞME: `frontend/ui/src/screens/__tests__/__fixtures__/behavior/<akış>.json` — jest yarısı (`DT-ControlScreen-davranis-
sozlesmesi.test.tsx`) ekrana GİRDİ'yi yazar ve gönderilen gövdenin `istek.govde`ye eşit olduğunu; bu dosya AYNI gövdenin GERÇEK
uçtan geçip karta `kart` alanlarıyla yazıldığını sınar. Beklenen değerler kullanıcı gözüyle (sahip kararları), koddan DEĞİL.

SAHTE EN ALT KATTA (`tools/testkit/src/pemf_testkit/sim_board.py`): yalnız pyserial `Serial` (COM10) + port listesi + ESP UDP soketi + 1883 broker
sondası (ESP kapalı — ürün varsayılanı; gerçek `_mqtt_publish` ağa çıkmaz) + HardwareController saati (bobin son tarihi için ileri sarılır). Uç, HC (keep-alive açık), HeadlessCore HWSender / okuyucu, seri
taşıma (el sıkışma + doğrulama yoklaması) ve firmware aynası (simülatörün kendi kodu) GERÇEK.
"""

from __future__ import annotations

import time
import types

import pytest

from pemf_testkit.sim_board import (
    acik_kosular,
    bekle,
    bilinmeyen_alanlar,
    calisan_bobinler,
    dt_ortami,
    gecis_dogru,
    gonder,
    ilk_calisan,
    paket_alanlari,
    paket_farki,
    sozlesme,
    sozlesme_isteklerini_gonder,
    yanit_uyar,
)


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    with dt_ortami(monkeypatch, tmp_path) as o:
        yield o


# ── Akış 2 · "🎛 Bobin Ayarlarıyla Başlat" (Y395 KT1 · Y402 KT1b) ───────────────────────────────────────────────────────


def test_DT_akis2_sozlesme_govdesinin_HER_alani_ucta_tanimli():
    from pemf_backend.api import api_server as api

    s = sozlesme("startWithCoilSettings")
    assert bilinmeyen_alanlar(api.SessionStartPayload, s["istek"]["govde"]) == [], (
        "arayüzün gönderdiği alan sunucu modelinde YOK → sunucu onu SESSİZCE yok sayar (bobin değerleri karta gitmez — KT1 sınıfı)"
    )


def test_DT_akis2_bobin_ayarlariyla_baslat_7_FARKLI_deger_karta_AYNEN_ve_AYNI_anda(ortam):
    o = ortam
    s = sozlesme("startWithCoilSettings")
    t0, r = gonder(o, s)
    assert r.status_code == 200 and r.json().get("status") == "success", r.text[:300]
    ilk = ilk_calisan(o, t0)
    assert paket_farki(ilk, s["kart"]) == [], (
        "karta giden İLK çalıştırma paketi kullanıcının kartlara yazdığı değerler DEĞİL (ya da bobinler aynı anda başlamadı)"
    )
    # Keep-alive tazelemeleri de AYNI değerleri taşır (toplu satıra / varsayılana dönmez).
    assert bekle(lambda: len(o.kart.calisan_paketler(t0)) >= 3, 3.0), "keep-alive tazelemesi gelmedi"
    for p in o.kart.calisan_paketler(t0)[:3]:
        assert paket_farki(p, s["kart"]) == [], "keep-alive paketi kart değerlerini taşımıyor"
    # Kart paketi KABUL etti (NACK yok) ve seans süresi = en uzun bobin.
    assert o.kart.yanitlar("-> STM_NACK", t0) == [], o.kart.yanitlar("-> STM_NACK", t0)
    assert o.kart.yanitlar("-> STM_OK", t0), "kart paketi onaylamadı (ACK yok)"
    aktif = o.c.get("/api/session/active").json()
    assert aktif.get("duration_minutes") == s["seans"]["sure_dk"], aktif
    assert aktif.get("baslatma_turu") == s["seans"]["baslatma_turu"], aktif


def test_DT_akis2_suresi_dolan_bobin_KENDI_aninda_durur_otekiler_KESINTISIZ_surer(ortam):
    o = ortam
    s = sozlesme("startWithCoilSettings")
    sureler = {b["bobin"]: b["sure_dk"] for b in s["kart"]["bobinler"]}
    t0, r = gonder(o, s)
    assert r.status_code == 200, r.text[:300]
    ilk_calisan(o, t0)
    sira = sorted(sureler, key=lambda b: sureler[b])  # en kısa süreli bobin önce durur
    for i, bobin in enumerate(sira[:3]):
        o.ileri[0] = sureler[bobin] * 60 + 1  # o bobinin süresi doldu (saat ileri)
        t = time.monotonic()
        beklenen_calisan = sorted(sira[i + 1 :])
        assert bekle(lambda: any(calisan_bobinler(p) == beklenen_calisan for p in o.kart.cozulmus(t)), 3.0), (
            f"{sureler[bobin]} dk dolunca karta giden paketlerde çalışan bobinler "
            f"{[calisan_bobinler(p) for p in o.kart.cozulmus(t)][-3:]} — beklenen {beklenen_calisan} (bobin {bobin} kendi anında "
            "durmalı, ötekiler sürmeli)"
        )
        son = [p for p in o.kart.cozulmus(t) if calisan_bobinler(p) == beklenen_calisan][0]
        g = paket_alanlari(son)
        for b in beklenen_calisan:
            k = next(x for x in s["kart"]["bobinler"] if x["bobin"] == b)
            assert (g[b][0], g[b][1], g[b][2]) == (
                pytest.approx(k["frekans_hz"]),
                pytest.approx(k["duty_yuzde"]),
                pytest.approx(k["faz_derece"]),
            ), f"bobin {bobin} durunca bobin {b} değeri değişti"


# ── Akış 1 · "▶ Toplu Başlat" (Y402 KT1b) ──────────────────────────────────────────────────────────────────────────────


def test_DT_akis1_toplu_baslat_HEPSI_ust_satirla_karta_gider(ortam):
    from pemf_backend.api import api_server as api

    o = ortam
    s = sozlesme("bulkStart")
    assert bilinmeyen_alanlar(api.SessionStartPayload, s["istek"]["govde"]) == []
    t0, r = gonder(o, s)
    assert r.status_code == 200 and r.json().get("status") == "success", r.text[:300]
    assert paket_farki(ilk_calisan(o, t0), s["kart"]) == [], "Toplu Başlat: kartın aldığı değer üst satır DEĞİL"
    aktif = o.c.get("/api/session/active").json()
    assert (aktif.get("baslatma_turu"), aktif.get("duration_minutes")) == (
        s["seans"]["baslatma_turu"],
        s["seans"]["sure_dk"],
    )
    # Tıbbi kayıt = karta giden doz: her bobinin açık koşu kaydı üst satırın değeri (mutant P04: kayda yarım duty yazılıyordu).
    beklenen_kayit = {k["bobin"]: (k["frekans_hz"], k["duty_yuzde"], k["faz_derece"]) for k in s["kart"]["bobinler"]}
    assert bekle(lambda: len(acik_kosular(o.db)) == len(beklenen_kayit), 2.0), acik_kosular(o.db)
    assert {b: tuple(round(x, 4) for x in v) for b, v in acik_kosular(o.db).items()} == beklenen_kayit, (
        "Toplu Başlat koşu kayıtları karta giden değer DEĞİL (geçmiş / PDF bu kayıttan okunur)"
    )


# ── Akış 3 · "🔄 Parametreleri Uygula" (Y395 · Y402 · A-05 · KT1d S-BI.2) ─────────────────────────────────────────────────


def test_DT_akis3_sozlesme_govdeleri_ucta_tanimli():
    from pemf_backend.api import api_server as api
    from pemf_backend.api import session_router as sr

    s = sozlesme("applyParameters")
    model = {"/coil/batch": api.BatchCoilPayload, "/session/parametre_guncelle": sr.ParametreGuncellePayload}
    for i in s["istekler"]:
        assert bilinmeyen_alanlar(model[i["yol"]], i["govde"]) == [], i["yol"]


def test_DT_akis3_parametreleri_uygula_0Hz_bobin_DURUR_oteki_YENI_degerle_karta_gider(ortam):
    o = ortam
    on = sozlesme("startWithCoilSettings")
    s = sozlesme("applyParameters")
    t_bas, r = gonder(o, on)
    assert r.status_code == 200, r.text[:300]
    ilk_calisan(o, t_bas)
    aktif = o.c.get("/api/session/active").json()
    assert {k: aktif.get(k) for k in s["aktif_seans"]} == s["aktif_seans"], (
        "ekranın okuduğu aktif seans yanıtı sözleşmedeki gibi değil (arayüz yarısı bu yanıtla Uygula kaynağını seçer)"
    )
    bobin_yaniti = None
    t0 = time.monotonic()
    for i in s["istekler"]:
        r = o.c.post("/api" + i["yol"], json=i["govde"])
        assert r.status_code == 200, (i["yol"], r.text[:300])
        beklenen = s["yanitlar"][i["yol"]]
        if i["yol"] == "/coil/batch":
            bobin_yaniti = r.json()
            assert bobin_yaniti == beklenen, (
                f"/coil/batch GERÇEK yanıtı sözleşmeden farklı: {bobin_yaniti} — arayüz 'bobin durduruldu' / 'güncellenemedi' "
                "kararını bu yanıttan verir"
            )
        else:
            assert {k: r.json().get(k) for k in beklenen} == beklenen, r.text[:300]
    assert bobin_yaniti is not None
    gecis_dogru(o, t0, on["kart"], s["kart"])
    acik = acik_kosular(o.db)
    for b in s["kayit"]["kapanan_bobinler"]:
        assert b not in acik, f"bobin {b} durdu ama koşu kaydı AÇIK kaldı (kayıt sürüyor gösterir — BI-A3)"
    beklenen_acik = {
        k["bobin"]: (k["frekans_hz"], k["duty_yuzde"], k["faz_derece"]) for k in s["kayit"]["acik_kosular"]
    }
    assert {b: tuple(round(x, 4) for x in v) for b, v in acik.items()} == beklenen_acik, (
        "açık koşu kayıtları karta giden değerler değil (tıbbi kayıt = uygulanan doz)"
    )


# ── Akış 10 · "⏹ Durdur" (Y63 · KT1b · D182) ─────────────────────────────────────────────────────────────────────────


def test_DT_akis10_durdur_HEPSINI_ayni_anda_keser_kart_bir_daha_SURULMEZ_kayit_kapanir(ortam):
    from pemf_backend.api import api_server as api

    o = ortam
    on = sozlesme("startWithCoilSettings")
    s = sozlesme("stop")
    assert bilinmeyen_alanlar(api.BatchCoilPayload, s["istekler"][1]["govde"]) == []
    t_bas, r = gonder(o, on)
    assert r.status_code == 200, r.text[:300]
    ilk_calisan(o, t_bas)
    aktif = o.c.get("/api/session/active").json()
    assert {k: aktif.get(k) for k in s["aktif_seans"]} == s["aktif_seans"], aktif
    t0 = time.monotonic()
    sozlesme_isteklerini_gonder(o, s)
    # ANINDA (≤ 0,5 sn) bütün bobinler durur; arada her bobin ya eski değerinde ya durmuş; durmuş bobin bir daha sürülmez.
    gecis_dogru(o, t0, on["kart"], s["kart"], sure=0.5)
    assert len(acik_kosular(o.db)) == s["kayit"]["acik_kosu"], "Durdur'dan sonra koşu kaydı açık kaldı"
    assert bool(o.c.get("/api/session/active").json().get("is_active")) is s["kayit"]["aktif_seans"]


# ── Akış 11 · bobin kartından tekil Başlat / Durdur ──────────────────────────────────────────────────────────────────────


def test_DT_akis11_bobin_karti_YALNIZ_o_bobini_kendi_degeriyle_surer_ve_durdurur(ortam):
    from pemf_backend.api import api_server as api

    o = ortam
    s = sozlesme("coilCardSingle")
    for adim in ("baslat", "durdur"):
        assert bilinmeyen_alanlar(api.CoilControlPayload, s[adim]["istek"]["govde"]) == [], adim
    t0 = time.monotonic()
    yanit_uyar(
        o.c.post("/api" + s["baslat"]["istek"]["yol"], json=s["baslat"]["istek"]["govde"]),
        s["baslat"]["yanit"],
        "baslat",
    )
    assert paket_farki(ilk_calisan(o, t0), s["baslat"]["kart"]) == [], (
        "bobin kartı Başlat: karta giden değer kart değil"
    )
    t1 = time.monotonic()
    yanit_uyar(
        o.c.post("/api" + s["durdur"]["istek"]["yol"], json=s["durdur"]["istek"]["govde"]),
        s["durdur"]["yanit"],
        "durdur",
    )
    gecis_dogru(o, t1, s["baslat"]["kart"], s["durdur"]["kart"], sure=0.5)


# ── Akış 6 · ⚡ Sürüş Kipi (TY2 / Y424 · A-65 · TY2b) ────────────────────────────────────────────────────────────────────


def test_DT_akis6_surus_kipi_ILK_baslat_paketinde_karta_gider_kartin_ETKIN_kipi_ekranda_seansta_KILITLI(ortam):
    import re

    from pemf_backend.api import api_server as api

    o = ortam
    s = sozlesme("driveMode")
    on = sozlesme(s["baslat"])
    canli = {c["id"]: c for c in o.c.get("/api/dashboard-snapshot").json().get("coils", [])}
    for b in s["canli_bobinler"]:
        assert canli[b["id"]].get("bipolarYetenek") is b["bipolarYetenek"], (
            f"bobin {b['id']}: sunucunun bildirdiği bipolar yeteneği {canli[b['id']].get('bipolarYetenek')!r} — seçici bunu okur (A-65)"
        )
    for i in s["istekler"]:
        assert bilinmeyen_alanlar(api.SurusKipiPayload, i["govde"]) == []
        yanit_uyar(o.c.post("/api" + i["yol"], json=i["govde"]), i["yanit"], i["yol"])
    t0, r = gonder(o, on)
    assert r.status_code == 200, r.text[:300]
    ilk = ilk_calisan(o, t0)
    istek_bitleri = [b for b in range(1, 8) if (ilk[5] >> (b - 1)) & 1]
    for b in s["kart"]["istek_tek_yonlu"]:
        assert b in istek_bitleri, (
            f"İLK Başlat paketinde bobin {b} tek yönlü İSTENMEDİ (kip alanı {ilk[5]}) — seçim karta gitmedi"
        )
    assert paket_farki(ilk, {**on["kart"], "kip_istegi": ilk[5]}) == [], "kip seçimi bobin değerlerini bozdu"
    assert bekle(lambda: o.kart.yanitlar("-> STM_OK", t0), 2.0)
    k = re.search(r"\sK=(\d+)", o.kart.yanitlar("-> STM_OK", t0)[0])
    assert k and int(k.group(1)) == s["kart"]["kip_etkin"], (
        f"kartın ETKİN kipi {k and k.group(1)} — beklenen {s['kart']['kip_etkin']}"
    )
    assert bekle(
        lambda: (
            sorted(
                c["id"]
                for c in o.c.get("/api/dashboard-snapshot").json().get("coils", [])
                if c.get("id", 9) <= 7 and c.get("unipolar") is True
            )
            == s["kart"]["etkin_tek_yonlu"]
        ),
        2.0,
    ), "ekranın okuduğu canlı durumda tek yönlü bobinler kartın ETKİN kipi değil"
    r = o.c.post("/api" + s["istekler"][0]["yol"], json=s["istekler"][0]["govde"])
    assert r.status_code == s["seans_kilidi"]["durum"], (
        "seans sürerken sürüş kipi değişmemeli",
        r.status_code,
        r.text[:200],
    )


# ── Akış 7 · SEANS KAYDI → GEÇMİŞ / AYRINTI / PDF (Y395 · Y402 · Y411 · BI-A3 / A5) ───────────────────────────────────────


def _sira(degerler) -> dict:
    """Bobin → karta / kayda SIRAYLA giren farklı değerler listesi (art arda aynısı tek sayılır)."""
    sira: dict = {}
    for bobin, deger in degerler:
        s = sira.setdefault(bobin, [])
        if not s or s[-1] != deger:
            s.append(deger)
    return sira


def _karta_giden_sira(o, t0: float) -> dict:
    """Karta GERÇEKTEN giden (duty > 0) bobin başına değer sırası — (Hz, duty %, faz °) tam sayıya yuvarlı."""
    return _sira(
        (b, [round(f), round(d), round(ph)])
        for p in o.kart.cozulmus(t0)
        for b, (f, d, ph, _t) in ((k, v) for k, v in paket_alanlari(p).items() if isinstance(k, int))
        if d > 0
    )


def _seans_kaydi_zinciri(o) -> tuple[float, dict]:
    """Bobin Ayarlarıyla Başlat → Parametreleri Uygula → Durdur (sözleşme gövdeleriyle, GERÇEK uçlar). Döner: (t0, sözleşme)."""
    s = sozlesme("sessionLog")
    on, uyg, dur = (sozlesme(a) for a in s["on_kosul"])
    t0, r = gonder(o, on)
    assert r.status_code == 200, r.text[:300]
    ilk_calisan(o, t0)
    time.sleep(0.3)
    for i in uyg["istekler"]:
        assert o.c.post("/api" + i["yol"], json=i["govde"]).status_code == 200, i["yol"]
    gecis_dogru(o, time.monotonic() - 0.5, on["kart"], uyg["kart"], sure=1.5)
    sozlesme_isteklerini_gonder(o, dur)
    assert bekle(lambda: not o.c.get("/api/session/active").json().get("is_active"), 3.0)
    return t0, s


def _pdf_metni(o, sid, yol: str | None = None) -> list[str]:
    import fitz

    r = o.c.get(yol or f"/api/history/export_pdf?session_ids={sid}")
    assert r.status_code == 200 and r.headers.get("content-type") == "application/pdf", (r.status_code, r.text[:200])
    with fitz.open(stream=r.content, filetype="pdf") as doc:
        return [s.strip() for sayfa in doc for s in sayfa.get_text().split("\n") if s.strip()]


def test_DT_akis7_gecmis_AYRINTI_ve_PDF_KARTA_GIDEN_degerleri_gosterir(ortam):
    from pemf_backend.common import translate as ceviri

    o = ortam
    t0, s = _seans_kaydi_zinciri(o)
    beklenen = {int(k): v for k, v in s["surulen"].items() if not k.startswith("_")}
    assert _karta_giden_sira(o, t0) == beklenen, (
        "karta giden değerler kullanıcının girdikleri değil (sözleşmenin ön koşulu)"
    )
    # Geçmiş LİSTESİ satırı (rozet + aralık ekranın gösterdiği alanlar).
    liste = o.c.get("/api" + s["liste"]["yol"]).json()
    assert len(liste) == 1, liste
    for k in s["liste"]["karsilastirilan"]:
        assert liste[0].get(k) == s["liste"]["yanit"][0][k], f"geçmiş satırı '{k}': {liste[0].get(k)!r}"
    # AYRINTI: seans alanları + bobin koşuları = karta giden.
    d = o.c.get("/api" + s["ayrinti"]["yol"]).json()
    for k in s["ayrinti"]["karsilastirilan"]:
        assert d["session"].get(k) == s["ayrinti"]["yanit"]["session"][k], f"ayrıntı '{k}': {d['session'].get(k)!r}"
    kosu = _sira(
        (r["coil_id"], [round(r["frequency_hz"]), round(r["duty_percent"]), round(r["phase"])])
        for r in d["coil_runs"]
        if (r.get("duration_seconds") or 0) > 0
    )
    assert kosu == beklenen, f"ayrıntıdaki bobin koşuları karta giden değerler DEĞİL: {kosu}"
    assert all(r["frequency_hz"] > 1 and r["duty_percent"] > 0 for r in d["coil_runs"]), (
        "kayıtta sürülmemiş 0 / 1 Hz koşusu"
    )
    # PDF (GERÇEK export_pdf → metin): başlatma türü, aralık, koşu tablosu = karta giden (Hz, duty).
    t = _pdf_metni(o, liste[0]["id"])
    i = t.index(ceviri.t("pdf.seans.baslatma"))
    assert t[i + 1] == ceviri.t(s["pdf"]["baslatma"]), t[i : i + 2]
    j = t.index(ceviri.t("pdf.seans.bobinAyari"))
    assert t[j + 1] == s["pdf"]["aralik_metni"], t[j : j + 2]
    bas = t.index(ceviri.t("pdf.seans.maksSic")) + 1
    son = next(n for n in range(bas, len(t)) if not t[n].isdigit() and n % 8 == bas % 8)
    satirlar = [t[n : n + 8] for n in range(bas, son, 8)]
    pdf_kosu = _sira((int(r[0]), [int(r[3]), int(r[4])]) for r in satirlar)
    assert pdf_kosu == {b: [v[:2] for v in deg] for b, deg in beklenen.items()}, f"PDF koşu tablosu: {pdf_kosu}"


def test_DT_akis7_DT_K2_gecmis_CSV_seans_ve_hasta_PDF_Frekans_alani_KARTA_GIDEN_bobin_frekanslari(ortam):
    """DT-K2 (DT2 kusuru, DT3 düzeltmesi): "Bobin Ayarlarıyla Başlat"ta üst satırın frekansı (60 Hz) HİÇBİR bobine gitmez —
    geçmiş kaydı, seans CSV'si, seans PDF'i ve hasta raporu PDF'i "Frekans" alanında onu göstermez; karta giden bobin
    frekanslarının aralığını gösterir (Y395: ekran = kartın aldığı; tıbbi kayıt uygulanan doz)."""
    import csv
    import io
    import re

    from pemf_backend.common import translate as ceviri

    o = ortam
    t0, s = _seans_kaydi_zinciri(o)
    k2 = s["kusur_DT_K2"]
    surulen_hz = {v[0] for deg in _karta_giden_sira(o, t0).values() for v in deg}
    assert k2["surulmemis_frekans_hz"] not in surulen_hz  # sözleşmenin ön koşulu

    def _karta_gitmis(metin: str) -> set:
        return {round(float(x)) for x in re.findall(r"\d+(?:[.,]\d+)?", metin.replace(",", "."))} - surulen_hz

    liste = o.c.get("/api/history/").json()
    f = liste[0].get("frequency_hz")
    assert f is None or round(f) in surulen_hz, f"geçmiş kaydı Frekans {f} Hz — bu değer hiçbir bobine gitmedi"
    # Seans PDF'i: "Frekans" satırı = karta giden bobin frekanslarının aralığı (geçmiş satırıyla AYNI metin).
    t = _pdf_metni(o, liste[0]["id"])
    i = t.index(ceviri.t("pdf.seans.frekans"))
    assert t[i + 1] == k2["frekans_metni"] and not _karta_gitmis(t[i + 1]), f"PDF Frekans satırı {t[i + 1]!r}"
    # Seans CSV'si: "Frekans" sütunu.
    r = o.c.get("/api/history/export_csv")
    assert r.status_code == 200, r.text[:200]
    tablo = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    j = tablo[0].index(ceviri.t("gecmis.csv.frekans"))
    assert tablo[1][j] == k2["csv_frekans"] and not _karta_gitmis(tablo[1][j]), f"CSV Frekans hücresi {tablo[1][j]!r}"
    # Hasta raporu PDF'i: tedavi geçmişi tablosunda bu seansın satırı (Tarih · Süre · Mod · Frekans · Hedef).
    t = _pdf_metni(o, None, f"/api/history/export_patient_pdf?patient_name={liste[0]['patient_name']}")
    h = t.index(ceviri.t("pdf.hasta.frekansHz"))
    from pemf_backend.reports.pdf_report_generator import (
        _tarih_metni,  # UX-077: PDF'te seans günü TEK biçimde ("23.12.2026"), ISO değil
    )

    d = t.index(_tarih_metni(liste[0]["session_date"]), h)
    assert t[d + 3] == k2["hasta_raporu_frekans"] and not _karta_gitmis(t[d + 3]), (
        f"hasta raporu Frekans hücresi {t[d + 3]!r} (satır {t[d : d + 5]})"
    )


def test_DT_akis7_DT_K2_bobinler_AYNI_frekanstaysa_kayit_ve_PDF_O_frekansi_yazar_ust_satiri_DEGIL(ortam):
    """DT-K2 (DT3): "Bobin Ayarlarıyla Başlat"ta yedi kartın frekansı AYNI (100 Hz), üst satır 60 Hz → kartlara 100 Hz gider; kayıt ve
    PDF 'Frekans' 100 Hz (tek değer), 60 Hz DEĞİL — 60 hiçbir bobine gitmedi."""
    import copy

    from pemf_backend.common import translate as ceviri

    o = ortam
    on = sozlesme("startWithCoilSettings")
    govde = copy.deepcopy(on["istek"]["govde"])
    for b in govde["bobin_parametreleri"]:
        b["frequency"] = 100
    assert govde["frequency"] != 100  # üst satır farklı (ön koşul)
    t0 = time.monotonic()
    assert o.c.post("/api" + on["istek"]["yol"], json=govde).status_code == 200
    p = ilk_calisan(o, t0)
    assert {paket_alanlari(p)[b][0] for b in calisan_bobinler(p)} == {100.0}, "kartlara 100 Hz gitmedi (ön koşul)"
    assert o.c.post("/api/session/stop").status_code == 200
    assert bekle(lambda: not o.c.get("/api/session/active").json().get("is_active"), 3.0)
    liste = o.c.get("/api/history/").json()
    assert liste[0]["frequency_hz"] == 100, liste[0]["frequency_hz"]
    t = _pdf_metni(o, liste[0]["id"])
    i = t.index(ceviri.t("pdf.seans.frekans"))
    assert t[i + 1] == "100 Hz", t[i : i + 2]


# ── Akış 8 · 🤖 Otomatik (hedef → literatür önerisi → Başlat) ─────────────────────────────────────────────────────────────


def test_DT_akis8_otomatik_hedef_ONERISI_sozlesmede_ve_baslatma_karta_ONERI_degerleriyle_gider(ortam):
    from pemf_backend.api import api_server as api

    o = ortam
    s = sozlesme("autoStart")
    yanit_uyar(
        o.c.post("/api" + s["oneri"]["istek"]["yol"], json=s["oneri"]["istek"]["govde"]), s["oneri"]["yanit"], "öneri"
    )
    assert bilinmeyen_alanlar(api.SessionStartPayload, s["istek"]["govde"]) == []
    t0, r = gonder(o, s)
    assert r.status_code == 200 and r.json().get("status") == "success", r.text[:300]
    assert paket_farki(ilk_calisan(o, t0), s["kart"]) == [], "Otomatik: karta giden değer ekrandaki öneri değil"
    aktif = o.c.get("/api/session/active").json()
    assert {k: aktif.get(k) for k in s["seans"]} == s["seans"], aktif
