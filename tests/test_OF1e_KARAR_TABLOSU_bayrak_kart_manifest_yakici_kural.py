# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1 e (istem 64) · Y321 — otomatik kart güncellemesi KARAR TABLOSU (1-H tablosunun genişletilmişi; Y16 · Y80 · Y81 · Y82 · Ö.4-Y8).

Boyutlar (tam kartezyen, 4 × 5 × 5 × 4 = 400 hücre):
  bayrak  {tanımsız-kurulu, tanımsız-kaynak, 0, 1}   — kurulu = donmuş (`sys.frozen`) + launcher çocuğu (`PEMF_LAUNCHER_VERSION`)
  kart    {yok, 2.4, 2.5, 2.6, kopuk}                — yok = STM bağlanmadı (yedek YALNIZ ÖLÇÜM); kopuk = bağlı ama banner yok
  uyum    {kural var × firmware.stm32 {yok, var, bozuk sha}, kural 404, kural bozuk}  — tek varlık `firmware_uyum.json`
  yakıcı  {stflash, paket, PATH, yok}                — stflash = `<PEMF_Backend>\\tools\\stlink\\` (OF1c · Y347: açık lisanslı st-flash,
                                                        sabit liste sha'sı; prob listesi st-info), paket = `<PEMF_Backend>\\tools\\stm32prog\\`
                                                        (sabit liste sha'sı), PATH = gerçek `shutil.which`, yok = hiçbiri (`CLI_ARAMA` boş)
Kural: istemci ≥ 1.9.51 ↔ kart ≥ 2.5 (canlıdaki kural); hedef `firmware.stm32` 2.6.

GERÇEK zincir: `backend_service._donanim_guncellemesi_safe` → `acilis_denetimi` → `manifest_oku` → `plan_yap` → `firmware_indir` (gerçek
kaynak pini + `_download_to` + SHA) → `yakma_akisi` (gerçek ön kontrol, yedek, yak, BAĞIMSIZ geri okuma, yeniden başlat, banner) → durum.
EN ALT kat sahte: ağ `update_manager._pinli_ac` (uyum varlığı / ikili / 404 / bozuk), yakıcı süreci `stm_yakma._kos` (prob listesi +
FLASH ÖYKÜNMESİ: `-w` yazar, `-r` okur, `-rst`; kart yazılan ikili hedefse 2.6, değilse eski sürümü söyler), dosya sistemi (paket / PATH),
çekirdek yüzü (banner işaret / bekle). Gerçek yakıcı / seri port / ağ YOK (bekçi `altsurec.log` "programmer" 0).

KÂHİN (koddan BAĞIMSIZ, aşağıda `_beklenen`): yalnız "otomatik yazım etkin + kart 2.4 + kural var + firmware var + yakıcı var" YAZAR.
Ayrıca ölçülür: (i) yakıcı YOKKEN istemci geri ALINMAZ (BEKLE + ekranda FW-YAKICI) · Y81: etkin değilken kesin uyumsuzda geri alma
sinyali · firmware yokken (ileri gidilemez KESİN) geri alma sinyali · (iii) ACİL DURDUR her hücrede (ve yakma penceresinde) STOP'u
donanıma VERİR — hiçbir dalda kapılanmaz · (iv) yazma anında `/api/health` `yakiliyor=true` (launcher kapanışı bunu bekler — O-1.2
sözleşmesi değişmedi) · paket hücrelerinde yakıcı PAKETTEKİ exe. (ii) Y80 ayrı kapıda (aynı SHA bir kez).
"""

from __future__ import annotations

import copy
import hashlib
import importlib
import json
import logging
import sys
import urllib.error
from pathlib import Path
from types import SimpleNamespace

import pytest
from kayitci_donanim import gercek_hc
from stlink_sahte import liste as stlink_listesi
from stlink_sahte import probe as stlink_probu

BANNER = "-> STM_READY: DDS v{} (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."
IKILI = b"PEMF-FW-DDS-v2.6" * 100
SHA = hashlib.sha256(IKILI).hexdigest()
FW_URL = "https://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/pemf-stm32-DDS-v2.6.bin"
KURAL = [{"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": ""}]

BAYRAKLAR = ("tanimsiz-kurulu", "tanimsiz-kaynak", "0", "1")
KARTLAR = ("yok", "2.4", "2.5", "2.6", "kopuk")
UYUMLAR = ("kural-var_fw-yok", "kural-var_fw-var", "kural-var_fw-bozuk-sha", "kural-404", "kural-bozuk")
YAKICILAR = ("stflash", "paket", "PATH", "yok")
TABLO = [(b, k, u, y) for b in BAYRAKLAR for k in KARTLAR for u in UYUMLAR for y in YAKICILAR]


def _beklenen(bayrak: str, kart: str, uyum: str, yakici: str) -> dict:
    """BAĞIMSIZ kâhin — sahip kararlarından (Y321 / Y322 / Y16 / Y81 / Y76 / Y17), ürün kodundan değil."""
    etkin = bayrak in ("1", "tanimsiz-kurulu")
    bagli = kart != "yok"
    surum_bilinir = kart in ("2.4", "2.5", "2.6")
    kural_var = uyum.startswith("kural-var")
    fw_var = uyum in ("kural-var_fw-var", "kural-var_fw-bozuk-sha")
    uyumsuz = kural_var and kart == "2.4"
    b = {"yazar": False, "istemci_geri": False, "eylem": None, "bant": None, "indirme": False, "gerekce": ""}
    if uyum == "kural-bozuk":
        b["eylem"] = "bekle"  # varlık okunamadı ≠ uyum kararı (Y17 notu)
        return b
    if uyum == "kural-404" or (kural_var and surum_bilinir and not uyumsuz):
        b["eylem"] = "yok"  # kural yok · ya da uyumlu → dokunma (Y322: uyumluysa YAZILMAZ)
        return b
    if not bagli or not surum_bilinir:
        # STM yok (Y76) / banner yok → karar VERİLEMEZ: yerleşik sözleşme `yok` + gerekçe "karar verilemedi" (1-H D1121 kapısı `yok|bekle`
        # kabul eder); uyum bilinmeden geri alma YOK, yazma YOK
        b.update(eylem="yok", gerekce="karar verilemedi" if bagli else "STM bağlı değil")
        return b
    # kesin uyumsuz (kart 2.4, kural ≥ 2.5)
    if not fw_var:
        b.update(eylem="bekle", istemci_geri=True)  # ileri gidilecek ikili YOK → ileri gidilemez KESİN → Y16 geri alma
        return b
    b["eylem"] = "firmware_guncelle"
    if not etkin:
        b["istemci_geri"] = True  # Y81: otomatik yazım kapalı + kesin uyumsuz + STM bağlı
        return b
    if yakici == "yok":
        b.update(
            eylem="bekle", bant="FW-YAKICI"
        )  # OF1 e(i): kesin DEĞİL → BEKLE + ekranda eylem, geri alma YOK, indirme YOK
        return b
    b["indirme"] = True
    b["yazar"] = uyum == "kural-var_fw-var"  # bozuk sha → indirilen ikili reddedilir, karta DOKUNULMAZ
    return b


@pytest.fixture(scope="module")
def hc():
    with gercek_hc(stm_cevrimici=True) as h:
        yield h


@pytest.fixture()
def ortam(monkeypatch, tmp_path, hc):
    from servers import api_server as api
    from servers import live_state as ls

    fm = importlib.import_module("servers.firmware_manager")
    sy = importlib.import_module("utils.stm_yakma")
    durum_temiz = copy.deepcopy(fm._durum)
    monkeypatch.setattr(fm.um, "get_current_version", lambda: "1.9.56")
    monkeypatch.setattr(fm, "_yedek_dizini", lambda: tmp_path / "firmware_yedek")
    monkeypatch.setattr(sy, "CLI_ARAMA", (tmp_path / "ST_yok",))
    monkeypatch.setitem(api._active_session, "is_active", False)
    # birleştirme 01-12: CY2 c2 (IG948) süit geneli ağ yalıtımı — manifest ağ kolunu ölçen bu kapı anahtarı KENDİSİ kaldırır
    monkeypatch.delenv(fm.MANIFEST_AG_ANAHTARI, raising=False)
    monkeypatch.setattr(api.state, "hardware", hc)
    with ls._live_state_lock:
        eski_kg = ls._live_state.get("kartGuncelleme", "YOK")
        eski_bobin = copy.deepcopy(ls._live_state["coils"])
        for c in ls._live_state["coils"].values():
            c["running"] = False
    try:
        yield SimpleNamespace(fm=fm, sy=sy, api=api, ls=ls, hc=hc, mp=monkeypatch, tmp=tmp_path)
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


class _Yanit:
    def __init__(self, veri: bytes):
        self._v, self.headers = veri, {"Content-Length": str(len(veri))}

    def read(self, n=-1):
        v, self._v = (self._v, b"") if n is None or n < 0 else (self._v[:n], self._v[n:])
        return v

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class _Kart:
    """Kart + çekirdek yüzü. `surum` None = bağlı değil, "" = bağlı ama banner yok. Flash: yazılan ikili hedefse kart 2.6 söyler."""

    def __init__(self, surum: str | None):
        self.eski = surum
        self.surum = surum
        self.flash = b"ESKI-FW-" + (surum or "x").encode()
        self.n = 0

    @property
    def stm_is_connected(self):
        return self.eski is not None

    @property
    def stm_kimlik(self):
        from utils.stm32_kimlik import banner_ayristir

        return banner_ayristir(BANNER.format(self.surum)) if self.surum else None

    def stm_banner_isareti(self):
        return self.n

    def stm_banner_bekle(self, isaret, sure):
        return BANNER.format(self.surum) if (self.n > isaret and self.surum) else None


def _kur(o, bayrak: str, kart: str, uyum: str, yakici: str):
    """Hücrenin dünyasını EN ALT katta kurar; dönüş (çekirdek, kayıt)."""
    mp, fm, sy, tmp = o.mp, o.fm, o.sy, o.tmp
    # bayrak
    be = tmp / "kur" / "PEMF_Backend"
    be.mkdir(parents=True)
    (be / "PEMF_Backend.exe").write_bytes(b"MZ")
    if bayrak == "tanimsiz-kurulu":
        mp.setattr(sys, "frozen", True, raising=False)
        mp.setattr(sys, "executable", str(be / "PEMF_Backend.exe"))
        mp.setenv("PEMF_LAUNCHER_VERSION", "1.9.56")
        mp.delenv("PEMF_FW_AUTO_UPDATE", raising=False)
    else:
        mp.delattr(sys, "frozen", raising=False)
        mp.delenv("PEMF_LAUNCHER_VERSION", raising=False)
        if bayrak == "tanimsiz-kaynak":
            mp.delenv("PEMF_FW_AUTO_UPDATE", raising=False)
        else:
            mp.setenv("PEMF_FW_AUTO_UPDATE", bayrak)
    # yakıcı
    yol_dizini = tmp / "yol"
    yol_dizini.mkdir()
    mp.setenv("PATH", str(yol_dizini))
    beklenen_cli = None
    if yakici == "stflash":
        # OF1c: paketteki açık lisanslı st-flash (yalnız kurulu üründe; kaynak bayraklarında kurulum kökü `_paket_koku` ile verilir)
        if bayrak != "tanimsiz-kurulu":
            mp.setattr(sy, "_paket_koku", lambda: be)
        d = be / "tools" / "stlink"
        icerik = {sy.PAKET_STFLASH_EXE: b"MZ-st-flash-1.9.0", sy.PAKET_STINFO_EXE: b"MZ-st-info-1.9.0"}
        for rel, govde in icerik.items():
            (d / rel).parent.mkdir(parents=True, exist_ok=True)
            (d / rel).write_bytes(govde)
        (d / sy.PAKET_STLINK_LISTESI).write_text(
            json.dumps(
                {
                    "surum": "1.9.0",
                    "dosyalar": {
                        r: {"sha256": hashlib.sha256(g).hexdigest(), "boyut": len(g)} for r, g in icerik.items()
                    },
                }
            ),
            encoding="utf-8",
        )
        beklenen_cli = d / sy.PAKET_STFLASH_EXE
    elif yakici == "paket":
        # paket yalnız kurulu (donmuş) üründe bulunur: kaynak bayraklarında `_paket_koku`'nun donmuş kolu yerine kurulum kökü verilir
        if bayrak != "tanimsiz-kurulu":
            mp.setattr(sy, "_paket_koku", lambda: be)
        d = be / "tools" / "stm32prog"
        (d / "bin").mkdir(parents=True)
        exe = d / "bin" / "STM32_Programmer_CLI.exe"
        exe.write_bytes(b"MZ-paketteki-CLI-2.18.0")
        (d / "stm32prog_dosyalari.json").write_text(
            json.dumps(
                {
                    "surum": "2.18.0",
                    "dosyalar": {
                        sy.PAKET_YAKICI_EXE: {"sha256": hashlib.sha256(exe.read_bytes()).hexdigest(), "boyut": 23}
                    },
                }
            ),
            encoding="utf-8",
        )
        beklenen_cli = exe
    elif yakici == "PATH":
        beklenen_cli = yol_dizini / "STM32_Programmer_CLI.exe"
        beklenen_cli.write_bytes(b"MZ-PATH-CLI")
    # uyum varlığı + ikili (ağ EN ALT katta)
    kayit = {"acilan": [], "yaz": [], "cli": set(), "estop_pencere": [], "yakiliyor": []}
    if uyum.startswith("kural-var"):
        varlik = {"uyumluluk": KURAL}
        if uyum != "kural-var_fw-yok":
            varlik["firmware"] = {
                "stm32": {
                    "version": "2.6",
                    "url": FW_URL,
                    "sha256": "0" * 64 if uyum.endswith("bozuk-sha") else SHA,
                    "size": len(IKILI),
                }
            }
        uyum_govde = json.dumps(varlik).encode()
    else:
        uyum_govde = b"{bozuk"

    def _pinli_ac(url, **_k):
        kayit["acilan"].append(url)
        if url == fm.UYUM_URL:
            if uyum == "kural-404":
                raise urllib.error.HTTPError(url, 404, "Not Found", hdrs=None, fp=None)
            return _Yanit(uyum_govde)
        if url == FW_URL:
            return _Yanit(IKILI)
        raise AssertionError(f"beklenmeyen adres: {url}")

    mp.setattr(fm.um, "_pinli_ac", _pinli_ac)
    core = _Kart(None if kart == "yok" else ("" if kart == "kopuk" else kart))

    def _kos(cli, arg, timeout=300.0):
        kayit["cli"].add(str(cli))
        arg = list(arg)
        if arg[:1] == ["-l"]:
            return 0, stlink_listesi()
        if arg == ["--probe"]:  # OF1c: st-info
            return 0, stlink_probu()
        if "write" in arg:  # OF1c: st-flash `--serial <SN> --reset write <ikili> <adr>` → `-w` ile aynı öykünme
            arg = ["-w", *arg[arg.index("write") + 1 :]]
        elif "read" in arg:  # OF1c: st-flash `--serial <SN> read <dosya> <adr> <boy>` → `-r <adr> <boy> <dosya>`
            i = arg.index("read")
            arg = ["-r", arg[i + 2], arg[i + 3], arg[i + 1]]
        elif arg[-1:] == ["reset"]:
            arg = ["-rst"]
        if "-w" in arg:
            yazilan = Path(arg[arg.index("-w") + 1]).read_bytes()
            core.flash = yazilan
            core.surum = "2.6" if yazilan == IKILI else core.eski
            kayit["yaz"].append("yeni" if yazilan == IKILI else "yedek")
            kayit["yakiliyor"].append(fm.durum().get("yakiliyor"))
            once = o.hc.stop_all_cagri
            o.api._emergency_stop_all("of1-tablo-pencere")
            kayit["estop_pencere"].append(o.hc.stop_all_cagri - once)
            core.n += 1
            return 0, "yazildi (-v) · Flash written and verified! jolly good!"
        if "-r" in arg:
            hedef = Path(arg[-1])
            hedef.parent.mkdir(parents=True, exist_ok=True)
            hedef.write_bytes(core.flash)
            return 0, ""
        if "-rst" in arg:
            core.n += 1
            return 0, ""
        raise AssertionError(f"beklenmeyen yakıcı komutu: {arg}")

    mp.setattr(sy, "_kos", _kos)
    return core, kayit, beklenen_cli


@pytest.mark.parametrize("bayrak,kart,uyum,yakici", TABLO, ids=["-".join(h) for h in TABLO])
def test_KRITIK_OF1e_karar_tablosu(ortam, bayrak, kart, uyum, yakici):
    import backend_service as bs

    o = ortam
    core, kayit, beklenen_cli = _kur(o, bayrak, kart, uyum, yakici)
    bs._donanim_guncellemesi_safe(core, logging.getLogger("of1-tablo"), yalniz_olcum=(kart == "yok"))
    d = o.fm.durum()
    b = _beklenen(bayrak, kart, uyum, yakici)
    hucre = f"[{bayrak} · kart {kart} · {uyum} · yakıcı {yakici}]"
    assert d["kontrol_edildi"] is True, f"{hucre} açılış denetimi koşmadı / sessiz düştü: {d}"
    assert (kayit["yaz"][:1] == ["yeni"]) is b["yazar"], (
        f"{hucre} karta yazma {kayit['yaz']} ≠ beklenen {b['yazar']} · {d['gerekce']} · {d['hata']}"
    )
    if b["yazar"]:
        assert kayit["yaz"] == ["yeni"] and d["uygulandi"] is True and d["firmwareSurum"] == "2.6", (
            f"{hucre} {kayit['yaz']} {d}"
        )
        if beklenen_cli is not None:
            # OF1c: st-flash'ın prob listesi aynı paketteki st-info'dan (T-b) — başka yakıcı ÇALIŞTIRILMAZ
            beklenen_kume = {str(beklenen_cli).lower()} | (
                {str(beklenen_cli.with_name("st-info.exe")).lower()} if yakici == "stflash" else set()
            )
            assert beklenen_kume == {c.lower() for c in kayit["cli"]}, (  # Windows: `which` PATHEXT büyük harfi
                f"{hucre} yanlış yakıcı: {kayit['cli']} (beklenen {beklenen_kume})"
            )
        # (iv) yakma penceresi `/api/health` `yakiliyor=true` (launcher kapanışı bekler) · (iii) pencerede ACİL DURDUR STOP'u verir
        assert kayit["yakiliyor"] == [True], f"{hucre} yazma anında yakiliyor={kayit['yakiliyor']}"
        assert kayit["estop_pencere"] and all(n >= 1 for n in kayit["estop_pencere"]), (
            f"{hucre} pencerede STOP verilmedi"
        )
    else:
        assert kayit["yaz"] == [] and d["uygulandi"] is False, f"{hucre} yazmamalıydı: {kayit['yaz']} {d}"
    assert d["istemciGeriAlinmali"] is b["istemci_geri"], (
        f"{hucre} istemciGeriAlinmali {d['istemciGeriAlinmali']} ≠ {b['istemci_geri']} — Y16/Y81 · OF1 e(i) · {d['gerekce']} · {d['hata']}"
    )
    assert d["eylem"] == b["eylem"], f"{hucre} eylem {d['eylem']!r} ≠ {b['eylem']!r} · {d['gerekce']} · {d['hata']}"
    if b.get("gerekce"):
        assert b["gerekce"] in d["gerekce"], f"{hucre} gerekçe NEDENİ söylemiyor ({b['gerekce']!r}): {d['gerekce']!r}"
    assert FW_URL in kayit["acilan"] or not b["indirme"], f"{hucre} indirme bekleniyordu: {kayit['acilan']}"
    assert FW_URL not in kayit["acilan"] or b["indirme"], f"{hucre} ikili İNDİRİLMEMELİYDİ: {kayit['acilan']}"
    kg = (o.ls._build_ws_snapshot().get("kartGuncelleme") or {}).get("kod")
    assert kg == b["bant"], f"{hucre} ekran bandı {kg!r} ≠ {b['bant']!r}"
    # (iii) ACİL DURDUR her dalda: denetimden SONRA da STOP donanıma gider (kapılanmaz)
    once = o.hc.stop_all_cagri
    r = o.api._emergency_stop_all("of1-tablo-son")
    assert o.hc.stop_all_cagri - once >= 1 and isinstance(r, dict), f"{hucre} ACİL DURDUR STOP'u VERMEDİ: {r}"
    assert d["otomatikYakma"] in ("acik", "kapali", "varsayilan_acik", "varsayilan_kapali"), d


def test_KRITIK_OF1e_Y80_ayni_SHA_BIR_KEZ_ikinci_acilista_yazmaz_ve_geri_alma_ister(ortam):
    """(ii) Y80: kart yazılan ikiliyle hedef sürümü SÖYLEMEZ (yayın hatası: ikilinin banner'ı 2.4 der, paket uyumlu) → ilk açılış BİR KEZ
    yazar, H-1.1 "hedef sürümü bildirmedi" + `son_yakma.json`; İKİNCİ açılış (aynı veri kökü) aynı SHA'yı YAZMAZ, "sürüm tutmadı" der, ileri
    yol kapalı → geri alma sinyali (Y81)."""
    import backend_service as bs

    o = ortam
    core, kayit, _cli = _kur(o, "1", "2.4", "kural-var_fw-var", "PATH")
    _kos_ozgun = o.sy._kos

    def _tutmayan(cli, arg, timeout=300.0):
        rc, cikti = _kos_ozgun(cli, arg, timeout)
        if "-w" in list(arg):
            core.surum = core.eski  # yazılan ikili hedefi söylemiyor
        return rc, cikti

    o.mp.setattr(o.sy, "_kos", _tutmayan)
    bs._donanim_guncellemesi_safe(core, logging.getLogger("of1-y80"))
    d1 = copy.deepcopy(o.fm.durum())
    assert kayit["yaz"] == ["yeni"] and d1["uygulandi"] is False and "hedef sürümü bildirmedi" in d1["hata"], (
        kayit["yaz"],
        d1,
    )
    assert (o.tmp / "firmware_yedek" / o.fm.SON_YAKMA_DOSYASI).is_file(), "Y80 kaydı yazılmadı"
    kayit["yaz"].clear()
    core2 = _Kart("2.4")
    o.mp.setattr(o.sy, "_kos", _tutmayan)
    bs._donanim_guncellemesi_safe(core2, logging.getLogger("of1-y80-2"))
    d2 = o.fm.durum()
    assert kayit["yaz"] == [], f"aynı SHA İKİNCİ kez yazıldı (Y80): {kayit['yaz']}"
    assert "sürüm tutmadı" in d2["hata"] and d2["istemciGeriAlinmali"] is True, d2


def test_OF1e_tablo_KAPSAMI_tam_kartezyen_ve_yazan_hucre_sayisi():
    """Aparat: 400 hücre (OF1c: yakıcı boyutuna stflash); kâhine göre yazan hücre = etkin (2) × kart 2.4 × fw var × yakıcı var (3) = 6."""
    assert len(TABLO) == 400 and len(set(TABLO)) == 400
    yazan = [h for h in TABLO if _beklenen(*h)["yazar"]]
    assert len(yazan) == 6 and {h[3] for h in yazan} == {"stflash", "paket", "PATH"}, yazan
    assert (
        sum(1 for h in TABLO if _beklenen(*h)["bant"]) == 4
    )  # etkin (2) × kart 2.4 × fw {var, bozuk sha} × yakıcı yok
