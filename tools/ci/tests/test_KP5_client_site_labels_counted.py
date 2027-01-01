# -*- coding: utf-8 -*-
"""KP-5 C9 / D10 (sahip Y279, 12-11) · istemci (jest) + site (vitest) kapsam dışı bırakma ETİKETLERİ SAYILI — backend Y242 deseni.

Sahip kararı: test yazılamayan (ULAŞILAMAZ) satır yalnız GEREKÇELİ etiketle kapsam dışı bırakılır; savunma kodu SİLİNMEZ; test
yazılabilen satıra etiket YASAK. Biçim (tek satır, JS / TS blok yorumu):
    /* istanbul ignore <next|if|else|file> -- <ETİKET>: <neden> */
ETİKET ∈ {ULASILAMAZ, SAVUNMA, PLATFORM}:
  ULASILAMAZ — dal yapısal olarak girilemez (aynı koşulla pasif / çizilmeyen düğme, her değeri karşılanan `switch` / sözlük),
  SAVUNMA    — çağrılan işlevin SÖZLEŞMESİ fırlatmaz / reddetmez (hatayı içeride yakalar, `fallback` döner); kol yalnız sözleşme
               bozulursa çalışır (sahte ile kurmak olmayan bir durumu test etmek olur),
  PLATFORM   — test ortamı ilkeli olarak koşturamaz (jest `import()`).
Liste SABİT: yeni etiket (sayı artışı), gerekçesiz / bilinmeyen etiket, `v8 ignore` / `c8 ignore` (tek biçim istanbul) → KIRMIZI.
Hem jest (babel-plugin-istanbul) hem vitest (`@vitest/coverage-v8` 4.1.10, ast-v8-to-istanbul) bu ipucunu uygular (KP-5 ölçtü).
Kapı ürün kodunun tamamını tarar (frontend/ui/src · frontend/ui/app · frontend/web/src · frontend/web/api; testler hariç).
"""

from __future__ import annotations

import re
import subprocess
from collections import Counter

from pemf_testkit import kok

KOK = kok()
ETIKETLER = ("ULASILAMAZ", "SAVUNMA", "PLATFORM")
#: Herhangi bir kapsam ipucu (biçimi ne olursa olsun) — sayılır.
IPUCU = re.compile(r"\b(istanbul|v8|c8)\s+ignore\b")
#: Kabul edilen tek biçim.
ETIKETLI = re.compile(
    r"/\* istanbul ignore (?P<tur>next|if|else|file) -- (?P<etiket>[A-Z]+): (?P<neden>\S[^*]{11,}?) \*/"
)
#: KP-5 C9 / D10 — dosya → [(tür, ETİKET)] SABİT (mutant kaynaktan okunmaz). Gerekçeler etiketin kendisinde (satır içi).
BEKLENEN: dict[str, list[tuple[str, str]]] = {
    # C9 istemci (KP-4 B1 ölçümü + KP-5 yeniden ölçüm; satır içi gerekçe etiketin kendisinde)
    "frontend/ui/src/components/domain/AiProPanel.tsx": [
        ("if", "ULASILAMAZ"),
        ("if", "ULASILAMAZ"),
        ("if", "ULASILAMAZ"),  # INC-B-12 UX-034: start() fantom kalınlığı — düğme aynı koşulla pasif
        ("next", "ULASILAMAZ"),  # GK6 YENİ-C19: yanıtsız başlatmanın öneri kimliği (işlevin başında elenir)
        ("if", "SAVUNMA"),
        ("next", "SAVUNMA"),  # KP-7 B: getClientInstanceId reddetmez
        ("next", "SAVUNMA"),  # KP-7 B: apiPost fırlatmaz (AI Pro durdurma)
        ("if", "ULASILAMAZ"),  # KP-7 B2: approveAndStart — öneri yalnız kimliğiyle, pencere yalnız öneriyle
        ("if", "ULASILAMAZ"),  # KP-7 B2: rejectProposal — aynı
    ],
    # 2.4.5 Y861-2: otomatik hedef mührü yalnız araştırma bloğunda çizilir, satırdaki profil koşulunun öteki yanı girilemez
    "frontend/ui/src/components/domain/AiSpecApprovalModal.tsx": [("next", "ULASILAMAZ")],
    # KP-7 B2 (madde 7): işleyici korumaları düğmenin disabled / çizim koşuluyla AYNI
    "frontend/ui/src/components/domain/CabinCalibrationPack.tsx": [
        ("if", "ULASILAMAZ")
    ],  # KK1: İçe aktar onayı — düğme yalnız özetle çizilir, kimlik onayı gerekirken PASİF
    "frontend/ui/src/components/domain/CabinCalibrationCard.tsx": [("if", "ULASILAMAZ")]
    * 10,  # KI1: İşaretleri denetle (aynı koşulla pasif)
    "frontend/ui/src/components/domain/CabinCameraCard.tsx": [("if", "ULASILAMAZ")]
    * 2,  # KP-7 B2: tara / seç kilitliyken pasif
    "frontend/ui/src/components/domain/OperatorSwitcher.tsx": [("if", "ULASILAMAZ")]
    * 3,  # KP-7 B2: PIN / ad korumaları
    "frontend/ui/src/components/domain/DriveModePicker.tsx": [("next", "SAVUNMA")],
    "frontend/ui/src/components/ui/TokenBadge.tsx": [("next", "SAVUNMA")],
    "frontend/ui/src/components/ui/NotificationCenter.tsx": [("next", "SAVUNMA")],
    "frontend/ui/src/hooks/useSessionControl.ts": [("if", "ULASILAMAZ")],
    "frontend/ui/src/components/domain/AccountMenu.tsx": [
        ("if", "ULASILAMAZ")
    ],  # 2.4.4: etkin hesaptan çıkış, engel varken pasif
    "frontend/ui/src/screens/AiHistoryScreen.tsx": [
        ("next", "ULASILAMAZ"),
        ("if", "ULASILAMAZ"),  # 2.4.4: "Daha fazla" yalnız eski kayıt varken çizilir, yüklenirken pasif
    ],  # D:G5b-4b UX-076 (Y703): seçileni sil — kimliksizken seçilecek kayıt yok
    "frontend/ui/src/screens/AiHubScreen.tsx": [
        ("next", "ULASILAMAZ"),
        ("next", "SAVUNMA"),
        ("if", "ULASILAMAZ"),
        ("if", "ULASILAMAZ"),
        ("if", "ULASILAMAZ"),
    ]
    # KP-8 D: analiz işleyicisi girdi yokken (düğme aynı koşulla pasif) · blob her yolda kurulur · byClass her sınıfı taşır
    # 2.4.4 DA-16: ev sahibi fotoğraf / ses analizleri `useAnalysisFlight`ya taşındı, girdi korumaları (2) silindi → 11 → 9
    # 2.4.4 DA2: hekim görüntü değerlendirmesi `gorseliDegerlendir`e taşındı, web'de girilemeyen 3 kol silindi → 9 → 6
    # 2.4.4 DA4: sekiz modülün isteği `useAnalysisFlight`ya taşındı; blob korumaları (6) ve bir savunma kolu silindi → 19 → 12
    # 2.4.4 TG2c: CT sonucu bulguları sınıfa göre elle toplamıyor (numaralı bulgu listesi), `byClass` koruması silindi → 12 → 11
    # 2.4.4: üç canlı döngünün iptal edilmiş turu · Yara ekranının Dosya Seç düğmesi · araştırmada yüz modülü yok → 11 → 16
    + [("if", "ULASILAMAZ")] * 10
    + [("next", "ULASILAMAZ")],
    # KP-8 D: ENTITLEMENT_ENFORCED sabit false (sahip: sert kapı kapalı) — gateProfile / gateFeature
    "frontend/ui/src/config/entitlement.ts": [("next", "ULASILAMAZ")] * 2,
    "frontend/ui/src/screens/ControlScreen.tsx": [
        ("if", "ULASILAMAZ"),
        ("next", "SAVUNMA"),
    ],  # KP-7 B: stopSession reddetmez
    "frontend/ui/src/screens/PatientScreen.tsx": [("if", "ULASILAMAZ")]
    * 3,  # 2.4.4: tekli / toplu silme, kimliksiz ve boş seçim
    "frontend/ui/src/screens/SettingsScreen.tsx": [
        ("next", "SAVUNMA"),
        ("if", "ULASILAMAZ"),  # 2.4.4: Bağlan, kutu boşken pasif
        ("if", "ULASILAMAZ"),  # 2.4.4: kopyala, değer yokken çizilmez
    ],
    # 2.4.4 DA5: kimliksizken satır çizilmez (D2.70) · 2.4.4: dışa aktarma ve toplu silme sayı 0 iken pasif
    "frontend/ui/src/screens/TreatmentHistoryScreen.tsx": [("next", "ULASILAMAZ")] + [("if", "ULASILAMAZ")] * 4,
    "frontend/ui/src/services/apiClient.ts": [("next", "ULASILAMAZ")],
    "frontend/ui/src/services/desktopSession.ts": [("next", "SAVUNMA")],
    # KP-7 B2: yeniden bağlanma zinciri — çağıranlar aynı korumadan geçer / kapatma zamanlayıcıları temizler
    "frontend/ui/src/services/wsClient.ts": [("if", "ULASILAMAZ"), ("if", "ULASILAMAZ")],
    # KP-7 B (madde 7): setStoredDeviceId ×2 · discoverMdns reddetmez
    "frontend/ui/src/services/discovery.ts": [
        ("next", "SAVUNMA"),
        ("next", "SAVUNMA"),
    ],  # R243 E:G4b INC-G1-9: alt ağ kazananının kimlik yazımı apply'a taşındı
    # KP-7 B (madde 7): kayitliHemen · hafif yoklama reddetmez
    "frontend/ui/src/context/LiveDataContext.tsx": [("next", "SAVUNMA"), ("next", "SAVUNMA")],
    "frontend/ui/src/services/updates.ts": [("next", "SAVUNMA")],
    "frontend/ui/src/lazyScreens.ts": [("file", "PLATFORM")],
    # GA (istem 53) B3: modül paneli yükleyicileri — `import()` jest'te koşmaz (tembelEkranlar ile aynı gerekçe); kayıt testi sahteler
    "frontend/ui/src/modules/loaders.ts": [("file", "PLATFORM")],
    "frontend/ui/src/theme/fonts.ts": [("next", "SAVUNMA")],
    # D10 site
    "frontend/web/src/components/AppScreenshots.tsx": [("if", "ULASILAMAZ")],
    "frontend/web/src/components/DownloadStats.tsx": [("next", "SAVUNMA")],
    "frontend/web/src/lib/usageStats.ts": [("if", "SAVUNMA")],
    # KP-8 D: JETON_HAKLARI planMeta'nın verebileceği her ücretli katmanı karşılar
    "frontend/web/api/webhook.ts": [("else", "SAVUNMA")],
    "frontend/web/api/callback.ts": [("else", "SAVUNMA")],
    "frontend/web/src/pages/Pricing.tsx": [("if", "ULASILAMAZ")],
}


def _urun_dosyalari() -> list[str]:
    cikti = subprocess.run(
        # izlenmeyen YENİ dosya da (commit öncesi kapıda) sayılır
        [
            "git",
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "--",
            "frontend/ui/src",
            "frontend/ui/app",
            "frontend/web/src",
            "frontend/web/api",
        ],
        cwd=KOK,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    ).stdout
    return sorted(
        p
        for p in cikti.splitlines()
        if p.endswith((".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"))
        and "/__tests__/" not in p
        and not re.search(r"\.(test|spec)\.[cm]?[jt]sx?$", p)
    )


def _etiketler() -> tuple[dict[str, list[tuple[str, str]]], list[str]]:
    bulunan: dict[str, list[tuple[str, str]]] = {}
    sorun: list[str] = []
    for yol in _urun_dosyalari():
        for no, satir in enumerate((KOK / yol).read_text(encoding="utf-8").splitlines(), 1):
            if not IPUCU.search(satir):
                continue
            m = ETIKETLI.search(satir)
            if not m or m.group("etiket") not in ETIKETLER:
                sorun.append(f"{yol}:{no}: biçimsiz / bilinmeyen etiket: {satir.strip()[:140]}")
                continue
            bulunan.setdefault(yol, []).append((m.group("tur"), m.group("etiket")))
    return bulunan, sorun


def test_KRITIK_istemci_site_etiketleri_GEREKCELI_ve_SAYILI():
    bulunan, sorun = _etiketler()
    assert not sorun, (
        "gerekçesiz / biçimsiz kapsam ipucu (biçim: /* istanbul ignore <tür> -- ETİKET: neden */):\n" + "\n".join(sorun)
    )
    fazla = {y: v for y, v in bulunan.items() if Counter(v) != Counter(BEKLENEN.get(y, []))}
    eksik = {y: v for y, v in BEKLENEN.items() if y not in bulunan}
    assert not fazla and not eksik, (
        "etiket listesi DEĞİŞTİ — yeni ULAŞILAMAZ satır BİLİNÇLİ eklenir (test yazılabilen satıra etiket YASAK):\n"
        f"  beklenenden farklı: {fazla}\n  kaybolan: {eksik}"
    )


def test_etiket_toplami_ve_sinif_dagilimi_SABIT():
    toplam = Counter(e for v in BEKLENEN.values() for _, e in v)
    # KP-5 kapanış: 27 = ULASILAMAZ 13 + SAVUNMA 13 + PLATFORM 1 (sayı yalnız BİLİNÇLİ değişir)
    assert toplam == Counter(
        {"ULASILAMAZ": 60, "SAVUNMA": 20, "PLATFORM": 2}
    ), (  # KI1 +1 (İşaretleri denetle) · R243 E:G4b INC-G1-9: SAVUNMA 29 → 28 · 2.4.4 DA4: SAVUNMA 28 → 21
        toplam
    )  # KP-7 B: SAVUNMA 13 → 21 · B2: ULASILAMAZ 13 → 31 · KP-8 D: ULASILAMAZ 31 → 45, SAVUNMA 21 → 29 · GA B3: PLATFORM 1 → 2 · KK1: ULASILAMAZ 45 → 46 · B:G5b-3a INC-B-12 (Y649): 47 → 48 · D:G5b-4b UX-076 (Y703): 48 → 49 · 2.4.4 DA-16: 49 → 47 · DA2: 47 → 44 · DA5: 44 → 45 · TG2e: 45 → 44, SAVUNMA 21 → 20 (Seans Detayı) · TG2c: 44 → 43 · DB2B: 43 → 59 (pasif düğmelerin ikinci kilidi) · GK6 C19: 59 → 60 · 2.4.5: 60 → 59 (tepki etiketleri tablodan)
    assert set(toplam) <= set(ETIKETLER)


def test_KARSIT_desen_bicimsiz_ipuclarini_yakalar(tmp_path):
    for kotu in (
        "/* istanbul ignore next */",
        "// istanbul ignore next -- ULASILAMAZ: satır yorumu biçimi kabul edilmez",
        "/* v8 ignore next -- ULASILAMAZ: v8 ipucu tek biçim değil */",
        "/* istanbul ignore next -- BILINMEYEN: bilinmeyen sınıf adı kabul edilmez */",
        "/* istanbul ignore next -- ULASILAMAZ: kısa */",
    ):
        m = ETIKETLI.search(kotu)
        assert IPUCU.search(kotu) and (not m or m.group("etiket") not in ETIKETLER), kotu
    iyi = "/* istanbul ignore if -- SAVUNMA: çağrılan işlev hiçbir yolda reddetmez (fallback) */"
    m = ETIKETLI.search(iyi)
    assert m and m.group("etiket") == "SAVUNMA" and m.group("tur") == "if"
