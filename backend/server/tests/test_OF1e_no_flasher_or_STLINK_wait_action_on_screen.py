# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1 e(i) (istem 64) · Y321 + Y16 — yakıcı YOKKEN (ya da ST-Link bulunamazken) uyumsuz kartta: BEKLE + EKRANDA EYLEM, istemci GERİ ALINMAZ.

Y16 geri alma yalnız "ileri gidilemez" KESİNSE (bayrak kapalı / Y80 engeli). "Yakıcı yok" / "ST-Link yok" kesin değil — paket onarılınca,
CubeProgrammer kurulunca ya da kablo takılınca ileri gidilir; geri almak launcher'ı (aynı hedef iki kez → otomatik kurulum durur) boşuna
döngüye sokardı.

ÖLÇÜLEN (önce, `a7beaa6a`): bayrak açık + yakıcı yok → `istemciGeriAlinmali=false` (döngü yok ✓) AMA ikili ÖNCE İNDİRİLİYOR, eylem
`firmware_guncelle` kalıyor, `hata` "[5] …" yalnız `/api/health`'te — EKRANDA HİÇBİR ŞEY yok (UI `firmwareGuncelleme`'yi okumaz).
Artık: yakıcı yoksa İNDİRİLMEZ, eylem `bekle`, canlı durum `kartGuncelleme` {kod "FW-YAKICI"} (WS `kart_guncelleme`) → arayüz kart bandı
eylem metnini (TR + EN katalog) gösterir. ST-Link seçilemezse (`STLINK_SECILEMEDI` — prob / sürücü yok) aynı yol, kod "FW-STLINK".
Başarılı yakma bandı temizler. ACİL DURDUR bu yolların hiçbirinde kapılanmaz (bant yalnız görünürlük — `StmCompatBand`).

EN ALT kat sahte: yakıcı araması (`shutil.which` + `CLI_ARAMA` boş tmp, donmuş değil), indirme açıcısı `update_manager._pinli_ac`
(KAYITÇI), yakıcı süreci `stm_flash._kos` (prob listesi boş). Gerçek yakıcı ÇALIŞTIRILMAZ.

TI1 (istem 90 · Y403): fikstür DONANIMDAN ve SIRADAN bağımsız — (1) her test canlı kart bandını (`kartGuncelleme`) BOŞ görerek başlar
(önceden yalnız çıkışta geri konuyordu; KU2 CI eşinde `test_Tb_…::test_KRITIK_backend_yakmasi_iki_STLINKte_KARTA_DOKUNMAZ`ın sahte iki
prob listesiyle bıraktığı `FW-STLINK` bandı `test_KARSIT_…_bant_YOK`'u kırmızı yaptı; kirletenin çıkışı OFD1 a2 `9d8bea89`'da düzeldi,
bu kurban tarafıdır) · (2) ST-Link / USB sayımı EN ALT katta sahte: varsayılan `stm_flash._kos` "prob yok" der (makinedeki kurulu
CubeProgrammer + takılı ST-Link'ler hiç görülmez; testler kendi sahtesini üstüne kurar), seri port listesi (`list_ports.comports`) boş.
"""

from __future__ import annotations

import copy
import hashlib
import importlib
import sys
from pathlib import Path

import pytest

BANNER = "-> STM_READY: DDS v{} (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."


@pytest.fixture()
def z(monkeypatch, tmp_path):
    from pemf_backend.api import api_server as api
    from pemf_backend.device import live_state as ls

    fm = importlib.import_module("pemf_backend.update.firmware_manager")
    importlib.reload(fm)
    durum_temiz = copy.deepcopy(fm._durum)
    sy = importlib.import_module("pemf_backend.update.stm_flash")
    ikili = b"PEMF-FW-2.6" * 97
    manifest = {
        "firmware": {
            "stm32": {
                "version": "2.6",
                "url": "https://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/pemf-stm32-DDS-v2.6.bin",
                "sha256": hashlib.sha256(ikili).hexdigest(),
            }
        },
        "uyumluluk": [{"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": ""}],
    }
    monkeypatch.setattr(fm, "manifest_oku", lambda **_k: copy.deepcopy(manifest))
    monkeypatch.setattr(fm.um, "get_current_version", lambda: "1.9.56")
    monkeypatch.setattr(fm, "_yedek_dizini", lambda: tmp_path / "firmware_yedek")
    acilan: list[str] = []

    class _Yanit:
        def __init__(self, veri):
            self._v, self.headers = veri, {"Content-Length": str(len(veri))}

        def read(self, n=-1):
            v, self._v = (self._v, b"") if n is None or n < 0 else (self._v[:n], self._v[n:])
            return v

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(fm.um, "_pinli_ac", lambda url, **_k: acilan.append(url) or _Yanit(ikili))
    # yakıcı araması EN ALT katta: PATH'te yok, kurulum kökleri boş, kaynaktan koşu (paket yok)
    monkeypatch.setattr(sy.shutil, "which", lambda *_a, **_k: None)
    monkeypatch.setattr(sy, "CLI_ARAMA", (tmp_path / "ST_yok",))
    monkeypatch.delattr(sys, "frozen", raising=False)
    # TI1: donanım sayımı EN ALT katta sahte — yakıcı süreci "prob yok" (gerçek `-l st-link` ÇALIŞMAZ), seri port listesi boş.
    sayim: list[list[str]] = []
    monkeypatch.setattr(
        sy, "_kos", lambda _cli, arg, timeout=300.0: sayim.append(list(arg)) or (0, "No ST-Link detected!")
    )
    from serial.tools import list_ports

    monkeypatch.setattr(list_ports, "comports", lambda *_a, **_k: [])
    monkeypatch.setitem(api._active_session, "is_active", False)
    monkeypatch.setattr(api.state, "hardware", None)
    with ls._live_state_lock:
        eski_kg = ls._live_state.get("kartGuncelleme", "YOK")
        ls._live_state.pop("kartGuncelleme", None)  # TI1: önceki testin bandı bu testin ölçümüne SIZMAZ
        eski_bobin = copy.deepcopy(ls._live_state["coils"])
        for c in ls._live_state["coils"].values():
            c["running"] = False
    try:
        yield {"fm": fm, "sy": sy, "ls": ls, "mp": monkeypatch, "acilan": acilan, "tmp": tmp_path, "sayim": sayim}
    finally:
        with ls._live_state_lock:
            ls._live_state["coils"].clear()
            ls._live_state["coils"].update(eski_bobin)
            if eski_kg == "YOK":
                ls._live_state.pop("kartGuncelleme", None)
            else:
                ls._live_state["kartGuncelleme"] = eski_kg
        with fm._durum_kilidi:
            fm._durum.clear()
            fm._durum.update(durum_temiz)


def _kg(z) -> dict | None:
    return z["ls"]._build_ws_snapshot().get("kartGuncelleme")


def test_KRITIK_OF1e_yakici_YOK_uyumsuz_kart_BEKLE_INDIRMEZ_geri_almaz_EKRANDA_FW_YAKICI(z):
    d = dict(z["fm"].acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=True))
    assert d["uyum"] is False, f"aparat: kart 2.4 kural ≥ 2.5 ile uyumsuz olmalı: {d}"
    assert d["istemciGeriAlinmali"] is False, (
        f"yakıcı yok ≠ 'ileri gidilemez KESİN' — launcher istemciyi GERİ ALMAMALI (Y16): {d}"
    )
    assert d["eylem"] == z["fm"].su.BEKLE, f"yakıcı yokken eylem BEKLE olmalı: {d['eylem']}"
    assert z["acilan"] == [], f"yakıcı yokken ikili İNDİRİLDİ (boşuna ağ / geçici dosya): {z['acilan']}"
    assert (
        d["uygulandi"] is False and d["hata"].startswith(f"[{z['sy'].YAKICI_YOK}]") and "yeniden kurun" in d["hata"]
    ), d["hata"]
    kg = _kg(z)
    assert kg and kg["kod"] == "FW-YAKICI" and "yakıcı bulunamadı" in kg["ayrinti"], (
        f"ekran bandı (canlı durum) yok: {kg}"
    )


def test_KRITIK_OF1e_STLINK_YOK_BEKLE_geri_almaz_EKRANDA_FW_STLINK(z):
    """Yakıcı VAR ama prob listesi BOŞ (ST-Link takılı değil / sürücü yok) → `STLINK_SECILEMEDI` → karta dokunulmaz, BEKLE + FW-STLINK."""
    sahte = z["tmp"] / "ST" / "bin" / "STM32_Programmer_CLI.exe"
    sahte.parent.mkdir(parents=True)
    sahte.write_bytes(b"MZ")
    z["mp"].setattr(z["sy"], "CLI_ARAMA", (z["tmp"] / "ST",))
    cagri: list[list[str]] = []
    z["mp"].setattr(
        z["sy"],
        "_kos",
        lambda cli, arg, timeout=300.0: (
            cagri.append(list(arg)) or (0, "===== STLink Interface =====\nNo ST-Link detected!")
        ),
    )
    d = dict(z["fm"].acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=True))
    assert cagri == [["-l", "st-link"]] * 2, f"karta yazma / okuma denendi (yalnız prob listesi beklenirdi): {cagri}"
    assert d["istemciGeriAlinmali"] is False and d["eylem"] == z["fm"].su.BEKLE, d
    assert d["hata"].startswith(f"[{z['sy'].STLINK_SECILEMEDI}]"), d["hata"]
    kg = _kg(z)
    assert kg and kg["kod"] == "FW-STLINK" and "ST-Link" in kg["ayrinti"], kg


def test_KARSIT_OF1e_yakma_TAMAM_bandi_TEMIZLER(z):
    """Önce yakıcı yok (bant çıkar) → aynı süreçte yakıcı bulunup yakma başarılı → bant kalkar (kod None)."""
    z["fm"].acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=True)
    assert _kg(z)["kod"] == "FW-YAKICI"
    from pemf_testkit.stlink_fake import listeli

    class _Kaynak:
        n = 0

        def isaret(self):
            return self.n

        def bekle(self, isaret, sure):
            return BANNER.format("2.6") if self.n > isaret else None

    k = _Kaynak()

    def _sahte_kos(cli, arg, timeout=300.0):
        if "-r" in arg:
            Path(arg[-1]).parent.mkdir(parents=True, exist_ok=True)
            Path(arg[-1]).write_bytes(b"ESKI-FW")
        elif "-w" in arg:
            k.n += 1
        return 0, ""

    z["mp"].setattr(z["sy"], "programmer_cli", lambda: Path("sahte_yakici.exe"))
    z["mp"].setattr(z["sy"], "_kos", listeli(_sahte_kos))
    z["mp"].setattr(z["sy"], "geri_oku", lambda _c, _i, _h: (True, "geri okuma: (aparat) bayt bayt AYNI"))
    z["mp"].setattr(z["sy"], "baslat", lambda _c: (True, ""))
    d = dict(z["fm"].acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=True, banner_kaynagi=k))
    assert d["uygulandi"] is True and d["firmwareSurum"] == "2.6", d
    assert _kg(z)["kod"] is None, f"başarılı yakmadan sonra bant KALDI: {_kg(z)}"


def test_KARSIT_OF1e_bayrak_KAPALIYKEN_Y81_geri_alma_AYNEN_bant_YOK(z):
    """Y81 değişmedi: bayrak kapalı + kesin uyumsuz + STM bağlı → geri alma sinyali; yakıcıya hiç bakılmaz, yakıcı bandı çıkmaz."""
    d = dict(z["fm"].acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=False))
    assert d["istemciGeriAlinmali"] is True and d["eylem"] == z["fm"].su.FIRMWARE_GUNCELLE, d
    assert not (_kg(z) or {}).get("kod"), _kg(z)
    assert z["sayim"] == [], f"bayrak kapalıyken ST-Link sayıldı: {z['sayim']}"


def test_KARSIT_TI1_onceki_testin_bandi_ve_GERCEK_STLINK_fiksture_SIZMAZ(request, tmp_path):
    """TI1 (istem 90): (1) önceki testin bıraktığı `FW-STLINK` bandı (KU2 CI eşindeki iki-prob ayrıntısı) fikstür kurulunca GÖRÜNMEZ ve
    çıkışta testin önceki hâline geri konur · (2) yakıcı BULUNSA da prob listesi fikstürün EN ALT kat sahtesinden gelir — makinedeki
    CubeProgrammer / takılı ST-Link sayılmaz (sahte kaldırılırsa sahte `MZ` ikilisi çalıştırılamaz → "liste alınamadı", sayım boş)."""
    from pemf_backend.device import live_state as ls

    kalan = {
        "kod": "FW-STLINK",
        "ayrinti": "2 ST-Link takılı (066DFF565251887067064422, 0671FF484851897167154333) — önceki test",
    }
    with ls._live_state_lock:
        once = ls._live_state.get("kartGuncelleme", "YOK")
        ls._live_state["kartGuncelleme"] = dict(kalan)

    def _geri():
        with ls._live_state_lock:
            sizan = ls._live_state.get("kartGuncelleme", "YOK")
            if once == "YOK":
                ls._live_state.pop("kartGuncelleme", None)
            else:
                ls._live_state["kartGuncelleme"] = once
        assert sizan == kalan, f"fikstür çıkışta testin önceki bandını geri koymadı: {sizan}"

    request.addfinalizer(_geri)  # `z`'nin yıkımından SONRA koşar (sonlandırıcılar ters sırada)
    z = request.getfixturevalue("z")
    assert _kg(z) is None or not _kg(z).get("kod"), f"önceki testin bandı fikstüre SIZDI: {_kg(z)}"
    sahte = tmp_path / "ST2" / "bin" / "STM32_Programmer_CLI.exe"
    sahte.parent.mkdir(parents=True)
    sahte.write_bytes(b"MZ")
    z["mp"].setattr(z["sy"], "CLI_ARAMA", (tmp_path / "ST2",))
    d = dict(z["fm"].acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=True))
    assert z["sayim"] == [["-l", "st-link"]] * 2, f"prob listesi fikstürün sahtesinden gelmedi: {z['sayim']}"
    assert d["hata"].startswith(f"[{z['sy'].STLINK_SECILEMEDI}]") and "bulunamadı" in d["hata"], d["hata"]
    kg = _kg(z)
    assert kg["kod"] == "FW-STLINK" and "bulunamadı" in kg["ayrinti"] and "066DFF" not in kg["ayrinti"], kg


def test_KRITIK_OF1e_bant_yayini_DUSERSE_acilis_DUSMEZ(z):
    """Canlı durum yazılamazsa (görünürlük) açılış denetimi yine BEKLE döner — bant hatası akışı KESMEZ."""

    def _patlak(_v):
        raise RuntimeError("canlı durum yok")

    z["mp"].setattr(z["ls"], "kart_guncelleme_yaz", _patlak)
    d = dict(z["fm"].acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=True))
    assert d["eylem"] == z["fm"].su.BEKLE and d["istemciGeriAlinmali"] is False, d


def test_KRITIK_OF1e_canli_durum_kart_guncelleme_BICIMI_ve_WS(z):
    yayin: list[dict] = []
    z["mp"].setattr(z["ls"], "_ws_broadcast_sync", lambda m, *a, **k: yayin.append(m))
    v = z["ls"].kart_guncelleme_yaz({"kod": "FW-YAKICI", "ayrinti": "x" * 900, "fazla": 1})
    bos = {"durum": None, "eylem": "yok", "kartSurum": "", "hedefSurum": ""}  # Y809 alanları (yalnız-ek)
    assert v == {"kod": "FW-YAKICI", "ayrinti": "x" * 600, **bos} and yayin == [
        {"type": "kart_guncelleme", "data": v}
    ], (
        v,
        yayin,
    )
    assert z["ls"].kart_guncelleme_yaz({"kod": "BILINMEYEN"})["kod"] is None, "izin listesi dışı kod bant çizdirmemeli"
    assert z["ls"].kart_guncelleme_yaz("bozuk") == {"kod": None, "ayrinti": "", **bos}
    tam = {"durum": "guncellenecek", "eylem": "kilidi_ac", "kartSurum": "2.4", "hedefSurum": "2.6" * 9}
    assert z["ls"].kart_guncelleme_yaz(tam) == {"kod": None, "ayrinti": "", **tam, "hedefSurum": ("2.6" * 9)[:20]}
    assert z["ls"].kart_guncelleme_yaz({"durum": "uydurma", "eylem": "uydurma"}) == {"kod": None, "ayrinti": "", **bos}
