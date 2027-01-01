# Author: mertaygn, cglrgrkn
"""MUTASYON TESTİ BULGUSU — üç düzeltme uygulanmıştı ama HİÇBİR test onları korumuyordu:
sınırları etkisizleştiren mutasyonlar tüm takımdan geçti.

  1) OTA installer indirme boyut tavanı (`_MAX_INSTALLER_BYTES`)
  2) OTA manifest boyut tavanı (`_MAX_MANIFEST_BYTES`)
  3) `pemf_secrets.json` yazıldıktan sonra NTFS ACL kilidi

Neden önemli: (1)+(2) ele geçirilmiş/hatalı bir güncelleme kaynağının diski doldurup cihazı
(canlı hayvan üzerinde tedavi eden bir tıbbi cihazı) hizmet dışı bırakmasını engeller; (3)
TÜM sırları — SQLCipher anahtarı dahil — taşıyan dosyanın yerel `Users`'a okunur kalmasını
engeller (`os.chmod` Windows'ta no-op'tur, tek koruma budur).
"""

import io
import os
import sys

import pytest

# ────────────────────────── OTA boyut tavanları ──────────────────────────


class _SonsuzYanit:
    """Hiç bitmeyen bir HTTP gövdesi (kötü niyetli/bozuk sunucu)."""

    def __init__(self, chunk=b"A" * (1 << 20)):
        self._chunk = chunk
        self.okunan = 0

    def read(self, n=-1):
        self.okunan += len(self._chunk)
        if self.okunan > 4 * 1024 * 1024 * 1024:  # test güvenlik supabı: 4 GB
            raise AssertionError("sınır hiç uygulanmadı — 4 GB okundu")
        return self._chunk


def test_installer_indirme_boyut_tavani_UYGULANIR():
    """Tavan aşılınca indirme İPTAL edilmeli; aksi halde disk dolana kadar yazılır."""
    from pemf_backend.update import update_manager as um

    hedef = io.BytesIO()
    with pytest.raises(ValueError, match="boyut siniri asildi"):
        um._download_to(_SonsuzYanit(), hedef, 3 * 1024 * 1024, "Installer")
    # Tavanı bir miktar aşınca durmalı — GB'larca yazmamalı
    assert hedef.tell() <= 4 * 1024 * 1024, "tavan aşıldıktan sonra yazmaya devam etti"


def test_installer_tavani_GERCEK_degeriyle_makul():
    """Tavan tanımlı ve makul olmalı — devasa bir değer korumayı etkisizleştirir."""
    from pemf_backend.update import update_manager as um

    assert 16 * 1024 * 1024 <= um._MAX_INSTALLER_BYTES <= 2 * 1024 * 1024 * 1024, (
        f"_MAX_INSTALLER_BYTES makul aralıkta değil: {um._MAX_INSTALLER_BYTES}"
    )
    assert 4 * 1024 <= um._MAX_MANIFEST_BYTES <= 16 * 1024 * 1024, (
        f"_MAX_MANIFEST_BYTES makul aralıkta değil: {um._MAX_MANIFEST_BYTES}"
    )


def test_sinir_altindaki_indirme_SORUNSUZ_tamamlanir():
    """Koruma meşru güncellemeyi engellememeli (fail-closed ≠ hep-reddet)."""
    from pemf_backend.update import update_manager as um

    class _Sonlu:
        def __init__(self):
            self.kalan = 3

        def read(self, n=-1):
            if self.kalan <= 0:
                return b""
            self.kalan -= 1
            return b"B" * 1024

    hedef = io.BytesIO()
    n = um._download_to(_Sonlu(), hedef, 1 * 1024 * 1024, "Installer")
    assert n == 3 * 1024 and hedef.getvalue() == b"B" * 3072


def test_manifest_boyut_tavani_UYGULANIR(monkeypatch):
    """DENETİM 2026-08-04'te `_MAX_MANIFEST_BYTES` TANIMLI ama HİÇ UYGULANMIYORDU.
    Uygulama geri gitmesin diye kaynak sözleşmesi kilitlenir: okuma tavan+1 ile
    sınırlanmalı ve aşımda reddedilmeli."""
    import ast
    import inspect

    from pemf_backend.update import update_manager as um

    src = inspect.getsource(um)
    assert "_MAX_MANIFEST_BYTES + 1" in src, "manifest okuması tavanla sınırlanmıyor → tüm gövde belleğe alınır"
    assert "len(raw) > _MAX_MANIFEST_BYTES" in src, (
        "manifest boyut kontrolü YOK → tavan tanımlı ama etkisiz (2026-08-04 hatasının aynısı)"
    )
    # Sabitler gerçekten bu adla ve modül seviyesinde mi (yeniden adlandırma sessizce
    # korumayı düşürmesin)
    tree = ast.parse(src)
    isimler = {t.id for n in ast.walk(tree) if isinstance(n, ast.Assign) for t in n.targets if isinstance(t, ast.Name)}
    assert {"_MAX_INSTALLER_BYTES", "_MAX_MANIFEST_BYTES"} <= isimler


class _SahteManifestYaniti:
    """`urlopen` yanıtı: `read(n)` istenen bayt sayısını KAYDEDER ve gövdenin o kadarını döner (n None/-1 → tamamı)."""

    def __init__(self, govde: bytes, istekler: list):
        self._govde, self._istekler = govde, istekler

    def read(self, n=-1):
        self._istekler.append(n)
        return self._govde if n is None or n < 0 else self._govde[:n]

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _kontrol_et(monkeypatch, govde: bytes):
    from pemf_backend.update import update_manager as um

    istekler: list = []
    monkeypatch.setattr(
        um, "_status", dict(um._status)
    )  # modül önbelleği sonraki testlere SIZMASIN (monkeypatch geri alır)
    monkeypatch.setattr(um, "get_current_version", lambda: "1.0.0")
    monkeypatch.setattr(um.urllib.request, "urlopen", lambda *a, **k: _SahteManifestYaniti(govde, istekler))
    return um, um.check_for_update(timeout=1), istekler


@pytest.mark.parametrize("fazla", [1, 10])
def test_KRITIK_manifest_TAVANI_ASAN_govde_DAVRANISLA_reddedilir_D5_29(monkeypatch, fazla):
    """D5.29 (B-10.251): kaynak-metin kapısı (yukarıda) `r.read(-1)` ya da `raise` → `pass` mutantında YEŞİL kalıyordu (9 dosya).
    GERÇEK `check_for_update`'e tavan + `fazla` baytlık GEÇERLİ bir manifest (yeni sürüm ilan ediyor) döndüren sahte `urlopen` verilir:
    okuma tavan+1 ile SINIRLI olmalı (sınırsız okuma RAM'i tüketir) ve manifest REDDEDİLMELİ (güncelleme ÖNERİLMEZ). Ağ YOK."""
    from pemf_backend.update import update_manager as um

    kafa, kuyruk = b'{"version": "99.0.0", "dolgu": "', b'"}'
    govde = kafa + b"x" * (um._MAX_MANIFEST_BYTES + fazla - len(kafa) - len(kuyruk)) + kuyruk
    assert len(govde) == um._MAX_MANIFEST_BYTES + fazla
    um, res, istekler = _kontrol_et(monkeypatch, govde)
    assert istekler and all(isinstance(n, int) and 0 < n <= um._MAX_MANIFEST_BYTES + 1 for n in istekler), (
        f"manifest gövdesi SINIRSIZ okunuyor (istenen: {istekler}) — bozuk/ele geçirilmiş sunucu cihazın RAM'ini tüketir (D5.29)"
    )
    assert res["available"] is False and res["error"], (
        f"tavanı aşan manifest KABUL edildi (available={res['available']}, error={res['error']!r}) — boyut tavanı etkisiz (D5.29)"
    )


def test_KARSIT_tavan_altindaki_manifest_KABUL_edilir_D5_29(monkeypatch):
    """Karşıt: aynı sahte yol tavan altındaki geçerli manifesti okur ve yeni sürümü ilan eder (ölçüm kör değil)."""
    um, res, istekler = _kontrol_et(monkeypatch, b'{"version": "99.0.0", "installerUrl": "", "sha256": ""}')
    assert res["available"] is True and res["latestVersion"] == "99.0.0" and not res["error"], res


# ────────────────────────── Sır dosyası ACL kilidi ──────────────────────────


@pytest.mark.skipif(os.name != "nt", reason="NTFS ACL yalnız Windows")
def test_sirlar_dosyasi_yazildiktan_sonra_ACL_KILITLENIR(tmp_path, monkeypatch):
    """`pemf_secrets.json` TÜM sırları taşır (SQLCipher anahtarı dahil). Windows'ta
    `os.chmod` no-op olduğundan tek koruma `lock_down_file`'dır — çağrı düşerse dosya
    yerel `Users`'a okunur kalır ve kimse fark etmez."""
    from pemf_backend.security import secrets_manager as sm

    veri = tmp_path / "PEMF_GUI"
    veri.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(sm, "_data_dir", lambda: veri)
    monkeypatch.setattr(sm, "_cache", None, raising=False)

    cagrilar = []
    import pemf_backend.security.file_acl as fa

    gercek = fa.lock_down_file

    def _izle(p, **kw):
        cagrilar.append((str(p), kw))
        return gercek(p, **kw)

    monkeypatch.setattr(fa, "lock_down_file", _izle)

    sm._save({"version": 1, "auto": {"deneme": "x"}, "operator": {}, "embedded": {}})

    yol = veri / "pemf_secrets.json"
    assert yol.exists(), "sır dosyası yazılmadı"
    assert cagrilar, "sır dosyası yazıldı ama ACL KİLİTLENMEDİ → Users'a okunur kalır"
    kilitlenen = os.path.normcase(cagrilar[-1][0])
    assert kilitlenen == os.path.normcase(str(yol)), f"ACL yanlış yola uygulandı: {kilitlenen}"
    assert cagrilar[-1][1].get("keep_current_user") is True, (
        "keep_current_user=False → süreç kendi sır dosyasını AÇAMAZ hale gelir "
        "(daha önce gerçek makinede yaşandı: backend başlamıyordu)"
    )


@pytest.mark.skipif(os.name != "nt", reason="NTFS ACL yalnız Windows")
def test_sirlar_dosyasi_Users_a_ACIK_DEGIL(tmp_path, monkeypatch):
    """Uçtan uca: gerçek icacls çıktısında yerel `Users` ACE'si kalmamalı."""
    import subprocess

    from pemf_backend.security import secrets_manager as sm

    veri = tmp_path / "PEMF_GUI"
    veri.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(sm, "_data_dir", lambda: veri)
    monkeypatch.setattr(sm, "_cache", None, raising=False)

    sm._save({"version": 1, "auto": {"k": "v"}, "operator": {}, "embedded": {}})
    yol = veri / "pemf_secrets.json"

    out = subprocess.run(
        ["icacls", str(yol)], capture_output=True, text=True, encoding="utf-8", errors="replace"
    ).stdout
    if "BUILTIN" not in out and "NT AUTHORITY" not in out and "S-1-5" not in out:
        pytest.skip(f"icacls beklenen biçimde çıktı vermedi: {out[:200]}")
    dusuk = out.lower()
    # S-1-5-32-545 = BUILTIN\Users. Yerelleştirmeden bağımsız olması için SID de kabul edilir.
    assert "s-1-5-32-545" not in dusuk and "\\users:" not in dusuk and "\\kullanıcılar:" not in dusuk, (
        f"sır dosyasında yerel Users ACE'si DURUYOR → tüm sırlar okunabilir:\n{out}"
    )


# ────────────────── OTA geçici dizin sızıntısı (kurulum sonrası bulundu) ──────────────────
# Makinede 228 yetim `pemf_upd_*` dizini bulundu. Asıl kaynak testin kendisiydi
# (test_update_rollback her koşuda 2 mkdtemp bırakıyordu — düzeltildi), ama ÜRETİM yolunda
# da gerçek bir sızıntı vardı: `_private_temp_path` mkdtemp ile dizin açıyor, `apply_update`
# / `rollback_update` ise yalnız DOSYAYI siliyordu. Installer başlatılmayan HER yolda
# (SHA uyuşmadı / imza kurcalanmış / tedavi başladı / indirme hatası) dizin kalıyordu.


def test_installer_baslatilmadiysa_gecici_dizin_SILINIR(tmp_path):
    """`_discard_temp_dir` yalnız kendi ürettiği `pemf_upd_*` dizinini siler."""
    from pemf_backend.update import update_manager as um

    dest = um._private_temp_path("PEMF_Update_9.9.9.exe")
    ozel = dest.parent
    assert ozel.is_dir() and ozel.name.startswith("pemf_upd_")

    um._discard_temp_dir(dest)
    assert not ozel.exists(), "installer başlatılmadı ama özel dizin KALDI (yetim birikir)"


def test_discard_YABANCI_dizine_dokunmaz(tmp_path):
    """Güvenlik: silme yalnız `pemf_upd_` önekli dizinlerle sınırlı olmalı — yanlış bir
    yol verilirse kullanıcı verisini silmemeli."""
    from pemf_backend.update import update_manager as um

    yabanci = tmp_path / "hasta_verisi"
    yabanci.mkdir()
    (yabanci / "onemli.db").write_text("veri", encoding="utf-8")

    um._discard_temp_dir(yabanci / "PEMF_Update_1.0.0.exe")
    assert (yabanci / "onemli.db").exists(), "pemf_upd_ olmayan dizin SİLİNDİ (veri kaybı riski)"

    um._discard_temp_dir(None)  # None güvenli olmalı


def test_eski_yetim_dizinler_supuruluyor(monkeypatch, tmp_path):
    """Kendi kendini onarma: bu düzeltmeden ÖNCE birikmiş yetimler temizlenmeli.
    YENİ dizinlere dokunulmamalı (o an indirme yapan başka bir süreç olabilir)."""
    import os
    import time as _t

    from pemf_backend.update import update_manager as um

    monkeypatch.setattr(um.tempfile, "gettempdir", lambda: str(tmp_path))

    eski = tmp_path / "pemf_upd_eski"
    eski.mkdir()
    yeni = tmp_path / "pemf_upd_yeni"
    yeni.mkdir()
    baska = tmp_path / "baska_klasor"
    baska.mkdir()
    # eski'yi 10 saat geriye al
    geri = _t.time() - 10 * 3600
    os.utime(eski, (geri, geri))

    silinen = um.sweep_stale_update_temp(max_age_s=6 * 3600)

    assert not eski.exists(), "eski yetim dizin süpürülmedi"
    assert yeni.exists(), "TAZE dizin silindi — aktif indirme bozulabilir"
    assert baska.exists(), "pemf_upd_ olmayan klasöre dokunuldu"
    assert silinen == 1
