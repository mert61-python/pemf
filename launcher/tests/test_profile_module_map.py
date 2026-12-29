# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""LAUNCHER PROFİL HARİTASI ↔ PAKET LİSTESİ SENKRON — denetim 2026-08-28 #06.

ÖLÇÜLEN ARIZA. `launcher/core/src/install.rs::infer_profiles_from_disk`, `ai_models` altındaki
BİRİNCİ seviye dizin adını profil sanıyordu. Gerçek sevk düzeni ise
`ai_models/ai_hub/<modül>/...` (make_model_zip.py her girdiyi `f"ai_models/{rel}"` yazar ve
`rel` daima `ai_hub/` ile başlar; yayındaki `vet.zip` merkezî dizininde doğrulandı).

Sonuç: gerçek bir kurulumda çıkarım `["ai_hub"]` dönüyordu ve `repair()`
`UnknownProfile { profile: "ai_hub" }` ile İNDİRME BAŞLAMADAN düşüyordu. Kullanıcı "Onar"a
basınca "eski kurulum algılandı (1 profil)" ardından *"'ai_hub' profili manifest'te yok"*
görüyordu — bozuk model paketi olan klinik Onar'la kurtarılamıyordu.

⚠️ 2026-08-04 P3 düzeltmesinin kapısı bu hatayı GÖREMİYORDU: fixture'ı `ai_models/home/` diye
ELLE uyduruyordu — üretimde hiç oluşmayan bir düzen. Kapı, arıza canlıyken yeşil kalıyordu.

Bu dosya Rust tarafındaki `PROFIL_MODULLERI` tablosunun `tools/build/make_model_zip.py`'deki
paket listeleriyle senkron kalmasını sağlar: yeni bir AI modülü bir profile eklenip Rust tablosu
güncellenmezse, o modülü içeren kurulumda "Onar" yine eksik profil çıkarır.
"""

from __future__ import annotations

import ast
import re
import sys

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()
_INSTALL_RS = _KOK / "launcher" / "core" / "src" / "install.rs"


def _paket_haritasi() -> dict[str, str]:
    """make_model_zip.py::PROFILLER + PARCALAR → {modül: profil} (TEK KAYNAK). ORTAK modüller (birden çok profilde) DIŞARIDA — bkz.
    `_ortak_moduller`. Y791: hiç kendine özgü modülü olmayan profil (ev sahibi) ortak modülleriyle tanınır; yoksa kayıtsız kurulumda
    "Onar" onu hiç bulamazdı. Yalnız vet kurulu bilgisayarı ayırmak dosya listesinin işi (`install.rs::listeden_modulun_profilleri`)."""
    harita, ortak = _paket_tablosu()
    ozgu = {m: p for m, p in harita.items() if m not in ortak}
    for profil in sorted({p for kume in ortak.values() for p in kume} - set(ozgu.values())):
        ozgu |= {m: profil for m, kume in ortak.items() if profil in kume}
    return ozgu


def _ortak_moduller() -> dict[str, set]:
    """ODK6 (Y282, 13 Kasım 2026): birden çok profilin paketinde olan modül (ör. `odak`: vet kedi AI Pro + research petri / fantom) TEK
    profile eşlenemez — eşlenirse yalnız diğer profili kuran makinede "Onar" yanlış profili de indirir. Launcher bilinmeyen modül
    dizinini YOK SAYAR; profil, profile özgü modüllerden (em_kedi → vet, em_petri → research) çıkar."""
    return _paket_tablosu()[1]


def _paket_tablosu() -> tuple[dict[str, str], dict[str, set]]:
    # D5-L TUR 2 (lc6): İZLENEN derleme aracı — dosya yoksa atla (ZORUNLU kipte DÜŞ); VARKEN içe aktarılamıyorsa ürün hatasıdır,
    # ATLANMAZ. Eskiden `except Exception: pytest.skip` kırık aracı ZORUNLU kipte de sessizce atlıyordu (kapı kör).
    capraz.atla_yoksa("tools/build/make_model_zip.py", izlenen=True)
    try:
        mmz = __import__("make_model_zip")
    except BaseException as e:  # D5-L TUR 3 (c7): içe aktarmada `sys.exit` (SystemExit) da teşhisli düşer, çöküş değil
        pytest.fail(
            f"İZLENEN tools/build/make_model_zip.py içe aktarılamadı ({type(e).__name__}: {e}) — "
            "profil paket listesi okunamıyor; atlamak profil ↔ Rust tablosu kapısını kör ederdi"
        )

    harita: dict[str, str] = {}
    gruplar = list(getattr(mmz, "PROFILLER", {}).items())
    # `research-2` ayrı bir profil DEĞİL, research'ün parçasıdır.
    gruplar += [(ad.split("-")[0], yollar) for ad, yollar in getattr(mmz, "PARCALAR", {}).items()]
    profiller: dict[str, set] = {}
    for profil, yollar in gruplar:
        for yol in yollar:
            parcalar = yol.split("/")
            if len(parcalar) >= 2 and parcalar[0] == "ai_hub":
                harita.setdefault(parcalar[1], profil)
                profiller.setdefault(parcalar[1], set()).add(profil)
    return harita, {m: p for m, p in profiller.items() if len(p) > 1}


def _paket_disi_modulleri() -> dict[str, str]:
    """DK (sahip 28-11): paketlerden ÇIKARILMIŞ modüller (`make_model_zip.PAKET_DISI`) → son paketlendikleri profil. Yalnız HİÇBİR
    dosyası artık paketlenmeyen modüller (paketlenen dosyası kalan modül zaten `_paket_haritasi`nda)."""
    harita, _ = _paket_tablosu()  # içe aktarma + atlama mantığı orada (tek yer)
    mmz = sys.modules["make_model_zip"]
    sonuc: dict[str, str] = {}
    for yol, (profil, _gerekce) in getattr(mmz, "PAKET_DISI", {}).items():
        parcalar = yol.split("/")
        if len(parcalar) >= 2 and parcalar[0] == "ai_hub" and parcalar[1] not in harita:
            sonuc[parcalar[1]] = profil
    return sonuc


def _rust_haritasi() -> dict[str, str]:
    """install.rs::PROFIL_MODULLERI tablosunu oku (Rust derlemeden)."""
    metin = _INSTALL_RS.read_text(encoding="utf-8")
    m = re.search(r"pub const PROFIL_MODULLERI:[^=]*=\s*\[(.*?)\];", metin, re.DOTALL)
    assert m, "install.rs içinde PROFIL_MODULLERI tablosu bulunamadı (çıpa kaymış olabilir)"
    ciftler = re.findall(r'\("([^"]+)",\s*"([^"]+)"\)', m.group(1))
    assert ciftler, "PROFIL_MODULLERI tablosu boş okundu"
    return dict(ciftler)


def test_harita_okunabiliyor():
    """Kapının kendisi çalışıyor mu."""
    assert len(_paket_haritasi()) >= 10
    assert len(_rust_haritasi()) >= 10


def test_KRITIK_rust_tablosu_paket_listesiyle_AYNI():
    """Her AI modülü, paketlendiği profile eşlenmeli — yoksa 'Onar' eksik profil çıkarır."""
    paket = _paket_haritasi()
    rust = _rust_haritasi()

    eksik = {m: p for m, p in paket.items() if m not in rust}
    # DK (sahip 28-11): paketten çıkan modül, eski kurulumun diskinde kalmış dizinden profil çıkarımı için AYNI profille kalır.
    eski = _paket_disi_modulleri()
    fazla = {m: p for m, p in rust.items() if m not in paket and eski.get(m) != p}
    yanlis = {m: (rust[m], p) for m, p in paket.items() if m in rust and rust[m] != p}

    assert not eksik, (
        f"Bu modüller paketlere giriyor ama launcher tablosunda YOK: {eksik}. "
        f"Kurulumda o modül varsa 'Onar' profili çıkaramaz."
    )
    assert not fazla, f"Launcher tablosunda paketlerde olmayan modüller var: {fazla}"
    assert not yanlis, f"Profil eşlemesi YANLIŞ (rust≠paket): {yanlis}"


def test_KRITIK_paketten_CIKAN_modul_eski_kurulum_icin_tabloda_AYNI_profille_KALIR():
    """DK (sahip 28-11, istem 61 [SAHİBE] a / b): `petri_dish` (ikiz) ve `em_kedi_legacy` (arşiv) model paketlerinden çıktı. Eski
    kurulumun diskinde bu dizinler yetim temizliğine kadar kalabilir → launcher tablosu onları SON paketlendikleri profille tanımaya
    devam eder (kayıtsız eski kurulumda "Onar" doğru profili çıkarsın). Liste açıkça sabit: yeni bir paket dışı modül bilinçli eklenir.
    Y369 (sahip 04-12): hocanın EM doz modeli dizinleri de paketlerden çıktı — eski kurulum için AYNI profille tabloda kalırlar."""
    eski = _paket_disi_modulleri()
    assert eski == {
        "em_kedi_legacy": "vet",
        "petri_dish": "research",
        "em_kedi": "vet",
        "em_petri": "research",
        "em_phantom": "research",
        "inference_em_fantom": "research",
        "inference_em_petri": "research",
    }, eski
    rust = _rust_haritasi()
    assert {m: rust.get(m) for m in eski} == eski, (
        f"paketten çıkan modül launcher tablosunda yok / yanlış profilde: {rust}"
    )
    assert not set(eski) & set(_paket_haritasi()), "paket dışı sayılan modül hâlâ bir pakette"


def test_KRITIK_rust_tablosu_uzunlugu_bildirimle_TUTARLI():
    """`[(&str, &str); N]` dizi boyutu gerçek girdi sayısıyla uyuşmalı — uyuşmazsa Rust
    derlenmez, ama hatayı build'e bırakmak yerine burada söyleyelim."""
    metin = _INSTALL_RS.read_text(encoding="utf-8")
    m = re.search(r"pub const PROFIL_MODULLERI:\s*\[\(&str,\s*&str\);\s*(\d+)\]", metin)
    assert m, "PROFIL_MODULLERI bildirimi okunamadı"
    assert int(m.group(1)) == len(_rust_haritasi()), (
        f"bildirilen boyut {m.group(1)} ≠ gerçek girdi sayısı {len(_rust_haritasi())}"
    )


def test_KRITIK_profil_adlari_manifest_anahtarlariyla_AYNI():
    """Sağdaki adlar manifest `models` anahtarı olmalı; değilse UnknownProfile geri gelir."""
    import json

    manifest = _KOK / "assets" / "release" / "manifest.json"
    # D5-F: `assets/release/manifest.json` İZLENİR — eski düz pytest.skip, ZORUNLU kipte DÜŞER
    capraz.atla_yoksa("assets/release/manifest.json", izlenen=True)
    anahtarlar = set(json.loads(manifest.read_text(encoding="utf-8")).get("models", {}))
    profiller = set(_rust_haritasi().values())
    assert profiller <= anahtarlar, (
        f"Launcher tablosunda manifest'te olmayan profil adı var: {profiller - anahtarlar}. "
        f"repair() bunlarda UnknownProfile ile düşer (bulgunun ta kendisi)."
    )


def test_duz_profil_adlari_da_taniniyor():
    """Geriye uyum: doğrudan `ai_models/<profil>/` düzeni de kabul edilmeli."""
    metin = _INSTALL_RS.read_text(encoding="utf-8")
    m = re.search(r"fn dizin_adini_profile_cevir[^{]*\{(.*?)\n\}", metin, re.DOTALL)
    assert m, "dizin_adini_profile_cevir bulunamadı"
    for profil in ("home", "vet", "research"):
        assert f'"{profil}"' in m.group(1), f"düz profil adı '{profil}' tanınmıyor"


def test_KRITIK_ai_hub_ADI_PROFIL_SAYILMIYOR():
    """Bulgunun özü: 'ai_hub' bir profil DEĞİLDİR, kapsayıcı dizindir."""
    assert "ai_hub" not in _rust_haritasi(), "'ai_hub' profil tablosuna girmiş — repair() yine UnknownProfile ile düşer"
    paket = _paket_haritasi()
    assert "ai_hub" not in paket, "paket listesinden 'ai_hub' modül gibi okunmuş (ayrıştırma hatası)"


def test_ayristirma_gercekten_calisiyor_karsit_kanit():
    """Karşıt-kanıt: kapı boş kümeleri karşılaştırıp sahte yeşil vermiyor."""
    paket = _paket_haritasi()
    assert "cat_thermal" in paket and paket["cat_thermal"] == "vet", (
        f"beklenen bilinen eşleme yok: {paket.get('cat_thermal')}"
    )
    assert "cat_disease" in paket and paket["cat_disease"] == "home"


def test_install_rs_ast_benzeri_cipa_saglam():
    """`PROFIL_MODULLERI` doğrudan `infer_profiles_from_disk` tarafından kullanılmalı;
    tablo var ama kullanılmıyorsa düzeltme etkisizdir (zayıf-çıpa dersi)."""
    metin = _INSTALL_RS.read_text(encoding="utf-8")
    i = metin.find("fn dizin_adini_profile_cevir")
    assert i != -1
    govde = metin[i : i + 800]
    assert "PROFIL_MODULLERI" in govde, "çevirici tabloyu KULLANMIYOR — tablo süs olur"
    j = metin.find("pub fn infer_profiles_from_disk")
    assert j != -1
    assert "dizin_adini_profile_cevir" in metin[j : j + 2000], (
        "infer_profiles_from_disk çeviriciyi çağırmıyor — düzeltme bağlanmamış"
    )


def test_KRITIK_ORTAK_modul_Rust_tablosunda_YOK_ve_gercekten_ORTAK():
    """ODK6: ortak modül (`odak`) Rust tablosuna EKLENMEZ (tek profile eşlemek "Onar"ı yanıltır); ortaklık gerçek (≥ 2 profil) ve
    profile özgü bir modül yanlışlıkla ortak sayılmıyor (em_kedi yalnız vet). Y791: kedi modülleri ev sahibi + vet ortak; tabloda
    yalnız ev sahibi için kalırlar (kendine özgü modülü yok)."""
    ortak = _ortak_moduller()
    rust = _rust_haritasi()
    assert ortak["odak"] == ortak["feline_reticulocytes"] == {"vet", "research"}, ortak
    assert {rust[m] for m in set(ortak) & set(rust)} == {"home"}, (
        f"ortak modül launcher tablosunda — tek profile eşlenemez: {set(ortak) & set(rust)}"
    )
    assert set(rust.values()) == {"home", "vet", "research"}, "bir profil kayıtsız kurulumda hiç bulunamaz"
    assert "em_kedi" not in ortak and "em_petri" not in ortak
