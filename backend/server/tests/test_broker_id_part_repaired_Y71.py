# Author: mertaygn, cglrgrkn
"""Y71 (sahip, S-G6) — kaldır-kur sonrası kimlik deposu VAR ama broker kimlik parçası (`conf.d`) YOKSA backend açılışta
parçayı AYNI parolalarla yeniden yazar; broker zaten çalışıyorsa YALNIZ backend'in KENDİ broker sürecini (Windows servisi
DEĞİL) bobinler dururken — açılışta — yeniden başlatır. Parola DEĞİŞMEZ (A-18: rotasyon yok); ESP'ye yakılmış kimlik
geçerli kalır; okunamayan depo EZİLMEZ.

ÖLÇÜLEN KUSUR (1-G §8 #9): kaldır-kur `conf.d`'yi ve broker dosyalarını siler, makine deposu (`mqtt_kimlik.json`) kalır.
Açılışta parça yeniden kurulmuyordu → broker ANONİM açılıyor (sahte ack E-stop onayını taklit edebilir — D-2.1), ESP'ler
kimlikle bağlanmaya çalışıyor; tek çare elle `--mqtt-kimlik hazirla` + yeniden başlatma.

KAPI: GERÇEK `MosquittoSupervisor.start()` (izleme döngüsü dahil) + GERÇEK `pemf_backend.network.mqtt_id`; sahte olan yalnız broker
ikilisi (boş dosya + taban yapılandırma), süreç başlatma (`subprocess.Popen` kayıtçısı — gerçek mosquitto ÇALIŞMAZ), port
durumu ve süreç listesi. Ağa çıkılmaz.
"""

from __future__ import annotations

import os
import sys
import threading
import time
from pathlib import Path

import pytest

from pemf_testkit.time_limit import DUZENEK_SN


@pytest.mark.skipif(sys.platform != "win32", reason="Toolhelp32 / QueryFullProcessImageNameW yalnız Windows")
def test_KRITIK_surec_yollari_GERCEK_Windows_APIsiyle_kendi_surecini_YOLUYLA_bulur():
    """Aparatın sahtelediği `_surec_yollari`nın kendisi: GERÇEK ctypes çağrısı test sürecini doğru ikili yoluyla bulmalı —
    yoksa sahada "kendi broker'ımız" hiç tanınmaz (yeniden başlatma sessizce olmaz)."""
    from pemf_backend.network import headless_services as hs

    bulunan = dict(hs._surec_yollari(Path(sys.executable).name))
    assert os.getpid() in bulunan, f"test süreci listede yok: {sorted(bulunan)[:10]}"
    assert hs._ayni_dosya(bulunan[os.getpid()], sys.executable), (bulunan[os.getpid()], sys.executable)
    assert all(yol == "" or Path(yol).name.lower() == Path(sys.executable).name.lower() for yol in bulunan.values())


class _Olaylar:
    def publish(self, *a, **k):
        pass


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    from pemf_backend.network import headless_services as hs
    from pemf_backend.network import mqtt_id

    monkeypatch.setenv("PEMF_DEVICE_IDENTITY_DIR", str(tmp_path / "makine"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "yerel"))  # D3I-A2.9: broker çalışma kopyası hesaba özel kökte
    mqtt_id._onbellek.clear()
    kur = tmp_path / "kurulum"
    kur.mkdir()
    exe = kur / "mosquitto.exe"
    exe.write_bytes(b"")
    (kur / "mosquitto.conf").write_text("listener 1883 0.0.0.0\nallow_anonymous true\n", encoding="utf-8")
    durum = {"port": False, "servis": False, "servis_calisiyor": False, "surecler": [], "popen": [], "sonlandir": []}
    durum["kontrol"] = 0  # `_check_service_status` çağrı sayısı ≈ izleme döngüsü turu (check_once başına bir)
    durum["servis_pid"] = None
    kilit = threading.Lock()

    def servis_durumu(_self):
        with kilit:
            durum["kontrol"] += 1
        return {"service_exists": durum["servis"], "running": durum["servis_calisiyor"], "pid": None}

    def popen(args, **_k):
        with kilit:
            durum["popen"].append(list(args))
            durum["port"] = True
        return object()

    def sonlandir(_self, pid):
        with kilit:
            durum["sonlandir"].append(pid)
            durum["port"] = False

    monkeypatch.setattr(hs.subprocess, "Popen", popen)
    monkeypatch.setattr(hs, "_is_tcp_port_open", lambda h, p, timeout=2.0: durum["port"])
    monkeypatch.setattr(hs.MosquittoSupervisor, "_find_mosquitto_exe", lambda self: exe)
    monkeypatch.setattr(hs.MosquittoSupervisor, "_check_service_status", servis_durumu)
    monkeypatch.setattr(hs.MosquittoSupervisor, "_read_version", lambda self, p: "")
    # Y71 yardımcıları (önce-kırmızıda henüz YOK → raising=False: davranış ölçülsün, aparat hatası değil)
    monkeypatch.setattr(hs, "_surec_yollari", lambda ad: list(durum["surecler"]), raising=False)
    monkeypatch.setattr(hs.MosquittoSupervisor, "_sureci_sonlandir", sonlandir, raising=False)
    # H-7.1 (1-H incelemesi): Windows `mosquitto` servisinin süreç PID'i (`sc queryex`) — servis süreci ASLA "kendi" sayılmaz.
    monkeypatch.setattr(hs.MosquittoSupervisor, "_servis_pid", lambda self: durum["servis_pid"], raising=False)
    bd = mqtt_id.varsayilan_broker_dizini()
    yield {"hs": hs, "mk": mqtt_id, "bd": bd, "exe": exe, "durum": durum}
    mqtt_id._onbellek.clear()


def _kaldir_kur(bd: Path) -> None:
    """Kaldır-kur: broker dosyaları ve conf.d gider, makine deposu KALIR."""
    for ad in ("pemf_passwd", "pemf_acl", "pemf_calisma.conf"):
        (bd / ad).unlink(missing_ok=True)
    parca = bd / "conf.d"
    for p in parca.glob("*"):
        p.unlink()
    if parca.exists():
        parca.rmdir()


def _kos(o, sure: float = 4.0, popen_bekle: int = 1):
    sup = o["hs"].MosquittoSupervisor(
        port=18830, interval_seconds=0.05, ensure_running=True, start_mdns=False, event_bus=_Olaylar()
    )
    sup.start()
    son = time.monotonic() + sure
    while time.monotonic() < son and len(o["durum"]["popen"]) < popen_bekle:
        time.sleep(0.05)
    time.sleep(0.3)
    sup.stop()
    return sup


def _conf_metni(args: list[str]) -> str:
    assert "-c" in args, f"broker yapılandırmasız başlatıldı: {args}"
    return Path(args[args.index("-c") + 1]).read_text(encoding="utf-8")


def _kimlikli(metin: str, bd: Path) -> bool:
    """Y203 (S-D3I.3): kimlik yönergeleri çalışma kopyasında SATIR İÇİ ve SONDA; paylaşılan conf.d İÇERİLMEZ."""
    yon = [s.strip() for s in metin.splitlines() if s.strip() and not s.lstrip().startswith("#")]
    return yon[-3:] == [
        "allow_anonymous false",
        f"password_file {bd.as_posix()}/pemf_passwd",
        f"acl_file {bd.as_posix()}/pemf_acl",
    ] and not any(s.split(None, 1)[0] == "include_dir" for s in yon)


def _parolalar_dogrulanir(mk, bd: Path, kimlikler: dict) -> bool:
    satirlar = dict(s.split(":", 1) for s in (bd / "pemf_passwd").read_text(encoding="utf-8").splitlines() if s)
    return all(mk.ozet7_dogrula(p, satirlar[k]) for k, p in kimlikler.items())


def test_KRITIK_kaldir_kur_sonrasi_parca_AYNI_parolalarla_yazilir_broker_ILK_acilista_kimlikli(ortam):
    mk, bd = ortam["mk"], ortam["bd"]
    mk.hazirla(bd)
    kimlikler, depo = mk.kimlikleri_oku(), Path(mk._depo_yolu()).read_bytes()
    _kaldir_kur(bd)
    assert not (bd / "conf.d" / "pemf_kimlik.conf").exists()

    _kos(ortam)

    assert (bd / "conf.d" / "pemf_kimlik.conf").is_file(), (
        "kaldır-kur sonrası kimlik parçası açılışta YENİDEN KURULMADI — broker anonim açılır (sahte ack E-stop onayı)"
    )
    assert Path(mk._depo_yolu()).read_bytes() == depo and mk.kimlikleri_oku() == kimlikler, "kimlik deposu DEĞİŞTİ"
    assert (bd / "pemf_acl").is_file() and _parolalar_dogrulanir(mk, bd, kimlikler), (
        "broker parola dosyası depodaki AYNI parolalarla doğrulanmıyor — ESP'ye yakılmış kimlik geçersiz kalır (A-18)"
    )
    ilk = ortam["durum"]["popen"][0]
    assert _kimlikli(_conf_metni(ilk), bd), f"broker İLK açılışta kimlik parçasını içermiyor (anonim pencere): {ilk}"


def test_KRITIK_calisan_KENDI_broker_yeniden_baslatilir_YABANCI_surece_dokunulmaz(ortam):
    mk, bd, d = ortam["mk"], ortam["bd"], ortam["durum"]
    mk.hazirla(bd)
    _kaldir_kur(bd)
    d["port"] = True  # önceki backend'in AYRIK broker'ı hâlâ 1883'te (anonim yapılandırmayla)
    d["surecler"] = [(4242, str(ortam["exe"])), (777, r"C:\Program Files\mosquitto\mosquitto.exe")]

    _kos(ortam)

    assert d["sonlandir"] == [4242], (
        f"sonlandırılan süreçler {d['sonlandir']} — yalnız backend'in KENDİ broker'ı (4242) yeniden başlatılmalı; "
        "çalışan anonim broker kimliği devreye SOKMAZ"
    )
    assert d["popen"] and _kimlikli(_conf_metni(d["popen"][0]), bd), (
        f"broker kimlikli yapılandırmayla yeniden BAŞLATILMADI: {d['popen']}"
    )


def test_KARSIT_WINDOWS_SERVISI_yeniden_baslatilmaz_parca_yine_yazilir(ortam):
    mk, bd, d = ortam["mk"], ortam["bd"], ortam["durum"]
    mk.hazirla(bd)
    _kaldir_kur(bd)
    # Servis kurulumu: 1883'ü SERVİSİN süreci tutar (burada backend'le AYNI ikili — pid = servis pid). H-7.1: servis süreci
    # "kendi broker" SAYILMAZ; servisin AYRI ikilisi (C:\Program Files\PEMF\mosquitto) de yola göre zaten eşleşmez.
    d.update(port=True, servis=True, servis_calisiyor=True, servis_pid=4242, surecler=[(4242, str(ortam["exe"]))])

    _kos(ortam, sure=1.5, popen_bekle=99)

    assert (bd / "conf.d" / "pemf_kimlik.conf").is_file(), "servis kurulumunda da parça yeniden yazılmalı"
    assert d["sonlandir"] == [] and d["popen"] == [], (
        f"Windows SERVİSİ backend'in broker'ı DEĞİL — sonlandır {d['sonlandir']}, başlat {d['popen']}"
    )


def test_KARSIT_depo_YOKSA_hicbir_sey_yazilmaz_anonim_kip_AYNEN(ortam):
    bd, d = ortam["bd"], ortam["durum"]

    _kos(ortam)

    assert not (bd / "conf.d").exists() and not (bd / "pemf_passwd").exists(), "hazırlanmamış sistemde kimlik UYDURULDU"
    metin = _conf_metni(d["popen"][0]) if d["popen"] else ""
    assert d["popen"] and not any(k in metin for k in ("include_dir", "allow_anonymous false", "password_file")), (
        "hazırlanmamış broker anonim kalmalı (A)"
    )


def test_KARSIT_okunamayan_depo_EZILMEZ_parca_yazilmaz(ortam):
    mk, bd = ortam["mk"], ortam["bd"]
    mk.hazirla(bd)
    _kaldir_kur(bd)
    Path(mk._depo_yolu()).write_text("{bozuk", encoding="utf-8")
    mk._onbellek.clear()
    bozuk = Path(mk._depo_yolu()).read_bytes()

    _kos(ortam)

    assert Path(mk._depo_yolu()).read_bytes() == bozuk, (
        "okunamayan kimlik deposu EZİLDİ (yakılmış ESP parolaları gider)"
    )
    assert not (bd / "conf.d" / "pemf_kimlik.conf").exists(), "okunamayan depodan parça yazıldı (yeni parola = uydurma)"


def test_KRITIK_onarim_YALNIZ_acilista_izleme_dongusu_yeniden_baslatmaz(ortam):
    """Onarım + yeniden başlatma bobinler dururken (açılış) yapılır; izleme döngüsü çalışırken TEKRARLAMAZ."""
    mk, bd, d = ortam["mk"], ortam["bd"], ortam["durum"]
    mk.hazirla(bd)
    _kaldir_kur(bd)
    sup = ortam["hs"].MosquittoSupervisor(
        port=18830, interval_seconds=0.05, ensure_running=True, start_mdns=False, event_bus=_Olaylar()
    )
    sup.start()
    try:
        son = time.monotonic() + DUZENEK_SN
        while time.monotonic() < son and not d["popen"]:
            time.sleep(0.05)
        assert (bd / "conf.d" / "pemf_kimlik.conf").is_file(), "aparat: açılış onarımı olmadı"
        _kaldir_kur(bd)  # çalışırken parça yine kaybolsa bile…
        d["surecler"] = [(4242, str(ortam["exe"]))]
        # ⚠️ Süreye değil DÖNGÜ TURUNA bağlı: ilk başlatma `time.sleep(1)` içinde beklerken döngü tur atmaz (süre penceresi
        # ilk turda bu yüzden KÖRDÜ — m6 mutantı yeşil kalıyordu). Silmeden sonra en az 10 tur görülene dek beklenir.
        tur0, son = d["kontrol"], time.monotonic() + 6.0
        while time.monotonic() < son and d["kontrol"] - tur0 < 10:
            time.sleep(0.05)
        assert d["kontrol"] - tur0 >= 10, f"aparat: izleme döngüsü {d['kontrol'] - tur0} tur attı"
    finally:
        sup.stop()
    assert d["sonlandir"] == [] and len(d["popen"]) == 1, (
        f"izleme döngüsü broker'ı yeniden başlattı (sonlandır {d['sonlandir']}, başlat {len(d['popen'])}) — "
        "çalışırken (bobin sürülüyor olabilir) yeniden başlatma YOK"
    )


def test_KRITIK_H71_SAHA_eski_mosquitto_SERVISI_kayitliyken_KENDI_broker_yeniden_baslatilir(ortam):
    """H-7.1 (1-H incelemesi) — saha topolojisi (SAHIP-CEVAPLARI Y36, ölçüldü 2026-09-30): makinede eski kurulumun `mosquitto`
    SERVİSİ kayıtlı ama StartPending (PID 3888, `C:/Program Files/mosquitto/mosquitto.exe`, hiçbir port dinlemiyor); 1883'ü
    backend'in KENDİ paketli broker'ı tutuyor. Eskiden "servis kayıtlı" görülünce Y71'in yeniden başlatması hiç yapılmıyor,
    günlüğe sahada YANLIŞ olan "Restart-Service mosquitto" yazılıyordu (1-G G-3.1) — broker yeniden başlayana dek ANONİM."""
    mk, bd, d = ortam["mk"], ortam["bd"], ortam["durum"]
    mk.hazirla(bd)
    _kaldir_kur(bd)
    d.update(
        port=True,
        servis=True,
        servis_calisiyor=False,
        servis_pid=3888,
        surecler=[(3888, r"C:\Program Files\mosquitto\mosquitto.exe"), (2828, str(ortam["exe"]))],
    )

    _kos(ortam)

    assert d["sonlandir"] == [2828], (
        f"sonlandırılan {d['sonlandir']} — sahada 1883'ü tutan backend'in KENDİ broker'ı (2828) yeniden başlatılmalı; eski "
        "servisin süreci (3888) DOKUNULMAZ"
    )
    assert d["popen"] and _kimlikli(_conf_metni(d["popen"][0]), bd), (
        f"broker kimlikli yapılandırmayla yeniden BAŞLATILMADI: {d['popen']}"
    )


@pytest.mark.skipif(sys.platform != "win32", reason="sc queryex yalnız Windows")
def test_KRITIK_H71_servis_pid_GERCEK_sc_queryex_ile_okunur():
    """Aparatın sahtelediği `_servis_pid`'in kendisi: GERÇEK `sc queryex` çıktısı (Türkçe Windows'ta da etiketler İngilizce)
    çalışan bir servisin PID'ini vermeli (her zaman çalışan RpcSs — svchost.exe içinde); olmayan servis → None. Okunamazsa
    servis süreci "kendi broker" sanılıp sonlandırılabilirdi. Salt-okur: hiçbir servis başlatılmaz/durdurulmaz."""
    from pemf_backend.network import headless_services as hs

    sup = hs.MosquittoSupervisor(
        port=18831, interval_seconds=60, ensure_running=False, start_mdns=False, event_bus=_Olaylar()
    )
    sup.MOSQUITTO_SERVICE_NAME = "RpcSs"
    pid = sup._servis_pid()
    assert pid and pid in dict(hs._surec_yollari("svchost.exe")), f"RpcSs PID'i okunamadı: {pid!r}"
    sup.MOSQUITTO_SERVICE_NAME = "pemf_olmayan_servis_h71"
    assert sup._servis_pid() is None
