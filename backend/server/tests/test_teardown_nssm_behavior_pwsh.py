# Author: mertaygn, cglrgrkn
"""D1.44 · B-10.24 · B-10.68 + D1.45 · B-10.25 · B-10.28 — kurulum/kaldırma betikleri pwsh'ta DAVRANIŞLA.

D1.44 (`backend/server/scripts/setup_services.ps1` env + NSSM bloğu): kapılar metin aramasıydı — `PEMF_ALLOWED_HOSTS`
ayrıştırmadan düşse (servis `*` host ile açılır), ayrıştırıcı `Contains('==')` olsa (servis PEMF_DATA_DIR /
ENCRYPT_AT_REST olmadan açılır), ikinci bir `AppStopMethodConsole 1500` satırı eklense (NSSM graceful bobin
STOP'undan önce öldürür; mevcut kapı İLK eşleşmeye bakıyordu) YEŞİL kalıyordu. Bu kapı bloğu (yalnız o
ifadeler, AST'den) sahte `nssm` ile KOŞTURUR ve kaydedilen argümanları ölçer.

D1.45 (`backend/server/scripts/pemf_teardown.ps1`): KVKK varsayılan koruma filtresi, servis durdurma sırası (broker EN SON)
ve orkestratörün kasa silmelerini yalnız `-IncludePatientData` ile yapması — hepsi yorum/metin kapısındaydı.

⛔ GÜVENLİK (görev kuralı): gerçek betik DOT-SOURCE EDİLMEZ. Yalnız izin listesindeki fonksiyonlar AST'den
tek tek tanımlanır; kimlik fonksiyonları (`Remove-PemfCredentials`, `Remove-PemfSystemCredentials` — ikincisi
`schtasks`'ı TAM YOLLA çağırdığı için gölgelenemez) HİÇ yüklenmez, kayıtçıyla değiştirilir. `sc.exe`, `cmdkey`,
`schtasks`, `nssm`, `icacls`, `Remove-Item`, `Stop-Service`, `Stop-Process`, `Get-Process`, `Get-Service`,
`Start-Sleep` FONKSİYONLA gölgelenir; çağrıdan ÖNCE kanarya her adın `Function` olarak çözüldüğünü doğrular,
tutmazsa hiçbir şey çağrılmadan çıkılır (çıkış 3). Yalnız geçici köklerde sahte footprint. Yönetici yetkisi
kullanılmaz. Gerçek servis, güvenlik duvarı, görev zamanlayıcı ve kimlik kasası DEĞİŞMEZ (oturum, her koşudan
önce/sonra `cmdkey` PEMF sayısını, servis ve kural sayılarını ölçer).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

import pemf_testkit
from pemf_testkit import cross as capraz
from pemf_testkit.shared.teardown_nssm_behavior_pwsh import _PWSH, TEARDOWN, _ilk, _kos

KOK = pemf_testkit.kok()
DEVICE_ENV = KOK / "infra" / "deploy" / "device.env"

pytestmark = [
    pytest.mark.skipif(sys.platform != "win32", reason="pwsh aparatı Windows betik anlamını ölçer"),
    pytest.mark.skipif((_PWSH is None) and not capraz.ZORUNLU, reason="pwsh (PowerShell 7) bulunamadı"),
]


def _yasakli(kayit: list[str]) -> list[str]:
    """Gerçek dünyaya dokunacak her komut gölgede kalmalı; kayıtta yalnız GÖLGE kayıtları olur."""
    return [k for k in kayit if k.startswith(("cmdkey", "schtasks", "icacls"))]


# ── D1.45 ───────────────────────────────────────────────────────────────────


def test_KRITIK_D145_varsayilan_kaldirma_HASTA_VERISINI_silmez(tmp_path):
    s = _kos(tmp_path, "yollar_varsayilan")
    silinen = [k[len("Remove-Item ") :] for k in s["kayit"] if k.startswith("Remove-Item ")]
    assert s["kvkk"] not in silinen, "VARSAYILAN kaldırma Kvkk=$true yolu SİLİYOR — hasta verisi/anahtar gider (KVKK)"
    assert s["normal"] in silinen, (
        f"aparat: KVKK-dışı yol bile silinmek istenmedi (Remove-PemfPaths koşmadı?): {s['kayit']}"
    )
    assert _yasakli(s["kayit"]) == []


def test_KARSIT_D145_IncludePatientData_ile_hasta_verisi_SILINIR(tmp_path):
    s = _kos(tmp_path, "yollar_hasta_dahil")
    silinen = [k[len("Remove-Item ") :] for k in s["kayit"] if k.startswith("Remove-Item ")]
    assert s["kvkk"] in silinen and s["normal"] in silinen, f"-IncludePatientData tam temizlik yapmadı: {silinen}"


def test_KRITIK_D145_servisler_SIRAYLA_broker_EN_SON_ve_kill_STOPLARDAN_sonra(tmp_path):
    s = _kos(tmp_path, "servis_sirasi")
    stoplar = [k.split()[2] for k in s["kayit"] if k.startswith("sc stop ")]
    assert stoplar == ["PemfBackend", "mosquitto"], (
        f"durdurma sırası {stoplar} — broker backend'den ÖNCE kapanırsa backend'in ESP STOP yayını broker'sız kalır"
    )
    son_stop = max(i for i, k in enumerate(s["kayit"]) if k.startswith("sc stop "))
    kill = [i for i, k in enumerate(s["kayit"]) if k == "Stop-Process"]
    assert not kill or min(kill) > son_stop, "force-kill graceful durdurmalardan ÖNCE"
    assert _yasakli(s["kayit"]) == []


def _bekleme_olcumu(kayit: list[str], stop_kaydi: str, servis: str) -> tuple[int, int, int]:
    """(stop dizini, servisin İLK `Stopped` görüldüğü dizin, aradaki SLEEP sayısı); Stopped yoksa -1."""
    bas = kayit.index(stop_kaydi)
    # Pencere: bir sonraki durdurma/kill'e kadar (durmayan serviste sonraki servisin yoklamaları sayılmasın).
    sinir = next(
        (i for i in range(bas + 1, len(kayit)) if kayit[i].startswith(("sc stop ", "nssm stop ", "Stop-Process"))),
        len(kayit),
    )
    dur = next((i for i in range(bas, sinir) if kayit[i] == f"GS {servis} Stopped"), -1)
    son = dur if dur >= 0 else sinir
    return bas, dur, sum(1 for k in kayit[bas:son] if k == "SLEEP")


_K = 3  # servis k yoklama boyunca StopPending kalır


def test_KRITIK_D145_teardown_servis_DURANA_KADAR_bekler_kill_SONRA(tmp_path):
    """1-B inceleme i5: gölge `sc stop` servisi ANINDA Stopped yaptığından bekleme döngüsü (`$i -lt 40` → `-lt 0`)
    hiç sınanmıyordu. Servis k yoklama StopPending kalır; kill, Stopped GÖRÜLDÜKTEN sonra gelmeli."""
    s = _kos(tmp_path, "servis_sirasi", bekleme=_K)
    kayit = s["kayit"]
    kill = kayit.index("Stop-Process") if "Stop-Process" in kayit else -1
    for svc in ("PemfBackend", "mosquitto"):
        bas, dur, uyku = _bekleme_olcumu(kayit, f"sc stop {svc}", svc)
        assert dur > bas and uyku >= _K, (
            f"{svc}: `sc stop` sonrası servis Stopped olmadan ilerlendi (uyku {uyku} < {_K}) — graceful bobin STOP'u "
            "bitmeden sonraki adım/kill çalışır"
        )
        assert kill < 0 or kill > dur, f"{svc}: kill ({kill}) servis DURMADAN ({dur})"
    assert kill > 0, "aparat: kill hiç kaydedilmedi"
    assert s["failed"] == [], f"duran servis için yanlış hata: {s['failed']}"


def test_KRITIK_D145_DURMAYAN_servis_SERVIS_DURMADI_ve_SINIRLI_bekleme(tmp_path):
    s = _kos(tmp_path, "servis_sirasi", bekleme=-1)
    assert "servis: PemfBackend (StopPending)" in s["failed"], f"durmayan servis PemfFailed'a yazılmadı: {s['failed']}"
    assert any(k.startswith("LOG SERVİS DURMADI: PemfBackend") for k in s["kayit"])
    bas, dur, uyku = _bekleme_olcumu(s["kayit"], "sc stop PemfBackend", "PemfBackend")
    assert dur < 0 and 20 <= uyku <= 60, f"durmayan serviste bekleme {uyku} yoklama — sınırsız/çok kısa olmamalı"
    assert "Stop-Process" in s["kayit"], "durmayan serviste kill hiç gelmedi (kaldırma asılı kalır)"


def test_KRITIK_D147a_kaldirma_DAVRANIS_servis_DURANA_KADAR_bekler_kill_SONRA(tmp_path):
    """`setup_services.ps1 -Uninstall` bloğu AST'den koşar: `nssm stop` → servis Stopped olana kadar bekleme →
    ANCAK SONRA Stop-AppProcs (Stop-Process -Force). i5 mutantları: `-in`→`-notin`, `-lt 40`→`-lt 0`."""
    s = _kos(tmp_path, "kaldirma_blogu", bekleme=_K)
    kayit = s["kayit"]
    bas, dur, uyku = _bekleme_olcumu(kayit, "nssm stop PemfBackend", "PemfBackend")
    assert dur > bas and uyku >= _K, f"-Uninstall: servis Stopped olmadan ilerlendi (uyku {uyku} < {_K}): {kayit[:30]}"
    assert "Stop-Process" in kayit, "aparat: -Uninstall kill döngüsü hiç kill yapmadı"
    assert kayit.index("Stop-Process") > dur, "-Uninstall: force-kill servis DURMADAN — bobin STOP'u atlanabilir"
    assert kayit[-2:] == ["sc delete PemfBackend", "sc delete mosquitto"] or "TEARDOWN" in kayit, (
        f"aparat: blok sonuna kadar koşmadı: {kayit[-5:]}"
    )
    assert _yasakli(kayit) == []


def test_KRITIK_D147a_kaldirma_DURMAYAN_serviste_SINIRLI_bekleme_sonra_kill(tmp_path):
    s = _kos(tmp_path, "kaldirma_blogu", bekleme=-1)
    bas, dur, uyku = _bekleme_olcumu(s["kayit"], "nssm stop PemfBackend", "PemfBackend")
    assert dur < 0 and 20 <= uyku <= 60, f"-Uninstall: durmayan serviste bekleme {uyku} yoklama"
    assert "Stop-Process" in s["kayit"]


# ── aparat güvenliği: izin listesi (1-B inceleme i5) ──────────────────────────


@pytest.mark.parametrize(
    ("ad", "satir"),
    [
        ("golgesiz_komut", "    taskkill_KANARYA_yok.exe /F /IM PEMF_Backend.exe\n"),
        ("tam_yollu_komut", "    & 'C:\\Windows\\KANARYA_yok\\sc.exe' stop PemfBackend\n"),
        ("uye_Kill", "    [PemfKanaryaYokTip]::Kill()\n"),
        # 1-F inceleme: D1.92 bu modüle .NET AĞ kodu getirdi (TcpClient sondası). Gölgelenen `Invoke-RestMethod`'u
        # atlayan doğrudan .NET ağ çağrısı yüklenen işleve eklenirse gerçek 127.0.0.1:8000'e (sahibin backend'i)
        # bağlanılırdı. Kanaryalar: VAR OLMAYAN tip / `$null` üzerinde üye — denetim kırık olsa da bağlantı açılamaz.
        ("net_tip", "    [System.Net.Sockets.PemfKanaryaYokIstemci]::new()\n"),
        ("net_uye", "    $null.ConnectAsync('127.0.0.1', 9)\n"),
    ],
)
def test_ARAC_aparat_IZIN_LISTESI_disindaki_komutu_KOSTURMADAN_reddeder(tmp_path, ad, satir):
    """Yüklenen fonksiyona gölgesiz bir komut eklenince aparat HİÇBİR ŞEY çağırmadan çıkış 3 vermeli.
    Kanarya komutları VAR OLMAYAN adlardır: denetim kırık olsa bile gerçek bir süreç öldürülemez."""
    kaynak = TEARDOWN.read_text(encoding="utf-8-sig")
    capa = "function Stop-PemfProcessesAndServices([string[]]$Services) {\n"
    kaynak = kaynak.replace("\r\n", "\n")
    assert kaynak.count(capa) == 1, "çapa çürüdü"
    kopya = tmp_path / "teardown_kopya.ps1"
    kopya.write_text(kaynak.replace(capa, capa + satir), encoding="utf-8-sig")
    (tmp_path / "is").mkdir()
    r = _kos(tmp_path / "is", "servis_sirasi", teardown=kopya, beklenen_ret=True)
    assert r["rc"] == 3 and "APARAT_HATASI" in r["out"] and not r["cikti_var"], (
        f"{ad}: aparat izin listesi dışındaki komutu reddetmedi (rc={r['rc']}): {r['out'][-400:]}"
    )


@pytest.mark.parametrize(
    ("senaryo", "beklenen"),
    [
        ("orkestrator_dry", []),
        ("orkestrator_dry_hasta", ["KIMLIK_KULLANICI dry=True n=1", "KIMLIK_SYSTEM dry=True n=1"]),
    ],
)
def test_KRITIK_D145_orkestrator_kasa_silmesini_YALNIZ_IncludePatientData_ile_ve_DryRun_gecirerek_yapar(
    tmp_path, senaryo, beklenen
):
    s = _kos(tmp_path, senaryo)
    kimlik = [k for k in s["kayit"] if k.startswith("KIMLIK_")]
    assert kimlik == beklenen, (
        f"{senaryo}: kasa çağrıları {kimlik} (beklenen {beklenen}) — varsayılan kaldırmada anahtar silinirse "
        "korunan şifreli DB OKUNAMAZ; önizleme (-DryRun) kasaya dokunmamalı"
    )
    assert _yasakli(s["kayit"]) == []


# ── D1.44 ───────────────────────────────────────────────────────────────────


def _beklenen_env(log_dir: str) -> dict[str, str]:
    """Temel üçlü + device.env'nin etkin `k=v` satırları (aynı anahtarda profil kazanır) — DEĞERLERİYLE."""
    env = {"PYTHONUNBUFFERED": "1", "PEMF_HEADLESS": "1", "PEMF_LOG_DIR": log_dir}
    for ln in DEVICE_ENV.read_text(encoding="utf-8").splitlines():
        t = ln.strip()
        if t and not t.startswith("#") and "=" in t:
            k, v = t.split("=", 1)
            env[k.strip()] = v.strip()
    return env


def test_KRITIK_D144_nssm_env_device_env_ve_temel_uclu_ve_SON_stop_butcesi(tmp_path):
    import pemf_backend.backend_service as bs

    s = _kos(tmp_path, "nssm_blogu")
    env = [
        json.loads(k[len("nssm_json ") :])
        for k in s["kayit"]
        if k.startswith("nssm_json ")
        and k[len("nssm_json ") :].startswith('["set","PemfBackend","AppEnvironmentExtra"')
    ]
    assert len(env) == 1, f"AppEnvironmentExtra {len(env)} kez yazıldı"
    ciftler = env[0][3:]
    assert all("=" in p for p in ciftler), f"k=v olmayan env argümanı: {ciftler}"
    yazilan = dict(p.split("=", 1) for p in ciftler)
    assert len(yazilan) == len(ciftler), "aynı env anahtarı iki kez yazıldı"
    beklenen = _beklenen_env(str(tmp_path / "kok" / "log"))
    assert {"PEMF_ALLOWED_HOSTS", "PEMF_DATA_DIR", "PEMF_ENCRYPT_AT_REST"} <= beklenen.keys(), (
        "ön koşul: device.env bu anahtarları taşımıyor"
    )
    # 1-B inceleme i5: yalnız ANAHTAR kümesi karşılaştırılıyordu — `"$_=$EnvMap[$_]"` enterpolasyon hatası
    # değerleri `System.Collections.Specialized.OrderedDictionary[PEMF_DATA_DIR]` yapıyor ve YEŞİL kalıyordu.
    farkli = {k: (yazilan.get(k), v) for k, v in beklenen.items() if yazilan.get(k) != v}
    assert yazilan.keys() == beklenen.keys() and not farkli, (
        f"servise giden env device.env ile birebir değil: eksik={sorted(beklenen.keys() - yazilan.keys())} "
        f"fazla={sorted(yazilan.keys() - beklenen.keys())} farklı değer={farkli}"
    )
    stop = [k for k in s["kayit"] if k.startswith("nssm set PemfBackend AppStopMethodConsole ")]
    assert stop, "AppStopMethodConsole hiç yazılmadı"
    son_ms = int(stop[-1].split()[-1])
    butce_ms = (bs._GRACEFUL_SHUTDOWN_TIMEOUT_S + bs._SAFE_STOP_BUDGET_S) * 1000
    assert son_ms > butce_ms, (
        f"SON AppStopMethodConsole {son_ms} ms ≤ backend kapanış bütçesi {butce_ms:.0f} ms — NSSM graceful bobin "
        "STOP'u bitmeden süreci SERT öldürür"
    )


# ── D1.92 · D1.93 (B-9.23 · B-10.58) — teardown ACİL DURDUR'u kill'den ÖNCE ─────────────────────
# Bağımsız kaldırıcı PEMF_Backend'i `Stop-Process -Force` ile öldürüyordu; öncesinde ACİL DURDUR YOKTU (launcher
# dağıtımında servis yok → `sc stop` hiçbir şeyi durdurmaz, `_safe_stop_outputs` koşmaz). Ağ/soket SAHTE: istek
# `Invoke-RestMethod` gölgesine, port sondası `Test-PemfPortAcik` kayıtçısına gider (8000'e ASLA bağlanılmaz).


def _sondalar(kayit: list[str]) -> list[int]:
    return [int(k.split()[1]) for k in kayit if k.startswith("PROBE ")]


def test_KRITIK_D192_teardown_ACIL_DURDURU_servis_durdurma_ve_KILLden_ONCE_gonderir(tmp_path):
    s = _kos(tmp_path, "estop_basari")
    k = s["kayit"]
    # 2026-10-18: önce kapanış ucu (boşta kapanış "önceki oturumda ACİL DURDUR" mandalı yazmaz); başarılıysa ACİL DURDUR ucu ÇAĞRILMAZ.
    post = _ilk(k, "HTTP Post http://127.0.0.1:48123/api/hardware/kapanis_durdur")
    assert post >= 0, f"teardown bobin durdurma GÖNDERMEDİ (backend.port 48123 açık): {k[:14]}"
    assert _ilk(k, "HTTP Post http://127.0.0.1:48123/api/hardware/emergency_stop") < 0, (
        "kapanış ucu başarılıyken ACİL DURDUR da çağrıldı"
    )
    assert "HTTP-GOVDE application/json {\"onay\":true}" in k, f"kapanış ucuna bilinçli onay gövdesi gitmedi: {k[:14]}"
    stop, kill = _ilk(k, "sc stop "), _ilk(k, "Stop-Process")
    assert kill > post and stop > post, (
        f"ACİL DURDUR (#{post}) servis durdurma (#{stop}) / force-kill'den (#{kill}) SONRA — bobin kill anında enerjili"
    )
    assert _ilk(k, "HTTP-IWR") < 0 and _yasakli(k) == []


@pytest.mark.parametrize("senaryo", ["estop_hata", "estop_zaman"])
def test_KRITIK_D192_ACIL_DURDUR_HATASI_ya_da_ZAMAN_ASIMI_kill_i_ENGELLEMEZ(tmp_path, senaryo):
    s = _kos(tmp_path, senaryo)
    k = s["kayit"]
    post = _ilk(k, "HTTP Post http://127.0.0.1:48123/")
    assert post >= 0, f"aparat: ACİL DURDUR denenmedi: {k[:14]}"
    assert "Stop-Process" in k and k.index("Stop-Process") > post, (
        f"{senaryo}: ACİL DURDUR başarısız olunca kaldırma DURDU — E-stop KAPIYA dönüştü (kill/temizlik yok)"
    )
    assert [x.split()[2] for x in k if x.startswith("sc stop ")] == ["PemfBackend", "mosquitto"]
    assert any(x.startswith("LOG ACİL DURDUR başarısız: 127.0.0.1:48123") for x in k), "E-stop hatası günlüğe yazılmadı"
    # 1-F inceleme: backend BULUNDU ve istek denendi — özet "bulunamadı" demez (yanlış teşhis), teyitsizliği söyler.
    assert not any("bulunamadı" in x for x in k if x.startswith("LOG ")), (
        f"{senaryo}: backend bulunup istek BAŞARISIZ olduğu hâlde günlük 'backend bulunamadı' diyor"
    )
    assert any(x.startswith("LOG ACİL DURDUR TEYİT EDİLEMEDİ") for x in k), f"{senaryo}: teyitsizlik özeti yok"


def _ikiz_zaman_asimi(yol: Path) -> int:
    """İkizin (Inno / NSIS) emergency_stop komut satırındaki `-TimeoutSec` değeri — kaynaktan (kopya sürüklenmesin)."""
    import re

    # YORUM satırları sayılmaz (iki ikizde de yorum "-TimeoutSec 10" der — yorum kapıyı yeşil tutmasın).
    kod = [
        x
        for x in yol.read_text(encoding="utf-8", errors="replace").splitlines()
        if not x.strip().startswith(("//", ";"))
    ]
    satirlar = [x for x in kod if "-TimeoutSec" in x]
    degerler = [int(m.group(1)) for x in satirlar for m in [re.search(r"-TimeoutSec\s+(\d+)", x)] if m]
    assert degerler, f"aparat: {yol.name} içinde E-stop -TimeoutSec bulunamadı (çapa çürüdü)"
    return max(degerler)


def test_KRITIK_D192_ACIL_DURDUR_zaman_asimi_INNO_ve_NSIS_ikizleriyle_AYNI(tmp_path):
    """1-F inceleme: ikizler `-TimeoutSec 10` kullanır ve gerekçesi ÖLÇÜLMÜŞTÜR ("backend bu ucu senkron MQTT publish ~7 sn
    worst-case diye belgeliyor; daha kısa değer ESP bobinleri yayınlanmadan dolabiliyordu — NSIS ikizinde ölçüldü").
    PowerShell yardımcısı 5 sn ile başarılı bir E-stop'u "başarısız" sayıp flush beklemesini atlıyordu."""
    kok = pemf_testkit.kok()
    ikiz = max(
        _ikiz_zaman_asimi(kok / "tools" / "build" / "PEMF_Backend_Setup.iss"),
        _ikiz_zaman_asimi(kok / "launcher" / "app" / "windows" / "hooks.nsi"),
    )
    s = _kos(tmp_path, "estop_basari")
    sure = [x.split()[1] for x in s["kayit"] if x.startswith("HTTP-SURE ")]
    assert sure, f"aparat: ACİL DURDUR isteği kaydedilmedi: {s['kayit'][:10]}"
    assert all(float(x) >= ikiz for x in sure), (
        f"ACİL DURDUR isteğinin zaman aşımı {sure} sn < ikizlerin {ikiz} sn'si — yavaş (ESP) E-stop 'başarısız' sayılır"
    )


def test_KRITIK_D192_backend_BULUNAMAZSA_adaylar_SIRAYLA_denenir_GUNLUGE_yazilir_kill_SURER(tmp_path):
    s = _kos(tmp_path, "estop_portyok")
    k = s["kayit"]
    assert _sondalar(k) == list(range(8000, 8050)), f"aday portlar 8000..8049 sırayla denenmedi: {_sondalar(k)[:6]}…"
    assert _ilk(k, "HTTP ") < 0, "açık port yokken istek gönderildi"
    assert any(x.startswith("LOG ACİL DURDUR: çalışan PEMF backend'i bulunamadı") for x in k), "sonuç günlüğe yazılmadı"
    assert "Stop-Process" in k, "backend bulunamayınca kaldırma durdu"


def test_KRITIK_D192_port_SIRASI_backend_port_8000_8001_ve_ILK_basarida_durur(tmp_path):
    s = _kos(tmp_path, "estop_sira")
    k = s["kayit"]
    sonda = _sondalar(k)
    assert sonda[:3] == [48123, 8000, 8001], f"port sırası backend.port → 8000 → 8001 değil: {sonda[:5]}"
    http = [x for x in k if x.startswith("HTTP ")]
    assert http == ["HTTP Post http://127.0.0.1:8001/api/hardware/kapanis_durdur"], http
    assert 8002 not in sonda, "ilk başarılı ACİL DURDUR'dan sonra taramaya devam edildi (yabancı servislere istek)"


@pytest.mark.parametrize(
    "senaryo",
    [
        "estop_yabanci_html",
        "estop_yabanci_json",
        "estop_yabanci_success",
        "estop_yabanci_success_stm",
        "estop_yabanci_success_mqtt",
    ],
)
def test_KRITIK_O71_YABANCI_servisin_2xxi_GONDERILDI_sayilmaz_tarama_SURER(tmp_path, senaryo):
    """O-7.1 (1-F inceleme): tarama ilk 2xx yanıtta duruyordu. `backend.port` yok/bayatken ÖNDEKİ bir yerel servis (8000)
    bu yola 2xx dönerse gerçek backend (8001) ACİL DURDUR almıyordu. Yanıt PEMF yanıtı olmalı: `status` ∈ success/partial/
    error (`_emergency_stop_all`'ın değerleri); HTML ya da başka `status` değeri 'gönderildi' sayılmaz, tarama SÜRER.
    O-13.1 (1-G inceleme → 1-H): `status` DEĞERİNİ taklit eden yabancı servis de ('success' / 'partial') PEMF sayılmaz —
    imza `stmStopped` VE `mqttResults` alanlarını da ister (gönderim AZALMAZ: istek zaten gitmiştir, yalnız tarama sürer).
    KI G3: kapanış ucunun imzasız 2xx'inde AYNI porta ACİL DURDUR ucu da denenir (launcher / NSIS ile aynı — gönderim yalnız ARTAR);
    yabancı servis onu da imzasız yanıtlar → yine 'gönderildi' SAYILMAZ, tarama 8001'e SÜRER."""
    s = _kos(tmp_path, senaryo)
    k = s["kayit"]
    http = [x for x in k if x.startswith("HTTP ")]
    assert http == [
        "HTTP Post http://127.0.0.1:8000/api/hardware/kapanis_durdur",
        "HTTP Post http://127.0.0.1:8000/api/hardware/emergency_stop",
        "HTTP Post http://127.0.0.1:8001/api/hardware/kapanis_durdur",
    ], (
        f"{senaryo}: 8000'deki YABANCI servisin 2xx'i 'gönderildi' sayıldı, tarama durdu — backend (8001) E-stop almadı: {http}"
    )
    assert any(x.startswith("LOG ACİL DURDUR gönderildi: 127.0.0.1:8001") for x in k), "8001'e gönderim günlükte yok"
    assert not any(x.startswith("LOG ACİL DURDUR gönderildi: 127.0.0.1:8000") for x in k), "yabancı servis 'gönderildi'"
    assert "Stop-Process" in k and k.index("Stop-Process") > _ilk(k, "HTTP Post http://127.0.0.1:8001/")


def test_KRITIK_O71_yalniz_YABANCI_servis_varsa_TEYIT_EDILEMEDI_der_kill_SURER(tmp_path):
    s = _kos(tmp_path, "estop_yabanci_hepsi")
    k = s["kayit"]
    assert _ilk(k, "HTTP Post http://127.0.0.1:8000/") >= 0, f"aparat: 8000 denenmedi: {k[:12]}"
    assert not any(x.startswith("LOG ACİL DURDUR gönderildi") for x in k), "yabancı servisin 2xx'i 'gönderildi' sayıldı"
    assert any(x.startswith("LOG ACİL DURDUR TEYİT EDİLEMEDİ") for x in k), f"teyitsizlik özeti yok: {k}"
    assert "Stop-Process" in k, "yabancı servis yanıtında kaldırma durdu"


def test_KRITIK_D192_bozuk_backend_port_dosyasi_KULLANILMAZ_tarama_SURER(tmp_path):
    """`backend.port` kullanıcı-yazılabilir: sayı olmayan içerik aday olmaz (Inno/NSIS ikizleriyle aynı denetim), yardımcı
    çökmez, tarama 8000'den sürer."""
    s = _kos(tmp_path, "estop_bozukdosya")
    k = s["kayit"]
    assert _sondalar(k)[:1] == [8000], _sondalar(k)[:3]
    assert [x for x in k if x.startswith("HTTP ")] == ["HTTP Post http://127.0.0.1:8000/api/hardware/kapanis_durdur"]


def test_KRITIK_kapanis_ucu_YOKSA_hizla_ACIL_DURDUR_ucuna_duser_kill_SONRA(tmp_path):
    """2026-10-18: eski backend'de kapanış ucu yok (405, hızlı hata) → AYNI porta operatörün ACİL DURDUR ucu — bobin durdurma
    hiçbir yolda AZALMAZ; ikisi de force-kill'den ÖNCE."""
    s = _kos(tmp_path, "estop_kapanis_yok")
    k = s["kayit"]
    http = [x for x in k if x.startswith("HTTP ")]
    assert http == [
        "HTTP Post http://127.0.0.1:48123/api/hardware/kapanis_durdur",
        "HTTP Post http://127.0.0.1:48123/api/hardware/emergency_stop",
    ], http
    assert any(x.startswith("LOG ACİL DURDUR gönderildi: 127.0.0.1:48123") for x in k), (
        "yedek ACİL DURDUR başarısı günlükte yok"
    )
    assert k.index("Stop-Process") > _ilk(k, "HTTP Post http://127.0.0.1:48123/api/hardware/emergency_stop")


def test_KARSIT_kapanis_ucu_YAVAS_hata_verirse_ikinci_istek_YOK_kaldirma_uzamaz(tmp_path):
    """Zaman aşımı (≥ 2 sn) asılı backend demektir: ikinci 10 sn'lik istek kaldırmayı uzatır, kazandırmaz (launcher kuralıyla aynı)."""
    s = _kos(tmp_path, "estop_kapanis_yavas")
    k = s["kayit"]
    http = [x for x in k if x.startswith("HTTP ")]
    assert http == ["HTTP Post http://127.0.0.1:48123/api/hardware/kapanis_durdur"], http
    assert any(x.startswith("LOG ACİL DURDUR başarısız: 127.0.0.1:48123") for x in k), "hata günlüğe yazılmadı"
    assert "Stop-Process" in k, "kapanış ucunun hatası kaldırmayı durdurdu"


def test_KRITIK_D192_setup_services_kaldirma_ACIL_DURDURU_nssm_stop_ve_KILLden_ONCE(tmp_path):
    """`setup_services.ps1 -Uninstall` force-kill döngüsü ADINA göre TÜM PEMF_Backend'leri (launcher'ınki dahil)
    öldürür → birleşik teardown'ın ACİL DURDUR'u en başta. (Gerçek yardımcıyı estop_* senaryoları koşar; burada
    sahte AppDir'deki kayıtçı modül.)"""
    s = _kos(tmp_path, "kaldirma_blogu_estop", bekleme=_K)
    k = s["kayit"]
    assert "ESTOP" in k, f"-Uninstall ACİL DURDUR çağırmadı: {k[:12]}"
    e = k.index("ESTOP")
    assert e < k.index("nssm stop PemfBackend") and e < k.index("Stop-Process"), (
        "-Uninstall: ACİL DURDUR nssm stop / force-kill'den SONRA"
    )
