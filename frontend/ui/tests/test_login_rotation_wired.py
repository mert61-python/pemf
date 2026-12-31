# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""JETON ROTASYON SENKRONU URETIM KODUNA BAGLI (saha arizasi 2026-08-24).

SEMPTOM: "Beni hatirla" duzgun calismiyordu; client guncellemesinden sonra e-posta+parola
yeniden soruluyordu.

OLCULEN KOK NEDEN: tek bir Supabase refresh-token ailesi IKI yerde yasiyordu.
  1. Launcher: DPAPI ile `auth_session.bin`e yazar, acilista yeniler.
  2. Uygulama penceresi: ayni jetonlari devir yoluyla alir (`setSession`) ve supabase-js
     `autoRefreshToken: true` ile ARKA PLANDA yeniler.
Supabase yenilemede refresh token'i DONDURUR (rotation). Pencerenin dondurdugu jeton yalnizca
tarayici deposunda kaliyor; launcher'in diskteki kopyasi BAYATLIYORDU. Bir sonraki acilista
launcher bayat jetonla yenileme deniyor -> GoTrue accikca reddediyor -> `SessionRevoked` ->
`secret_store::clear()` -> kayitli oturum SILINIYOR -> parola yeniden soruluyor.
Guncelleme bunu guvenilir bicimde tetikliyor: pencere bir sure acik kalip jetonu donduruyor,
ardindan zorunlu yeniden baslatma geliyor.

⚠️ Kanit: yayindaki masaustu paketinde (`_internal/frontend/dist`) `autoRefreshToken:!0`
dogrulandi; sahadaki blob DPAPI ile cozulup `expires_at` okundu (jeton gercekten dolmustu).

SOZLESME (uc halka, uctan uca):
  1. Pencere jetonu her DONDURDUGUNDE yeni oturumu backend'e geri yazar.
  2. Launcher backend'ten OKUR.
  3. Launcher diske ISLER (kapilari `secret_store::rotasyonu_isle`de).
Herhangi bir halka kopuksa dongu tamamlanmaz ve ariza geri gelir — bu yuzden ucu de olculur.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.served_bundle import acilis_parcalari, servis_edilen_parcalar

_KOK = kok()
_AUTHCTX = _KOK / "frontend" / "ui" / "src" / "context" / "AuthContext.tsx"
_DESKTOP = _KOK / "frontend" / "ui" / "src" / "services" / "desktopSession.ts"
_MAIN = _KOK / "launcher" / "app" / "src" / "main.rs"
# KP-4 A1 (Y257 c): S sınıfı Tauri kabuğu (pencere / komut kabukları / `main`) shell.rs'te — main.rs onu `include!` ile katar.
_KABUK = _KOK / "launcher" / "app" / "src" / "shell.rs"
_BACKEND = _KOK / "launcher" / "core" / "src" / "backend.rs"
_STORE = _KOK / "launcher" / "core" / "src" / "secret_store.rs"


def _oku(p: Path) -> str:
    return p.read_text(encoding="utf-8", errors="replace")


def test_KRITIK_1_pencere_DONDURULEN_jetonu_geri_yazar():
    """Halka 1: `TOKEN_REFRESHED` olayina bagli degilse rotasyon hic duyulmaz."""
    s = _oku(_AUTHCTX)
    assert "TOKEN_REFRESHED" in s, (
        "AuthContext jeton DONDURME olayini dinlemiyor — pencere jetonu yeniler, launcher "
        "haberdar olmaz ve diskteki kopya bayatlar (saha arizasi 2026-08-24)"
    )
    # SGI-1.3 (bağımsız inceleme): dosyada `TOKEN_REFRESHED` birden çok yerde geçebilir ("Hesap ekle" sürerken etkin hesabın yenilemesi
    # park kopyasını tazeler) — eskiden yalnız İLK geçişe bakılıyordu ve o ekleme kapıyı yanlış yere baktırdı. Ölçüt aynı: olayın
    # dalında (koşulun hemen ardında) oturum geri yazılır.
    assert any(
        "pushDesktopSession" in s[m.start() : m.start() + 500] for m in re.finditer(r'_event === "TOKEN_REFRESHED"', s)
    ), "olay dinleniyor ama oturum GERI YAZILMIYOR"


def test_KRITIK_1b_geri_yazma_ucu_dogru():
    s = _oku(_DESKTOP)
    m = re.search(r"export async function pushDesktopSession\(.*?\n\}", s, re.S)
    assert m, "pushDesktopSession yok"
    g = m.group(0)
    assert "/auth/desktop-session" in g, "geri yazma yanlis uca gidiyor"
    assert "isDesktopHost()" in g, "mobilde de POST atiliyor (masaustu client YOK)"
    assert "refresh_token" in g, "refresh jetonu geri yazilmiyor — rotasyonun TA KENDISI o"


def test_KRITIK_2_launcher_backendten_OKUR():
    """Halka 2: okuma yoksa geri yazilan jeton backend belleginde olur."""
    s = _oku(_BACKEND)
    # 3. tur F5: okuma gövdesi timeout-parametrized fonksiyona çıkarıldı (60 sn döngüsü 5 sn, teardown son-yakalama KISA bütçe).
    # SGI KARARLARI C17 (2026-10-18): gövde `devir_cek_kisa`ya taşındı (oturum / pencere ÇIKIŞI / yok ayrımı — `DevirCekme`);
    # 2.4.5 #40: isteği tek işlev atar (`devir_govdesi`); `devir_cek_kisa` yanıttaki silme bildirimini de uygular. Loopback doğrulaması
    # GERÇEK okumayı yapan gövdede olmalı.
    m = re.search(r"\nfn devir_govdesi\(.*?\n\}", s, re.S)
    assert m, "launcher devir oturumunu OKUMUYOR (devir_govdesi yok)"
    assert "is_loopback_http_url" in m.group(0) and "ureq::get" in m.group(0), (
        "okuma loopback dogrulamasi yapmiyor — oturum yalniz 127.0.0.1'den alinmali"
    )
    for sar, ic in (
        ("pub fn pull_desktop_session_kisa(", "devir_govdesi("),
        ("pub fn devir_cek_kisa(", "devir_govdesi("),
        ("pub fn devir_cek(", "devir_cek_kisa("),
    ):
        g = re.search(re.escape(sar) + r".*?\n\}", s, re.S)
        assert g and ic in g.group(0) and "ureq::" not in g.group(0), (
            f"{sar} loopback denetimli gövdeyi ATLAYIP kendi isteğini atıyor"
        )


def test_KRITIK_3_launcher_diske_ISLER():
    """Halka 3: okunan jeton diske islenmezse bir sonraki acilista yine bayat kopya kullanilir."""
    s = _oku(_MAIN)
    # 3. tur F4: doc-comment'ler adı metinde daha önce anıyor → çıplak ilk geçişe değil 60 sn döngüsünün GERÇEK ÇAĞRISINA pinle.
    # SGI KARARLARI C17: döngü `backend::devir_cek(port, &root)` çağırır (oturum → diske işle; pencere çıkışı → kaydı temizle).
    # KP-6 D2: döngü GÖVDESİ `oturum_rotasyon_senkronu_baslat_ile`de (kök + aralık enjekte; davranış testi main.rs
    # `KRITIK_KP6_D2_*`); `oturum_rotasyon_senkronu_baslat` shell.rs'te ince S kabuğu (gerçek kök + 60 sn).
    d = re.search(r"fn oturum_rotasyon_senkronu_baslat_ile\(.*?\n\}\n", s, re.S)
    assert d, "senkron gorevi bulunamadi"
    i = d.group(0).find("backend::devir_cek(port, &root)")
    assert i > 0, "senkron gorevi backend'ten OKUMUYOR (devir_cek(port) cagrisi yok)"
    assert "rotasyonu_isle" in d.group(0)[i : i + 600], "okunan oturum diske ISLENMIYOR"
    assert "oturum_rotasyon_senkronu_baslat" in s, "senkron gorevi HIC baslatilmiyor"
    # Gorev backend hazir olunca baslamali (port o an bilinir). `on_backend_ready` S kabuğunda (shell.rs).
    k = _oku(_KABUK)
    j = k.find("fn on_backend_ready")
    assert j != -1, "on_backend_ready bulunamadi"
    assert "oturum_rotasyon_senkronu_baslat" in k[j : j + 1500], (
        "senkron backend hazir oldugunda baslatilmiyor — pencere acikken hic calismaz"
    )


def test_KRITIK_4_SAHIPLENILEN_backend_de_senkronlar():
    """🔴 C3 (denetim 2026-08-24): crash-sonrasi ORPHAN backend'i sahiplenen yolda da rotasyon
    senkronu baslamali.

    `start_installed`, calisan bir backend bulursa (`detect_running_backend`) yenisini baslatmaz,
    mevcut olani SAHIPLENIR — `on_backend_ready` CAGRILMAZ (child yok, sureci biz baslatmadik,
    oldurme hakkimiz da yok). `test_KRITIK_3` senkronu YALNIZ on_backend_ready'de kilitliyor; bu
    sahiplenme dali onun disinda kaliyordu. Senkron burada baslamazsa: pencere jetonu dondurup
    backend'e push eder, launcher pull etmez, diskteki kopya bayatlar, sonraki acilista
    SessionRevoked -> "Beni hatirla" SILINIR (saha arizasinin sahiplenme yolunda acik kalan kolu).
    """
    s = _oku(_MAIN)
    # start_installed sahiplenme dalinin GOVDESINI yakala (DC-06: `baslat_karari` → `BaslatKarari::Sahiplen(port)`, kapanan `}`e kadar).
    # KP-6 D4: gövde `start_installed_ile`de; çalışan backend algılama ve rotasyon başlatma `KomutOrtami` bağında (üretim impl'i
    # shell.rs: `calisan_backend` → `backend::detect_running_backend`, `rotasyonu_baslat` → `oturum_rotasyon_senkronu_baslat`).
    m = re.search(r"if let BaslatKarari::Sahiplen\(port\) = karar \{(.*?)\n    \}", s, re.S)
    assert m, "start_installed sahiplenme dali bulunamadi — main.rs bicimi degismis"
    k = re.search(r"\nfn baslat_karari<.*?\n\}", s, re.S)
    assert k and re.search(
        r"if let Some\(port\) = ortam\.calisan_backend\(root\) \{\s*return BaslatKarari::Sahiplen\(port\);", k.group(0)
    ), "çalışan backend sahiplenme kararına bağlı değil"
    impl = _oku(_KABUK)
    r = impl.find("fn rotasyonu_baslat(")
    assert r != -1 and "oturum_rotasyon_senkronu_baslat" in impl[r : r + 300], "rotasyon bağı senkronu başlatmıyor"
    c = impl.find("fn calisan_backend(")
    assert c != -1 and "backend::detect_running_backend(root)" in impl[c : c + 200], "çalışan backend bağı algılamıyor"
    assert "rotasyonu_baslat" in m.group(1), (
        "sahiplenilen backend'in rotasyon senkronu BASLATILMIYOR — o oturumun jeton donmeleri diske "
        "islenmez ve sonraki acilista 'Beni hatirla' silinir (C3)"
    )


def test_KARSIT_KANIT_senkron_CIFT_thread_baslatmaz():
    """⚠️ Sahiplenme dali her Baslat'ta kosabilir (state.proc'a KOYULMAZ) → guard olmadan her cagri
    yeni bir thread biriktirirdi (L7 cift-thread). Senkron baslatma bir kez-guard ile korunmali
    (baslatici guard'i CAGIRMALI + guard'in kendisi atomik compare_exchange olmali)."""
    s = _oku(_MAIN)
    m = re.search(r"fn oturum_rotasyon_senkronu_baslat_ile\(.*?\n\}\n", s, re.S)
    assert m, "senkron gorevi bulunamadi"
    assert "senkron_baslamali" in m.group(0), (
        "senkron baslatma guard'i CAGIRMIYOR — sahiplenme dali her Baslat'ta thread biriktirir (L7)"
    )
    g = re.search(r"fn senkron_baslamali\(.*?\n\}\n", s, re.S)
    assert g and "compare_exchange" in g.group(0), (
        "guard atomik degil (compare_exchange yok) — yaris altinda iki thread birden acilabilir"
    )


@pytest.mark.parametrize(
    "kapi,mesaj",
    [
        ("load(install_root)", "kayitli oturum YOKKEN yazmama kapisi"),
        (
            "hatirla_isareti_path(install_root).exists()",
            "kayit yokken yalniz 'Beni hatirla' TERCIHIYLE yazma (riza) kapisi",
        ),
        ("ayni_hesap && mevcut.expires_at > 0", "[S4-yon] daha ESKI jeton kapisi (ayni hesapta)"),
        ("refresh_token.trim().is_empty()", "bos jeton kapisi"),
    ],
)
def test_KRITIK_yazma_kapilari_YERINDE(kapi, mesaj):
    """⚠️ Kapılar pazarlık edilemez — ayrıntılı gerekçe `rotasyonu_isle` docstring'inde.
    SAHİP KARARI 2026-10-18 (SGI KARARLARI C17): "başka e-posta yazılmaz" kapısı KALDIRILDI — launcher pencerenin SON hesabını
    hatırlar; kayıt yokken yazma yalnız "Beni hatırla" tercih işaretiyle (`auth_remember.flag`)."""
    m = re.search(r"pub fn rotasyonu_isle\(.*?\n\}", _oku(_STORE), re.S)
    assert m, "rotasyonu_isle yok"
    assert kapi in m.group(0), f"{mesaj} kaldirilmis"


def _blok(s: str, ac: int) -> tuple[int, int]:
    """`s[ac] == "{"` olan bloğun (başlangıç, bitiş+1) dizinleri — süslü parantez dengesiyle (yorum-soyulmuş kaynakta)."""
    derinlik = 0
    for j in range(ac, len(s)):
        if s[j] == "{":
            derinlik += 1
        elif s[j] == "}":
            derinlik -= 1
            if derinlik == 0:
                return ac, j + 1
    raise AssertionError("blok kapanmadi")


def test_KARSIT_KANIT_senkron_backend_olunce_BITER():
    """Sonsuz thread sizintisi olmamali: backend kapandiginda gorev kendiliginden bitmeli.

    ⚠️ D5.52 (B-10.145): eskiden yalnız gövdede `"return"` ALT DİZESİ aranıyordu (guard'ın erken dönüşü yetiyordu) → döngüden
    çıkan `if cik { break; }` `continue` yapılınca (sonsuz thread) ya da guard bayrağını bırakan `aktif.store(false, …)` silinince
    (rotasyon kalıcı durur) YEŞİL kalıyordu. Artık YORUM-SOYULMUŞ kaynakta YAPI: `loop` bloğunun İÇİNDE `if cik { break; }`,
    döngü bloğu BİTTİKTEN SONRA `aktif.store(false, Ordering::Release)`."""
    from pemf_testkit.source_strip import rust_soy

    s = rust_soy(_oku(_MAIN))
    m = re.search(r"fn oturum_rotasyon_senkronu_baslat_ile\(.*?\n\}\n", s, re.S)
    assert m, "senkron gorevi bulunamadi"
    g = m.group(0)
    d = re.search(r"\bloop\s*\{", g)
    assert d, "rotasyon dongusu (loop) bulunamadi"
    bas, son = _blok(g, d.end() - 1)
    assert re.search(r"\bif\s+cik\s*\{\s*break\s*;\s*\}", g[bas:son]), (
        "rotasyon dongusunden backend olunce CIKILMIYOR (`if cik { break; }` yok/degismis) — thread sonsuza dek sizar"
    )
    assert re.search(r"\baktif\.store\(\s*false\s*,\s*Ordering::Release\s*\)", g[son:]), (
        "dongu bittikten sonra guard bayragi birakilmiyor — sonraki backend icin rotasyon BIR DAHA baslamaz"
    )


def test_KRITIK_duzeltme_YAYINLANAN_pakete_giriyor():
    """⚠️ Kaynakta olması YETMEZ: düzeltme uygulama penceresinin SERVİS EDİLEN paketinde olmalı.

    Pencere frontend'i `PEMF_Backend/_internal/frontend/dist` altından servis edilir ve o dizin
    web export'undan gelir. `frontend/ui/` kaynağını düzeltip paketi yeniden üretmemek, arızayı KAYNAKTA
    kapatıp SAHADA açık bırakırdı — bu deponun tekrar eden hata deseni ("düzeltildi ama
    dağıtılmadı") tam olarak budur.

    Paket `expo export` yapılmış ağaçta ölçülür (yayın makinesi ve CI). Parçalar `index.html`'den izlenir (S245: Expo 58 ortak kodu `entry-*`ten
    `__common-*`e taşıdı, yalnız `entry-*` okuyan kapı düştü). Olayın adı supabase kitaplığında da geçer → olay ile geri yazma AYNI modülde aranır.
    O modül açılışta yüklenen betiklerde olmalı: kök düzen (oturum + hata ekranı) sonradan yüklenen bir parçaya düşerse parça gelmediğinde
    hata ekranımız da gelmez (`app.json` → expo-router `asyncRoutes: false`).
    """
    dist = _KOK / "frontend" / "ui" / "dist"
    if not (dist / "index.html").exists():
        capraz.atla("frontend/ui/dist yok — web export yapılmamış")
    parcalar = servis_edilen_parcalar(dist)
    acilis = acilis_parcalari(dist)
    assert acilis and len(parcalar) > len(acilis), "paket okunamadı — kapı BAYAT"
    assert set(parcalar) == {f.relative_to(dist).as_posix() for f in (dist / "_expo/static/js/web").glob("*.js")}, (
        "diskteki betikler ile sayfadan erişilenler farklı — eksik ya da başka derlemeden kalmış parça"
    )
    assert _geri_yazan_moduller(parcalar), (
        "SERVİS EDİLEN web paketi jeton döndürme olayını dinlemiyor — düzeltme kaynakta var ama "
        "pakette YOK; sahada 'Beni hatırla' bozulmaya devam eder (web export'u yeniden çalıştırın)"
    )
    assert _geri_yazan_moduller({y: parcalar[y] for y in acilis}), (
        "oturum kodu açılışta yüklenmiyor (sonradan gelen parçada)"
    )
    assert any("/auth/desktop-session" in m for m in parcalar.values()), (
        "pakette devir ucu yok — geri yazma hedefsiz kalır"
    )


def _geri_yazan_moduller(parcalar: dict[str, str]) -> list[str]:
    """Jeton dönme olayını dinleyip oturumu geri yazan paket modülleri (`__d(…)`)."""
    return [
        m
        for metin in parcalar.values()
        for m in metin.split("__d(")
        if "TOKEN_REFRESHED" in m and "pushDesktopSession" in m
    ]


def _paket(kok: Path, parcalar: dict[str, str], acilis: list[str]) -> Path:
    web = kok / "_expo" / "static" / "js" / "web"
    web.mkdir(parents=True)
    for ad, metin in parcalar.items():
        (web / ad).write_text(metin, encoding="utf-8")
    satir = "".join(f'<script src="/_expo/static/js/web/{a}" defer></script>' for a in acilis)
    (kok / "index.html").write_text(f"<html><body>{satir}</body></html>", encoding="utf-8")
    return kok


def test_KARSIT_paket_parcalari_IZLENIR_ve_eksik_parca_DUSER(tmp_path):
    on = "/_expo/static/js/web/"
    d = _paket(
        tmp_path / "a",
        {
            "__common-1.js": '__d(x,"TOKEN_REFRESHED",pushDesktopSession)',
            "entry-2.js": f'p:"{on}Panel-3.js"',
            "Panel-3.js": f'"{on}Alt-4.js"',
            "Alt-4.js": "",
        },
        ["__common-1.js", "entry-2.js"],
    )
    assert acilis_parcalari(d) == [f"{on[1:]}__common-1.js", f"{on[1:]}entry-2.js"]
    assert [y.rsplit("/", 1)[-1] for y in servis_edilen_parcalar(d)] == [
        "__common-1.js",
        "entry-2.js",
        "Panel-3.js",
        "Alt-4.js",
    ]
    assert len(_geri_yazan_moduller(servis_edilen_parcalar(d))) == 1
    # kitaplığın kendi olayı + başka modüldeki geri yazma, dinliyor SAYILMAZ
    assert _geri_yazan_moduller({"a": '__d(1,"TOKEN_REFRESHED")__d(2,pushDesktopSession)'}) == []
    eksik = _paket(tmp_path / "b", {"entry-2.js": f'"{on}Panel-3.js"'}, ["entry-2.js"])
    with pytest.raises(FileNotFoundError):
        servis_edilen_parcalar(eksik)
