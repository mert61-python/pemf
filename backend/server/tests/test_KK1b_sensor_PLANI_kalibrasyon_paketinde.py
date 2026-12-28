# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KK1b (istem 65, sahip Y341-5) — FK tezgâh planı `sensor_noktalari.json` KABİN KALİBRASYON PAKETİNDE (isteğe bağlı üye).

SÖZLEŞME: plan kalibrasyon DEĞİL, plan dosyasıdır (`pemf_backend.cabin.sensor_konumu.HAZIR_DOSYA` — ad / klasör TEK kaynak). Veri kökünde varsa
Dışa aktar paketine BAYT BAYT girer + künyede ad / boyut / sha256; yoksa künyede hiç anılmaz (paket KK1 biçimiyle birebir, yine geçerli).
İçe aktar KK1'in denetimlerini AYNEN uygular (zip güvenliği, boyut, sha256) + planı ÜRÜNÜN okuyucusuyla (`hazir_noktalar`, kopya mantık
YOK) doğrular: kullanılabilir nokta yoksa / bozuksa TÜM paket REDDEDİLİR (diske tek bayt yazılmaz). Yazım KK1'in yedek + yarıda kalırsa
eski hâl yolundan. Plansız paket hedefteki mevcut planı SİLMEZ. Klinik yedeği (.pemfbak) kalibrasyonu taşıyınca plan da "hedefte yoksa
yaz" kuralıyla taşınır. Dışa aktarmada ürünün okuyamadığı (boş / bozuk) plan pakete ALINMAZ (künyede `var: false, gecersiz: true`) —
kaynakta zaten "plan yok" gibi davranan bir dosya kalibrasyon taşımasını kilitlemesin. Sahte EN ALT katta: veri kökü testin geçici dizini."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from pemf_testkit.ortak.KK1_kabin_kalibrasyon_PAKETI_ve_KIMLIK import KART_A, _kunye, _tam, _zip

PLAN = {
    "kaynak": "kedi_b3.py plan",
    "noktalar": [
        {
            "ad": {"tr": "Kedi orta · karaciğer", "en": "Cat middle · liver"},
            "sol_cm": 28.2,
            "on_cm": 20.0,
            "yukseklik_cm": 7.25,
        },
        {"ad": "Kedi baş", "sol_cm": 13, "on_cm": 24.8, "yukseklik_cm": 7.25},
        {"ad": {"tr": "aralık dışı"}, "sol_cm": 120, "on_cm": 1, "yukseklik_cm": 1},
    ],
}
PLAN_AD = "sensor_noktalari.json"


def _pk():
    from pemf_backend.cabin import kabin_kalibrasyon_paketi

    return kabin_kalibrasyon_paketi


def _plan_yaz(kok: Path, veri=None) -> bytes:
    d = kok / "kabin_kalibrasyonu"
    d.mkdir(parents=True, exist_ok=True)
    ham = veri if isinstance(veri, bytes) else json.dumps(veri or PLAN, ensure_ascii=False, indent=1).encode("utf-8")
    (d / PLAN_AD).write_bytes(ham)
    return ham


def _sha(v: bytes) -> str:
    return hashlib.sha256(v).hexdigest()


# ── ad tek kaynak ────────────────────────────────────────────────────────────────────────────────────────────────────
def test_plan_adi_ve_klasoru_SENSOR_KONUMU_okuyucusundan_TEK_kaynak(tmp_path):
    from pemf_backend.cabin import sensor_konumu as sk

    pk = _pk()
    assert pk.plan_adi() == sk.HAZIR_DOSYA[-1] == PLAN_AD
    assert Path(tmp_path, *sk.HAZIR_DOSYA).parent == pk.klasor(tmp_path)  # plan kalibrasyonla AYNI klasörde
    assert pk.paket_uyeleri() == (*pk.dosya_adlari(), PLAN_AD)
    assert PLAN_AD not in pk.dosya_adlari()  # plan kalibrasyon SAYILMAZ (boş kök / "kalibrasyon var mı" kararları)


# ── dışa aktarma ─────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_PLANLI_paket_plan_BAYT_BAYT_kunyede_sha_ve_GIDIS_DONUS(tmp_path):
    from pemf_backend.cabin import sensor_konumu as sk

    pk = _pk()
    a, b = tmp_path / "a", tmp_path / "b"
    kaynak = _tam(a)
    plan = _plan_yaz(a)
    ham, kunye = pk.paket_olustur(a, kabin_kimligi=KART_A, uygulama_surumu="1.9.54", zaman="2026-11-27T11:00:00")
    z = zipfile.ZipFile(io.BytesIO(ham))
    assert all(i.compress_type == zipfile.ZIP_STORED for i in z.infolist())
    assert z.read(PLAN_AD) == plan  # BAYT BAYT
    g = {x["ad"]: x for x in kunye["dosyalar"]}
    assert g[PLAN_AD]["var"] is True and g[PLAN_AD]["boyut"] == len(plan) and g[PLAN_AD]["sha256"] == _sha(plan)
    assert [x["ad"] for x in kunye["dosyalar"]] == [*kaynak, PLAN_AD]
    _k, dosyalar, ozet = pk.incele(b, ham, KART_A)
    assert ozet["plan"] == {"var": True, "noktaSayisi": 2}  # ürünün okuyucusu: aralık dışı nokta atlanır (kaynakta da)
    assert dosyalar[PLAN_AD] == plan and ozet["degismeyecek"] == []
    assert {d["ad"]: d["mevcutVar"] for d in ozet["dosyalar"]}[PLAN_AD] is False
    assert not (b / "kabin_kalibrasyonu").exists()  # inceleme diske YAZMAZ
    pk.yaz(b, dosyalar, {"surum": 1, "kart": KART_A, "onaylar": []})
    assert (b / "kabin_kalibrasyonu" / PLAN_AD).read_bytes() == plan
    assert sk.hazir_noktalar(b) == sk.hazir_noktalar(a) and len(sk.hazir_noktalar(b)) == 2


def test_PLANSIZ_paket_KK1_BICIMI_ile_birebir_ve_gecerli(tmp_path):
    pk = _pk()
    kaynak = _tam(tmp_path / "a")
    ham, kunye = pk.paket_olustur(tmp_path / "a", kabin_kimligi=None, uygulama_surumu="1.9.54")
    assert PLAN_AD not in zipfile.ZipFile(io.BytesIO(ham)).namelist()
    assert [x["ad"] for x in kunye["dosyalar"]] == list(kaynak) == list(pk.dosya_adlari())  # plan künyede ANILMAZ
    _k, _d, ozet = pk.incele(tmp_path / "b", ham, None)
    assert ozet["plan"] == {"var": False}
    elle = _zip(list(kaynak.items()), _kunye(kaynak))  # KK1'in ürettiği biçim
    assert set(pk.paket_coz(elle)[1]) == set(kaynak)


def test_disa_aktarmada_OKUNAMAYAN_plan_pakete_GIRMEZ_kalibrasyon_yine_tasinir(tmp_path, caplog):
    pk = _pk()
    a = tmp_path / "a"
    kaynak = _tam(a)
    for bozuk in (b"{bozuk", json.dumps({"noktalar": []}).encode()):
        _plan_yaz(a, bozuk)
        with caplog.at_level("WARNING"):
            ham, kunye = pk.paket_olustur(a, kabin_kimligi=None, uygulama_surumu="1.9.54")
        assert PLAN_AD not in zipfile.ZipFile(io.BytesIO(ham)).namelist()
        assert {x["ad"]: x for x in kunye["dosyalar"]}[PLAN_AD] == {"ad": PLAN_AD, "var": False, "gecersiz": True}
        assert set(pk.incele(tmp_path / "b", ham, None)[1]) == set(kaynak)  # paket içe aktarılabilir
        assert "sensör planı" in caplog.text
        caplog.clear()


def test_yalniz_PLAN_kalibrasyon_YOK_paket_olusmaz_ve_REDDEDILIR(tmp_path):
    pk = _pk()
    plan = _plan_yaz(tmp_path / "a")
    with pytest.raises(pk.PaketHatasi) as e:
        pk.paket_olustur(tmp_path / "a", kabin_kimligi=None, uygulama_surumu="1.9.54")
    assert e.value.kod == "bos"
    tek = {PLAN_AD: plan}
    with pytest.raises(pk.PaketHatasi) as e:
        pk.paket_coz(_zip(list(tek.items()), _kunye(tek)))
    assert e.value.kod == "bos"


# ── içe aktarma: {planlı, plansız, bozuk plan, plan sha'sı değişmiş} ────────────────────────────────────────────────
@pytest.mark.parametrize(
    "bozuk",
    [
        b"{bozuk json",
        b"\xff\xfe\x00{}",  # UTF-8 değil
        b"\xef\xbb\xbf" + json.dumps(PLAN).encode(),  # BOM'lu — ürünün okuyucusu (utf-8) okuyamaz
        json.dumps([PLAN]).encode(),  # nesne değil
        json.dumps({"noktalar": "x"}).encode(),
        json.dumps({"noktalar": []}).encode(),  # kullanılabilir nokta yok
        json.dumps(
            {"noktalar": [{"ad": {"tr": "aralık dışı"}, "sol_cm": 120, "on_cm": 1, "yukseklik_cm": 1}]}
        ).encode(),
    ],
)
def test_KRITIK_BOZUK_plan_TUM_paketi_REDDEDER_hicbir_sey_yazilmaz(tmp_path, bozuk):
    pk = _pk()
    kaynak = _tam(tmp_path / "a")
    hedef = tmp_path / "hedef"
    eski_plan = _plan_yaz(hedef)
    dosyalar = {**kaynak, PLAN_AD: bozuk}
    ham = _zip(list(dosyalar.items()), _kunye(dosyalar))  # sha'lar DOĞRU — yalnız içerik bozuk
    assert set(pk.paket_coz(ham)[1]) == set(dosyalar)
    with pytest.raises(pk.PaketHatasi) as e:
        pk.incele(hedef, ham, None)
    assert (e.value.kod, e.value.neden) == ("planGecersiz", PLAN_AD)
    k = hedef / "kabin_kalibrasyonu"
    assert sorted(p.name for p in k.iterdir()) == [PLAN_AD] and (k / PLAN_AD).read_bytes() == eski_plan
    assert not any(p.name.startswith(".kk-ice-") for p in hedef.iterdir())


def test_KRITIK_plan_SHA_degismis_TEK_BAYT_ve_boyut_REDDEDILIR(tmp_path):
    pk = _pk()
    a = tmp_path / "a"
    kaynak = _tam(a)
    plan = _plan_yaz(a)
    ham, kunye = pk.paket_olustur(a, kabin_kimligi=None, uygulama_surumu="1.9.54")
    i = plan.find(b"28.2")
    degismis = plan[:i] + b"29.2" + plan[i + 4 :]  # geçerli JSON, geçerli nokta — yalnız sha tutmaz
    dosyalar = {**kaynak, PLAN_AD: degismis}
    with pytest.raises(pk.PaketHatasi) as e:
        pk.paket_coz(_zip(list(dosyalar.items()), kunye))
    assert (e.value.kod, e.value.neden) == ("bozuk", PLAN_AD)
    with pytest.raises(pk.PaketHatasi) as e:
        pk.paket_coz(_zip(list({**kaynak, PLAN_AD: plan + b" "}.items()), kunye))
    assert (e.value.kod, e.value.neden) == ("bozuk", PLAN_AD)
    plansiz_kunye = {**kunye, "dosyalar": [g for g in kunye["dosyalar"] if g["ad"] != PLAN_AD]}
    with pytest.raises(pk.PaketHatasi) as e:  # künyede anılmayan plan = paket değiştirilmiş
        pk.paket_coz(_zip(list({**kaynak, PLAN_AD: plan}.items()), plansiz_kunye))
    assert (e.value.kod, e.value.neden) == ("fazlaDosya", PLAN_AD)
    with pytest.raises(pk.PaketHatasi) as e:  # künye planı anıyor ama zip'te yok
        pk.paket_coz(_zip(list(kaynak.items()), kunye))
    assert (e.value.kod, e.value.neden) == ("eksikDosya", PLAN_AD)


def test_KRITIK_PLANSIZ_paket_hedefteki_PLANI_SILMEZ_planli_paket_YEDEKLEYIP_yazar(tmp_path):
    pk = _pk()
    hedef = tmp_path / "hedef"
    _tam(hedef)
    eski_plan = _plan_yaz(hedef, {"noktalar": [{"ad": "eski", "sol_cm": 1, "on_cm": 2, "yukseklik_cm": 3}]})
    eski = pk.mevcut_dosyalar(hedef)
    assert eski[PLAN_AD] == eski_plan
    k = hedef / "kabin_kalibrasyonu"
    # plansız paket → plan "değişmeyecek" ve yerinde kalır
    plansiz = tmp_path / "plansiz"
    _tam(plansiz)
    ham, _ = pk.paket_olustur(plansiz, kabin_kimligi=None, uygulama_surumu="1.9.54")
    _k, dosyalar, ozet = pk.incele(hedef, ham, None)
    assert ozet["degismeyecek"] == [PLAN_AD] and ozet["plan"] == {"var": False}
    pk.yaz(hedef, dosyalar, {"surum": 1, "kart": None, "onaylar": []})
    assert (k / PLAN_AD).read_bytes() == eski_plan
    # planlı paket → önce YEDEK (eski plan dahil), sonra yazım
    planli = tmp_path / "planli"
    _tam(planli)
    yeni_plan = _plan_yaz(planli)
    ham, _ = pk.paket_olustur(planli, kabin_kimligi=None, uygulama_surumu="1.9.54")
    _k, dosyalar, ozet = pk.incele(hedef, ham, None)
    assert {d["ad"]: (d["mevcutVar"], d["mevcutAyni"]) for d in ozet["dosyalar"]}[PLAN_AD] == (True, False)
    sonuc = pk.yaz(hedef, dosyalar, {"surum": 1, "kart": None, "onaylar": []})
    assert (Path(sonuc["yedek"]) / PLAN_AD).read_bytes() == eski_plan
    assert (k / PLAN_AD).read_bytes() == yeni_plan and PLAN_AD in sonuc["yazilan"]


def test_KRITIK_YARIDA_KESILEN_yazimda_ESKI_PLAN_geri_gelir(tmp_path, monkeypatch):
    pk = _pk()
    hedef = tmp_path / "hedef"
    _tam(hedef)
    eski_plan = _plan_yaz(hedef, {"noktalar": [{"ad": "eski", "sol_cm": 1, "on_cm": 2, "yukseklik_cm": 3}]})
    eski = pk.mevcut_dosyalar(hedef)
    planli = tmp_path / "planli"
    _tam(planli)
    _plan_yaz(planli)
    ham, _ = pk.paket_olustur(planli, kabin_kimligi=None, uygulama_surumu="1.9.54")
    _k, dosyalar, _o = pk.incele(hedef, ham, None)
    gercek = pk._degistir

    yerine_konan: list[str] = []

    def kes(kaynak, hedef_yol):  # plan YERİNE KONDUKTAN sonra son dosyada (kimlik) disk doldu
        if hedef_yol.endswith(pk.KIMLIK_DOSYASI):
            raise OSError("disk doldu")
        gercek(kaynak, hedef_yol)
        yerine_konan.append(Path(hedef_yol).name)

    monkeypatch.setattr(pk, "_degistir", kes)
    with pytest.raises(pk.PaketHatasi) as e:
        pk.yaz(hedef, dosyalar, {"surum": 1, "kart": None, "onaylar": []})
    assert e.value.kod == "yazilamadi" and PLAN_AD in yerine_konan
    assert pk.mevcut_dosyalar(hedef) == eski and eski[PLAN_AD] == eski_plan  # plan DAHİL eski hâl


# ── klinik veri yedeği (.pemfbak): plan "hedefte yoksa yaz" ─────────────────────────────────────────────────────────
def test_KRITIK_veri_yedegi_PLANI_da_tasir_HEDEFTE_YOKSA_yazar(tmp_path):
    pk = _pk()
    a = tmp_path / "a"
    kaynak = _tam(a)
    plan = _plan_yaz(a)
    bolum = pk.yedek_bolumu(a)
    assert bolum["dosyaSayisi"] == 4
    # (1) boş bilgisayar → kalibrasyon + plan
    h1 = tmp_path / "h1"
    assert pk.yedekten_yukle(h1, bolum)["durum"] == "yuklendi"
    assert pk.mevcut_dosyalar(h1) == {**kaynak, PLAN_AD: plan}
    # (2) kalibrasyon yok, plan VAR → kalibrasyon yazılır, hedefteki plan DOKUNULMAZ
    h2 = tmp_path / "h2"
    yerel = _plan_yaz(h2, {"noktalar": [{"ad": "yerel", "sol_cm": 1, "on_cm": 2, "yukseklik_cm": 3}]})
    assert pk.yedekten_yukle(h2, bolum)["durum"] == "yuklendi"
    assert pk.mevcut_dosyalar(h2) == {**kaynak, PLAN_AD: yerel}
    # (3) kalibrasyon VAR, plan yok → bölüm bütünüyle atlanır (KK1 kuralı: kalibrasyonlu bilgisayara yedekten yazılmaz)
    h3 = tmp_path / "h3"
    yerel_kal = _tam(h3)
    assert pk.yedekten_yukle(h3, bolum)["durum"] == "atlandi"
    assert pk.mevcut_dosyalar(h3) == yerel_kal
    # (4) yalnız plan olan bilgisayar "kalibrasyonlu" SAYILMAZ (2 ile aynı yol)
    assert pk.mevcut_dosyalar(h2, pk.dosya_adlari()) == kaynak


def test_veri_yedeginde_BOZUK_plan_bolumu_butunuyle_GECERSIZ_eylem_metniyle(tmp_path):
    pk = _pk()
    kaynak = _tam(tmp_path / "a")
    dosyalar = {**kaynak, PLAN_AD: b"{bozuk"}
    b64 = base64.b64encode(_zip(list(dosyalar.items()), _kunye(dosyalar))).decode()
    s = pk.yedekten_yukle(tmp_path / "h", {"paketB64": b64})
    assert s["durum"] == "gecersiz" and "sensör ölçüm planı" in s["mesaj"] and PLAN_AD in s["mesaj"]
    assert not (tmp_path / "h" / "kabin_kalibrasyonu" / "alan_kalibrasyonu.json").exists()


# ── uçlar: özet + EYLEM söyleyen hata (TR + EN) ──────────────────────────────────────────────────────────────────────
@pytest.fixture()
def uc(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_hedef as hedef
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    pk = _pk()
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")
    kok = tmp_path / "veri"
    kok.mkdir()
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: kok)

    class _DB:
        def record_session_event(self, sid, olay, payload=None, severity="info"):
            return None

    monkeypatch.setattr(apis, "_get_treatment_db", lambda: _DB())
    monkeypatch.setattr(pk, "bagli_kart_kimligi", lambda: None)
    air._ai_loop_active = False
    yield {"c": TestClient(apis.app), "kok": kok, "tmp": tmp_path}
    air._ai_loop_active = False


def test_uc_PLANLI_paket_ozeti_ve_ice_aktarma_BOZUK_plan_EYLEM_iki_dilde(uc):
    c, kok = uc["c"], uc["kok"]
    kaynak_kok = uc["tmp"] / "kaynak"
    kaynak = _tam(kaynak_kok)
    plan = _plan_yaz(kaynak_kok)
    ham, _ = _pk().paket_olustur(kaynak_kok, kabin_kimligi=None, uygulama_surumu="1.9.54")
    b64 = base64.b64encode(ham).decode()
    r = c.post("/api/ai/pro/kalibrasyon/paket/incele", json={"paketB64": b64})
    assert r.status_code == 200, r.text
    assert r.json()["ozet"]["plan"] == {"var": True, "noktaSayisi": 2}
    bozuk = {**kaynak, PLAN_AD: b"[]"}
    b64b = base64.b64encode(_zip(list(bozuk.items()), _kunye(bozuk))).decode()
    for dil, metin in (
        ("tr", "Paketteki sensör ölçüm planı (sensor_noktalari.json) bozuk"),
        ("en", "The sensor measurement plan in the package (sensor_noktalari.json) is damaged"),
    ):
        r = c.post(
            "/api/ai/pro/kalibrasyon/paket/ice-aktar",
            json={"paketB64": b64b, "onay": True},
            headers={"X-PEMF-Dil": dil},
        )
        assert r.status_code == 422 and r.json()["detail"]["kod"] == "planGecersiz", r.text
        assert metin in r.json()["detail"]["mesaj"]
    assert not (kok / "kabin_kalibrasyonu").exists()
    r = c.post("/api/ai/pro/kalibrasyon/paket/ice-aktar", json={"paketB64": b64, "onay": True})
    assert r.status_code == 200, r.text
    assert (kok / "kabin_kalibrasyonu" / PLAN_AD).read_bytes() == plan
