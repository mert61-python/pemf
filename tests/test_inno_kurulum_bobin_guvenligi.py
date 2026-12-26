# Author: mertaygn, cglrgrkn
"""🔴 KIRMIZI ÇİZGİ (TIBBİ GÜVENLİK) — Inno installer, bobinleri güvene ALMADAN kill etmemeli.

DENETİM BULGUSU (2026-08-17). `tools/build/PEMF_Backend_Setup.iss` içindeki `ssInstall` adımı
şu sırayla çalışıyordu:

    Exec('taskkill.exe', '/F /IM PEMF_Backend.exe', ...);   // ← FORCE KILL ÖNCE
    Exec('sc.exe', 'stop PemfBackend', ...);                // ← graceful SONRA

`taskkill /F` = `TerminateProcess`, **sinyalsizdir** → `apps/backend/backend_service.py`'nin sinyal işleyicisi
HİÇ koşmaz → `_safe_stop_outputs` çalışmaz → STM kuyruk-flush ve ESP bobinlerine MQTT STOP
yayınlanmaz. Bobin 1-5 firmware'in ölü-adam devresiyle ≤1500 ms'de düşer; **bobin 6-8'in link
watchdog'u YOKTUR** (`backend/server/scripts/pemf_teardown.ps1`) → kalan seans süresince (varsayılan 20 dk, AI Pro
yolunda 120 dk'ya kadar) hastanın üzerinde enerjili kalır.

Tetikleyici gerçek ve belgeli: kurulu bir cihazda offline Inno installer'ın ELLE yeniden
çalıştırılması (`offline dağıtım/OKU-README.md` yükseltme yolu; `.iss`'in kendi yorumu kill'i
"(re-install)" için gerekçelendiriyor).

⚠️ ASİMETRİ KASITSIZDI: aynı deponun KALDIRMA yolu sırayı DOĞRU kuruyor
(`backend/server/scripts/setup_services.ps1`): *"Force-kill'i ÖNCE yaparsak bu graceful bobin-STOP ATLANIR →
bobinler firmware-watchdog'una kadar açık kalır. Bu yüzden önce graceful-dur+bekle, SONRA
remove + force-kill fallback."* NSIS yolu da doğru ve testle kilitli
(`tests/test_kaldirma_yetim_surec_temizligi.py::test_estop_taskkillden_once_gonderilir`).
`.iss` hiçbir testte davranışsal olarak denetlenmiyordu — bu dosya o boşluğu kapatır.

⚠️ Force-kill KALDIRILMAZ: `AppExit Default Restart` + dosya kilitleri yüzünden son çare olarak
gerekli (karşı-kanıt testi aşağıda).
"""

import re
from pathlib import Path

import pytest

ISS = Path(__file__).resolve().parent.parent / "tools" / "build" / "PEMF_Backend_Setup.iss"


@pytest.fixture(scope="module")
def ssinstall_satirlari():
    """`CurStepChanged` içindeki `if CurStep = ssInstall then` bloğunun satırları."""
    kaynak = ISS.read_text(encoding="utf-8")
    assert "procedure CurStepChanged" in kaynak, "CurStepChanged kayboldu — .iss yapisi degismis"

    satirlar = kaynak.splitlines()
    bas = next(i for i, s in enumerate(satirlar) if re.search(r"CurStep\s*=\s*ssInstall", s))
    # Blok, bir sonraki `else if CurStep` (ya da procedure sonu) ile biter.
    son = next(
        (i for i in range(bas + 1, len(satirlar)) if re.search(r"else\s+if\s+CurStep", satirlar[i])),
        len(satirlar),
    )
    govde = satirlar[bas:son]
    assert govde, "ssInstall blogu bos"
    # ⚠️ YORUM SATIRLARI ATILIR. Aksi halde bu kapı "doğru sırayı ANLATAN bir yorum yazmakla"
    # geçilebilirdi — oysa bu deponun 1 numaralı hata deseni tam olarak "yorum bir şey iddia
    # ediyor, kod başka şey yapıyor". Kapı yalnız YÜRÜTÜLEN ifadelere bakar.
    kod = [s.strip() for s in govde]
    return [s for s in kod if s and not s.startswith("//")]


def _ilk_indeks(satirlar, desen):
    return next((i for i, s in enumerate(satirlar) if re.search(desen, s, re.IGNORECASE)), None)


def test_KRITIK_graceful_durdurma_taskkillden_ONCE_gelir(ssinstall_satirlari):
    """🔴 Graceful servis durdurma HER ZAMAN force-kill'den önce.

    Graceful yol: `sc stop` / `nssm stop` → NSSM Ctrl+C (`AppStopMethodConsole 15000`) →
    backend signal-handler → bobin STOP + STM kuyruk-flush.
    """
    graceful = _ilk_indeks(ssinstall_satirlari, r"(sc\.exe|nssm).*stop|stop\s+PemfBackend")
    assert graceful is not None, "ssInstall'da graceful servis durdurma YOK — bobinler enerjili oldurulur."
    kill = _ilk_indeks(ssinstall_satirlari, r"taskkill")
    assert kill is not None, "taskkill satiri yok (kaldirilmis?) — karsit-kanit testine bakin"
    assert graceful < kill, (
        f"graceful durdurma (satir {graceful}) İLK taskkill'den (satir {kill}) SONRA geliyor. "
        "`taskkill /F` sinyalsizdir → _safe_stop_outputs CALISMAZ → ESP bobinleri 6-8 "
        "(link-watchdog'u YOK) hastanin uzerinde enerjili kalir."
    )


def test_KRITIK_graceful_ile_forcekill_ARASINDA_bekleme_var(ssinstall_satirlari):
    """🔴 `sc stop` ASENKRONDUR — beklemeden kill etmek graceful'ü yarıda keser.

    `setup_services.ps1` kaldırma yolunda servis STOPPED olana kadar 40x500 ms bekliyor. Kurulum
    yolunda da bir üst-sınırlı bekleme olmalı; yoksa sıra doğru olsa bile `taskkill` graceful
    kapanışla YARIŞIR ve bobin STOP'u yine kaybedilebilir.
    """
    graceful = _ilk_indeks(ssinstall_satirlari, r"(sc\.exe|nssm).*stop|stop\s+PemfBackend")
    kill = _ilk_indeks(ssinstall_satirlari, r"taskkill")
    assert graceful is not None and kill is not None
    arada = " ".join(ssinstall_satirlari[graceful:kill])
    assert re.search(r"Sleep\s*\(", arada, re.IGNORECASE), (
        "graceful durdurma ile taskkill arasinda BEKLEME yok → `sc stop` asenkron oldugu icin "
        "force-kill graceful bobin-STOP'u yarida keser."
    )


def test_force_kill_FALLBACK_olarak_KORUNUR_karsit_kanit(ssinstall_satirlari):
    """Karşı-kanıt: force-kill KALDIRILMAMALI.

    `setup_services.ps1:302` servisi `AppExit Default Restart` ile kuruyor ve cloudflared/mosquitto
    `{app}`'i kilitleyebilir. Graceful başarısız/asılıysa `[Files]` kopyalaması kilitli-EXE hatasına
    düşer. Yani doğru düzeltme "kill'i sil" değil, "kill'i graceful'ün ARKASINA al".
    """
    assert _ilk_indeks(ssinstall_satirlari, r"taskkill") is not None, (
        "force-kill fallback kaldirilmis — kilitli dosya yuzunden kurulum yarim kalabilir"
    )


def test_kaldirma_yolu_ZATEN_dogru_referans_karsit_kanit():
    """Karşı-kanıt/çıpa: kaldırma yolu graceful sırayı zaten uyguluyor ve asimetri kasıtsızdı.

    Bu test, düzeltmenin "yeni bir politika" değil **var olan değişmezin kurulum yoluna taşınması**
    olduğunu belgeler. `setup_services.ps1` gerekçesi kaybolursa burada görünür.
    """
    ps1 = (Path(__file__).resolve().parent.parent / "backend" / "server" / "scripts" / "setup_services.ps1").read_text(
        encoding="utf-8", errors="replace"
    )
    assert "graceful bobin-STOP ATLANIR" in ps1, (
        "setup_services.ps1'deki graceful-sira gerekcesi kaybolmus — .iss duzeltmesinin capasi bu"
    )


# ─────────────────────────────────────────────────────────────────────────────────────────
# DENETİM 2026-08-23 (P0) — SIRA DOĞRUYDU AMA SERVİS YOKKEN GRACEFUL HİÇ KOŞMUYORDU
# ─────────────────────────────────────────────────────────────────────────────────────────
#
# 2026-08-17 düzeltmesi force-kill'i graceful'ün ARKASINA aldı ve yukarıdaki testler bunu
# kilitliyor. Ama graceful yol `if ResultCode <> 1060 then` (= "servis KURULU mu?") bloğunun
# İÇİNDE; force-kill blok DIŞINDA ve KOŞULSUZ. LAUNCHER dağıtımı olan bir makinede `PemfBackend`
# servisi YOKTUR → `sc query` 1060 döner → graceful blok TAMAMEN atlanır → geriye yalnız sinyalsiz
# `taskkill /F` kalır. Yani bobin-STOP'a giden tek yol servise bağlıydı ve launcher kurulumlarında
# hiç çalışmıyordu; yukarıdaki SIRA testleri bu yolu göremez (ikisi de "graceful < kill" der).
#
# Kardeş NSIS yolu bunu doğru yapıyor (`launcher/app/windows/hooks.nsi`): backend.port'u okur,
# portu doğrular, `/api/hardware/emergency_stop`a POST atar, ~1800 ms bekler, SONRA taskkill.
# `.iss`'te `emergency_stop` HİÇ geçmiyordu.


def _iss_kaynak() -> str:
    return ISS.read_text(encoding="utf-8")


# ⚠️ E-stop bir YORDAMA sarili (kod tekrari olmasin diye). Bu yuzden kapi IKI HALKAYI birden
# olcer: (a) ssInstall yordami KOSULSUZ cagiriyor mu, (b) yordam gercekten E-stop gonderiyor mu.
# Yalniz birine bakmak, bosaltilmis bir yordami ya da cagrilmayan bir korumayi yesil gosterirdi.
_ESTOP_CAGRI = r"PemfBobinleriGuveneAl\s*\(\s*\)"


def _estop_yordami() -> str:
    """`PemfBobinleriGuveneAl` ve yardimcilarinin gövdesi (ilk tanimdan CurStepChanged'e kadar)."""
    k = _iss_kaynak()
    bas = k.find("procedure PemfEstopPortaGonder")
    son = k.find("procedure CurStepChanged")
    assert bas > 0 and son > bas, "E-stop yordamlari bulunamadi — .iss yapisi degismis"
    return k[bas:son]


def test_KRITIK_ESTOP_servis_YOKKEN_de_gonderilir(ssinstall_satirlari):
    """🔴 E-stop, servis varlığı kontrolüne KOŞULLU OLAMAZ.

    Launcher dağıtımında servis yoktur; E-stop `if ResultCode <> 1060` bloğunun içine konursa
    tam da korunması gereken senaryoda hiç çalışmaz. Bu yüzden servis sorgusundan ÖNCE gelmeli.
    """
    estop = _ilk_indeks(ssinstall_satirlari, _ESTOP_CAGRI)
    assert estop is not None, (
        "ssInstall'da donanim E-stop'u YOK — launcher kurulumu olan makinede (servis yok) "
        "graceful blok atlanir ve backend SINYALSIZ oldurulur: ESP bobinleri 6-8 "
        "(link-watchdog'u YOK) seans suresince HASTANIN UZERINDE enerjili kalir"
    )
    servis_sorgusu = _ilk_indeks(ssinstall_satirlari, r"query\s+PemfBackend")
    assert servis_sorgusu is not None, "servis sorgusu bulunamadi — .iss yapisi degismis"
    assert estop < servis_sorgusu, (
        f"E-stop (satir {estop}) servis sorgusundan (satir {servis_sorgusu}) SONRA geliyor → "
        "servis-yok yolunda kosullu kalma riski. E-stop KOSULSUZ ve EN BASTA olmali."
    )


def test_KRITIK_ESTOP_taskkillden_ONCE_gelir(ssinstall_satirlari):
    estop = _ilk_indeks(ssinstall_satirlari, _ESTOP_CAGRI)
    kill = _ilk_indeks(ssinstall_satirlari, r"taskkill")
    assert estop is not None and kill is not None
    assert estop < kill, "E-stop force-kill'den SONRA — bobinler enerjili oldurulur"


def test_KRITIK_ESTOP_yordami_GERCEKTEN_gonderiyor():
    """Ikinci halka: cagri var ama yordam bosaltilmissa koruma yoktur."""
    g = _estop_yordami()
    assert "emergency_stop" in g, "E-stop yordami `/api/hardware/emergency_stop` CAGIRMIYOR — cagri var ama koruma BOS"
    assert "Invoke-RestMethod" in g, "E-stop HTTP istegi yapilmiyor"


def test_KRITIK_ESTOP_yordami_ONCE_kapanis_ucu_sonra_HIZLI_hatada_ACIL_DURDUR():
    """2026-10-18 (sahip: "önceki oturumda ACİL DURDUR" bandı): NSIS ikizi + launcher `safe_stop_coils` ile AYNI kural —
    ÖNCE `/api/hardware/kapanis_durdur` (bilinçli `{"onay":true}`: tırnaksız `ConvertTo-Json`), uç yoksa ya da 2 sn içinde hata
    dönerse operatörün ACİL DURDUR ucu (bobin durdurma AZALMAZ); zaman aşımında ikinci istek yok. (NSIS ikizi davranışla
    `test_kaldirma_yetim_surec_temizligi`'nde koşturulur.)"""
    g = "\n".join(s for s in _estop_yordami().splitlines() if not s.strip().startswith("//"))
    k, e = g.find("kapanis_durdur"), g.find("emergency_stop")
    assert k >= 0, "Inno E-stop yordamı kapanış ucunu ÇAĞIRMIYOR — boşta kurulum / kaldırma mandalı diske yazar"
    assert e > k, "ACİL DURDUR ucu kapanış ucunun YEDEĞİ olarak (SONRA) gelmeli"
    assert "ConvertTo-Json" in g and "onay=$true" in g, "kapanış ucuna bilinçli onay gövdesi gitmiyor (backend 415/400)"
    assert re.search(r"TotalSeconds\s+-ge\s+2\)\s*\{\s*throw", g), "yavaş hatada (≥ 2 sn) ikinci istek atılmamalı"


def test_KRITIK_ESTOP_ile_kill_arasinda_BEKLEME_var():
    """MQTT publish + STM seri-kuyruk flush zaman ister; NSIS ikizi 1800 ms bekliyor.

    Bekleme yordamin ICINDE (gonderimden hemen sonra) — cagri doner donmez taskkill kosabilir,
    yani beklemeyi cagri yerine degil gonderim yerine bagli olmali.
    """
    g = _estop_yordami()
    m = re.search(r"Sleep\s*\(\s*(\d+)", g, re.IGNORECASE)
    assert m, "E-stop yordaminda bekleme YOK — bobin STOP'u yolda kesilir"
    assert int(m.group(1)) >= 1500, (
        f"bekleme cok kisa ({m.group(1)} ms) — backend'in STM flush deadline'i 1,5 sn (NSIS ikizi 1800 ms bekliyor)"
    )


def test_KRITIK_ESTOP_sonucu_OKUNUR_ve_gunluklenir():
    """🔴 DENETİM 2026-09-06 (sessiz-yol taraması, bulgu #1'in Inno ikizi).

    Yordam eskiden `Invoke-RestMethod ... | Out-Null } catch {}` gönderiyor ve `Exec(...)`'in
    ResultCode'unu HİÇ okumuyordu: bağlantı reddi, zaman aşımı, backend'in `confirmed=false`
    yanıtı — hepsi BAŞARILI E-stop gibi görünüyordu, kurulum günlüğünde iz yoktu. NSIS ikizi
    (hooks.nsi) aynı turda düzeltildi; bu kapı Inno tarafının geri kaymasını engeller:
      (a) PowerShell tek-satırı RAPORLAR: confirmed≠true → `exit 2`, istisna → `exit 1`;
      (b) `Out-Null` ve boş `catch {}` YOK (sonucu yutan iki desen);
      (c) `Exec(` sonucu okunur ve `ResultCode` `Log(`'a yazılır (iz).
    """
    # ⚠️ Yorumlar SOYULUR: yordamin kendi DENETIM notu yasaklanan deseni ("| Out-Null ... catch {}")
    # aciklama olarak iceriyor; ham metinde arayan kapi kendi yorumunu ihlal sayip yanlis-KIRMIZI
    # yanar (bu depoda 5. kez). Yalniz TAM-SATIR `//` yorumlari atilir — `http://` icindeki `//`
    # komut satirinin parcasidir, dokunulmaz.
    g = "\n".join(s for s in _estop_yordami().splitlines() if not s.strip().startswith("//"))
    assert "Out-Null" not in g, (
        "E-stop yaniti `| Out-Null` ile YUTULUYOR — backend 'confirmed=false' dese de kurulum bunu goremez. "
        "Yaniti oku, confirmed<>true ise exit 2 ver."
    )
    assert not re.search(r"catch\s*\{\s*\}", g), (
        "E-stop'ta BOS `catch {}` var — baglanti reddi/zaman asimi sessizce yutulur. catch icinde FAIL=<mesaj> yaz + exit 1."
    )
    assert "exit 2" in g and "exit 1" in g and "confirmed" in g, (
        "PowerShell tek-satiri sonucu RAPORLAMIYOR (exit 2 = confirmed<>true, exit 1 = istisna bekleniyor)"
    )
    assert re.search(r"if\s+Exec\s*\(", g), "Exec(...) sonucu okunmuyor — `if Exec(...) then` bekleniyor"
    log_satirlari = [s for s in g.splitlines() if "Log(" in s]
    assert any("ResultCode" in s or "cikis kodu" in s for s in log_satirlari), (
        "E-stop ResultCode hic Log()'lanmiyor — kurulum gunlugunde iz kalmaz, saha teshisi kor kalir"
    )
    # Log(...) cagrilari cok satirli (Pascal `+` ile devam) → eylem metni devam satirinda olabilir;
    # Exec blogunun tamaminda aranir.
    exec_blogu = g[g.find("if Exec(") :]
    assert "ELLE" in exec_blogu, "basarisiz E-stop gunlugu ne yapilacagini soylemiyor ('bobinleri ELLE kontrol edin')"


def test_KRITIK_port_DOGRULANIR_karsit_kanit():
    """⚠️ `backend.port` KULLANICI-YAZILABİLİR bir dizindedir (%LOCALAPPDATA%).

    Ham içerik doğrudan bir PowerShell komut dizesine gömülürse (a) içine tırnak/`;` sokan biri
    keyfi komut çalıştırabilir, (b) satır sonu (CR/LF) URL'yi bozar → E-stop SESSİZCE başarısız
    olur ama taskkill YİNE çalışır. NSIS ikizi bu yüzden `IntOp` ile sayıya çevirip 1-65535
    aralığını denetliyor; Pascal tarafında da aynı denetim olmalı.
    """
    k = _iss_kaynak()
    assert re.search(r"StrToIntDef|StrToInt", k), (
        "port SAYIYA cevrilmeden kullaniliyor — ham dosya icerigi komut dizesine gomulur "
        "(komut enjeksiyonu + CR/LF ile sessiz basarisizlik)"
    )
    assert re.search(r"65535", k), "port araligi (1-65535) denetlenmiyor"


def _uninstall_yordami() -> str:
    """GERÇEK `procedure CurUninstallStepChanged` gövdesi (yordam başlığından dosya sonuna).

    ⚠️ `k.find("CurUninstallStepChanged")` KULLANMA (denetim 2026-08-24, bulgu F1): ilk geçiş
    procedure'den ~270 satır ÖNCEKİ bir YORUM satırındadır ('[UninstallRun]dan [Code]a tasindi'
    açıklaması) ve o dilim INSTALL yolunun `taskkill`'ini + E-stop yordamlarını da kapsar → test
    kaldırma yolunda E-stop OLMASA BİLE daima yeşil döner (hiçbir zaman kırmızıya dönemez tautoloji;
    P0 kapanışını yanlış sertifikalıyordu). Yalnız `procedure` anahtar sözcüğüyle başlayan gerçek
    yordam ölçülür — E-stop yordam TANIMLARI (PemfEstopPortaGonder, PemfBobinleriGuveneAl) bu
    yordamdan ÖNCE olduğundan bu dilime sızmaz; çağrının burada görünmesi için gerçekten burada
    OLMASI gerekir."""
    k = _iss_kaynak()
    bas = k.find("procedure CurUninstallStepChanged")
    assert bas > 0, "CurUninstallStepChanged yordami bulunamadi — .iss yapisi degismis"
    return k[bas:]


def test_KALDIRMA_yolunda_da_ESTOP_var_karsit_kanit():
    """🔴 Kaldırma yolu da aynı değişmeze tabi: orada da backend ÖLDÜRÜLÜYOR.

    `CurUninstallStepChanged` → `setup_services.ps1 -Uninstall` → `Stop-AppProcs`
    (`Get-Process PEMF_Backend | Stop-Process -Force`, ad-eşleşmeli, sinyalsiz) ve
    `pemf_teardown.ps1` de aynı. Backend servis DIŞINDA koşuyorsa (servis durdurulmuş/silinmiş +
    launcher/elle backend; `.iss:368` bu durumu kendisi tanıyor) graceful `nssm stop` telafisi de
    yoktur → `_safe_stop_outputs` koşmadan süreç ölür, ESP bobinleri 6-8 (link-watchdog YOK)
    hastanın üzerinde enerjili kalır. Kurulum yolundaki `PemfBobinleriGuveneAl()` çağrısı kaldırma
    yordamının EN BAŞINA da konmalı (denetim 2026-08-24, bulgu C6; 08-23 raporu §79 önerisi).
    """
    g = _uninstall_yordami()
    assert re.search(_ESTOP_CAGRI, g), (
        "kaldirma yordami bobinleri guvene ALMADAN backend'i olduruyor (E-stop YOK) — kurulum "
        "yolu duzeltildi ama kaldirma unutuldu (bu deponun 1 numarali hata deseni). "
        "PemfBobinleriGuveneAl() cagrisini usUninstall dalinin basina, setup_services.ps1 "
        "cagrilmadan ONCE koy."
    )


if __name__ == "__main__":
    import os

    raise SystemExit(pytest.main([os.path.abspath(__file__), "-v"]))


# ─────────────────────────────────────────────────────────────────────────────────────────
# DAGITIM MESAJI DOGRU DOSYAYI ISARET ETMELI (denetim 2026-08-23)
# ─────────────────────────────────────────────────────────────────────────────────────────
#
# ⚠️ OLCULEN ARIZA: `build_installer.ps1` derleme sonunda operatore "Kurulum dosyasi: X" diyordu
# ve X'i `Get-ChildItem Output -Filter *.exe | Select-Object -First 1` ile seciyordu. Dosyalar
# ALFABETIK geldigi icin bu, Output/ icindeki EN ESKI kurulumdur. 1.9.20 derlendikten sonra betik
# gercekten "PEMFBackendSetup_device_v1.9.14.exe" yazdi.
#
# Bu bir kozmetik mesaj hatasi DEGIL: mesaji izleyen operator klinige, o gun eklenen bobin
# E-stop duzeltmesinden ONCEKI bir kurulumu gonderirdi. Yani bu dosyadaki P0 duzeltmesi
# dagitim adiminda sessizce KAYBOLABILIRDI.


def test_KRITIK_dagitim_mesaji_BU_KOSUDA_uretileni_gosterir():
    ps1 = (Path(__file__).resolve().parent.parent / "tools" / "build" / "build_installer.ps1").read_text(
        encoding="utf-8", errors="replace"
    )
    # Secim SURUME bagli olmali; klasordeki ilk dosyaya DEGIL.
    assert not re.search(r'Get-ChildItem\s+\$InnoOutputDir\s+-Filter\s+"\*\.exe"', ps1), (
        "kurulum dosyasi Output/ icindeki ILK .exe ile seciliyor (alfabetik) — operatore ESKI "
        "bir kurulumu dagitmasi soylenir; o kurulumda bobin E-stop duzeltmesi OLMAYABILIR"
    )
    assert "$BeklenenAd" in ps1 and "$AppVersion" in ps1, "beklenen dosya adi surumden turetilmiyor"
    # Uretilmediyse SESSIZ gecmemeli.
    assert re.search(r"if\s*\(-not\s+\$SetupExe\)\s*\{[^}]*Write-Fail", ps1, re.S), (
        "beklenen kurulum dosyasi yoksa betik SESSIZCE geciyor — 'basarili' gorunup dosya uretilmemis olabilir"
    )
