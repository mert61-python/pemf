# -*- coding: utf-8 -*-
"""STM32 YAKMA ÇEKİRDEĞİ — ön kontrol → yedek → yak → banner doğrula → gerekirse GERİ DÖN.

⚠️ **NEDEN `utils/` ALTINDA** (ölçüldü 2026-09-22): sevk edilen pakete betiklerden
YALNIZ altı `.ps1` giriyor (`make_base_zip.ADD_SCRIPTS`); `tools/dev/*.py` **hiç gitmiyor**.
Sahip kararıyla firmware güncellemesi OTOMATİK olacak, yani bu mantık **kurulu cihazda**
koşacak. `tools/dev/` altında kalsaydı sahada hiç bulunmazdı. `tools/dev/stm_flash_cli.py` artık
yalnız CLI yüzüdür (`tools/build/source_crypto.py` ile aynı yerleşik desen).

⚠️ BU MODÜL YAZDIRMAZ — durumu `Adim` kayıtları olarak DÖNDÜRÜR. Arayüzsüz serviste
`print`, drenajsız pipe'ı doldurup kilitlenmeye yol açabilir (bu depoda ölçülmüş sınıf).

GÜVENLİK DEĞİŞMEZLERİ — pazarlığa kapalı
  1. Aktif seans varsa YAKMAZ. Yakma MCU'yu resetler; hasta üzerindeyken bobinlerin
     aniden durması kabul edilemez.
  2. Bobin sürülüyorsa YAKMAZ — "seans yok" YETMEZ (manuel kipte tek bobin sürülebilir).
  3. Bobin durumu OKUNAMIYORSA yakmaz (**fail-closed**). Ama backend KAPALIYSA yakar
     (**fail-open, bilerek**): kimse bobin sürmüyordur ve asıl ihtiyaç anı orasıdır.
     Ayrım: backend YOK ≠ backend VAR ama cevap vermiyor. ⚠️ D1.108/D1.111: "YOK" YALNIZ bağlantı
     reddidir (5xx/4xx/zaman aşımı/JSON-dışı/PEMF olmayan yanıt = "VAR ama doğrulanamıyor"); bu HTTP
     ayrımı yalnız AYRI süreçteki CLI içindir. Backend'in KENDİ yakması süreç içi durumu okur
     (`yakma_akisi(guvenlik_kontrolu=…)` — açılış denetimi `server.run()`'dan önce koşar, kendine soramaz).
  4. YEDEK yakmadan ÖNCE alınır; alınamazsa HİÇ yakılmaz (geri dönüşü olmayan işlem YOK).
  5. Kart yeni firmware'le kendini DOĞRULAMADI → OTOMATİK GERİ DÖN: uyumsuz (`False`) ya da
     doğrulanamadı (`None` — yalnız banner / hiç yanıt yok). ⚠️ T-a (Tezgâh-2 #1, sahip Y195): eskiden
     `None` geri dönüş sebebi değildi; tezgâhta 120 B imaj yakıldı, eski kart NACK'i düşürdüğü için karar
     `None` oldu ve uyumsuz ikili kartta KALDI. Kanıtsız yeni firmware kartta bırakılmaz; önceki (yedek)
     firmware'e dönülür. İstisna: seri port başka süreçte açık (`PORT_MESGUL`, D1.114) — doğrulama
     kanalı yok, geri dönüş de doğrulanamazdı; operatör backend'i kapatıp kimliği okur.
  6. ELLE KURTARMA (`elle_kurtarma`, CLI `--kurtarma`): bilinçli olarak yazılan (eski) imaj uyum
     hükmüyle GERİ ALINMAZ — ölçüt yazma + bağımsız geri okuma + kartın konuşması; uyum yalnız raporlanır.

⚠️ "exit 0 döndü" KANIT DEĞİLDİR — bu depoda build betiği başarısızken bile 0 döndü.
   Tek kabul ölçütü kartın KENDİ bastığı `STM_READY` banner'ıdır.
⚠️ Bootloader'a DOKUNULMAZ (yalnız `0x08000000` uygulama alanı) → yarıda kesilen yakma
   ST-Link ile kurtarılabilir.
⚠️ T-b (T3 bulgusu, sahip Y195): yakıcı ST-Link'i SERİ NUMARASIYLA seçer (`-c port=SWD sn=<SN>`) — eskiden `-c port=SWD`
   ilk bulduğu proba bağlanıyordu, iki kart takılıyken YANLIŞ karta yazabilirdi. Seçim TEK yerde (`stlink_sec`, yakıcının
   kendi listesi `-l st-link`): tek prob → onun SN'i; birden çok prob ve seçim yok → karta dokunmadan DURUR
   (`STLINK_SECILEMEDI`); istenen SN takılı değil → DURUR. Bütün bağlantı argümanları `_baglan` ile kurulur.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from pemf_backend.common import hidden_process
from pemf_backend.device.stm32_id import banner_ayristir, satirlardan_karar, uyum_denetle
from pemf_backend.device.stm32_transport import STM_PAKET_BOBIN_SAYISI
from pemf_backend.device.stm32_uart import (  # noqa: F401 — banner_dinle: eski çağıranlar / testler
    banner_dinle,
    kart_dogrula,
    port_adaylari,
)

#: Uygulama alanı — bootloader'a dokunulmaz.
YAKMA_ADRESI = "0x08000000"
#: D1.113 (B-4.8): yakmadan önceki YEDEK kartın UYGULAMA ALANI boyunda okunur — STM32F429ZI flash'ı 2048 KB
#: (`firmware/stm32_pemf/STM32F429ZITX_FLASH.ld` FLASH LENGTH; kapı bu dosyayla eşitliği ölçer). Eskiden YENİ ikilinin
#: boyunda okunuyordu: yeni ikili eskisinden küçükse yedek ESKİ firmware'in KESİK kopyasıydı ve geri dönüş onu yazardı.
#: ⚠️ Kartın gerçek uygulama alanı ve 2 MB okuma/yazma süresi TEZGÂHTA (Oturum 13) doğrulanır.
UYGULAMA_ALANI_BAYT = 2048 * 1024
#: CubeIDE sürüm dizini değişir → yakıcı GLOB ile aranır, yol SABİT YAZILMAZ.
CLI_ARAMA = (Path(r"C:\ST"), Path(r"C:\Program Files\STMicroelectronics"))
#: ⚠️ GI3 GI2-A.2: standart kullanıcının YAZABİLDİĞİ arama kökleri — `C:\` kökünde `Authenticated Users:(AD)` + alt klasörlere devralınan
#: `(M)` (`icacls C:\ST` → `Authenticated Users:(I)(M)`, ölçüldü). Kurulu üründe (`_paket_koku()` dolu) bunlarda yakıcı ARANMAZ: başka bir
#: hesabın bıraktığı ikili SHA doğrulamasız çalıştırılırdı. Kaynak / tezgâh koşusunda (CubeIDE) AYNEN aranır. `Program Files` yalnız yönetici.
#: Kapı: backend/server/tests/test_GI3_GI2A2_installed_product_never_runs_C_ST_flasher.py
KULLANICI_YAZILIR_KOKLER = (Path(r"C:\ST"),)
#: OF1 b · Y321 (sahip 25-11: "kurulum paketimize ekleyelim"): kurulu üründe yakıcı PAKETİN içinde — `<PEMF_Backend>\tools\stm32prog\`
#: (base-deps katmanı; `tools/build/stm32prog_pack.py`). Sürüm SABİT: aynı klasördeki liste exe'nin sha256'sını taşır; liste / exe yoksa
#: ya da sha tutmazsa (bozuk / elle değiştirilmiş) paketteki DENENMEZ, bugünkü sıraya (PATH → `CLI_ARAMA`) düşülür.
PAKET_YAKICI_DIZINI = Path("tools") / "stm32prog"
PAKET_YAKICI_LISTESI = "stm32prog_dosyalari.json"
PAKET_YAKICI_EXE = "bin/STM32_Programmer_CLI.exe"
#: OF1c · Y347 (sahip 28-11): AÇIK LİSANSLI yakıcı — stlink-org stlink `st-flash` (BSD-3-Clause; libusb 1.0.30 LGPL-2.1 içinde statik),
#: kurulu üründe `<PEMF_Backend>\tools\stlink\` (base-deps; `tools/build/stlink_pack.py`). STM32CubeProgrammer SEGGER DLL'i yüzünden
#: yayın paketine GİREMEZ (S-OF.7) → seçim sırası (TEK yer, `yakici_bul`): paketteki st-flash → paketteki CubeProgrammer (yalnız iç test
#: kiti taşır) → PATH → `CLI_ARAMA` (ayrı kurulan STM32CubeProgrammer). Sürüm SABİT: klasördeki liste HER dosyanın sha256'sını taşır
#: (exe'ler + çip tanımı + lisans); biri eksik / farklıysa paketteki st-flash DENENMEZ. `st-info.exe` ST-Link'leri SERİ NO ile listeler (T-b).
PAKET_STLINK_DIZINI = Path("tools") / "stlink"
PAKET_STLINK_LISTESI = "stlink_dosyalari.json"
PAKET_STFLASH_EXE = "bin/st-flash.exe"
PAKET_STINFO_EXE = "bin/st-info.exe"
#: YAKICI_YOK sonucunun EYLEM söyleyen metni (destek / `/api/health` `hata`; ekran metni katalogda — `guvenlik.stmUyum.yakiciYok`).
#: OF1c c · Y347: paket yakıcısızsa (ya da paketteki bozuksa) geçici yol ST'nin STM32CubeProgrammer'ını st.com'dan kurmaktır.
YAKICI_YOK_METNI = (
    "kart yazılımı yakıcısı bulunamadı — uygulamanın paketindeki tools\\stlink (st-flash) eksik ya da bozuk ve bilgisayarda "
    "STM32CubeProgrammer kurulu değil: uygulamayı güncelleyin / yeniden kurun ya da ST'nin STM32CubeProgrammer programını st.com'dan "
    "kurup uygulamayı yeniden açın"
)
BANNER_SURESI = 12.0

# ── SONUÇ KODLARI — CLI çıkışı ve otomasyon dallanması AYNI kaynaktan ────────────
TAMAM = 0
BIN_YOK = 2
BUTUNLUK = 3
DONANIM_MESGUL = 4
YAKICI_YOK = 5
YEDEK_ALINAMADI = 6
YAKMA_HATASI = 7
UYUMSUZ_GERI_DONULDU = 8
#: ⚠️ T-a'dan beri `yakma_akisi` bu kodu DÖNMEZ (kanıtsız firmware'de geri dönülür → DOGRULANAMADI_GERI_DONULDU); numara eski
#: kayıtlarda / çıktılarda anlamını korusun diye saklı (yeniden KULLANILMAZ).
BANNER_TANINMADI = 9
#: D1.114 (B-4.6): yakma sonrası banner için seri port AÇILAMADI (başka süreç — çoğunlukla backend — tutuyor). "Hiç
#: görülmedi"den (BANNER_TANINMADI) AYRI: destek "karta RESET atın" diye yanlış yöne gitmesin; uyum DOĞRULANAMADI.
PORT_MESGUL = 10
#: `banner_dogrula` sebebinin öneki — tüm portlar açılamadıysa (yakma akışı bunu PORT_MESGUL'a çevirir).
PORT_ACILAMADI_ONEKI = "SERİ PORT AÇILAMADI"
#: D1.112 (B-4.7): yeni firmware UYUMSUZ ve eski firmware'e GERİ DÖNÜŞ YAKILAMADI — kart ne yeni ne eski firmware'le
#: doğrulanmış; ST-Link ile elle kurtarma gerekir (yedek dosyası sonuçta). En ağır sonuç: `UYUMSUZ_GERI_DONULDU` DEĞİL.
GERI_DONUS_BASARISIZ = 11
#: D1.112: geri dönüş yakıldı (rc=0) ama kart geri dönülen firmware'le KİMLİĞİNİ söylemedi — "geri dönüldü" doğrulanamadı.
GERI_DONUS_DOGRULANAMADI = 12
#: TD1-e (tezgâh 2026-10-14): yakmadan sonra BAĞIMSIZ flash geri okuması yazılan ikiliyle bayt bayt AYNI DEĞİL → yazma tutmadı;
#: otomatik geri dönüş yapıldı (geri dönüş de başarısızsa GERI_DONUS_BASARISIZ / GERI_DONUS_DOGRULANAMADI döner).
GERI_OKUMA_TUTMADI = 13
#: LN L1 · Y82 (sahip): yakmadan ÖNCE "yarım yakma" kaydı yazılamadı → YAKILMADI (yarıda kalan bir yakma açılışta tanınamaz ve
#: yedekten geri dönülemezdi; geri dönüşü olmayan işlem kayıtsız başlatılmaz — 4 numaralı değişmezin aynısı).
YARIM_KAYIT_YAZILAMADI = 14
#: LN L1 · Y80: bu kodlar KARTA YAZMADAN önce dönülen sonuçlardır (ön kontrol / yakıcı yok / yedek yok / kayıt yok) — "deneme" sayılmaz.
#: T-a (Tezgâh-2 #1, sahip Y195): yeni firmware kartta kendini DOĞRULAMADI (yalnız banner / yanıt yok — kanıt yok) → önceki firmware'e
#: OTOMATİK geri dönüldü ve kart geri dönülen firmware'le konuştu. Eskiden bu durum `BANNER_TANINMADI` dönüp kartı doğrulanmamış
#: yeni imajda bırakıyordu (tezgâhta uyumsuz 120 B imaj kartta kaldı). Geri dönüş başarısızsa GERI_DONUS_BASARISIZ / _DOGRULANAMADI.
DOGRULANAMADI_GERI_DONULDU = 15
#: T-b (T3 bulgusu, sahip Y195): ST-Link SEÇİLEMEDİ — takılı prob yok / listelenemedi, birden çok prob takılı ve seçim (`--stlink-sn`)
#: verilmedi ya da istenen SN takılı değil. KARTA DOKUNULMADAN dönülür (yanlış karta yazma yok).
STLINK_SECILEMEDI = 16
YAZMADAN_ONCE_KODLARI = frozenset(
    {BIN_YOK, BUTUNLUK, DONANIM_MESGUL, YAKICI_YOK, YEDEK_ALINAMADI, YARIM_KAYIT_YAZILAMADI, STLINK_SECILEMEDI}
)


@dataclass(frozen=True)
class BannerKaynagi:
    """D1.114 (B-4.6) — yakma SONRASI kart kimliğini portu BIRAKMADAN veren kaynak: backend'in KENDİ seri okuyucusu
    (`HeadlessCore.stm_banner_isareti` / `stm_banner_bekle`). `isaret()` yakmadan ÖNCE alınır; `bekle(isaret, sure)` o
    işaretten SONRA okunan ilk `STM_READY` satırını (yoksa None) döner. Verilmezse (CLI) port açılıp dinlenir."""

    isaret: Callable[[], int]
    bekle: Callable[[int, float], str | None]


@dataclass
class Sonuc:
    kod: int
    ozet: str = ""
    banner: str = ""
    sha256: str = ""
    yedek: str = ""
    adimlar: list[str] = field(default_factory=list)

    @property
    def tamam(self) -> bool:
        return self.kod == TAMAM


# ══════════════════════════════════════════════════════════════════════════════
def _paket_koku() -> Path | None:
    """Kurulu (donmuş) üründe `PEMF_Backend` dizini (`sys.executable`'ın yanı); kaynaktan koşuda None — paket yok."""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return None


def paketteki_yakici() -> tuple[Path | None, str]:
    """OF1 b: (paketteki sabit sürümlü yakıcı | None, açıklama). Liste exe'nin sha256'sını taşımıyorsa ya da tutmuyorsa None."""
    kok = _paket_koku()
    if kok is None:
        return None, "kaynaktan koşu — paketteki yakıcı yok"
    dizin = kok / PAKET_YAKICI_DIZINI
    exe = dizin / PAKET_YAKICI_EXE
    if not exe.is_file():
        return None, f"paketteki yakıcı yok ({exe})"
    try:
        veri = json.loads((dizin / PAKET_YAKICI_LISTESI).read_text(encoding="utf-8"))
        beklenen = str(veri["dosyalar"][PAKET_YAKICI_EXE]["sha256"]).strip().lower()
    except (OSError, ValueError, KeyError, TypeError) as e:
        return None, f"paketteki yakıcının sürüm listesi okunamadı ({type(e).__name__})"
    bulunan = sha256(exe)
    if bulunan != beklenen:
        return None, f"paketteki yakıcı BOZUK / değiştirilmiş (sha256 {bulunan[:16]}… ≠ listedeki {beklenen[:16]}…)"
    return exe, f"paketteki yakıcı (STM32CubeProgrammer {veri.get('surum', '?')}, sha256 {bulunan[:16]}…)"


def paketteki_stflash() -> tuple[Path | None, str]:
    """OF1c: (paketteki sabit sürümlü `st-flash` | None, açıklama). Listedeki HER dosya (st-flash, st-info, çip tanımı, lisans) VAR ve sha256'sı
    AYNI değilse None — yarım / elle değiştirilmiş yakıcı karta dokunmaz (çip tanımı yoksa st-flash karta hiç bağlanamazdı)."""
    kok = _paket_koku()
    if kok is None:
        return None, "kaynaktan koşu — paketteki st-flash yok"
    dizin = kok / PAKET_STLINK_DIZINI
    exe = dizin / PAKET_STFLASH_EXE
    if not exe.is_file():
        return None, f"paketteki st-flash yok ({exe})"
    try:
        veri = json.loads((dizin / PAKET_STLINK_LISTESI).read_text(encoding="utf-8"))
        dosyalar = {str(rel): str(b["sha256"]).strip().lower() for rel, b in veri["dosyalar"].items()}
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
        return None, f"paketteki st-flash'ın sürüm listesi okunamadı ({type(e).__name__})"
    eksik = [rel for rel in (PAKET_STFLASH_EXE, PAKET_STINFO_EXE) if rel not in dosyalar]
    if eksik:
        return None, f"paketteki st-flash'ın listesi eksik ({', '.join(eksik)} yok)"
    for rel, beklenen in sorted(dosyalar.items()):
        if not (dizin / rel).is_file():
            return None, f"paketteki st-flash BOZUK / eksik ({rel} yok)"
        bulunan = sha256(dizin / rel)
        if bulunan != beklenen:
            return None, (
                f"paketteki st-flash BOZUK / değiştirilmiş ({rel} sha256 {bulunan[:16]}… ≠ listedeki {beklenen[:16]}…)"
            )
    return (
        exe,
        f"paketteki st-flash (stlink {veri.get('surum', '?')}, {len(dosyalar)} dosya, sha256 {dosyalar[PAKET_STFLASH_EXE][:16]}…)",
    )


def yakici_bul() -> tuple[Path | None, str]:
    """(yakıcı | None, açıklama) — TEK yer (OF1c · Y347): ÖNCE paketteki açık lisanslı `st-flash`, sonra bugünkü sıra AYNEN: paketteki sabit
    sürüm CubeProgrammer (OF1 b; yalnız iç test kiti taşır) → PATH → CubeIDE / CubeProgrammer kurulum kökleri (glob; kurulu üründe
    `KULLANICI_YAZILIR_KOKLER` hariç — GI2-A.2). Paketteki
    kullanılamadıysa açıklama nedenini taşır (destek: hangi yakıcı, neden)."""
    st, st_bilgi = paketteki_stflash()
    if st is not None:
        return st, st_bilgi
    paket, paket_bilgi = paketteki_yakici()
    if paket is not None:
        return paket, f"{paket_bilgi} ({st_bilgi})"
    neden = f"{st_bilgi}; {paket_bilgi}"
    yol = shutil.which("STM32_Programmer_CLI")
    if yol:
        return Path(yol), f"PATH'teki yakıcı ({neden})"
    # GI3 GI2-A.2: kurulu üründe standart kullanıcının yazabildiği kökler (`KULLANICI_YAZILIR_KOKLER`) aranmaz.
    kokler = CLI_ARAMA if _paket_koku() is None else tuple(k for k in CLI_ARAMA if k not in KULLANICI_YAZILIR_KOKLER)
    for kok in kokler:
        if not kok.is_dir():
            continue
        for aday in kok.rglob("STM32_Programmer_CLI.exe"):
            return aday, f"{kok} altındaki yakıcı ({neden})"
    return None, f"yakıcı bulunamadı ({neden}; PATH'te ve {', '.join(str(k) for k in kokler)} altında da yok)"


def programmer_cli() -> Path | None:
    """Kart yazılımı yakıcısı — paketteki `st-flash` (OF1c), yoksa paketteki / PATH'teki / kurulu `STM32_Programmer_CLI.exe` (`yakici_bul`)."""
    return yakici_bul()[0]


#: 2.4.5 (İNC-L): karta bağlı kalan yakıcı bu adlardan aranır. Listeleme aracı (`st-info`) karta yazmaz, sayılmaz.
YAKICI_SURECLERI = (Path(PAKET_STFLASH_EXE).name, Path(PAKET_YAKICI_EXE).name)


def yasayan_yakici() -> str:
    """Bu bilgisayarda ŞU AN koşan yakıcı ("<ad> (pid <n>)"), yoksa "". Yakıcı sunucunun çocuğudur ama onunla ÖLMEZ (LN L3 · Y82): sunucu
    yazma ortasında çöker ya da kapatılırsa karta yazmayı sürdürür. Süreç listesi okunamazsa "" (yakıcı yok sayılır)."""
    from pemf_backend.network.headless_services import _surec_yollari

    return next((f"{ad} (pid {pid})" for ad in YAKICI_SURECLERI for pid, _yol in _surec_yollari(ad)), "")


def stflash_mi(cli: Path | Yakici) -> bool:
    """OF1c: yakıcı stlink `st-flash` mı — komut biçimi (`_komut`, `_baglan`, `stlink_sec`) ona göre kurulur. Ad üzerinden: paketteki sabit
    ad `st-flash.exe`; başka her ikili STM32CubeProgrammer biçimini konuşur (bugünkü davranış)."""
    return Path(str(cli)).name.lower() in ("st-flash.exe", "st-flash")


#: OF1c: st-flash / st-info çıktı imzaları → mevcut akışın dilinde EYLEM söyleyen neden (stlink 1.9.0 kaynağı `src/stlink-lib/usb.c`,
#: `src/st-flash/flash.c`, `src/stlink-lib/common_flash.c`; Windows çıkış kodu −1 = 4294967295 — bu PC'de gerçek ikiliyle ölçüldü 28-11).
#: Akış kodları DEĞİŞMEZ (ST-Link seçilemedi / yedek alınamadı / yakıcı hata …); neden sonucun metnine girer. ST-LINK sürücüsü (STSW-LINK009)
#: kurulu değilse libusb aygıtı açamaz ve st-flash bunu "ST-Link yok" ile AYNI satırla bildirir (usb.c `libusb_open` → atla).
STFLASH_STLINK_YOK = "ST-Link bulunamadı (USB'ye takılı değil ya da ST-LINK sürücüsü kurulu değil)"
STFLASH_MESGUL = "ST-Link başka bir program tarafından kullanılıyor"
STFLASH_PAKET_EKSIK = "yakıcı paketi eksik (çip tanım dosyası yok)"
STFLASH_DOGRULAMA = "yazma DOĞRULANAMADI (karttan okunan ≠ yazılan)"
STFLASH_KART_YOK = "karta bağlanılamadı (kart beslemesi / SWD bağlantısı)"
_STFLASH_IMZALARI = (
    (STFLASH_STLINK_YOK, ("Couldn't find any ST-Link devices",)),
    (STFLASH_MESGUL, ("unable to claim",)),
    (STFLASH_PAKET_EKSIK, ("Can't find any chip description file",)),
    (STFLASH_DOGRULAMA, ("Verification of flash failed",)),
    (
        STFLASH_KART_YOK,
        (
            "Failed to enter SWD mode",
            "Failed to connect to target",
            "Can not connect to target",
            "unknown chip id",
            "Could not find chip id",
        ),
    ),
)
#: Başarılı yazmanın st-flash'taki kanıtı: yazdıktan sonra KENDİSİ geri okuyup doğrular ve bu satırı basar. Çıkış 0 tek başına kanıt değil.
STFLASH_YAZILDI = "Flash written and verified"


def stflash_nedeni(rc: int, cikti: str, yazma: bool = False) -> str:
    """OF1c: st-flash sonucunun nedeni (`_STFLASH_IMZALARI`); imza yoksa çıkış koduyla. `yazma`da çıkış 0 + doğrulama satırı yoksa kanıtsız."""
    for neden, imzalar in _STFLASH_IMZALARI:
        if any(i in cikti for i in imzalar):
            return neden
    if yazma and rc == 0:
        return f"çıkış 0 ama '{STFLASH_YAZILDI}' satırı YOK — yazma doğrulanmamış sayılır"
    return f"st-flash hatası (çıkış {rc})"


def _neden(cli: Path | Yakici, rc: int, cikti: str, yazma: bool = False) -> str:
    """Başarısız yakıcı adımının metnine önek: st-flash'ta `[st-flash: <neden>] `; CubeProgrammer'da boş (bugünkü metin AYNEN)."""
    return f"[st-flash: {stflash_nedeni(rc, cikti, yazma)}] " if stflash_mi(cli) else ""


@dataclass(frozen=True)
class Yakici:
    """T-b: yakıcı ikilisi + SEÇİLEN ST-Link'in seri numarası. `str()` ikilinin yolu (`_kos` onu çalıştırır); bağlantı argümanları
    `_baglan` ile kurulur — `sn=` her `-c port=SWD` komutunda."""

    yol: Path
    sn: str

    @property
    def name(self) -> str:
        return self.yol.name

    def __str__(self) -> str:
        return str(self.yol)


#: Yakıcının prob listesindeki seri numarası satırı (tezgâh çıktısı `DENETIM/t2/kanit/C1_rst_once.txt`: "ST-LINK SN  : 066DFF…").
_STLINK_SN = re.compile(r"ST-?LINK\s+SN\s*:\s*([0-9A-Za-z]+)", re.IGNORECASE)


#: OF1c: `st-info --probe` prob bloğundaki seri numarası satırı (stlink 1.9.0 `src/st-info/info.c`: `printf("  serial:     %s\n", …)`).
_STINFO_SERIAL = re.compile(r"^\s*serial:\s*([0-9A-Za-z]+)\s*$", re.MULTILINE)


def _baglan(cli: Path | Yakici) -> list[str]:
    """T-b: `-c port=SWD [sn=<SN>]` (st-flash'ta `--serial <SN>`) — TEK yer. `Yakici` seçimli akışta SN HER ZAMAN gider; düz `Path` yalnız
    seçimsiz eski çağıran (birim testi) içindir — akışlar (`yakma_akisi`, `yedekten_geri_don`) her zaman `stlink_sec`ten geçer."""
    sn = getattr(cli, "sn", "")
    if stflash_mi(cli):
        return ["--serial", sn] if sn else []
    return ["-c", "port=SWD", f"sn={sn}"] if sn else ["-c", "port=SWD"]


def _komut(cli: Path | Yakici, islem: str, dosya: Path | None = None, boyut: int = 0) -> list[str]:
    """OF1c: yakıcı komutları TEK yerde — `islem` ∈ {oku, yaz, baslat}. STM32CubeProgrammer (tezgâhta doğrulanan biçim): `-c port=SWD sn=…
    -r <adr> <boy> <dosya>` · `-w <ikili> <adr> -v -rst` · `-rst`. st-flash (1.9.0): `--serial … read <dosya> <adr> <boy>` · `--reset write
    <ikili> <adr>` (yazdıktan sonra KENDİSİ doğrular) · `reset`. Bootloader'a dokunulmaz: adres her zaman `YAKMA_ADRESI`."""
    b = _baglan(cli)
    if stflash_mi(cli):
        if islem == "oku":
            return [*b, "read", str(dosya), YAKMA_ADRESI, str(boyut)]
        if islem == "yaz":
            return [*b, "--reset", "write", str(dosya), YAKMA_ADRESI]
        return [*b, "reset"]
    if islem == "oku":
        return [*b, "-r", YAKMA_ADRESI, str(boyut), str(dosya)]
    if islem == "yaz":
        return [*b, "-w", str(dosya), YAKMA_ADRESI, "-v", "-rst"]
    return [*b, "-rst"]


def stlink_sec(cli: Path, istenen_sn: str | None = None) -> tuple[str | None, str]:
    """T-b: (sn | None, açıklama) — yakıcının KENDİ listesinden (CubeProgrammer `-l st-link`; st-flash'ta aynı paketteki `st-info --probe`).

    Tek prob → onun SN'i · birden çok prob + seçim yok → None (DUR: yanlış karta yazılabilirdi) · `istenen_sn` takılı değil → None ·
    liste alınamadı / prob yok → None. Karar SN üzerinden; COM portu ile prob eşleşmesi tezgâhta ölçülür (TEZGÂH-2). Dönen SN listedeki
    biçimiyle AYNEN (st-flash `--serial` eşleşmesi bayt bayt); karşılaştırma büyük / küçük harf duyarsız."""
    if stflash_mi(cli):
        rc, cikti = _karta(Path(str(cli)).with_name("st-info.exe"), ["--probe"])
        desen = _STINFO_SERIAL
    else:
        rc, cikti = _karta(cli, ["-l", "st-link"])
        desen = _STLINK_SN
    if rc != 0:
        return None, f"ST-Link listesi alınamadı (yakıcı çıkış {rc}): {_neden(cli, rc, cikti)}{cikti[-300:]}"
    orijinal: dict[str, str] = {}
    for m in desen.finditer(cikti):
        orijinal.setdefault(m.group(1).upper(), m.group(1))
    sn_ler = list(orijinal)
    if not sn_ler:
        return None, (
            "takılı ST-Link bulunamadı (yakıcının listesi boş) — ST-Link'in USB'ye takılı olduğunu ve ST-LINK sürücüsünün "
            "(ST STSW-LINK009) kurulu olduğunu denetleyin"
        )
    if istenen_sn:
        istenen = istenen_sn.strip().upper()
        if istenen in sn_ler:
            return orijinal[istenen], f"ST-Link sn={istenen} seçildi ({len(sn_ler)} prob takılı)"
        return None, f"istenen ST-Link (sn={istenen}) takılı DEĞİL — takılı olanlar: {', '.join(sn_ler)}"
    if len(sn_ler) == 1:
        return orijinal[sn_ler[0]], f"tek ST-Link takılı — sn={sn_ler[0]} ile sabitlendi"
    return None, (
        f"{len(sn_ler)} ST-Link takılı ({', '.join(sn_ler)}) — yanlış karta yazmamak için yakılacak kartın ST-Link'ini "
        "--stlink-sn <SN> ile seçin"
    )


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for parca in iter(lambda: f.read(1024 * 1024), b""):
            h.update(parca)
    return h.hexdigest()


#: Ön kontrol HTTP zaman aşımları (sn) — yalnız AYRI süreçteki CLI yolu (`seans_ve_bobin_kontrolu`).
SAGLIK_ZAMAN_ASIMI_S = 5.0
ANLIK_ZAMAN_ASIMI_S = 8.0

#: `_json_al` sınıfları. ⚠️ D1.108 (B-10.12) + D1.111 (B-4.9): YALNIZ bağlantı reddi (portta kimse dinlemiyor) `KAPALI`dır.
HTTP_TAMAM = "tamam"
HTTP_KAPALI = "kapali"
HTTP_BELIRSIZ = "belirsiz"


def _baglanti_reddi_mi(hata: BaseException) -> bool:
    return isinstance(hata, ConnectionRefusedError) or isinstance(getattr(hata, "reason", None), ConnectionRefusedError)


def _json_al(url: str, timeout: float = 5.0) -> tuple[dict | None, str]:
    """(gövde, sınıf). Sınıf: `HTTP_TAMAM` (JSON nesnesi) · `HTTP_KAPALI` (YALNIZ bağlantı reddi) · `HTTP_BELIRSIZ`.

    ⚠️ D1.108 (B-10.12) + D1.111 (B-4.9): eskiden HER hata (5xx, 404, zaman aşımı, JSON-dışı gövde) `None` dönüyor ve
    `None` "backend kapalı — güvenli" okunuyordu: 5xx veren / asılı bir backend ya da o porttaki PEMF olmayan bir süreç
    bobin sürülürken yakmaya izin veriyordu. Artık yalnız bağlantı reddi "kapalı"; geri kalan her yanıt `BELIRSIZ` — o
    portta bir süreç VAR ve bobin durumu doğrulanamaz (fail-closed)."""
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            ham = r.read()
    except urllib.error.HTTPError:  # URLError'ın alt sınıfı — ÖNCE yakalanır: biri dinliyor ama 4xx/5xx
        return None, HTTP_BELIRSIZ
    except urllib.error.URLError as e:
        return None, (HTTP_KAPALI if _baglanti_reddi_mi(e) else HTTP_BELIRSIZ)
    except OSError as e:  # zaman aşımı (TimeoutError), bağlantı sıfırlandı…
        return None, (HTTP_KAPALI if _baglanti_reddi_mi(e) else HTTP_BELIRSIZ)
    try:
        veri = json.loads(ham.decode("utf-8", "replace"))
    except ValueError:
        return None, HTTP_BELIRSIZ
    return (veri, HTTP_TAMAM) if isinstance(veri, dict) else (None, HTTP_BELIRSIZ)


def seans_ve_bobin_kontrolu(backend: str) -> tuple[bool, str]:
    """(guvenli_mi, açıklama) — HTTP ön kontrolü: YALNIZ AYRI süreçteki CLI içindir (`tools/dev/stm_flash_cli.py`).

    ⚠️ Backend'in KENDİ yakma kararı bunu KULLANMAZ: açılış denetimi `server.run()`'dan ÖNCE koşar, kendine HTTP soramaz —
    süreç içi seans/bobin durumunu okur (`firmware_manager._surec_ici_guvenlik_kontrolu`, `yakma_akisi(guvenlik_kontrolu=…)`).
    Bkz. modül başlığındaki 1-3 numaralı değişmezler: yalnız bağlantı reddi "backend kapalı" (fail-open, bilerek); 5xx /
    4xx / zaman aşımı / JSON-dışı / PEMF olmayan yanıt "doğrulanamadı" (fail-closed)."""
    saglik, sinif = _json_al(f"{backend}/api/health", timeout=SAGLIK_ZAMAN_ASIMI_S)
    if sinif == HTTP_KAPALI:
        return True, "backend kapalı (bağlantı reddedildi — portta kimse dinlemiyor, kimse bobin sürmüyor) — güvenli"
    if saglik is None:
        return False, (
            "Backend durumu DOĞRULANAMADI (`/api/health` 5xx / 4xx / zaman aşımı / JSON-dışı yanıt): o portta bir süreç "
            "VAR ama seans/bobin durumu okunamıyor. Doğrulanamayan durumda yakılmaz — backend'i kapatıp tekrar deneyin."
        )
    if not isinstance(saglik.get("sessionActive"), bool):
        return False, (
            "`/api/health` yanıtı seans bilgisini (`sessionActive`) vermiyor — o portta PEMF backend'i olmayan bir servis "
            "olabilir ya da istek loopback değil. Doğrulanamayan durumda yakılmaz."
        )
    if saglik["sessionActive"]:
        return False, (
            "AKTİF SEANS VAR. Yakma MCU'yu resetler ve bobinler ANİDEN durur; hasta "
            "üzerindeyken bu kabul edilemez. Seansı bitirip tekrar deneyin."
        )
    anlik, _ = _json_al(f"{backend}/api/dashboard-snapshot", timeout=ANLIK_ZAMAN_ASIMI_S)
    if anlik is None:
        return False, (
            "Bobin durumu DOĞRULANAMADI (`/api/dashboard-snapshot` okunamadı). "
            "Doğrulanamayan durumda yakılmaz — backend'i kapatıp tekrar deneyin."
        )
    calisan = [
        c.get("id") for c in (anlik.get("coils") or []) if isinstance(c, dict) and (c.get("running") or c.get("active"))
    ]
    if calisan:
        return False, f"BOBİN SÜRÜLÜYOR: {calisan}. Hepsini durdurmadan yakılmaz."
    return True, "seans yok, bobin sürülmüyor"


#: `_kos` istisnayı buraya çevirir. Yakıcının kendi kodlarıyla çakışmayacak kadar yüksek.
KOSUM_ISTISNASI = 90
#: Y843 · KF-1: komut karta GÖNDERİLMEDİ (seans / bobin / kilit) — `_karta`.
KOSUM_ENGELLENDI = 91


def _karta(cli: Path, argumanlar: list[str], **secenek) -> tuple[int, str]:
    """ST-Link'e giden HER komutun (numara sorma dahil) TEK kapısı: cihaz meşgulse karta dokunulmaz (`firmware_flash_window.komut_engeli`).
    Komut sürerken pencere açıktır → "boş mu" sorusu ile komut arasında seans başlayamaz."""
    from pemf_backend.device import firmware_flash_window as pencere

    with pencere.komut_penceresi() as engel:
        if engel:
            return KOSUM_ENGELLENDI, f"KARTA DOKUNULMADI: {engel}"
        return _kos(cli, argumanlar, **secenek)


#: Dar (ANSI) karakterli programın yol okurken kullandığı kod sayfası.
_KOD_SAYFASI = "mbcs" if os.name == "nt" else "utf-8"
#: stlink araçlarının çip tanımları, `bin` klasörüne göre.
STLINK_CIP_DIZINI = "../share/stlink/config/chips"


def _dar_okunur(yol: str) -> bool:
    try:
        yol.encode(_KOD_SAYFASI)
    except UnicodeEncodeError:
        return False
    return True


def _dar_yollar(cli: Path, argumanlar: list[str]) -> tuple[list[str], dict]:
    """(argümanlar, `subprocess` seçenekleri) — KF-5: `st-flash` / `st-info` yolları dar karakterle okur. Kullanıcı adında bu Windows'un kod
    sayfasında olmayan harf varsa (İngilizce Windows'ta ş, ğ, ı, İ) ne geçici klasördeki imajı ne kendi çip tanımını açabiliyor, kart eski
    yazılımıyla kalıyordu → araç kendi klasöründen başlatılır, yollar oraya göre yazılır: kurulum da geçici klasör de aynı kullanıcının
    klasöründedir, ad yola girmez. Yollar sığıyorsa komut değişmez."""
    yol = Path(str(cli))
    if yol.name.lower() not in ("st-flash.exe", "st-info.exe") or all(map(_dar_okunur, [str(yol), *argumanlar])):
        return argumanlar, {}

    def _goreli(a: str) -> str:
        try:
            return a if _dar_okunur(a) else os.path.relpath(a, yol.parent)
        except ValueError:  # başka sürücü
            return a

    return [_goreli(a) for a in argumanlar], {
        "cwd": str(yol.parent),
        "env": {**os.environ, "STLINK_CHIPS_DIR": STLINK_CIP_DIZINI},
    }


def _kos(cli: Path, argumanlar: list[str], timeout: float = 300.0) -> tuple[int, str]:
    """Yakıcıyı çalıştır; **hiçbir istisna dışarı sızmaz** — hata KODA çevrilir.

    ⚠️ BU BİR AÇILIŞ YOLUDUR. `backend_service.main()` → `_donanim_guncellemesi_safe`
    → `firmware_manager.acilis_denetimi` → `yakma_akisi` → buraya iner. `subprocess.run`
    zaman aşımında `TimeoutExpired`, yakıcı keşiften sonra silinirse `OSError` fırlatır.
    Bu istisnalar eskiden `yedek_al`/`yak`/`yakma_akisi` boyunca YAKALANMADAN yükseliyordu;
    en üstte `_donanim_guncellemesi_safe` onları yutuyordu — ama ancak yakıcı asılmayı
    BİTİRDİKTEN sonra. O ana kadar açılış BLOKE (yedekte 300 sn, yakmada 600 sn) ve
    günlükte "zaman aşımı" diye bir şey YAZMIYORDU.

    İstisnayı koda çevirmek çağıranları DEĞİŞTİRMEDEN doğru dala düşürür (hepsi `rc != 0`
    denetliyor): `yedek_al` → YEDEK_ALINAMADI, `yak` → YAKMA_HATASI.
    ⚠️ Bu, "yedek alınamazsa YAKMA" değişmezini KORUR — asılan bir yedek alınmış sayılmaz.

    Kapı: `backend/server/tests/test_stm_flash_timeout_swallowed.py` (çıpa davranışta, kaynakta değil).
    """
    argumanlar, secenek = _dar_yollar(cli, argumanlar)
    try:
        r = hidden_process.calistir(  # konsolsuz backend'ten: kart güncellenirken siyah pencere açılmaz
            [str(cli), *argumanlar],
            **secenek,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        return KOSUM_ISTISNASI, f"ZAMAN AŞIMI: yakıcı {timeout:.0f} sn içinde bitmedi ({cli.name})"
    except OSError as e:
        return KOSUM_ISTISNASI, f"YAKICI ÇALIŞTIRILAMADI: {cli} — {e}"
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def yedek_al(cli: Path, hedef: Path, boyut: int) -> tuple[bool, str]:
    """Karttaki MEVCUT firmware'i oku. ⚠️ Alınamazsa YAKILMAZ."""
    hedef.parent.mkdir(parents=True, exist_ok=True)
    rc, cikti = _karta(cli, _komut(cli, "oku", hedef, boyut))
    if rc != 0 or not hedef.is_file() or hedef.stat().st_size == 0:
        return False, _neden(cli, rc, cikti) + cikti[-600:]
    return True, str(hedef)


def yak(cli: Path, ikili: Path) -> tuple[bool, str]:
    """Yaz + yakıcının kendi doğrulaması + reset. st-flash'ta başarı = çıkış 0 VE `STFLASH_YAZILDI` satırı (OF1c; sürüm sabit)."""
    rc, cikti = _karta(cli, _komut(cli, "yaz", ikili), timeout=600.0)
    tamam = rc == 0 and (not stflash_mi(cli) or STFLASH_YAZILDI in cikti)
    return tamam, ("" if tamam else _neden(cli, rc, cikti, yazma=True)) + cikti[-1200:]


def geri_oku(cli: Path, ikili: Path, hedef: Path) -> tuple[bool, str]:
    """TD1-e (tezgâh 2026-10-14): yakıcının kendi `-v`'sinden BAĞIMSIZ flash geri okuması — uygulama alanının ilk
    `len(ikili)` baytı yazılan ikiliyle bayt bayt AYNI mı. Tezgâhta yakmayı kanıtlayan tek şey buydu (banner iki imajda da
    aynıydı). Okuma `yedek_al` ile AYNI komut biçimi (`-c port=SWD -r <adr> <boy> <dosya>`, tezgâhta doğrulandı)."""
    hedef.parent.mkdir(parents=True, exist_ok=True)
    boyut = ikili.stat().st_size
    rc, cikti = _karta(cli, _komut(cli, "oku", hedef, boyut))
    if rc != 0 or not hedef.is_file():
        return False, "geri okuma YAPILAMADI: " + _neden(cli, rc, cikti) + cikti[-300:]
    okunan = hedef.read_bytes()[:boyut]
    beklenen = ikili.read_bytes()
    if okunan == beklenen:
        return True, f"geri okuma: {boyut} B bayt bayt AYNI (sha256 {sha256(ikili)[:16]}…)"
    ilk = next((i for i, (a, b) in enumerate(zip(okunan, beklenen)) if a != b), min(len(okunan), len(beklenen)))
    return False, f"geri okuma FARKLI: ilk fark ofset {ilk} (okunan {len(okunan)} B / yazılan {boyut} B)"


def bellek_ayni_mi(boyut: int, ozet: str, *, stlink_sn: str | None, kok: Path) -> tuple[bool | None, str]:
    """Y876: kartın belleğinin ilk `boyut` baytı `ozet` (SHA256) mi — karta YAZMADAN. None: bakılamadı (yakıcı / ST-Link yok, okuma olmadı).

    Okuma çekirdeği durdurabilir → ardından kart yeniden başlatılır."""
    cli = programmer_cli()
    if cli is None:
        return None, YAKICI_YOK_METNI
    sn, bilgi = stlink_sec(cli, stlink_sn)
    if sn is None:
        return None, bilgi
    cli = Yakici(cli, sn)
    hedef = Path(kok) / "karsilastirma.bin"
    try:
        tamam, cikti = yedek_al(cli, hedef, boyut)
        bulunan = hashlib.sha256(hedef.read_bytes()[:boyut]).hexdigest() if tamam else ""
    except OSError as e:  # dosyayı başka program tutuyor (virüs tarayıcısı): bakılamadı, «bellek farklı» değil
        tamam, cikti = False, f"karşılaştırma dosyası okunamadı: {e}"
    finally:
        with contextlib.suppress(OSError):  # kalan dosyanın üzerine sonraki okuma yazar
            hedef.unlink(missing_ok=True)
    baslat(cli)
    return (bulunan == ozet.lower(), "") if tamam else (None, cikti)


def baslat(cli: Path) -> tuple[bool, str]:
    """TD1-e: geri okumadan SONRA kartı yeniden başlat (`-c port=SWD -rst` — tezgâhta kullanılan komut): SWD bağlantısı çekirdeği
    durdurmuş olabilir; kart açılış satırlarını basar, doğrulama o satırlarla yapılır."""
    rc, cikti = _karta(cli, _komut(cli, "baslat"))
    return rc == 0, ("" if rc == 0 else _neden(cli, rc, cikti)) + cikti[-300:]


def banner_dogrula(port: str | None = None) -> tuple[bool | None, str, str]:
    """(uyumlu, sebep, ham) — portu KENDİSİ açar (CLI yolu): banner bekler + AKTİF kart doğrulaması (`kart_dogrula`: Y68 kimlik
    sorgusu + sıfır-duty yoklaması). Kart KENDİNİ doğrulamadan yakma başarılı sayılmaz.

    ⚠️ TD1-e (tezgâh 2026-10-14): yakmadan önceki ve sonraki banner birebir aynıydı → banner'a bakan adım iki yönde de "uyum=True"
    dedi. Karar artık KANITTAN (`satirlardan_karar`, backend çekirdeğiyle aynı): Y68 beyanı (`pkt=`) ya da paket kabulü (STM_OK)
    → True; arada kabul olmadan 3 CRC NACK (eski firmware hâlâ koşuyor) → False; yalnız banner → None ("doğrulanamadı").
    ⚠️ D1.114 (B-4.6): açılamayan port eskiden `except Exception: continue` ile YUTULUYOR, sonuç "hiç görülmedi" oluyordu
    (backend portu tutarken her seferinde). Artık TÜM adaylar açılamadıysa sebep `PORT_ACILAMADI_ONEKI` ile başlar
    (`banner_dinle` notu: "port meşgul" ile "hiçbir şey duyulmadı" farklı arızalardır)."""
    portlar = port_adaylari(port)
    if not portlar:
        return None, "seri port bulunamadı — banner okunamadı", ""
    acilamayan: list[str] = []
    for p in portlar:
        try:
            satirlar, _ozet = kart_dogrula(p, BANNER_SURESI)
        except Exception as e:  # noqa: BLE001 — port meşgul/yok: SAYILIR, sonraki adaya geç
            acilamayan.append(f"{p}: {type(e).__name__}: {str(e)[:120]}")
            continue
        if not any("STM_" in s for s in satirlar):
            continue
        uyumlu, sebep, kimlik = satirlardan_karar(satirlar, STM_PAKET_BOBIN_SAYISI)
        ham = kimlik.ham if kimlik is not None else next((s for s in satirlar if "STM_" in s), "")
        if uyumlu is True:
            sebep = "kart kendini doğruladı (Y68 kimlik beyanı / paket kabulü — STM_OK)"
        return uyumlu, sebep or "kart uyumu doğrulanamadı (yalnız banner)", ham
    if len(acilamayan) == len(portlar):
        return (
            None,
            (
                f"{PORT_ACILAMADI_ONEKI} — kart kimliği okunamadı, uyum DOĞRULANAMADI. Port başka bir süreçte açık (backend "
                f"çalışıyorsa portu o tutar: kapatıp yeniden deneyin). Ayrıntı: {'; '.join(acilamayan)}"
            ),
            "",
        )
    return None, "STM_READY satırı hiç görülmedi (karta RESET atmayı deneyin)", ""


def _banner_kaynaktan(kaynak: BannerKaynagi, isaret: int, sure: float | None = None) -> tuple[bool | None, str, str]:
    """(uyumlu, sebep, ham) — D1.114: banner, portu tutan çekirdeğin okuyucusundan (`isaret`ten SONRA gelen ilk satır)."""
    ham = kaynak.bekle(isaret, BANNER_SURESI if sure is None else sure)
    if not ham:
        return None, "yakma sonrası STM_READY satırı süresinde görülmedi (backend seri okuyucusu)", ""
    uyumlu, sebep = uyum_denetle(banner_ayristir(ham), STM_PAKET_BOBIN_SAYISI)
    return uyumlu, sebep or "banner uyumlu", ham


# ══════════════════════════════════════════════════════════════════════════════
def yakma_akisi(
    ikili: Path,
    *,
    beklenen_sha256: str = "",
    port: str | None = None,
    backend: str = "http://127.0.0.1:8000",
    guvenlik_kontrolu: Callable[[], tuple[bool, str]] | None = None,
    banner_kaynagi: BannerKaynagi | None = None,
    yedek_dizin: Path | None = None,
    kuru: bool = False,
    yakma_oncesi: Callable[[Path], None] | None = None,
    stlink_sn: str | None = None,
    mevcut_yedek: Path | None = None,
    geri_oncesi: Callable[[], None] | None = None,
) -> Sonuc:
    """Tam akış. Yan etkiler YALNIZ burada; karar mantığı yukarıdaki parçalarda.

    `guvenlik_kontrolu`: verilirse seans/bobin ön kontrolü BUNUNLA yapılır (backend'in kendi yakması — süreç içi durum,
    D1.108 + D1.111); verilmezse `backend` adresine HTTP ön kontrolü (CLI). İstisna fırlatırsa yakılmaz (fail-closed).
    `banner_kaynagi`: verilirse yakma sonrası kimlik portu BIRAKMADAN o kaynaktan okunur (backend — D1.114); verilmezse
    port açılıp dinlenir (CLI; port açılamazsa PORT_MESGUL).
    `yakma_oncesi` (LN L1 · Y82): verilirse yedek alındıktan SONRA, karta ilk yazımdan hemen ÖNCE yedeğin yoluyla çağrılır (backend'in
    "yarım yakma" kaydı); istisna fırlatırsa YAKILMAZ (`YARIM_KAYIT_YAZILAMADI`).
    `mevcut_yedek` (Y843): yarıda kesilen yazmanın ÖNCESİNDE alınmış yedek — verilirse karttan yeni yedek ALINMAZ (karttaki yarım
    yazılmış bellek geri dönülecek yazılım değildir); geri dönüş onunla yapılır.
    `geri_oncesi` (Y876): yeni yazılım tutmayınca eskisi karta geri yazılmadan hemen önce; fırlatırsa YAZILMAZ (`GERI_DONUS_BASARISIZ`).
    `stlink_sn` (T-b): yakılacak kartın ST-Link'i; verilmezse yalnız TEK prob takılıyken onun SN'i (`stlink_sec`) — aksi hâlde
    karta dokunmadan `STLINK_SECILEMEDI`."""
    adimlar: list[str] = []
    ikili = Path(ikili).resolve()
    if not ikili.is_file():
        return Sonuc(BIN_YOK, f".bin yok: {ikili}", adimlar=adimlar)

    ozet = sha256(ikili)
    adimlar.append(f"ikili {ikili.name} ({ikili.stat().st_size} bayt) sha256={ozet}")
    if beklenen_sha256 and beklenen_sha256.lower() != ozet:
        return Sonuc(BUTUNLUK, f"beklenen {beklenen_sha256.lower()}, bulunan {ozet}", sha256=ozet, adimlar=adimlar)

    if guvenlik_kontrolu is not None:
        try:
            guvenli, aciklama = guvenlik_kontrolu()
        except Exception as e:  # noqa: BLE001 — doğrulanamayan durumda yakılmaz
            guvenli, aciklama = False, f"seans/bobin durumu DOĞRULANAMADI ({type(e).__name__}) — yakılmaz"
    else:
        guvenli, aciklama = seans_ve_bobin_kontrolu(backend.rstrip("/"))
    adimlar.append(f"donanım: {aciklama}")
    if not guvenli:
        return Sonuc(DONANIM_MESGUL, aciklama, sha256=ozet, adimlar=adimlar)

    cli = programmer_cli()
    if cli is None:
        return Sonuc(YAKICI_YOK, YAKICI_YOK_METNI, sha256=ozet, adimlar=adimlar)
    adimlar.append(f"yakıcı: {cli}")
    sn, sn_bilgi = stlink_sec(cli, stlink_sn)
    adimlar.append(f"ST-Link: {sn_bilgi}")
    if sn is None:
        return Sonuc(STLINK_SECILEMEDI, sn_bilgi, sha256=ozet, adimlar=adimlar)
    cli = Yakici(cli, sn)

    if kuru:
        return Sonuc(TAMAM, "KURU KOŞUM — kontroller geçti, yakma yapılmadı", sha256=ozet, adimlar=adimlar)

    kok = Path(yedek_dizin or (ikili.parent / "firmware_yedek"))
    if mevcut_yedek is not None:
        yedek, tamam, bilgi = Path(mevcut_yedek), True, ""
        adimlar.append(f"yedek: yarım kalan yazmadan önceki kullanılıyor ({yedek})")
    else:
        yedek = kok / f"pemf_yedek_{time.strftime('%Y%m%d_%H%M%S')}.bin"
        while yedek.exists():  # Y876: aynı saniye / geri giden saat → başka kartın yedeğinin üzerine okunmaz
            yedek = yedek.with_stem(yedek.stem + "_2")
        tamam, bilgi = yedek_al(cli, yedek, UYGULAMA_ALANI_BAYT)  # D1.113: yeni ikilinin boyu DEĞİL (kesik yedek)
        adimlar.append(f"yedek: {'alındı ' + bilgi if tamam else 'ALINAMADI'}")
    if not tamam:
        return Sonuc(
            YEDEK_ALINAMADI,
            "yedek alınamadı — geri dönüşü olmayan işlem YAPILMAZ: " + bilgi,
            sha256=ozet,
            adimlar=adimlar,
        )

    if yakma_oncesi is not None:
        try:
            yakma_oncesi(yedek)
        except Exception as e:  # noqa: BLE001 — kayıtsız yakma YOK (Y82)
            adimlar.append(f"yarım yakma kaydı: YAZILAMADI ({type(e).__name__})")
            return Sonuc(
                YARIM_KAYIT_YAZILAMADI,
                f"'yarım yakma' kaydı yazılamadı ({type(e).__name__}: {e}) — yarıda kalan yakma açılışta tanınamazdı; YAKILMADI",
                sha256=ozet,
                yedek=str(yedek),
                adimlar=adimlar,
            )
        adimlar.append("yarım yakma kaydı: yazıldı")

    # D1.114: işaret yakmadan ÖNCE — `-rst` sonrası banner `yak` dönmeden gelebilir.
    isaret = banner_kaynagi.isaret() if banner_kaynagi is not None else 0
    tamam, cikti = yak(cli, ikili)
    adimlar.append("yakma: " + ("yazıldı + doğrulandı (-v)" if tamam else "YAKICI HATA"))
    if not tamam:
        return Sonuc(YAKMA_HATASI, cikti, sha256=ozet, yedek=str(yedek), adimlar=adimlar)

    # ⚠️ TD1-e (tezgâh 2026-10-14): yakmadan önceki ve sonraki banner BİREBİR aynıydı — banner adımı yakmayı KANITLAMAZ.
    # Kanıt: (1) yakıcının `-v`'si (yukarıda) + (2) BAĞIMSIZ geri okuma (flash = yazılan ikili) + (3) kartın KENDİ doğrulaması
    # (Y68 kimlik beyanı `pkt=` / paket kabulü STM_OK; eski firmware hâlâ koşuyorsa CRC NACK → uyumsuz → geri dönüş).
    g_ok, g_bilgi = geri_oku(cli, ikili, kok / f"geri_okuma_{time.strftime('%Y%m%d_%H%M%S')}.bin")
    adimlar.append(g_bilgi)
    r_ok, r_bilgi = baslat(cli)
    adimlar.append("yeniden başlatma: " + ("tamam (-rst)" if r_ok else f"YAPILAMADI ({r_bilgi})"))

    def _geri_don(neden: str, basari_kodu: int, banner_ham: str) -> Sonuc:
        """⚠️ D1.112 (B-4.7): geri dönüşün SONUCU ve geri dönülen firmware'in KİMLİĞİ sonuç koduna yansır. Eskiden yakıcı
        hatası yalnız adım metnine yazılıp HER durumda UYUMSUZ_GERI_DONULDU dönüyordu — kart ne yeni ne eski firmware'le
        doğrulanmışken durum "geri dönüldü" ile aynıydı. TD1-e: geri okuma tutmazsa da aynı yol (`basari_kodu` farklı)."""
        try:
            if geri_oncesi is not None:
                geri_oncesi()
        except Exception as e:  # noqa: BLE001 — sayılamayan yazma başlamaz
            adimlar.append(f"GERİ DÖNÜŞ: yazma hakkı alınamadı ({type(e).__name__}) — karta YAZILMADI")
            return Sonuc(
                GERI_DONUS_BASARISIZ,
                f"{neden} VE eski firmware'e GERİ DÖNÜLMEDİ ({type(e).__name__}: {e}) — ST-Link ile ELLE kurtarın: yedek {yedek} → {YAKMA_ADRESI}",
                banner=banner_ham,
                sha256=ozet,
                yedek=str(yedek),
                adimlar=adimlar,
            )
        isaret_geri = banner_kaynagi.isaret() if banner_kaynagi is not None else 0
        geri, geri_cikti = yak(cli, yedek)
        if not geri:
            adimlar.append("GERİ DÖNÜŞ: YAKICI HATA")
            return Sonuc(
                GERI_DONUS_BASARISIZ,
                f"{neden} VE eski firmware'e GERİ DÖNÜŞ YAKILAMADI — kart ne yeni ne eski firmware'le doğrulanmış. ST-Link ile "
                f"ELLE kurtarın: yedek {yedek} → {YAKMA_ADRESI}. Yakıcı: {geri_cikti[-300:]}",
                banner=banner_ham,
                sha256=ozet,
                yedek=str(yedek),
                adimlar=adimlar,
            )
        adimlar.append("GERİ DÖNÜŞ: eski firmware yakıldı")
        # ⚠️ SGI-3.4 (TD1-e'nin ilkesi geri dönüşe de): "banner yakmayı KANITLAMAZ" — geri dönüş yazımı da BAĞIMSIZ geri okumayla
        # yedekle bayt bayt AYNI olmadan "geri dönüldü" denmez (tezgâh geri dönüşü 2 MB geri okumayla doğruladı). Aynı arızalı
        # flash / ST-Link yeni ikiliyi tutmadıysa yedeği de tutmayabilir; kart o zaman ne yeni ne eski imajdadır.
        gd_ok, gd_bilgi = geri_oku(cli, yedek, kok / f"geri_donus_okuma_{time.strftime('%Y%m%d_%H%M%S')}.bin")
        adimlar.append("geri dönüş " + gd_bilgi)
        gr_ok, gr_bilgi = baslat(cli)
        adimlar.append("geri dönüş yeniden başlatma: " + ("tamam (-rst)" if gr_ok else f"YAPILAMADI ({gr_bilgi})"))
        if not gd_ok:
            return Sonuc(
                GERI_DONUS_BASARISIZ,
                f"{neden} VE eski firmware'e GERİ DÖNÜŞ TUTMADI ({gd_bilgi}) — kart ne yeni ne eski firmware'le doğrulanmış. "
                f"Kartı sahaya TAKMAYIN; ST-Link ile ELLE kurtarın: yedek {yedek} → {YAKMA_ADRESI}, ardından tam geri okuma.",
                banner=banner_ham,
                sha256=ozet,
                yedek=str(yedek),
                adimlar=adimlar,
            )
        if banner_kaynagi is not None:
            g_uyumlu, g_sebep, g_ham = _banner_kaynaktan(banner_kaynagi, isaret_geri)
        else:
            time.sleep(2.0)
            g_uyumlu, g_sebep, g_ham = banner_dogrula(port)
        adimlar.append(f"geri dönüş banner: {g_ham or '(okunamadı)'} → uyum={g_uyumlu} ({g_sebep})")
        if not g_ham:
            return Sonuc(
                GERI_DONUS_DOGRULANAMADI,
                f"{neden}; eski firmware yakıldı ama kart KİMLİĞİNİ söylemedi ({g_sebep}) — geri dönüş DOĞRULANAMADI. Kartı "
                f"yeniden başlatıp açılış satırını kontrol edin; açılmıyorsa ST-Link ile yedek {yedek} → {YAKMA_ADRESI}.",
                banner=banner_ham,
                sha256=ozet,
                yedek=str(yedek),
                adimlar=adimlar,
            )
        return Sonuc(
            basari_kodu,
            f"{neden} — eski firmware'e geri dönüldü (kart açılışta: {g_ham})",
            banner=banner_ham,
            sha256=ozet,
            yedek=str(yedek),
            adimlar=adimlar,
        )

    if not g_ok:
        return _geri_don(f"yazılan ikili flash'ta DOĞRULANAMADI ({g_bilgi})", GERI_OKUMA_TUTMADI, "")

    if banner_kaynagi is not None:
        uyumlu, sebep, ham = _banner_kaynaktan(banner_kaynagi, isaret)
    else:
        time.sleep(2.0)  # kart açılış banner'ını bassın (CLI portu kendisi açar)
        uyumlu, sebep, ham = banner_dogrula(port)
    adimlar.append(f"kart doğrulaması: {ham or '(okunamadı)'} → uyum={uyumlu} ({sebep})")

    if uyumlu is None and sebep.startswith(PORT_ACILAMADI_ONEKI):
        # D1.114: "hiç görülmedi"den AYRI — uyum DOĞRULANAMADI, geri dönüş sebebi değil (üç-durumlu kural).
        return Sonuc(PORT_MESGUL, sebep, banner=ham, sha256=ozet, yedek=str(yedek), adimlar=adimlar)

    if uyumlu is False:
        return _geri_don(f"yeni firmware UYUMSUZ ({sebep})", UYUMSUZ_GERI_DONULDU, ham)

    if uyumlu is None:
        # T-a (sahip Y195; bkz. modül başlığı, 5): kart yeni firmware'le kendini doğrulamadı → kanıtsız imaj kartta BIRAKILMAZ.
        return _geri_don(f"yeni firmware kartta kendini DOĞRULAMADI ({sebep})", DOGRULANAMADI_GERI_DONULDU, ham)

    return Sonuc(
        TAMAM,
        "yakıldı; geri okuma bayt bayt AYNI; kart kendini doğruladı (Y68 kimlik beyanı / paket kabulü)",
        banner=ham,
        sha256=ozet,
        yedek=str(yedek),
        adimlar=adimlar,
    )


def yedekten_geri_don(
    yedek: Path,
    *,
    guvenlik_kontrolu: Callable[[], tuple[bool, str]],
    banner_kaynagi: BannerKaynagi | None = None,
    kok: Path | None = None,
    port: str | None = None,
    stlink_sn: str | None = None,
    yazma_oncesi: Callable[[], None] | None = None,
) -> Sonuc:
    """LN L1 · Y82 (sahip) — YARIDA KALAN yakmanın açılış kurtarması: önceki firmware'in YEDEĞİNİ karta geri yazar.

    Sıra `yakma_akisi`nın geri dönüşüyle AYNI (D1.112 · SGI-3.4): ön kontrol (seans / bobin — fail-closed) → yakıcı → yaz → BAĞIMSIZ geri
    okuma (yedekle bayt bayt AYNI olmadan "geri dönüldü" denmez) → yeniden başlat → kartın kimliği. Sonuç: `TAMAM` (geri dönüldü ve
    doğrulandı) · `GERI_DONUS_BASARISIZ` (yazılamadı / geri okuma tutmadı) · `GERI_DONUS_DOGRULANAMADI` (kart kimliğini söylemedi) ·
    `DONANIM_MESGUL` / `YAKICI_YOK` / `BIN_YOK` / `STLINK_SECILEMEDI` (karta dokunulmadı; T-b: ST-Link SN ile seçilir).

    `yazma_oncesi` (Y876): karta ilk yazımdan hemen önce; fırlatırsa YAZILMAZ (`YARIM_KAYIT_YAZILAMADI`)."""
    adimlar: list[str] = []
    yedek = Path(yedek)
    if not yedek.is_file() or yedek.stat().st_size == 0:
        return Sonuc(BIN_YOK, f"geri dönülecek yedek yok: {yedek}", adimlar=adimlar)
    try:
        guvenli, aciklama = guvenlik_kontrolu()
    except Exception as e:  # noqa: BLE001 — doğrulanamayan durumda yakılmaz
        guvenli, aciklama = False, f"seans/bobin durumu DOĞRULANAMADI ({type(e).__name__}) — yakılmaz"
    adimlar.append(f"donanım: {aciklama}")
    if not guvenli:
        return Sonuc(DONANIM_MESGUL, aciklama, yedek=str(yedek), adimlar=adimlar)
    cli = programmer_cli()
    if cli is None:
        return Sonuc(YAKICI_YOK, YAKICI_YOK_METNI, yedek=str(yedek), adimlar=adimlar)
    sn, sn_bilgi = stlink_sec(cli, stlink_sn)
    adimlar.append(f"ST-Link: {sn_bilgi}")
    if sn is None:
        return Sonuc(STLINK_SECILEMEDI, sn_bilgi, yedek=str(yedek), adimlar=adimlar)
    cli = Yakici(cli, sn)
    kok = Path(kok or yedek.parent)
    isaret = banner_kaynagi.isaret() if banner_kaynagi is not None else 0
    try:
        if yazma_oncesi is not None:
            yazma_oncesi()
    except Exception as e:  # noqa: BLE001 — sayılamayan yazma başlamaz
        return Sonuc(
            YARIM_KAYIT_YAZILAMADI,
            f"{type(e).__name__}: {yedek}",
            yedek=str(yedek),
            adimlar=adimlar,
        )
    tamam, cikti = yak(cli, yedek)
    adimlar.append("yedek geri yazma: " + ("yazıldı (-v)" if tamam else "YAKICI HATA"))
    if not tamam:
        return Sonuc(
            GERI_DONUS_BASARISIZ,
            f"yedek karta GERİ YAZILAMADI — ST-Link ile ELLE kurtarın: yedek {yedek} → {YAKMA_ADRESI}. Yakıcı: {cikti[-300:]}",
            yedek=str(yedek),
            adimlar=adimlar,
        )
    g_ok, g_bilgi = geri_oku(cli, yedek, kok / f"kurtarma_okuma_{time.strftime('%Y%m%d_%H%M%S')}.bin")
    adimlar.append("kurtarma " + g_bilgi)
    r_ok, r_bilgi = baslat(cli)
    adimlar.append("yeniden başlatma: " + ("tamam (-rst)" if r_ok else f"YAPILAMADI ({r_bilgi})"))
    if not g_ok:
        return Sonuc(
            GERI_DONUS_BASARISIZ,
            f"yedek yazıldı ama geri okuma TUTMADI ({g_bilgi}) — kartı sahaya TAKMAYIN; ST-Link ile ELLE kurtarın: yedek {yedek} → "
            f"{YAKMA_ADRESI}",
            yedek=str(yedek),
            adimlar=adimlar,
        )
    if banner_kaynagi is not None:
        uyumlu, sebep, ham = _banner_kaynaktan(banner_kaynagi, isaret)
    else:
        time.sleep(2.0)
        uyumlu, sebep, ham = banner_dogrula(port)
    adimlar.append(f"kurtarma banner: {ham or '(okunamadı)'} → uyum={uyumlu} ({sebep})")
    if not ham:
        return Sonuc(
            GERI_DONUS_DOGRULANAMADI,
            f"yedek geri yazıldı (geri okuma AYNI) ama kart KİMLİĞİNİ söylemedi ({sebep}) — kartı yeniden başlatıp açılış satırını kontrol "
            f"edin; açılmıyorsa ST-Link ile yedek {yedek} → {YAKMA_ADRESI}",
            yedek=str(yedek),
            adimlar=adimlar,
        )
    return Sonuc(
        TAMAM,
        f"yarım kalan yakmadan sonra önceki firmware geri yazıldı ve doğrulandı (kart açılışta: {ham})",
        banner=ham,
        yedek=str(yedek),
        adimlar=adimlar,
    )


def elle_kurtarma(
    ikili: Path,
    *,
    beklenen_sha256: str,
    port: str | None = None,
    backend: str = "http://127.0.0.1:8000",
    yedek_dizin: Path | None = None,
    stlink_sn: str | None = None,
) -> Sonuc:
    """T-a — ELLE KURTARMA (prosedür "Geri dönüş · Elle kurtarma"; CLI `tools/dev/stm_flash_cli.py --kurtarma`): bilinen bir imajı (çoğunlukla
    Adım 2'nin tam yedeği — eski 120 B saha imajı olabilir) karta yazar ve uyum hükmüyle GERİ ALMAZ.

    ⚠️ NEDEN AYRI YOL: `yakma_akisi` artık kendini doğrulamayan firmware'den önceki imaja OTOMATİK döner (T-a). Elle kurtarmada yazılan
    eski imaj bu ürünün paketini bilerek reddeder → akış onu "uyumsuz" sayıp kurtarmayı GERİ ALIRDI. Ölçüt: SHA-256 (ZORUNLU) + ön kontrol
    (seans / bobin — fail-closed) + yaz + bağımsız geri okuma (bayt bayt) + kartın konuşması; uyum yalnız adımlarda raporlanır.
    Yazma `yedekten_geri_don` ile AYNI sıradır (D1.112 · SGI-3.4)."""
    ikili = Path(ikili).resolve()
    if not ikili.is_file():
        return Sonuc(BIN_YOK, f".bin yok: {ikili}")
    ozet = sha256(ikili)
    if not beklenen_sha256 or beklenen_sha256.lower() != ozet:
        return Sonuc(
            BUTUNLUK,
            f"elle kurtarmada --sha256 ZORUNLU ve tutmalı: beklenen {beklenen_sha256.lower() or '(verilmedi)'}, bulunan {ozet}",
            sha256=ozet,
        )
    s = yedekten_geri_don(
        ikili,
        guvenlik_kontrolu=lambda: seans_ve_bobin_kontrolu(backend.rstrip("/")),
        kok=Path(yedek_dizin) if yedek_dizin else None,
        port=port,
        stlink_sn=stlink_sn,
    )
    s.sha256 = ozet
    if s.kod == TAMAM:
        s.ozet = f"elle kurtarma: {ikili.name} yazıldı, geri okuma bayt bayt AYNI, kart konuştu ({s.banner})"
    return s
