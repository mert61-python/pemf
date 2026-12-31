# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KART TUTARLILIK KAPISI (istem 64 OF1 f · Y322 · Y80 · Y321) — yayın ön denetim listesinin (`tools/ci/ci_contract.json` `on_denetim`)
kart maddesi. Çağıran: `tools/release/layered_release_prep.ps1` (CT2 CI kapısından SONRA, manifest yazılmadan ÖNCE). Ağ YOK.

NEDEN (Y322, sahip): kart uygulamayla uyumsuzsa ZORUNLU yazılır (`firmwareMin`); yeni kart sürümü sahaya `onerilen` ile verilir (Y843: tutmazsa
kart eski yazılımıyla çalışır), en düşük sürüm yalnız eskisi artık çalışmıyorsa yükseltilir. Kural yükseltilip ikili / `firmware.stm32` girdisi unutulursa sahadaki HER makine "ileri gidilemez" görür ve launcher
istemciyi GERİ ALIR (Y16). Bu kapı o yayını DURDURUR:
  1. uyum varlığı (`<paket dizini>/firmware_uyum.json` — canlı `firmware-uyum` varlığının depodaki kaynağı) okunur ve biçimi doğrulanır;
  2. kuralın YAYINLANAN (en yeni) istemci için istediği EN DÜŞÜK kart sürümü ≤ `firmware.stm32.version` (ve varsa en yüksek ≥); girdi yoksa
     ama kural istemciye uyuyorsa DURUR (ileri gidilecek ikili yok);
  3. ikili yerelde varsa (`<paket dizini>/firmware-uyum/<url adı>`): sha256 + boyut girdiyle aynı ve ikilinin banner dizesi `DDS v<sürüm>`
     (Y80 yayın kapısı: ikili hedef sürümü söylemezse her açılış yeniden yakardı — H-1.1);
  3b. Y843: `onerilen` varsa `firmware.stm32.version` ile AYNI, kuralın içinde ve `revizyon` pozitif tam sayı (revizyonsuz kural en eskidir:
     paketteki öneri onu ezer, yayın etkisiz kalır); geri dönüş kuralında (`geri`) üst sınır da `onerilen`; uygulama paketine giren imajlar (`<paket dizini>/firmware-images/`) da denetlenir;
  4. yakıcı ↔ yeniden dağıtım izni (S-OF.7): izin kayıtlıysa base-deps paketteki yakıcıyı (STM32CubeProgrammer, sabit liste) BİREBİR taşır
     (Y321); izin YOKSA (SEGGER `JLink_x64.dll` yazılı izinsiz dağıtılamaz) deps yakıcıyı HİÇ taşımaz — iç test derlemesi yayınlanamaz.
Çıkış 0 = geçti · 1 = DUR (her bulgu eylemle yazılır) · 2 = kullanım. Kapı: tools/build/tests/test_OF1f_board_consistency_gate_Y322.py
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

KOK = Path(__file__).resolve().parents[2]
UYUM_ADI = "firmware_uyum.json"
DEPS_ADI = "base-deps.zip"
#: canlı uyum varlığının yeri (`backend/server/src/pemf_backend/update/firmware_manager.UYUM_URL` ile aynı depo + etiket; kapı ikisini eşler)
DEPO = "mert61-python/pemf-update"
ETIKET = "firmware-uyum"
#: uygulama paketine gömülen imajların klasörü (`firmware_manager.PAKET_IMAJ_DIZINI`)
PAKET_IMAJLARI = "firmware-images"


def _surum(s: str) -> tuple[int, ...] | None:
    """'2.6' → (2, 6) · 'DDS v2.6' / '2.6.0' eşdeğeri; ayrıştırılamazsa None (bilinmeyen sürüm "uyar" sayılmaz)."""
    m = re.search(r"(\d+(?:\.\d+)*)", str(s or ""))
    if not m:
        return None
    t = [int(x) for x in m.group(1).split(".")]
    while len(t) > 1 and t[-1] == 0:
        t.pop()
    return tuple(t)


def _kurala_uyar(istemci: tuple, kural: dict) -> bool:
    alt, ust = _surum(kural.get("clientMin", "")), _surum(kural.get("clientMax", ""))
    return (alt is None or istemci >= alt) and (ust is None or istemci <= ust)


def denetle(
    uyum_yolu: Path, istemci: str, paket_dizini: Path, deps_yolu: Path | None = None
) -> tuple[list[str], list[str]]:
    """(bulgular, bilgiler). Bulgu varsa yayın DURUR."""
    bulgu: list[str] = []
    bilgi: list[str] = []
    ist = _surum(istemci)
    if ist is None:
        return [f"yayınlanan istemci sürümü ayrıştırılamadı: {istemci!r} (`--version` ManifestArgs'ta)"], bilgi
    try:
        veri = json.loads(Path(uyum_yolu).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [
            f"uyum varlığı okunamadı: {uyum_yolu} ({type(e).__name__}) — canlı `{ETIKET}/{UYUM_ADI}` ile aynı depodaki kaynak gerekli"
        ], bilgi
    if not isinstance(veri, dict):
        return [f"uyum varlığı bir JSON nesnesi değil: {uyum_yolu}"], bilgi
    kurallar = [k for k in veri.get("uyumluluk") or [] if isinstance(k, dict)]
    fw = (veri.get("firmware") or {}).get("stm32") if isinstance(veri.get("firmware"), dict) else None
    fw = fw if isinstance(fw, dict) else {}
    uyan = [k for k in kurallar if _kurala_uyar(ist, k)]
    if not uyan:
        bilgi.append(f"istemci {istemci} için kural YOK — kart uyumu denetlenmez (uygulama kartı yazmaz)")
    else:
        alt = max((_surum(k.get("firmwareMin", "")) or (0,)) for k in uyan)
        ustler = [u for u in (_surum(k.get("firmwareMax", "")) for k in uyan) if u is not None]
        hedef = _surum(fw.get("version", ""))
        enaz = ".".join(map(str, alt))
        if hedef is None:
            bulgu.append(
                f"kural istemci {istemci} için kart ≥ {enaz} istiyor ama `firmware.stm32.version` YOK / bozuk — sahada uyumsuz her kart "
                "'ileri gidilemez' der ve launcher istemciyi GERİ ALIR (Y16): girdiyi (sürüm + url + sha256 + boyut) ekleyin ya da kuralı geri alın"
            )
        else:
            if hedef < alt:
                bulgu.append(
                    f"kural istemci {istemci} için kart ≥ {enaz} istiyor ama yayındaki kart ikilisi {fw.get('version')} — kural yükseltilmiş, "
                    "ikili / girdi unutulmuş: sahadaki HER makine istemciyi GERİ ALIR (Y16, Y322). Önce yeni kart ikilisini ve girdisini yayınlayın"
                )
            if ustler and hedef > min(ustler):
                bulgu.append(
                    f"kart ikilisi {fw.get('version')} kuralın üst sınırının ({'.'.join(map(str, min(ustler)))}) ÜSTÜNDE"
                )
            bilgi.append(f"kural: istemci {istemci} ↔ kart ≥ {enaz} · yayındaki kart ikilisi {fw.get('version')}")
    bulgu += _oneri_bulgulari(veri, fw)
    for girdi in (fw, fw.get("previousStable")):
        if isinstance(girdi, dict) and girdi:
            bulgu += _girdi_bulgulari(girdi, paket_dizini)
    deps = Path(deps_yolu or (Path(paket_dizini) / DEPS_ADI))
    y_bulgu, y_bilgi = _yakici_bulgulari(deps)
    return bulgu + y_bulgu, bilgi + y_bilgi


def _oneri_bulgulari(veri: dict, fw: dict) -> list[str]:
    """Y843: önerilen kart yazılımı (`onerilen`) ile kuralın geri kalanı tutuyor mu."""
    onerilen = veri.get("onerilen")
    if onerilen is None:
        return []
    bulgu = []
    if onerilen != fw.get("version"):
        bulgu.append(
            f"`onerilen` {onerilen!r} ile `firmware.stm32.version` {fw.get('version')!r} AYNI değil — hiçbir kart önerilene yazılmaz: "
            "ikisini de yayınlanan ikilinin sürümü yapın"
        )
    r = veri.get("revizyon")
    if not isinstance(r, int) or isinstance(r, bool) or r <= 0:
        bulgu.append(
            f"`revizyon` pozitif tam sayı değil ({r!r}) — kural en ESKİ sayılır ve uygulama paketindeki kural onu ezer: bir önceki yayındakinden "
            "büyük bir sayı yazın"
        )
    if "geri" in veri:
        ustler = {str(k.get("firmwareMax", "")) for k in veri.get("uyumluluk") or [] if isinstance(k, dict)}
        if veri["geri"] is not True or ustler != {onerilen}:
            bulgu.append(
                f"`geri` {veri['geri']!r} · `firmwareMax` {sorted(ustler)} — geri dönüş kuralında `geri` true ve her kuralın üst sınırı "
                f"`onerilen` ({onerilen}) olmalı: 2.4.4 ve öncesi yalnız üst sınıra bakarak döner"
            )
    return bulgu


def _girdi_bulgulari(fw: dict, paket_dizini: Path) -> list[str]:
    bulgu = []
    sha = str(fw.get("sha256", "")).lower()
    if not re.fullmatch(r"[0-9a-f]{64}", sha):
        bulgu.append(
            "`firmware.stm32.sha256` 64 hane onaltılık değil — doğrulanmamış ikili YAKILMAZ (firmware_manager)"
        )
    if not isinstance(fw.get("size"), int) or fw["size"] <= 0:
        bulgu.append("`firmware.stm32.size` pozitif tamsayı değil")
    u = urlparse(str(fw.get("url", "")))
    beklenen_yol = f"/{DEPO}/releases/download/{ETIKET}/"
    if u.scheme != "https" or u.netloc != "github.com" or not u.path.startswith(beklenen_yol) or u.path.count("/") != 6:
        bulgu.append(
            f"`firmware.stm32.url` kaynak pininin dışında (https://github.com{beklenen_yol}<ad> olmalı): {fw.get('url')!r}"
        )
        return bulgu
    ad = u.path.rsplit("/", 1)[-1]
    # Bu yayında yüklenecek ikili (`firmware-uyum/`) ve uygulama paketine giren (`firmware-images/`); olmayan yayın gününde denetlenir.
    for ikili in (Path(paket_dizini) / ETIKET / ad, Path(paket_dizini) / PAKET_IMAJLARI / ad):
        if ikili.is_file():
            bulgu += _ikili_bulgulari(fw, sha, ikili)
    return bulgu


def _ikili_bulgulari(fw: dict, sha: str, ikili: Path) -> list[str]:
    bulgu = []
    govde = ikili.read_bytes()
    if hashlib.sha256(govde).hexdigest() != sha:
        bulgu.append(f"{ikili.name}: sha256 girdiyle AYNI değil — yanlış ikili yüklenirdi")
    if isinstance(fw.get("size"), int) and len(govde) != fw["size"]:
        bulgu.append(f"{ikili.name}: boyut {len(govde)} ≠ girdi {fw['size']}")
    hedef = _surum(fw.get("version", ""))
    bannerlar = {_surum(m.group(1).decode()) for m in re.finditer(rb"DDS v(\d+(?:\.\d+)*)", govde)}
    if hedef is not None and hedef not in bannerlar:
        bulgu.append(
            f"{ikili.name}: ikilinin banner dizesi 'DDS v{fw.get('version')}' DEĞİL (içinde {sorted(bannerlar)}) — kart yazımdan sonra hedef "
            "sürümü söylemez, Y80 bu SHA'yı bir kez dener ve 'sürüm tutmadı' der (H-1.1): main.c sürüm dizesini artırıp yeniden derleyin"
        )
    return bulgu


def _stflash_bulgulari(deps: Path, stlink_paket) -> tuple[list[str], list[str], bool]:
    """OF1c · Y347: (bulgular, bilgiler, st-flash pakette mi). İzinli (BSD-3) + tezgâhta doğrulanmış st-flash KABUL (listeyle birebir);
    doğrulanmamış (iç test kiti) / farklı / izinsiz st-flash taşıyan deps DUR; doğrulanmış ama st-flash'sız deps DUR (yakıcısız sahaya gider)."""
    liste = stlink_paket.liste_oku()
    if not stlink_paket.zip_yakici_var(deps):
        if stlink_paket.tezgah_dogrulandi(liste):
            return (
                [
                    "st-flash pakette YOK ama tezgâhta doğrulanmış (yayının yakıcısı) — `python tools/build/stlink_pack.py hazirla <resmî zip>` "
                    "sonra make_base_zip (müşteri makinesinde yakıcı başka yerde YOK, Y321 / Y347)"
                ],
                [],
                False,
            )
        return [], [], False
    if not stlink_paket.dagitim_izni(liste):
        return ["base-deps st-flash'ı TAŞIYOR ama yeniden dağıtım izni kayıtlı değil (stlink_dosyalari.json)"], [], True
    if not stlink_paket.tezgah_dogrulandi(liste):
        return (
            [
                "base-deps st-flash'ı TAŞIYOR ama st-flash tezgâhta DOĞRULANMADI (Y347 — istem 64 OF2) — iç test derlemesi YAYINLANAMAZ: "
                f"{stlink_paket.IC_TEST_ANAHTARI} olmadan yeniden paketleyin ya da OF2'den sonra `tezgah_dogrulamasi.dogrulandi` true"
            ],
            [],
            True,
        )
    hatalar = stlink_paket.zip_hatalari(deps, liste)
    if hatalar:
        return (
            [
                f"base-deps st-flash'ı sabit listeyle taşımıyor ({len(hatalar)} fark, ilk: {hatalar[0]}) — `stlink_pack.py hazirla` sonra make_base_zip"
            ],
            [],
            True,
        )
    return [], [f"yakıcı: st-flash {liste['surum']} pakette (açık lisanslı BSD-3, tezgâhta doğrulandı — Y347)"], True


def _yakici_bulgulari(deps: Path) -> tuple[list[str], list[str]]:
    """(bulgular, bilgiler). OF1c: önce açık lisanslı st-flash (`_stflash_bulgulari`). STM32CubeProgrammer: izin kayıtlıysa (S-OF.7) deps onu
    sabit listeyle BİREBİR taşımalı; izin YOKSA hiç TAŞIMAMALI (SEGGER `JLink_x64.dll` yazılı izinsiz dağıtılamaz — iç test kiti yayınlanamaz)."""
    sys.path.insert(0, str(KOK / "tools" / "build"))
    try:
        import stlink_pack as stlink_paket
        import stm32prog_pack
    finally:
        sys.path.pop(0)
    if not deps.is_file():
        return [
            f"base-deps katmanı yok: {deps} — paketteki yakıcı (tools/stlink, tools/stm32prog) denetlenemedi (make_base_zip önce koşmalı)"
        ], []
    st_bulgu, st_bilgi, st_var = _stflash_bulgulari(deps, stlink_paket)
    liste = stm32prog_pack.liste_oku()
    if not stm32prog_pack.dagitim_izni(liste):
        if stm32prog_pack.zip_yakici_var(deps):
            return st_bulgu + [
                "base-deps kart yazılımı yakıcısını TAŞIYOR ama yeniden dağıtım izni kayıtlı değil "
                f"({stm32prog_pack.izin_nedeni(liste)[:140]}) — iç test derlemesi YAYINLANAMAZ: "
                f"{stm32prog_pack.IC_TEST_ANAHTARI} olmadan yeniden paketleyin"
            ], st_bilgi
        if st_var:
            return st_bulgu, st_bilgi
        return st_bulgu, [
            "yakıcı pakette DEĞİL (st-flash tezgâh doğrulaması / CubeProgrammer yeniden dağıtım izni bekleniyor — Y347 / S-OF.7): "
            "müşteri makinesinde bağımsız STM32CubeProgrammer kurulu olmalı (C:\\Program Files\\STMicroelectronics); yoksa ekranda "
            "FW-YAKICI bandı çıkar"
        ]
    hatalar = stm32prog_pack.zip_hatalari(deps, liste)
    if hatalar:
        return st_bulgu + [
            f"base-deps katmanı kart yazılımı yakıcısını sabit listeyle taşımıyor ({len(hatalar)} fark, ilk: {hatalar[0]}) — "
            "`python tools/build/stm32prog_pack.py hazirla …` sonra make_base_zip (müşteri makinesinde yakıcı başka yerde YOK, Y321)"
        ], st_bilgi
    return st_bulgu, st_bilgi


def main(argv: list[str] | None = None) -> int:
    for akis in (sys.stdout, sys.stderr):
        try:
            akis.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001 — konsol yeniden yapılandırılamazsa varsayılanla sürer
            pass
    ap = argparse.ArgumentParser(description="Kart tutarlılık kapısı (Y322) — yayın ön denetimi")
    ap.add_argument("--istemci", required=True, help="yayınlanan istemci sürümü (ManifestArgs --version)")
    ap.add_argument("--paket-dizini", default=str(KOK / "assets" / "release"))
    ap.add_argument("--uyum", default="", help="uyum varlığı (varsayılan <paket dizini>/firmware_uyum.json)")
    ap.add_argument("--deps", default="", help="base-deps katmanı (varsayılan <paket dizini>/base-deps.zip)")
    try:
        a = ap.parse_args(argv)
    except SystemExit as e:
        return 2 if e.code else 0
    paket = Path(a.paket_dizini)
    bulgu, bilgi = denetle(Path(a.uyum or paket / UYUM_ADI), a.istemci, paket, Path(a.deps) if a.deps else None)
    for b in bilgi:
        print(f"[KART-KAPISI] {b}")
    if bulgu:
        for b in bulgu:
            print(f"[KART-KAPISI] !!! DUR: {b}")
        return 1
    print("[KART-KAPISI] GECTI: kural ≤ kart ikilisi · girdi pin / sha · yakıcı ↔ yeniden dağıtım izni")
    return 0


if __name__ == "__main__":
    sys.exit(main())
