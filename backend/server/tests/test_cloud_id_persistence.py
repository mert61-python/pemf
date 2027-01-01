# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""BULUT CİHAZ SIRRI VERİ KÖKÜ YENİLENİNCE KAYBOLMAZ — denetim 2026-08-28 #02 (kalıcı çözüm).

KÖK NEDEN: KALICILIK ASİMETRİSİ (ölçüldü).
  * `device_id` NIC MAC'inden türetilir → veri kökü silinse de AYNI değer geri gelir.
  * `device_registry_secret` rastgele üretilir ve YALNIZ veri kökündeki `pemf_secrets.json`da
    yaşardı → veri kökü yenilenince KAYBOLUR, yenisi doğardı.
Buluttaki TOFU mührü `(device_id, secret_hash)` çiftine bağlı olduğundan sonuç deterministikti:
birincil anahtar AYNI, sır FARKLI → KALICI `secret_mismatch`. Saha ölçümü: cihaz 13 gün buluta
yazamadı, uzaktan bağlanan "cihaz bulunamadı" gördü (cihaz açık ve internete bağlıydı).

ÇÖZÜM (sahip kararı): sır veri kökünün DIŞINDA, makine kapsamlı bir dosyada tutulur.

⚠️ BU DOSYA ÜÇ DAVRANIŞI BİRLİKTE KİLİTLER — biri olmadan diğerleri anlamsız:
  1. Veri kökü yenilenince sır AYNI kalır (bulgunun düzeltmesi).
  2. Makine deposu da silinince (KVKK) sır DEĞİŞİR — bulut yazma yetkisi geride KALMAZ.
     Bu, seçilen yolun KVKK ödünleşiminin karşılığıdır; `pemf_footprint.ps1`teki
     `device_identity.json` kalemi olmadan (1) tek başına yetki sızıntısıdır.
  3. Ortam değişkeni (`PEMF_DEVICE_REGISTRY_SECRET`) YALNIZ İLK taşımada kaynak olur — sırrı olan (veri kökü DOLU)
     kurulumun bulut kimliğini sessizce EZMEZ (sahip kararı Y14 · D5.03; eski iddia "her ikisini de EZER" ürünle
     çelişiyordu: ikinci tur BOŞ kökle koştuğu için hep "ilk taşıma"yı ölçüyordu).

⚠️ HER TUR AYRI SÜREÇTE koşar: modül-içi önbellek ilk ölçümü YANILTMIŞTI (aynı süreçte
"3. tur"da da eski sır dönüyordu, düzeltme çalışıyor sanılmıştı).
"""

from __future__ import annotations

import hashlib
import os
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

_KOK = kok()

_TUR_BETIGI = """
import sys, os, hashlib
sys.path.insert(0, r"{kok}")
# ⚠️ ALT-SUREC YOLU (2026-09-18, klasor duzeni F4): urun paketleri `backend/server/src/pemf_backend/` altinda.
# Konftest'in sys.path eklemesi ALT-SURECE MIRAS KALMAZ; bu satir olmadan `import utils`
# ModuleNotFoundError verir (5 test boyle kirmizi dondu, olculdu).
sys.path.insert(0, os.path.join(r"{kok}", "backend", "server", "src"))
os.environ["PEMF_DATA_DIR"] = sys.argv[1]
os.environ["PEMF_DEVICE_IDENTITY_DIR"] = sys.argv[2]
if len(sys.argv) > 3 and sys.argv[3]:
    os.environ["PEMF_DEVICE_REGISTRY_SECRET"] = sys.argv[3]
else:
    os.environ.pop("PEMF_DEVICE_REGISTRY_SECRET", None)
from pemf_backend.security.secrets_manager import get_secret
print(hashlib.sha256(get_secret("device_registry_secret").encode()).hexdigest()[:16])
"""


def _tur(veri_koku: Path, depo: Path, env_sirri: str = "") -> str:
    """Sırrı TEMİZ bir süreçte çöz (modül önbelleği ölçümü kirletmesin)."""
    betik = _TUR_BETIGI.format(kok=str(_KOK))
    r = subprocess.run(
        [sys.executable, "-c", betik, str(veri_koku), str(depo), env_sirri],
        capture_output=True,
        text=True,
        timeout=180,
        encoding="utf-8",
        errors="replace",
    )
    assert r.returncode == 0, f"tur başarısız: {r.stderr[-600:]}"
    return r.stdout.strip().splitlines()[-1]


@pytest.fixture()
def ortam(tmp_path):
    depo = tmp_path / "makine_deposu"
    depo.mkdir()
    return depo


def test_KRITIK_veri_koku_yenilenince_sir_AYNI_kalir(tmp_path, ortam):
    """Bulgunun düzeltmesi: kaldır-kur sonrası TOFU mührü bozulmamalı."""
    kok1, kok2 = tmp_path / "kok1", tmp_path / "kok2"
    kok1.mkdir()
    kok2.mkdir()

    ilk = _tur(kok1, ortam)
    assert (ortam / "device_identity.json").is_file(), (
        "makine deposu YAZILMADI — sır yalnız veri kökünde kalır, bir sonraki yenilemede kaybolur"
    )
    yeni_kok = _tur(kok2, ortam)
    assert ilk == yeni_kok, (
        "veri kökü yenilenince sır DEĞİŞTİ → bulut mührü bozulur, cihaz kalıcı olarak "
        "'secret_mismatch' alır (bulgunun ta kendisi)"
    )


def test_KRITIK_KVKK_silmesi_yetkiyi_GERIDE_BIRAKMAZ(tmp_path, ortam):
    """Seçilen yolun ödünleşiminin karşılığı: makine deposu da silinirse sır DEĞİŞMELİ.

    Aksi hâlde "cihazı kaldırdım" diyen klinikte bulut YAZMA YETKİSİ makinede kalır."""
    kok1, kok2 = tmp_path / "k1", tmp_path / "k2"
    kok1.mkdir()
    kok2.mkdir()

    ilk = _tur(kok1, ortam)
    (ortam / "device_identity.json").unlink()  # KVKK silmesi
    sonra = _tur(kok2, ortam)
    assert ilk != sonra, "makine deposu silindiği hâlde ESKİ sır geri geldi — yetki geride kaldı"


def test_KRITIK_MEVCUT_kurulumdaki_sir_depoya_TASINIR(tmp_path, ortam):
    """⚠️ GERİYE DÖNÜK KURTARMA — bu olmadan çözüm SAHADAKİ cihazları korumaz.

    Mevcut kurulumlarda sır zaten veri kökünde DOLU olduğu için migrate/üret yoluna hiç
    girilmez; yani depoya hiç yazılmaz ve ilk kaldır-kur döngüsünde sır yine kaybolurdu.
    `get_secret` artık veri kökünden okuduğu sırrı, depoda yoksa oraya da taşır.
    """
    kok = tmp_path / "mevcut_kurulum"
    kok.mkdir()

    # 1) Sırrı YALNIZ veri köküne yaz (eski dünya: depo boş)
    ilk = _tur(kok, ortam)
    depo_dosyasi = ortam / "device_identity.json"
    depo_dosyasi.unlink()  # eski kurulum simülasyonu: depo YOK, veri kökü DOLU
    assert not depo_dosyasi.exists()

    # 2) Normal bir okuma — migrasyonu tetiklemeli
    okunan = _tur(kok, ortam)
    assert okunan == ilk, "okuma sırrı değiştirdi (olmamalı)"
    assert depo_dosyasi.is_file(), (
        "mevcut kurulumun sırrı makine deposuna TAŞINMADI → sahadaki cihazlar korunmuyor, "
        "ilk kaldır-kur döngüsünde arıza geri gelir"
    )

    # 3) Artık veri kökü yenilense de sır korunmalı
    yeni_kok = tmp_path / "yenilenmis"
    yeni_kok.mkdir()
    assert _tur(yeni_kok, ortam) == ilk, "taşımadan sonra bile sır korunmadı"


def test_KRITIK_Y14_ortam_degiskeni_DOLU_kokte_kurulu_kimligi_EZMEZ(tmp_path, ortam):
    """Y14 (D5.03): sırrı veri kökünde DOLU kurulumda env verilse de AYNI sır döner — bulut TOFU mührü sessizce bozulmaz.

    ⚠️ İKİNCİ TUR AYNI (DOLU) KÖKLE koşar. Eski test (`…HER_IKISINI_de_ezer`) ikinci turu BOŞ kökle koştuğu için yalnız
    "ilk taşıma"yı ölçüyor, adı ve iddiası ("env her ikisini de ezer") ürünle çelişiyordu (DENETİM-03 B-3.102).
    MUTASYON: `device_registry_secret`i `_GOMULU_USTUN` kümesine eklemek (env her okumada üstün) → KIRMIZI."""
    kok = tmp_path / "k"
    kok.mkdir()
    kurulu = _tur(kok, ortam)  # kurulum: veri kökü + makine deposu dolu
    zorlanan = "operatorun-verdigi-sir-1234567890"
    assert _tur(kok, ortam, zorlanan) == kurulu, (
        "DOLU kökte PEMF_DEVICE_REGISTRY_SECRET kurulu cihazın bulut sırrını EZDİ → TOFU mührü bozulur, cihaz kalıcı "
        "'secret_mismatch' alır (Y14: env yalnız ilk taşımada kaynaktır)"
    )
    assert _tur(kok, ortam) == kurulu, "env kaldırıldıktan sonra sır değişti (env değeri kalıcı yazılmış)"


def test_KRITIK_Y14_ortam_degiskeni_ILK_tasimada_KAYNAK_olur(tmp_path, ortam):
    """Y14 (D5.03) karşıtı: hiç sırrı olmayan (veri kökü VE makine deposu boş) kurulumda env değeri kaynak olur ve kalıcılaşır.

    MUTASYON: `_bulut_sirri_oku`dan env kolunu kaldırmak (yalnız makine deposu) → KIRMIZI."""
    kok = tmp_path / "ilk"
    kok.mkdir()
    zorlanan = "operatorun-verdigi-sir-1234567890"
    beklenen = hashlib.sha256(zorlanan.encode()).hexdigest()[:16]
    assert _tur(kok, ortam, zorlanan) == beklenen, "ilk taşımada env değeri kaynak OLMADI"
    assert _tur(kok, ortam) == beklenen, "ilk taşımada gelen env değeri kalıcılaşmadı (env kalkınca sır değişti)"


def test_KRITIK_Y204_kaldir_kur_DEPO_doluyken_env_kurulu_kimligi_EZMEZ_S_D5_7(tmp_path, ortam):
    """Y204 (S-D5.7): kaldır-kur sonrası (veri kökü BOŞ, makine deposu DOLU) env verilse de İLK okuma DEPODAKİ kurulu sırrı döndürür.

    ÖLÇÜLEN (D5 yardımcı A, D5.03): okuma sırası env → depo idi → kaldır-kur sonrası ilk okuma env değerini döndürüp veri köküne yazıyor,
    kurulu bulut kimliği EZİLİYORDU (sonraki okumalar AYRIŞMA kuralıyla depoya dönse de bir kez yanlış sırla bulut çağrısı + kalıcı AYRIŞMA
    uyarısı). Sahip kararı Y204: önce depo, sonra env (env yalnız depo da boşken kaynak — Y14 ilk-taşıma kolu yukarıdaki testte)."""
    eski_kok, yeni_kok = tmp_path / "kurulum", tmp_path / "kaldir_kur"
    eski_kok.mkdir()
    yeni_kok.mkdir()
    kurulu = _tur(eski_kok, ortam)  # ilk kurulum: veri kökü + makine deposu dolu
    assert (ortam / "device_identity.json").is_file()
    zorlanan = "kaldir-kur-sonrasi-ortamdaki-sir-1234567890"
    ozet = hashlib.sha256(zorlanan.encode()).hexdigest()[:16]
    ilk = _tur(yeni_kok, ortam, zorlanan)  # kaldır-kur: veri kökü BOŞ, depo DOLU, env DOLU
    assert ilk == kurulu and ilk != ozet, (
        "kaldır-kur sonrası İLK okumada PEMF_DEVICE_REGISTRY_SECRET kurulu bulut kimliğini EZDİ (depo dolu iken env kazandı) → "
        "bir kez yanlış sırla bulut çağrısı + AYRIŞMA (Y204 / S-D5.7: önce depo, sonra env)"
    )
    assert _tur(yeni_kok, ortam) == kurulu, "env kalkınca sır değişti — env değeri veri köküne yazılmış"


def test_KRITIK_Y14_ESKI_kurulum_DEPO_yok_kok_dolu_env_kurulu_kimligi_EZMEZ(tmp_path, ortam):
    """Y14 + Y204: makine deposu YOK (depodan önceki kurulum), veri kökü DOLU, env DOLU → kurulu sır döner, depoya o taşınır.

    SON incelemesi: depo-önce sırasıyla "`device_registry_secret` `_GOMULU_USTUN`'da (env her okumada üstün)" mutantı depo DOLU senaryolarında
    eşdeğer kalıyordu (eski okuyucu depo değerini döndürür) — bu kol depo BOŞKEN env'in kurulu kökü ezmediğini ölçer (mutant burada KIRMIZI)."""
    kok = tmp_path / "eski_kurulum"
    kok.mkdir()
    kurulu = _tur(kok, ortam)
    (ortam / "device_identity.json").unlink()  # depodan önceki kurulum: depo YOK, veri kökü DOLU
    zorlanan = "eski-kurulumda-ortamdaki-sir-1234567890"
    assert _tur(kok, ortam, zorlanan) == kurulu, (
        "depo YOK + veri kökü DOLU iken env kurulu bulut kimliğini EZDİ (Y14: env yalnız ilk taşımada kaynak)"
    )
    assert (ortam / "device_identity.json").is_file(), "kurulu sır makine deposuna taşınmadı"
    assert _tur(tmp_path / "yenilenmis", ortam) == kurulu, "depoya taşınan değer kurulu sır değil (env taşınmış)"


def test_ayni_kok_ikinci_kez_AYNI_sirri_verir(tmp_path, ortam):
    """Karşıt-kanıt: sıradan davranış bozulmadı (her çağrıda yeni sır üretilmiyor)."""
    kok = tmp_path / "k"
    kok.mkdir()
    assert _tur(kok, ortam) == _tur(kok, ortam)


# ── Statik sözleşmeler ───────────────────────────────────────────────────────


def test_KRITIK_kayit_makine_deposuna_BAGLI():
    """⚠️ ZAYIF-ÇIPA KORUMASI: yardımcılar var olabilir ama `_REGISTRY` onları kullanmıyorsa
    hiçbir şey değişmez."""
    from pemf_backend.security.secrets_manager import _REGISTRY, _bulut_sirri_oku, _bulut_sirri_uret

    _bolum, _dpapi, uretec, eski = _REGISTRY["device_registry_secret"]
    assert uretec is _bulut_sirri_uret, "üreteç makine deposuna yazmıyor → sır yine kaybolur"
    assert eski is _bulut_sirri_oku, "eski-kaynak okuyucusu makine deposuna bakmıyor"


def test_KRITIK_depo_VERI_KOKUNUN_DISINDA():
    """Depo veri kökünün altındaysa çözüm hiçbir işe yaramaz (aynı silmede gider)."""
    from pemf_backend.security.secrets_manager import _cihaz_kimlik_deposu, _data_dir

    depo = str(_cihaz_kimlik_deposu()).lower()
    kok = str(_data_dir()).lower()
    assert not depo.startswith(kok), f"depo ({depo}) veri kökünün ({kok}) İÇİNDE — kök yenilenince gider"


def test_KRITIK_teardown_KVKK_kaleminde():
    """Ödünleşimin karşılığı sevk edilmeli: KVKK silmesi bulut yetkisini de götürmeli."""
    ps = (_KOK / "backend" / "server" / "scripts" / "pemf_footprint.ps1").read_text(encoding="utf-8")
    satirlar = [s for s in ps.splitlines() if "device_identity.json" in s and not s.strip().startswith("#")]
    assert satirlar, (
        "footprint'te `device_identity.json` kalemi YOK → sır KVKK silmesinden sonra makinede "
        "kalır ve bulut yazma yetkisi geride bırakılır"
    )
    assert any("Kvkk = $true" in s for s in satirlar), (
        f"kalem KVKK dışı işaretlenmiş — 'cihazı kaldırdım' diyen klinikte yetki kalır: {satirlar}"
    )


def test_depo_yazimi_GLOBAL_ACL_bayragini_TUKETMEZ():
    """⚠️ Ölçülen tuzak: `_ensure_dir_hardened` süreç-geneli bir bayrak kullanıyor; burada
    çağrılırsa ASIL sır dizininin sertleştirmesi bir daha DENENMEZ. Ayrıca kilitlenecek dizin
    `PEMF_System` KÖKÜ olurdu (logs/mosquitto/hotspot.json orada)."""
    import inspect

    from pemf_backend.security.secrets_manager import _kimlik_deposu_yaz

    kaynak = inspect.getsource(_kimlik_deposu_yaz)
    etkin = [s for s in kaynak.splitlines() if "_ensure_dir_hardened" in s and not s.strip().startswith("#")]
    assert not etkin, f"makine deposu yazımı global ACL bayrağını tüketiyor: {etkin}"


def test_depo_okuma_HICBIR_KOSULDA_patlamaz(tmp_path, monkeypatch):
    """Bozuk/erişilemez depo, sır çözümünü DÜŞÜRMEMELİ (yalnız uyarır)."""
    import pemf_backend.security.secrets_manager as sm

    bozuk = tmp_path / "bozuk"
    bozuk.mkdir()
    (bozuk / "device_identity.json").write_text("{bu json degil", encoding="utf-8")
    monkeypatch.setenv("PEMF_DEVICE_IDENTITY_DIR", str(bozuk))
    assert sm._kimlik_deposu_oku() == ""


def _olmayan_kok_izi() -> dict:
    """Eski testin C:\\ köküne bıraktığı `olmayan_kok_12345` (Y39 — temizliği SAHİP eylemi) için iz:
    {yol: (dosya mı, mtime, boyut, SHA-256)}; okunamayan giriş 'OKUNAMADI'. İçerik yalnız özetlenir,
    hiçbir yere yazılmaz; iddia düşerse de özet DEĞİL yalnız değişen YOLLAR basılır (`_iz_farki`)."""
    kok = Path(os.sep).resolve() / "olmayan_kok_12345"
    if not kok.exists():
        return {}
    iz = {}
    for p in sorted([kok, *kok.rglob("*")]):
        try:
            st = p.stat()
            ozet = hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else ""
        except OSError as e:
            iz[str(p)] = ("OKUNAMADI", type(e).__name__)
            continue
        iz[str(p)] = (p.is_file(), st.st_mtime_ns, st.st_size if p.is_file() else 0, ozet)
    return iz


def _iz_farki(once: dict, sonra: dict) -> list:
    return sorted(k for k in set(once) | set(sonra) if once.get(k) != sonra.get(k))


def _hata_kaydedicisi(monkeypatch, sm) -> list:
    """`secrets_manager.logger` yerine: her düzeyi (warning/error/exception…) (düzey, ileti) olarak kaydeder.
    caplog yerine bu: başka testlerin logging yapılandırması (disable_existing_loggers/propagate) onu
    körleştiremez."""
    kayit = []

    class _Kaydedici:
        def __getattr__(self, duzey):
            def _yaz(msg, *a, **k):
                kayit.append((duzey, msg % a if a else msg))

            return _yaz

    monkeypatch.setattr(sm, "logger", _Kaydedici())
    return kayit


def _hata_dali_kostu(kayit: list) -> bool:
    return any(d in ("warning", "error", "exception", "critical") and "yazılamadı" in m for d, m in kayit)


def test_depo_yazimi_HICBIR_KOSULDA_patlamaz(tmp_path, monkeypatch):
    """Yazılamayan depo akışı KESMEMELİ — ve bu HATA DALI gerçekten koşmalı.

    ⚠️ D0Ö.04 (B-10.8): hedef eskiden `os.sep/olmayan_kok_12345/alt` idi. Windows'ta bu, geçerli
    sürücünün köküne çözülür ve C:\\ standart kullanıcıya YAZILABİLİR → mkdir başarıyor, her süit
    koşumu GERÇEK C:\\ köküne sır biçimli `device_identity.json` yazıyor, iddia edilen hata dalı
    HİÇ koşmuyordu (`except` → `raise` mutantında test yeşil kalıyordu). Artık hedefin üst
    bileşeni bir DOSYA: mkdir her makinede düşer ve hiçbir şey tmp dışına yazılmaz.
    """
    import pemf_backend.security.secrets_manager as sm

    engel = tmp_path / "dosya"
    engel.write_text("dizin degil", encoding="utf-8")
    hedef = engel / "alt"
    # Yazımdan ÖNCE: hedef tmp içinde olmalı (gerçek köke dönen bir yol, yazmadan kırmızı olur).
    assert hedef.resolve().is_relative_to(tmp_path.resolve()), f"depo hedefi tmp dışında: {hedef}"
    once = _olmayan_kok_izi()
    kayit = _hata_kaydedicisi(monkeypatch, sm)
    monkeypatch.setenv("PEMF_DEVICE_IDENTITY_DIR", str(hedef))
    sm._kimlik_deposu_yaz("deneme-degeri")  # istisna fırlatırsa test kırmızı

    assert _hata_dali_kostu(kayit), (
        "except dalı uyarı üretmedi — ürün hatayı SESSİZCE yutuyor ya da depo yazılabilir kaldı "
        f"(senaryo kurulamadı): {kayit}"
    )
    assert engel.is_file() and not hedef.exists(), "yazılamayan depoya bir şey yazıldı"
    degisen = _iz_farki(once, _olmayan_kok_izi())
    assert not degisen, f"C:\\olmayan_kok_12345 değişti — test gerçek köke yazdı: {degisen}"


def test_depo_YAZIM_noktasinda_dusse_de_akisi_KESMEZ(tmp_path, monkeypatch):
    """İkinci senaryo: depo dizini VAR ama YAZIM düşer — gerçekçi saha arızası (ProgramData/PEMF_System
    var, yazma izni yok: mkdir `exist_ok` ile geçer, `write_text` düşer). `device_identity.tmp` önceden
    DİZİN olarak kurulur → yazım her platformda (root dahil) düşer. Birinci senaryo hatayı mkdir'de
    tetiklediği için yazım satırlarının `try` dışına taşınmasını GÖREMEZDİ; bu test görür."""
    import pemf_backend.security.secrets_manager as sm

    hedef = tmp_path / "depo"
    (hedef / "device_identity.tmp").mkdir(parents=True)
    once = _olmayan_kok_izi()
    kayit = _hata_kaydedicisi(monkeypatch, sm)
    monkeypatch.setenv("PEMF_DEVICE_IDENTITY_DIR", str(hedef))
    sm._kimlik_deposu_yaz("deneme-degeri")  # istisna fırlatırsa test kırmızı

    assert _hata_dali_kostu(kayit), f"yazım noktasındaki hata except dalına ULAŞMADI ya da sessizce yutuldu: {kayit}"
    assert not (hedef / "device_identity.json").exists(), "yazılamayan depoya kimlik dosyası yazıldı"
    assert not _iz_farki(once, _olmayan_kok_izi()), "C:\\olmayan_kok_12345 değişti"
