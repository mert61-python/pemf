# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""PEMF felaket kurtarma aracı — yedekleri BAŞKA bir makinede açılabilir kılar.

NE ZAMAN KULLANILIR
    Klinik cihazının anakartı/diski öldü ya da Windows yeniden kuruldu. Elinizde
    yalnız yedek dizini (.db dosyaları + kurtarma-zarfi.enc) ve operatörün sakladığı
    KURTARMA KODU var.

NEDEN GEREKLİ
    Yedek .db dosyaları SQLCipher ile şifreli; anahtar eski makinede DPAPI
    (CRYPTPROTECT_LOCAL_MACHINE) ile sarılıydı → o makine olmadan çözülemez.
    Kurtarma zarfı anahtarların koda-bağlı bir kopyasını taşır.

KULLANIM — SAHADA (Python YOK; launcher'ın kurduğu EXE'nin alt komutu, Komut İstemi / cmd penceresinde)
    set EXE="%LOCALAPPDATA%\\PEMF Vet Client\\runtime\\PEMF_Backend\\PEMF_Backend.exe"

    # Sadece göster (hiçbir şey yazmaz) — kod SORULUR (gizli istem, ekranda görünmez):
    %EXE% --kurtarma --zarf E:\\PEMF_Yedek\\kurtarma-zarfi.enc

    # Anahtarları BU makinenin sır deposuna yaz (yeni kurulum için):
    %EXE% --kurtarma --zarf ... --yaz --ilk-acilis
    ⚠️ GY-B5 (Y337): kod KOMUT SATIRINA yazılmaz (kabuk geçmişi + süreç listesi); `--kod` yalnız otomasyon / test içindir.
    ⚠️ GY-B4 (Y337): kurulum programı uygulamayı kurulumdan sonra KENDİSİ açar → `--ilk-acilis` ilk açılışın BOŞ dosyalarını
       kenara alıp anahtarları yazar; veri olan kökte hiçbir şeye dokunmadan DURUR.

    # Bu makinedeki kurtarma kodunu göster (cihaz hâlâ çalışıyorken):
    %EXE% --kurtarma --kodu-goster

    # Şifreli operatör hesapları yedeğini düz auth_users.db'ye çöz (--yaz'dan SONRA):
    %EXE% --kurtarma --hesap-yedegi pemf_auth_users_<tarih>.db --cikti <veri-dizini>\\auth_users.db

    Kaynak ağacında (geliştirme) aynı bayraklarla: python backend/server/src/pemf_backend/kurtarma.py ...
    ⚠️ D2.75 (B-11.5): aracın ve ürünün yazdığı yönergeler komutu TEK kaynaktan alır (`pemf_backend.maintenance.backup_recovery.kurtarma_komutu`).

GERİ YÜKLEME SIRASI
    1) Yeni makineye PEMF'i kurun. Kurulum programı uygulamayı açarsa KAPATIN (sorun değil — yeni boş anahtarlar üretilir).
    2) Bu aracı --yaz --ilk-acilis ile çalıştırın: uygulama açılmışsa ilk açılışın BOŞ dosyalarını kendisi kenara alır;
       makinede hasta / seans / hesap verisi VARSA hiçbir şeye dokunmadan durur.
    3) Yedek dizinindeki EN YENİ dosyaları veri dizinine kopyalayın:
         pemf_treatment_history_<tarih>.db  ->  pemf_treatment_history.db
         pemf_patients_<tarih>.db           ->  patients.db
       Operatör hesapları (D2.51 · A-32): pemf_auth_users_<tarih>.db şifreliyse --hesap-yedegi ile
       auth_users.db'ye çözün; şifresiz kurulumda auth_users.db adıyla kopyalayın. Ayarlar:
       pemf_config_<tarih>.json -> config.json, pemf_system_settings_<tarih>.json -> system_settings.json
       (SIRSIZ — MQTT kullanıcı/parola ve API anahtarını yeniden girin).
    4) Servisi başlatın.
"""

import argparse
import getpass
import os
import sys
from pathlib import Path


# ── DEPO KÖKÜ + BACKEND YOLU ─────────────────────────────────────────────────
# ⚠️ Bu betik 2026-09-18 klasör taşımasından (F4: `backend/server/src/pemf_backend/`) beri ÖLÜYDÜ: `utils`
#    artık depo kökünde değil. Açılışta `ModuleNotFoundError: No module named 'utils'`.
#    Ölçüldü 2026-09-21; kapı: tools/dev/tests/test_betikler_ACILIYOR.py
# ⚠️ SABİT DERİNLİK YAZILMAZ — kök İŞARET DOSYASIYLA yukarı aranır.
# ⚠️ D2.35 (B-10.59): DONMUŞ EXE'de (`PEMF_Backend.exe --kurtarma` — sahadaki TEK kurtarma yolu) kaynak ağacı YOKTUR: modüller paketin
#    içinden gelir, işaret dosyası (`pyproject.toml`) pakete girmez. Kök araması yeni makinede (depo yok — tam da kurtarma anı) İÇE
#    AKTARMA anında RuntimeError ile ölüyordu → anakartı ölen klinik zarfı açamazdı. `pemf_backend.common.path_utils.kaynak_kokunu_bul` ile AYNI
#    kural: donmuşken ARAMA YAPILMAZ ve yol EKLENMEZ (yukarı yürümek depoya çıkıp paketi gölgeleyebilir). (`pemf_backend.common.path_utils`
#    burada içe aktarılamaz: kaynak ağacında `utils` bu yollar eklenmeden bulunmaz.)
#    Kapı: backend/server/tests/test_kurtarma_DONMUS_EXEde_DEPO_DISINDA_acilir_D235.py
def _depo_koku(bas: Path) -> Path | None:
    if getattr(sys, "frozen", False):
        return None
    for aday in (bas, *bas.parents):
        if (aday / "pyproject.toml").is_file() and (aday / "backend" / "server" / "src" / "pemf_backend").is_dir():
            return aday
    raise RuntimeError("depo kökü bulunamadı (işaret: pyproject.toml + backend/server/src/pemf_backend)")


_KOK = _depo_koku(Path(__file__).resolve())
for _yol in (_KOK, _KOK / "backend" / "server" / "src") if _KOK is not None else ():
    if str(_yol) not in sys.path:
        sys.path.insert(0, str(_yol))

from pemf_backend.maintenance.backup_recovery import (  # noqa: E402
    CODE_FILE_NAME,
    ENVELOPE_NAME,
    format_code,
    kurtarma_komutu,
    open_envelope,
)


def _show_local_code() -> int:
    from pemf_backend.security import secrets_manager as sm

    try:
        code = sm.get_secret("backup_recovery_code", generate=False)
    except Exception as e:
        print(f"HATA: kurtarma kodu okunamadi: {e}")
        return 2
    if not code:
        print("Bu kurulumda henuz kurtarma kodu URETILMEMIS.")
        print("Ilk yedek alindiginda uretilir (varsayilan: gunde bir).")
        return 1
    print()
    print("  KURTARMA KODU:  " + format_code(code))
    print()
    print("  Bu kodu MAKINE DISINDA saklayin (kasa / parola yoneticisi).")
    print("  Yedekleri baska bir makinede acmanin TEK yolu budur.")
    print()
    return 0


# ⚠️ GY-B5 (Y337 · istem 61 5b): yönergeler kodu KOMUT SATIRINA yazdırmaz (kabuk geçmişi + süreç listesi) — araç `--kod`
#    verilmezse gizli istemle sorar. Yönerge satırlarının altına bu cümle eklenir.
KOD_SORULUR = "Kod soruldugunda yazin (ekranda gorunmez)."

# ⚠️ GY-B4 (Y337): kurulum programı kurulumu bitirince uygulamayı KENDİSİ açar (`install_and_launch`) → yeni makinede YENİ boş
#    anahtarlar + boş DB'ler oluşur; "kur ama başlatma" adımı sahada TUTMAZ (GY1 ölçtü: araç DURDURULDU der, kenara alınmayan boş
#    auth_users.db `--hesap-yedegi`ni durdurur). `--ilk-acilis` ile araç bu hâli KENDİSİ tanır ve toparlar: veri dosyalarında hiç
#    hasta / seans / AI analizi / hesap YOKSA ilk açılışın dosyaları zaman damgalı bir klasöre TAŞINIR (silinmez) ve anahtarlar
#    yazılır. Veri olan YA DA okunamayan kökte ASLA — hiçbir şeye dokunulmadan durulur.
_ILK_ACILIS_DB = ("pemf_treatment_history.db", "patients.db", "auth_users.db")
_VERI_TABLOLARI = {
    "pemf_treatment_history.db": ("treatment_sessions", "ai_analyses"),
    "patients.db": ("patients",),
    "auth_users.db": ("device_operators", "app_users"),
}


def _veri_dizini() -> Path:
    from pemf_backend.common.path_utils import get_app_data_directory

    return Path(get_app_data_directory())


def _veri_kayit_sayisi(yol: Path) -> int:
    """DB'deki VERİ satırı (hasta / seans / AI analizi / hesap). Bağlantı HEMEN kapanır — dosya ardından taşınacak (Windows açık
    tutamaklı dosyayı taşımaz). Okunamazsa istisna yükselir; çağıran "veri olabilir" sayar."""
    import sqlite3

    from pemf_backend.database.sqlcipher_util import duz_metin_sqlite_mi, import_sqlcipher, open_encrypted_conn
    from pemf_backend.security import secrets_manager as sm

    if duz_metin_sqlite_mi(str(yol)):
        conn = sqlite3.connect(f"file:{yol.as_posix()}?mode=ro", uri=True)
    else:
        conn = open_encrypted_conn(str(yol), sm.get_secret("sqlcipher_key", generate=False) or "", import_sqlcipher())
    try:
        tablolar = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        return sum(
            conn.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0]
            for t in _VERI_TABLOLARI[yol.name]
            if t in tablolar
        )
    finally:
        conn.close()


def _ilk_acilis_dosyalari(kok: Path) -> tuple[list[Path], str | None]:
    """(kenara alınacak dosyalar, red nedeni). Neden DOLUYSA kök "ilk açılışın boş hâli" DEĞİLDİR (veri var / okunamıyor)."""
    adlar = {ad + ek for ad in _ILK_ACILIS_DB for ek in ("", "-wal", "-shm", "-journal")}
    dosyalar = sorted(
        p for p in kok.iterdir() if p.is_file() and p.name in adlar
    )  # kök: get_app_data_directory() OLUŞTURUR
    for ad in _ILK_ACILIS_DB:
        if not (kok / ad).is_file():
            continue
        try:
            n = _veri_kayit_sayisi(kok / ad)
        except Exception as e:
            return [], f"{ad} okunamadi ({type(e).__name__})"
        if n:
            return [], f"{ad} icinde {n} kayit var"
    return dosyalar, None


def _ilk_acilisi_kenara_al() -> int:
    """`--ilk-acilis`: boş kökte ilk açılışın dosyalarını kenara al (0) · veri / okunamıyorsa DUR (3) · taşınamazsa geri koy (4)."""
    import shutil
    import time

    kok = _veri_dizini()
    dosyalar, neden = _ilk_acilis_dosyalari(kok)
    if neden is not None:
        print(f"DURDURULDU: bu makinede VERI var ya da okunamiyor ({neden}).")
        print(
            "  --ilk-acilis yalniz HIC hasta / seans / hesap olmayan yeni kurulumda uygulanir — HICBIR sey degismedi."
        )
        return 3
    kenar = kok / f"ilk-acilisin-bos-dosyalari-{time.strftime('%Y%m%d-%H%M%S')}"
    tasinan: list[tuple[Path, Path]] = []
    try:
        if dosyalar:
            kenar.mkdir()
        for p in dosyalar:
            shutil.move(str(p), str(kenar / p.name))
            tasinan.append((p, kenar / p.name))
    except OSError as e:
        for asil, yeni in reversed(tasinan):
            shutil.move(str(yeni), str(asil))
        print(f"TASINAMADI ({type(e).__name__}: {e}) — dosyalar YERINE kondu, anahtarlar YAZILMADI.")
        print("  Uygulamayi (PEMF) tamamen KAPATIP ayni komutu yeniden calistirin.")
        return 4
    if dosyalar:
        print(f"Ilk acilisin bos dosyalari kenara alindi ({len(dosyalar)} dosya) → {kenar}")
    return 0


def _restore(zarf: Path, kod: str, yaz: bool, ilk_acilis: bool = False) -> int:
    try:
        keys = open_envelope(kod, zarf.read_bytes())
    except ValueError as e:
        print(f"HATA: {e}")
        return 2

    print()
    print(f"Zarf ACILDI: {zarf}  ({len(keys)} anahtar)")
    print()
    for name, val in sorted(keys.items()):
        # Ekrana tam deger yazmak omuz-surfing riskidir; --yaz kullanilmadiysa
        # operatorun dogru zarfi actigini gorebilmesi icin YALNIZ ozet gosterilir.
        print(f"  {name:24s} : {val[:4]}...{val[-4:]}  ({len(val)} karakter)")
    print()

    if not yaz:
        print("Anahtarlar YAZILMADI (--yaz verilmedi).")
        print("Yeni kuruluma yerlestirmek icin ayni komutu --yaz ile calistirin.")
        return 0

    from pemf_backend.security import secrets_manager as sm

    mevcut = []
    for name in keys:
        try:
            if sm.get_secret(name, generate=False):
                mevcut.append(name)
        except Exception:
            # Cozulemeyen (baska makinenin DPAPI'siyle sarilmis) deger de "mevcut" sayilir:
            # ustune yazmak, o degerle sifrelenmis veriyi kalici kaybettirebilir.
            mevcut.append(name)
    # ⚠️ E2-3.5: cmd.exe `set AD=1 && …` değere `&&` öncesindeki BOŞLUKLARI katar ("1   ") — katı karşılaştırma zorlamayı
    # sessizce reddediyordu (araç kendi bastığı satırla bile DURDURULDU diyordu; ölçüldü). Değer kırpılır; satır tırnaklı `set`.
    zorla = (os.environ.get("PEMF_KURTARMA_USTUNE_YAZ") or "").strip() == "1"
    if mevcut and ilk_acilis and not zorla:
        # GY-B4: uygulama yeni makinede ÖNCE açıldı → boş dosyalar kenara (veri varsa DUR), sonra yaz.
        rc = _ilk_acilisi_kenara_al()
        if rc:
            return rc
    elif mevcut and not zorla:
        print("DURDURULDU: bu makinede zaten anahtar var → " + ", ".join(mevcut))
        print()
        print("  Ustune yazmak, MEVCUT sifreli veriyi kalici olarak acilamaz hale getirebilir.")
        print("  NOT: anahtar pemf_secrets.json'da olmasa bile ESKI kaynaklardan (Windows keyring,")
        print("       .sqlcipher_key, config\\.pemf_key_v2) geliyor olabilir — bunlar da sayilir.")
        _, neden = _ilk_acilis_dosyalari(_veri_dizini())
        if neden is None:
            # GY-B4: kurulum programı uygulamayı açtı — hiç hasta / seans / hesap yok. Araç bu hâli KENDİSİ toparlar.
            print("  Bu makine YENI kurulmus ve uygulama bir kez acilmis gorunuyor (hic hasta / seans / hesap yok).")
            print(
                "  Uygulamayi KAPATIP ayni komutu --ilk-acilis ekleyerek calistirin (ilk acilisin bos dosyalari kenara alinir):"
            )
            print("      " + kurtarma_komutu("--zarf", "<yedek>\\" + ENVELOPE_NAME, "--yaz", "--ilk-acilis"))
            print("  " + KOD_SORULUR)
            return 3
        print(f"  Bu makinede VERI var ya da okunamiyor ({neden}).")
        print("  Bu makine TAZE bir kurulumsa (hic hasta verisi YOK) su sekilde zorlayin:")
        print(
            '      set "PEMF_KURTARMA_USTUNE_YAZ=1"  &&  '
            + kurtarma_komutu("--zarf", "<yedek>\\" + ENVELOPE_NAME, "--yaz")
        )
        print("  " + KOD_SORULUR)
        return 3

    # ⚠️ 2-A inceleme A2-1.6: anahtarlar TEK yazımda (ya hepsi ya hiçbiri). Eskiden tek tek yazılıyordu; ikinci yazım
    # düşünce (AV / kilit) diskte yalnız `sqlcipher_key` kalıyor, araç ham istisnayla çıkıyor ve sonraki açılış eksik
    # `patient_fernet_key`i YENİDEN ÜRETİYORDU → kurtarılan hasta alanları çözülemiyordu (ölçüldü).
    try:
        sm.set_secrets(keys)
    except Exception as e:
        print(f"YAZILAMADI ({type(e).__name__}: {e}) — HICBIR anahtar yazilmadi, sir deposu DEGISMEDI.")
        print()
        print("  Servisi BASLATMAYIN: eksik anahtar yeniden URETILIR ve kurtarilan veri acilamaz.")
        print("  Sir dizinine erisimi (antivirus / izin) duzeltip AYNI komutu yeniden calistirin.")
        return 4
    for name in keys:
        print(f"  yazildi: {name}")
    print()
    print("Anahtarlar bu makinenin sir deposuna yazildi.")
    print("Simdi yedek .db dosyalarini veri dizinine kopyalayip servisi baslatin:")
    print("    pemf_treatment_history_<tarih>.db  ->  pemf_treatment_history.db")
    # ⚠️ HEDEF AD `patients.db` (2026-08-15 duzeltmesi). Burada `pemf_patients.db` yaziyordu;
    # uygulama O ADI HIC ACMAZ → yonergeyi izleyen klinik hasta kayitlarini "geri yukledigini"
    # sanip bos bir hasta listesiyle calisirdi. YEDEK dosya on-eki (`pemf_patients_<tarih>.db`)
    # DEGISMEDI — onu `headless_db_maintenance` uretir ve rotasyona sokar.
    print("    pemf_patients_<tarih>.db           ->  patients.db")
    print("Operator hesaplari (sifreli yedek):")
    print(
        "    "
        + kurtarma_komutu("--hesap-yedegi", "pemf_auth_users_<tarih>.db", "--cikti", "<veri-dizini>\\auth_users.db")
    )
    return 0


def _hesap_yedegini_coz(yedek: Path, cikti: Path) -> int:
    """⚠️ D2.51 (A-32): makine dışı / yerel hesap yedeğini (`pemf_auth_users_<tarih>.db`) düz `auth_users.db`ye çevirir.

    Şifreli kurulumda yedek BİRİNCİL `sqlcipher_key` ile şifrelidir (zarf yalnız onu taşır — A-13); anahtar bu makineye `--yaz` ile
    yerleşmiş olmalıdır. Düz yedek doğrulanıp kopyalanır. Çıktı VARSA dokunulmaz (mevcut hesapları ezmez)."""
    import logging
    import shutil

    from pemf_backend.database.yedek_dosyasi import basarisiz_yedegi_kaldir, sifreli_yedegi_duze_coz, yedek_acilir_mi

    if not yedek.is_file():
        print(f"HATA: hesap yedegi bulunamadi: {yedek}")
        return 2
    if cikti.exists():
        print(f"DURDURULDU: cikti zaten var → {cikti}")
        print("  Mevcut hesaplarin USTUNE YAZILMAZ. Baska bir cikti yolu verin ya da dosyayi bilerek kaldirin.")
        return 3
    with open(yedek, "rb") as f:
        duz = f.read(16) == b"SQLite format 3\x00"
    if duz:
        if not yedek_acilir_mi(str(yedek), tam=True):
            print(f"HATA: sifresiz hesap yedegi ACILMIYOR / bozuk: {yedek}")
            return 2
        # ⚠️ D2-2.3 (2-D incelemesi): doğrudan çıktıya kopya disk dolunca YARIM auth_users.db bırakıyor, OSError yakalanmadan
        # kaçıyor, yeniden denemede rc 3 ("çıktı zaten var") yarım dosyayı koruyordu. Şifreli dalla aynı sözleşme: geçici ad →
        # doğrulama → os.replace; düşerse geçici silinir, çıktı OLUŞMAZ.
        gecici = Path(f"{cikti}.yazim.tmp")
        try:
            shutil.copy2(yedek, gecici)
            if not yedek_acilir_mi(str(gecici), tam=True):
                raise RuntimeError(f"kopya dogrulanamadi: {gecici}")
            os.replace(gecici, cikti)
        except Exception as e:
            basarisiz_yedegi_kaldir(str(gecici), logging.getLogger("kurtarma"))
            print(f"HATA: sifresiz hesap yedegi KOPYALANAMADI ({type(e).__name__}: {e}) — cikti YAZILMADI.")
            print("  Disk alanini ve hedef klasorun yazilabilir oldugunu denetleyip ayni komutu yeniden calistirin.")
            return 4
        print(f"Sifresiz hesap yedegi kopyalandi ve dogrulandi: {cikti}")
        return 0
    from pemf_backend.database.sqlcipher_util import import_sqlcipher
    from pemf_backend.security import secrets_manager as sm

    anahtar = ""
    try:
        anahtar = sm.get_secret("sqlcipher_key", generate=False) or ""
    except Exception as e:
        print(f"HATA: sqlcipher_key okunamadi ({type(e).__name__}: {e})")
    if not anahtar:
        print("HATA: bu makinede sqlcipher_key YOK — once anahtarlari zarftan yerlestirin:")
        print("    " + kurtarma_komutu("--zarf", "<yedek>\\" + ENVELOPE_NAME, "--yaz", "--ilk-acilis"))
        print("    " + KOD_SORULUR)
        return 2
    try:
        sifreli_yedegi_duze_coz(str(yedek), str(cikti), import_sqlcipher(), anahtar, logging.getLogger("kurtarma"))
    except Exception as e:
        print(f"HATA: hesap yedegi COZULEMEDI ({type(e).__name__}: {e}) — cikti YAZILMADI.")
        print("  Yedek baska bir anahtarla (onceki kurulum) sifrelenmis olabilir; o kurulumun zarfi/kodu gerekir.")
        return 4
    print(f"Hesap yedegi cozuldu ve dogrulandi: {cikti}")
    return 0


def _veri_kokunu_hizala() -> None:
    """⚠️ E2-3.6: araç, backend'in OKUDUĞU veri köküne yazmalı. Launcher backend'e `PEMF_DATA_DIR=%PROGRAMDATA%\\PEMF_System` verir
    (`infra/deploy/device.env` de aynı kök); operatörün cmd penceresinde bu değişken YOKTUR → araç `%APPDATA%\\PEMF_GUI`ye düşüp kurtarılan
    anahtarları backend'in hiç okumadığı yere yazıyor, `--kodu-goster` "üretilmemiş" diyordu (ölçüldü). Açık `PEMF_DATA_DIR` her zaman
    önceliklidir; yoksa makine-geneli kök VARSA o kullanılır. Kullanılan kök her koşuda söylenir."""
    if not os.environ.get("PEMF_DATA_DIR", "").strip() and os.environ.get("PROGRAMDATA"):
        makine = Path(os.environ["PROGRAMDATA"]) / "PEMF_System"
        if makine.is_dir():
            os.environ["PEMF_DATA_DIR"] = str(makine)
    kok = os.environ.get("PEMF_DATA_DIR", "").strip()
    print("Veri koku: " + (str(Path(kok) / "PEMF_GUI") if kok else "%APPDATA%\\PEMF_GUI (kullanici-basina)"))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        description="PEMF yedek kurtarma araci",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=f"Zarf dosyasi yedek dizininde '{ENVELOPE_NAME}', kod ise kurulum "
        f"makinesindeki '{CODE_FILE_NAME}' dosyasindadir.",
    )
    ap.add_argument("--zarf", type=Path, help=f"Kurtarma zarfi yolu ({ENVELOPE_NAME})")
    ap.add_argument("--kod", help="Kurtarma kodu (tire/bosluk/kucuk harf farketmez)")
    ap.add_argument("--yaz", action="store_true", help="Anahtarlari BU makinenin sir deposuna yaz (yeni kurulum)")
    ap.add_argument(
        "--kodu-goster", action="store_true", help="Bu makinedeki kurtarma kodunu goster (cihaz calisirken)"
    )
    ap.add_argument(
        "--hesap-yedegi",
        type=Path,
        help="Operator hesaplari yedegini (pemf_auth_users_<tarih>.db) duz auth_users.db'ye coz (--yaz'dan sonra)",
    )
    ap.add_argument("--cikti", type=Path, help="--hesap-yedegi icin cikti yolu (or. <veri-dizini>\\auth_users.db)")
    ap.add_argument(
        "--ilk-acilis",
        action="store_true",
        help="--yaz ile: uygulama bu yeni makinede kurulumdan sonra acildiysa ilk acilisin BOS dosyalarini kenara al "
        "(veri olan kokte DURUR)",
    )
    a = ap.parse_args(argv)
    onceki = os.environ.get("PEMF_DATA_DIR")
    _veri_kokunu_hizala()
    try:
        return _main(ap, a)
    finally:  # süreç içi çağıran (test / backend_service) ortamı değişmeden geri alır
        if onceki is None:
            os.environ.pop("PEMF_DATA_DIR", None)
        else:
            os.environ["PEMF_DATA_DIR"] = onceki


def _main(ap, a) -> int:
    if a.kodu_goster:
        return _show_local_code()

    if a.hesap_yedegi:
        if not a.cikti:
            ap.error("--hesap-yedegi icin --cikti gerekli")
        return _hesap_yedegini_coz(a.hesap_yedegi, a.cikti)

    if not a.zarf:
        ap.error("--zarf gerekli (ya da --kodu-goster kullanin)")
    # GY-B5: zarf yolu kod SORULMADAN önce denetlenir — operatör 30 karakterlik kodu yazıp ancak sonra "yol yanlış" duymasın.
    if not a.zarf.exists():
        print(f"HATA: zarf bulunamadi: {a.zarf}")
        return 2

    kod = a.kod
    if not kod:
        try:
            kod = getpass.getpass("Kurtarma kodu: ")
        except Exception:
            ap.error("--kod gerekli")
    return _restore(a.zarf, kod, a.yaz, a.ilk_acilis)


if __name__ == "__main__":
    sys.exit(main())
