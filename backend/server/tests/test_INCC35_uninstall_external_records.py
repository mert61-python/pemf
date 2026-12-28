# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-C-35 (1) (R243 erken inceleme C:G5b-7 — G5b7-DG-1 / PUI-2 / DG-3; KVKK, yanlış güvence) · INC-D-81 (5).

Kaldırma sorusu "veri klasörünü elle silin; hepsi silinir" diyordu. YANLIŞ: hasta adlı seans CSV'leri ve indirilen raporlar kullanıcının
`PEMF Vet` klasöründe (bulut eşitlemesindeyse `%LOCALAPPDATA%` altında), yedekler seçilen yedek hedefinde / Masaüstü'ndedir ve "Ayrıntı"
bunları göstermiyordu. Artık ana metin bu yerleri ADIYLA söyler, "Ayrıntı" diskte bulunanları GERÇEK yoluyla listeler.

Klasör kuralının tek kaynağı backend'dir (`session_field_log._yerel_belge_dizini`); başlatıcı (`install.rs dis_kayit_yerleri_with`) iki adayı
yoklar. İki taraf AYNI örnek tablosunu okur (`launcher/core/tests/data/external_records.json`): biri değişirse testi kırılır.
Gerçek ev / yedek klasörü KULLANILMAZ (tmp_path altında sahte ev).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from pemf_backend.session import session_field_log as sak

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit import launcher_order_rig as d

KOK = kok()
TABLO = json.loads(
    (KOK / "launcher" / "core" / "tests" / "data" / "external_records.json").read_text(encoding="utf-8")
)["ornekler"]
_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")


def _ui(dil: str) -> dict:
    return json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]


@pytest.mark.parametrize("ornek", TABLO, ids=[o["ad"] for o in TABLO])
def test_KRITIK_backend_ORTAK_TABLODAKI_klasore_yazar(ornek, monkeypatch, tmp_path):
    for ad in ("OneDrive", "OneDriveConsumer", "OneDriveCommercial", "LOCALAPPDATA"):
        monkeypatch.delenv(ad, raising=False)
    ev = tmp_path / ornek["ev"]
    ev.mkdir(parents=True)
    monkeypatch.setenv("USERPROFILE", str(ev))
    monkeypatch.setenv("HOME", str(ev))
    if ornek["localappdata"]:
        monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / ornek["localappdata"]))
    for ad, yol in ornek["bulut"].items():
        monkeypatch.setenv(ad, str(tmp_path / yol))
    # conftest üretim çözücülerini sahteler; gerçekleri `_orijinal_*` (sahte evle koşar)
    assert sak._orijinal_seans_csv_dizini()[0] == tmp_path / ornek["csv"], ornek["ad"]
    assert sak._orijinal_raporlar_dizini()[0] == tmp_path / ornek["rapor"], ornek["ad"]


def test_VAKUM_tablo_iki_kolu_da_tasir():
    """Tablo hem yerel hem eşitlemeli evi (ve LOCALAPPDATA'sız kolu) içermezse ortak kapı bir kolu hiç sınamaz."""
    assert len(TABLO) >= 4
    assert any(o["csv"].startswith(o["ev"] + "/PEMF Vet/") for o in TABLO), "yerel ev örneği yok"
    assert any(not o["csv"].startswith(o["ev"]) for o in TABLO), "%LOCALAPPDATA% örneği yok"
    assert any(o["bulut"] for o in TABLO) and any(o["localappdata"] is None for o in TABLO)


#: dil → (yanlış güvence sözleri, veri klasörü DIŞINDAKİ kayıtlar, "Tümünü Seç"in sınırı, uygulama içi yolun profili)
METIN = {
    "tr": (
        ("hepsi silinir", "tümü silinir"),
        (
            "Seans CSV dosyaları",
            "indirilen raporlar",
            '"PEMF Vet"',
            "yedek klasörü",
            "Masaüstü",
            "DIŞINDADIR",
            "ayrıca silin",
        ),
        '"Tümünü Seç" yalnız görünen seansları seçer; hepsi için veri klasörünü silin.',
        "Veteriner profilinde: ",
    ),
    "en": (
        ("removes all of them", "all of them are deleted"),
        ("Session CSV files", "downloaded reports", '"PEMF Vet"', "backup folder", "Desktop", "OUTSIDE", "separately"),
        '"Select All" only selects the sessions shown; to delete all of them, delete the data folder.',
        "In the Veterinarian profile: ",
    ),
}


def _paragraflar(dil: str, hangi: str) -> list[str]:
    """`soru` = başlatıcının kaldırma sorusunun «Ayrıntı»sı (TG 62, istem 143 DC: soru üç satır, uzun metin oraya taşındı) · `kutu` = kaldırma
    BİTİNCE çıkan NSIS kutusu (tek tırnaklı, `$\\r$\\n` satır sonu)."""
    ui = _ui(dil)["uninBodyAyrinti"]
    nsis = json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["nsis"]["kaldirildiKutu"]
    return (ui if hangi == "soru" else nsis.replace("$\\r$\\n", "\n").replace("'", '"')).split("\n\n")


@pytest.mark.parametrize("hangi", ["soru", "kutu"])
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_kaldirma_metni_DISARIDAKI_kayitlari_soyler_HEPSI_SILINIR_demez(dil, hangi):
    """(1)(a) soru + (1)(d) kutu: aynı bilgi, aynı sözler. Kutu yolları GENEL söyler — "Uygulama verilerini sil" `backup_dir.txt`i sildiği
    için kaldırıcı o an yedek hedefini bilemez; başlatıcının "Ayrıntı"sı gerçek yolu kaldırmadan ÖNCE listeler."""
    yasak, parcalar, secim, profil_adi = METIN[dil]
    p = _paragraflar(dil, hangi)
    assert not [y for y in yasak if y in "\n\n".join(p)], f"yanlış güvence: {p}"
    disarida = [x for x in p if all(k in x for k in parcalar)]
    assert len(disarida) == 1, f"{hangi}: veri klasörünün dışındaki kayıtlar eksik söyleniyor: {p}"
    # INC-D-81 (5): uygulama içi yolun sınırı AYNI paragrafta ("Veteriner profilinde: …") ve elle silmeden SONRA
    profil = [x for x in p if x.startswith(profil_adi)]
    assert len(profil) == 1 and profil[0].endswith(secim), f"{hangi}: 'Tümünü Seç'in / profilin sınırı söylenmiyor: {p}"
    assert p.index(profil[0]) == p.index(disarida[0]) + 1, p


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_kaldirma_kutusu_yedek_YOLU_iddia_etmez(dil):
    """Kutuda tek yer tutucu veri köküdür (hooks.nsi `$PEMF_VeriKoku`); silinmiş `backup_dir.txt`e dayanan bir yol yazılmaz."""
    nsis = json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["nsis"]["kaldirildiKutu"]
    assert set(re.findall(r"\$(\w+)", nsis.replace("$\\r$\\n", "\n"))) == {"PEMF_VeriKoku"}, nsis


_SENARYO = r"""
  const D = (k) => { askConfirm("T", "G", () => {}, { danger: true, ayrinti: uninMetni(k) }); return $("confirm-ayrinti-metin").textContent; };
  const temel = { konum: "C:\\ProgramData\\PEMF_System\\PEMF_GUI", diger: [] };
  OUT.var = D({ ...temel, dis: [
    { tur: "csv", yol: "C:\\Users\\ş\\PEMF Vet\\Seans CSV" }, { tur: "csv", yol: "C:\\Users\\ş\\AppData\\Local\\PEMF Vet\\Seans CSV" },
    { tur: "rapor", yol: "C:\\Users\\ş\\PEMF Vet\\Raporlar" }, { tur: "yedek", yol: "E:\\Yedek" }] });
  OUT.yok = D({ ...temel, dis: [] });
  OUT.dustu = D(null);
  OUT.hepsi = D({ ...temel, diger: ["C:\\Eski"], dis: [{ tur: "yedek", yol: "E:\\Yedek" }] });
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_AYRINTI_disaridaki_kayitlari_GERCEK_yoluyla_listeler(tmp_path, dil):
    h = d.ham()
    bas = h.index("const uninMetni = (k) =>")
    parcalar = [
        d.satir(h, "const tf = (k, p) =>"),
        "let confirmCb = null, confirmNoCb = null; function openModal() {}",
        d.fonksiyon(h, "function askConfirm(title, body, cb, opts = {})"),
        h[bas : h.index("});", bas) + 3],
    ]
    out = d.kos(_SENARYO, parcalar, tmp_path, dil=dil, ad="incc35")
    x = _ui(dil)

    def satir(anahtar: str, yol: str) -> str:
        return x[anahtar].replace("{{yol}}", yol)

    beklenen = [
        satir("uninDisCsv", "C:\\Users\\ş\\PEMF Vet\\Seans CSV"),
        satir("uninDisCsv", "C:\\Users\\ş\\AppData\\Local\\PEMF Vet\\Seans CSV"),
        satir("uninDisRapor", "C:\\Users\\ş\\PEMF Vet\\Raporlar"),
        satir("uninDisYedek", "E:\\Yedek"),
    ]
    assert out["var"].split("\n")[-4:] == beklenen, out["var"]
    assert "C:\\ProgramData\\PEMF_System\\PEMF_GUI" in out["var"], "veri klasörü kayboldu"
    assert x["uninDis"].split("{{")[0] in out["var"] and "{{" not in out["var"], out["var"]
    assert out["yok"].endswith(x["uninDisYok"]) and x["uninDisBilinmiyor"] not in out["yok"], out["yok"]
    # Komut düştü: "yok" DENMEZ, nereye bakılacağı söylenir
    assert out["dustu"].endswith(x["uninDisBilinmiyor"]) and x["uninDisYok"] not in out["dustu"], out["dustu"]
    assert "%USERPROFILE%\\PEMF Vet" in out["dustu"] and "%LOCALAPPDATA%\\PEMF Vet" in out["dustu"]
    # öteki veri kökü (eski sürüm / başka hesap) listesi de korunur, ondan SONRA dış kayıtlar
    assert -1 < out["hepsi"].find("C:\\Eski") < out["hepsi"].find("E:\\Yedek"), out["hepsi"]


# ── INC-C-37 (1) (R243 erken inceleme C:G5b-8 — PUI-1, yayın kapısı): "Ayrıntı" KOŞULSUZ "ayrıca elle silin" diyordu; altında yedek hedefi
# (sürücü kökü olabilir) ve indirilen raporlar klasörü duruyor. Yeniden kurmak için kaldıran klinik tek makine dışı yedeğini silebilirdi.
#: dil → (silme sözü, koşul, saklama sözü, "klasörün kendisi değil")
SILME = {
    "tr": ("silin", "yalnız kalıcı silmek istiyorsanız", "SAKLAYIN", "klasörün kendisini değil, yalnız içindeki"),
    "en": (
        "delete",
        "only if you want them gone permanently",
        "KEEP",
        "not the folder itself, only the PEMF backup files in it",
    ),
}


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C37_AYRINTI_kosulsuz_SIL_demez_SAKLAMA_durumunu_once_soyler(dil):
    silme, kosul, sakla, _ = SILME[dil]
    metin = _ui(dil)["uninDis"].split("{{")[0].strip()
    # "kaldırma bunları SİLMEZ" bilgi cümlesi; talimat ondan SONRAKİ cümlelerdedir. DC-14 (G5b9-TD-1): ilk cümle o bilgiyle BİTER — koşulsuz
    # "ayrıca elle silin" oraya geri konsa aşağıdaki sayım görmezdi.
    ilk, *kalan = re.split(r"(?<=\.)\s", metin)
    assert ilk.endswith({"tr": "kaldırma bunları SİLMEZ.", "en": "uninstall does NOT delete them."}[dil]), (
        f"ilk cümle: {ilk!r}"
    )
    parcalar = [p for c in kalan for p in c.split(";")]
    talimat = [p for p in parcalar if silme in p]
    assert len(talimat) == 1 and kosul in talimat[0], f"koşulsuz silme talimatı: {metin!r}"
    assert -1 < metin.find(sakla) < metin.find(kosul), f"ne zaman saklanacağı silmeden ÖNCE söylenmiyor: {metin!r}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C37_yedek_satiri_KLASORU_degil_GERCEK_yedek_dosyalarini_soyler(dil, monkeypatch, tmp_path):
    """Satırdaki adlar elle yazılmış bir liste değil: gerçek yedek turu (sahte veri kökü + sahte hedef) koşar, hedefe yazılan HER dosya satırda
    anılmalı. Backend yeni bir tür / ad eklerse burası kırılır."""
    import sqlite3
    import threading

    from pemf_backend.database import sqlcipher_util as su
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.maintenance.headless_db_maintenance import HeadlessDBMaintenance
    from pemf_backend.security import secrets_manager as sm

    depo: dict = {"patient_fernet_key": "x" * 32}
    monkeypatch.setattr(sm, "get_secret", lambda k, default="", generate=True: depo.get(k, default))
    monkeypatch.setattr(sm, "set_secret", lambda k, v: depo.__setitem__(k, v))
    monkeypatch.setattr(sm, "set_secrets", lambda x: depo.update(x))
    monkeypatch.setattr(su, "get_sqlcipher_key", lambda *a, **k: "")
    monkeypatch.setattr(TreatmentHistoryDB, "_get_sqlcipher_key_legacy", lambda self: "")
    monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
    hedef, kok = tmp_path / "hedef", tmp_path / "veri"
    kok.mkdir()
    monkeypatch.setenv("PEMF_BACKUP_DIR", str(hedef))
    hesap = sqlite3.connect(kok / "auth_users.db")
    hesap.execute("CREATE TABLE users (id INTEGER)")
    hesap.commit()
    hesap.close()
    for ad in ("config.json", "system_settings.json"):
        (kok / ad).write_text('{"dil": "tr"}', encoding="utf-8")
    w = object.__new__(HeadlessDBMaintenance)
    w.app_data_dir, w.db = kok, TreatmentHistoryDB(kok)
    w.patient_db = w.db  # hasta DB'si aynı arayüz (`create_backup`); burada yalnız dosya ADI ölçülür
    w.backup_interval, w.backup_retention_keep = 24 * 3600, 3
    w._stop, w._thread = threading.Event(), None
    w._run_backup()
    # `.pemf_kurulum_…` gizli işaret dosyasıdır (kayıt içermez); kullanıcıya saydırılmaz
    adlar = sorted(f.name for f in hedef.iterdir() if not f.name.startswith(".pemf_kurulum_"))
    turler = {a.rsplit("_", 2)[0] for a in adlar if a.startswith("pemf_")}
    assert turler >= {"pemf_treatment_history", "pemf_patients", "pemf_auth_users", "pemf_config"}, f"aparat: {adlar}"
    assert {"kurtarma-zarfi.enc", "OKU-KURTARMA.txt"} <= set(adlar), f"aparat: {adlar}"
    satir = _ui(dil)["uninDisYedek"]
    assert SILME[dil][3] in satir, f"yedek satırı klasörün kendisini sildiriyor: {satir!r}"
    eksik = [
        a
        for a in adlar
        if a not in satir and not (a.startswith("pemf_") and "pemf_" in satir and Path(a).suffix in satir)
    ]
    assert not eksik, f"yedek hedefine yazılan ama satırda anılmayan dosyalar: {eksik} — {satir!r}"
