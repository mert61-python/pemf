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
Başarılı yakma bandı temizler. ACİL DURDUR bu yolların hiçbirinde kapılanmaz (bant yalnız görünürlük — `StmUyumBandi`).

EN ALT kat sahte: yakıcı araması (`shutil.which` + `CLI_ARAMA` boş tmp, donmuş değil), indirme açıcısı `update_manager._pinli_ac`
(KAYITÇI), yakıcı süreci `stm_yakma._kos` (prob listesi boş). Gerçek yakıcı ÇALIŞTIRILMAZ.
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
    from servers import api_server as api
    from servers import live_state as ls

    fm = importlib.import_module("servers.firmware_manager")
    importlib.reload(fm)
    durum_temiz = copy.deepcopy(fm._durum)
    sy = importlib.import_module("utils.stm_yakma")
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
    monkeypatch.setitem(api._active_session, "is_active", False)
    monkeypatch.setattr(api.state, "hardware", None)
    with ls._live_state_lock:
        eski_kg = ls._live_state.get("kartGuncelleme", "YOK")
        eski_bobin = copy.deepcopy(ls._live_state["coils"])
        for c in ls._live_state["coils"].values():
            c["running"] = False
    try:
        yield {"fm": fm, "sy": sy, "ls": ls, "mp": monkeypatch, "acilan": acilan, "tmp": tmp_path}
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
    assert cagri == [["-l", "st-link"]], f"karta yazma / okuma denendi (yalnız prob listesi beklenirdi): {cagri}"
    assert d["istemciGeriAlinmali"] is False and d["eylem"] == z["fm"].su.BEKLE, d
    assert d["hata"].startswith(f"[{z['sy'].STLINK_SECILEMEDI}]"), d["hata"]
    kg = _kg(z)
    assert kg and kg["kod"] == "FW-STLINK" and "ST-Link" in kg["ayrinti"], kg


def test_KARSIT_OF1e_yakma_TAMAM_bandi_TEMIZLER(z):
    """Önce yakıcı yok (bant çıkar) → aynı süreçte yakıcı bulunup yakma başarılı → bant kalkar (kod None)."""
    z["fm"].acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=True)
    assert _kg(z)["kod"] == "FW-YAKICI"
    from stlink_sahte import listeli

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
    assert v == {"kod": "FW-YAKICI", "ayrinti": "x" * 600} and yayin == [{"type": "kart_guncelleme", "data": v}], (
        v,
        yayin,
    )
    assert z["ls"].kart_guncelleme_yaz({"kod": "BILINMEYEN"})["kod"] is None, "izin listesi dışı kod bant çizdirmemeli"
    assert z["ls"].kart_guncelleme_yaz("bozuk") == {"kod": None, "ayrinti": ""}
