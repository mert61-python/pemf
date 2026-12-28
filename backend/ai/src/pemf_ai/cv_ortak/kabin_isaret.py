# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KABİN İŞARETLERİYLE KAMERA DURUŞU (KI1 · istem 83 · sahip kararı Y381, 2026-12-03).

Kamera, iki yeşil halka (taban camının altındaki bobin 2 / bobin 1) ve taban profillerindeki siyah klipsler SABİTTİR. Kamera duruşu
(R, t) o an GÖRÜNEN işaretlerden, bilinen 3B yerlerine göre hesaplanır: halka kenarları (üst + alt kenar dairesi — bobinin yan duvarı
görünür) + klips noktaları, sağlam kayıplı ortak en küçük kareler (`sabit_duzlem._lm`; scipy dondurulmuş EXE'de yok). Kapanan /
altında numune kalan işaret atlanır. Kullanıcıdan ölçü, köşe, iki konum, lens İSTENMEZ.

İşaretlerin 3B yerleri BİR KEZ ölçüldü (KI0) ve paket verisinde: `inference_petri_dish/petri_cv_v2/kabin_tanimi.json` (cam iç yüzünden
cm). Kabin çerçevesi ürünün cetvel kuralıyla AYNI: `sabit_duzlem.kabin_noktasi_mm(sol, on, taban, cabin_extent_cm)` — geometri değişmez.
İç parametreler (K, D) paketteki npz'den (çağıran ölçekler, `coord_transform.olcekli_intrinsics`); poz DÜZELTİLMİŞ karede (`_yeni_K`).

Bu modül saf geometri + görüntü işlemedir: backend'i içe AKTARMAZ, dosya YAZMAZ (yazım `sabit_duzlem.kaydet`, karar çağıranda). Kalite
eşiğinin altındaki poz `gecerli` DEĞİLDİR — AI Pro alan sürüşü bugünkü "kalibrasyon yok" kilidinde kalır (kötü pozla bobin hedeflenmez).
ACİL DURDUR'a dokunmaz (Ö.4-Y8); doz kıskacı değildir (Ö.4-Y9)."""

from __future__ import annotations

import hashlib
import json
import math
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from . import sabit_duzlem as sd

TANIM_SEMASI = "pemf.kabin_tanimi"
TANIM_SURUMU = 1
#: Paket verisi (petri v2 YAML'ının yanında; pemf_ai .json dosyaları EXE'ye otomatik girer).
TANIM_YOLU = Path(__file__).resolve().parents[1] / "inference_petri_dish" / "petri_cv_v2" / "kabin_tanimi.json"

#: Bütün piksel eşikleri bu genişlikteki (kabin kamerasının 1920 × 1080'i) kareye göredir; başka boyutta kare genişlikle ölçeklenir
#: (ölçüldü: 960 × 540 karede ölçeksiz eşiklerle bir kare YANLIŞ pozu "geçerli" saydı) — dosyaya yazılan artıklar bu ölçekte.
TABAN_GENISLIK = 1920.0
#: Halka bulucu bu genişlikte çalışır (hız; 960'ta sentetik dönme hatası 0,1°'ye dayanıyordu, 1280'de 0,07°); geometri kare pikselinde.
CALISMA_GENISLIGI = 1280
#: Yeşil bant (OpenCV HSV, H 0–180). KI0 ölçümü: gölgedeki bandın doygunluğu 45–55 → alt sınır 32 (60, H1'in gölgedeki sağ-üstünü kaçırdı).
HALKA_HSV_ALT = (65, 32, 40)
HALKA_HSV_UST = (105, 255, 255)
#: Halka bileşeni sayılacak en küçük alan (çalışma karesinin oranı) — küçük yeşil kırıntılar (etiket / kablo) atlanır.
HALKA_ASGARI_ALAN_ORANI = 0.0004
#: Bileşen ↔ halka eşlemesi: bileşen noktalarının tahmini halkaya ortanca uzaklığı (tam çözünürlük px) — ilk tur geniş, sonra dar.
ESLEME_GENIS_PX = 40.0
ESLEME_DAR_PX = 15.0
#: Halka çevresinin bu oranı (36 dilim) gözlenmezse halka "görünmüyor" sayılır (yarım kapalı halka görünür kalır).
HALKA_ASGARI_KAPSAM = 0.4
HALKA_DILIM = 36
#: Klips arama penceresi yarıçapı (tam çözünürlük px) — ölçü belirsizliği ±5 mm ≈ 12 px + duruş tahmini.
CENTIK_ARAMA_PX = 45.0
#: Klips koyu leke eşiği (HSV) ve alan sınırları (tam çözünürlük px).
CENTIK_V_UST = 70
CENTIK_S_UST = 90
CENTIK_ALAN = (40, 4000)
#: Sağlam kayıp ölçeği (px): kaba tur / ince tur.
KAYIP_KABA_PX = 8.0
KAYIP_INCE_PX = 3.0
#: Klips artığı ağırlığı (bir klips ↔ halka başına yüzlerce kenar noktası dengesi).
CENTIK_AGIRLIK = 3.0
#: KALİTE EŞİKLERİ (gerekçe raporda — KI1 gerçek kareleri): halka kenarı iç-nokta RMS'i ve klips artığı (tam çözünürlük px).
HALKA_ARTIK_ESIGI_PX = 8.0
CENTIK_ARTIK_ESIGI_PX = 30.0
#: Yeterli işaret: iki halka · ya da bir halka + bu kadar klips · ya da yalnız klipsle bu kadar klips.
TEK_HALKA_ASGARI_CENTIK = 2
YALNIZ_CENTIK_ASGARI = 5
#: Kayıtlı pozdan "anlamlı fark" (KAMERA OYNAMIŞ — kayıt + poz yeniden yazımı): piksel → kabin eşlemesinin tabanda / 10 cm yukarıda en
#: büyük farkı (mm). ⚠️ TE-3 (Y522, tezgâh 15-12): 3 mm işaret pozunun KENDİ tekrar gürültüsünün ALTINDAYDI — dokunulmamış kamerada 6
#: "oynamış" kaydı (3,19–7,77 mm; 16:36:44 ↔ :52 aynı sahnede 8 sn arayla iki yazım), gerçek kaymalar ise 21–57 mm (19:09 yerine koyma
#: 34,96 / 21,19 mm; 16:48 ~5,7 cm). KA1 (09-12, 16 sahne, kamera dokunulmadı; oto odak / pozlama / ışık değişen kareler dahil) sahne
#: içi çift farkı p95 ortanca 6,6 mm (ışık geçişi + halka örtülen iki sahnede p95 13–15). → 10 mm: 15-12 gürültüsünün ~1,3 katı, en küçük
#: gerçek kaymanın yarısı; KI köşe ölçütü (≤ 10 mm) ile aynı — altındaki fark konum doğruluğunu bozmaz. Ölçüm: `ZINCIR\R242\r1b\
#: te1_te3_esik_olcum.json`.
POZ_FARK_MM = 10.0
#: KA KP3 ARDIŞIK DOĞRULAMA: yazım için iki çözümün birbirine uyumu (mm). KA1'de doğrulanan değer AYNEN (18 sahnede yazım 323 → 18, en
#: kötü 91 → 5,6 mm) — "oynamış" eşiğinden AYRI (TE-3 o eşiği yükseltti, tek karelik sıçrama süzgeci gevşemedi).
ARDISIK_UYUM_MM = 3.0
#: KA KP3 (istem 112): dosyaya KENDİLİĞİNDEN yazım için daha sıkı yeterlik (okuma / `gecerli` anlamı DEĞİŞMEZ). ÖLÇÜLDÜ (KA1, ürünün
#: geçerli saydığı 737 tek-kare poz): 25'i REF'ten > 30 mm (en çok 91 mm), "1 halka + 2–4 klips" sınıfında ortanca 17–39 mm; plaka
#: halkaları örtünce bu pozlar yazılıyordu (09-12 `oynamalar`: 40 mm+ sıçramalar). Yazım için: rms ≤ sınır VE (2 halka + ≥ 5 klips ya da
#: 1 halka + ≥ 6 klips) — artı hizmette iki ardışık uyumlu çözüm (`kabin_isaret_konumu`): 18 sahnede yazım 323 → 18, en kötü 91 → 5,6 mm.
#: ⚠️ TE-1 (Y522, tezgâh 15-12): 7,0 px kabin tanımının sistematik artığına çok yakındı — İYİ yerdeki kamera 5,54–6,81 px (KA1 sayı
#: kuralını geçen 525 pozda p95 6,74 / p99 7,29), ~5,7 cm kaymış kamera 7,084 px → 0,08 px farkla YAZILMADI, konum yenilenmedi, AI Pro
#: `kamera_oynamis` ile kilitlendi (LattePanda'da da). KA1 ölçümü: sınır 8,5 px'te sayı kuralını geçen pozların TAMAMI (525) yazılabilir,
#: REF farkı en çok 9,45 → 10,93 mm, p99 7,30 → 7,95 mm (sayı kuralı + ardışık doğrulama AYNEN). İyi yer sınırın ≥ 1,2 px altında.
OTOMATIK_YAZIM_RMS_PX = 8.5
YAZIM_IKI_HALKA_ASGARI_CENTIK = 5
YAZIM_TEK_HALKA_ASGARI_CENTIK = 6

#: Neden kodları (arayüz / sürüş kilidi metni bunlardan): `isaret_yok` (hiç işaret görünmedi) · `isaret_az` (görünen yetmiyor) ·
#: `artik_yuksek` (işaretler tanımla uyuşmuyor) · `cozum_yok` (duruş bulunamadı / kamera tabanın altında).
NEDEN_KODLARI = ("isaret_yok", "isaret_az", "artik_yuksek", "cozum_yok")


class TanimHatasi(ValueError):
    """Kabin tanımı okunamadı / şemaya uymuyor — `kod`: okunamadi · sema · surum · alan · deger."""

    def __init__(self, kod: str, ayrinti: str = ""):
        super().__init__(f"{kod}: {ayrinti}" if ayrinti else kod)
        self.kod = kod


@dataclass(frozen=True)
class Halka:
    ad: str
    bobin: int
    merkez: tuple  # (X, Y üst yüz, Z) mm
    rx: float
    rz: float
    bant: float
    yukseklik: float


@dataclass(frozen=True)
class Centik:
    ad: str
    profil: str
    nokta: tuple  # (X, Y, Z) mm


@dataclass(frozen=True)
class IsaretModeli:
    halkalar: tuple
    centikler: tuple
    kamera_tahmini: tuple
    tanim_sha256: str

    @property
    def toplam(self) -> int:
        return len(self.halkalar) + len(self.centikler)


# ── tanım ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _sayi(d, *anahtarlar) -> float:
    v = d
    for a in anahtarlar:
        if not isinstance(v, dict) or a not in v:
            raise TanimHatasi("alan", ".".join(anahtarlar))
        v = v[a]
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(float(v)):
        raise TanimHatasi("alan", ".".join(anahtarlar))
    return float(v)


def tanim_oku(yol=None) -> dict:
    """Paket verisindeki kabin tanımını oku + şema denetimi. Hata → `TanimHatasi` (fail-closed: işaret pozu üretilmez)."""
    p = Path(yol) if yol is not None else TANIM_YOLU
    try:
        ham = p.read_bytes()
        d = json.loads(ham.decode("utf-8"))
    except (OSError, ValueError, UnicodeDecodeError) as e:
        raise TanimHatasi("okunamadi", type(e).__name__) from None
    if not isinstance(d, dict) or d.get("sema") != TANIM_SEMASI:
        raise TanimHatasi("sema")
    if d.get("surum") != TANIM_SURUMU:
        raise TanimHatasi("surum", str(d.get("surum")))
    halkalar, centikler = d.get("halkalar"), d.get("centikler")
    if not isinstance(halkalar, list) or not isinstance(centikler, list) or not halkalar:
        raise TanimHatasi("alan", "halkalar / centikler")
    adlar = []
    for h in halkalar:
        adlar.append(str((h or {}).get("ad") if isinstance(h, dict) else ""))
        for a in (("merkez_cm", "sol"), ("merkez_cm", "on"), ("ust_yuz_taban_cm",), ("yukseklik_mm",), ("bant_mm",)):
            _sayi(h, *a)
        if (
            min(_sayi(h, "dis_yaricap_mm", "x"), _sayi(h, "dis_yaricap_mm", "z")) <= _sayi(h, "bant_mm")
            or _sayi(h, "bant_mm") <= 0
        ):
            raise TanimHatasi("deger", f"{adlar[-1]} yaricap / bant")
        if _sayi(h, "yukseklik_mm") <= 0:
            raise TanimHatasi("deger", f"{adlar[-1]} yukseklik")
    for c in centikler:
        adlar.append(str((c or {}).get("ad") if isinstance(c, dict) else ""))
        for a in ("sol_cm", "on_cm", "taban_cm"):
            _sayi(c, a)
    for a in ("sol", "on", "taban"):
        _sayi(d, "kamera_tahmini_cm", a)
    for a in ("sol", "on"):
        if not 0.0 <= _sayi(d, "cikinti_cm", a) <= 5.0:
            raise TanimHatasi("deger", f"cikinti_cm.{a}")
    if any(not a for a in adlar) or len(set(adlar)) != len(adlar):
        raise TanimHatasi("deger", "ad")
    d["_sha256"] = hashlib.sha256(ham).hexdigest()
    return d


def model_kur(tanim: dict, ext_cm) -> IsaretModeli:
    """Tanım (cam iç yüzünden cm) → kabin çerçevesinde (mm) halkalar + klipsler. Dönüşüm TEK yerde: ürünün ölçü sıfırı profil
    çıkıntısının kenarı (cetvel / sensör / Doğrula kuralı; KO2 cetvel ölçüleri cam sıfırına göre −14 / +13 mm kayık çıktı) → önce
    `cikinti_cm` düşülür, sonra `sd.kabin_noktasi_mm`."""
    ext = [float(v) for v in ext_cm]
    cs, co = float(tanim["cikinti_cm"]["sol"]), float(tanim["cikinti_cm"]["on"])

    def nokta(sol, on, taban):
        return sd.kabin_noktasi_mm(float(sol) - cs, float(on) - co, taban, ext)

    halkalar = []
    for h in tanim["halkalar"]:
        m = nokta(h["merkez_cm"]["sol"], h["merkez_cm"]["on"], h["ust_yuz_taban_cm"])
        halkalar.append(
            Halka(
                ad=str(h["ad"]),
                bobin=int(h.get("bobin") or 0),
                merkez=tuple(float(v) for v in m),
                rx=float(h["dis_yaricap_mm"]["x"]),
                rz=float(h["dis_yaricap_mm"]["z"]),
                bant=float(h["bant_mm"]),
                yukseklik=float(h["yukseklik_mm"]),
            )
        )
    centikler = tuple(
        Centik(
            str(c["ad"]),
            str(c.get("profil") or ""),
            tuple(float(v) for v in nokta(c["sol_cm"], c["on_cm"], c["taban_cm"])),
        )
        for c in tanim["centikler"]
    )
    k = tanim["kamera_tahmini_cm"]
    kt = tuple(float(v) for v in nokta(k["sol"], k["on"], k["taban"]))
    return IsaretModeli(tuple(halkalar), centikler, kt, str(tanim.get("_sha256") or ""))


# ── geometri ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _poz_R_C(p):
    R, _ = cv2.Rodrigues(np.asarray(p[:3], np.float64))
    t = np.asarray(p[3:6], np.float64)
    return R, t, -R.T @ t


def _izdus(P, R, t, K) -> np.ndarray:
    """Kabin mm (N, 3) → düzeltilmiş kare pikseli (N, 2); kameranın arkasındaki nokta NaN."""
    c = np.asarray(P, np.float64) @ R.T + t
    z = c[:, 2]
    z = np.where(z > 1e-6, z, np.nan)
    return np.column_stack([K[0, 0] * c[:, 0] / z + K[0, 2], K[1, 1] * c[:, 1] / z + K[1, 2]])


def baslangic_pozu(model: IsaretModeli) -> np.ndarray:
    """Önceki poz yoksa: tanımdaki kamera tahmini + aşağı bakan kamera (görüntü sağı = −X, görüntü aşağısı = −Z / öne)."""
    R = np.array([[-1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, -1.0, 0.0]])
    rv, _ = cv2.Rodrigues(R)
    C = np.asarray(model.kamera_tahmini, np.float64)
    return np.concatenate([rv.ravel(), -R @ C])


def _kabsch(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Birim vektör çiftleri (dünya a_i → kamera b_i) → R (en küçük kareler, uygun dönme)."""
    U, _S, Vt = np.linalg.svd(a.T @ b)
    d = np.sign(np.linalg.det(Vt.T @ U.T)) or 1.0
    return Vt.T @ np.diag([1.0, 1.0, d]) @ U.T


def _hizala(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Birim u'yu birim v'ye en kısa yoldan döndüren R."""
    eksen = np.cross(u, v)
    sn, cs = float(np.linalg.norm(eksen)), float(np.clip(u @ v, -1.0, 1.0))
    if sn < 1e-12:
        return np.eye(3)
    R, _ = cv2.Rodrigues(eksen / sn * math.atan2(sn, cs))
    return R


def soguk_adaylar(bilesenler, model: IsaretModeli, K) -> list:
    """Kayıtlı poz yokken başlangıç adayları (kamera konumu tanımdaki tahminden):
    1. en büyük iki yeşil bileşenin merkez ışınları ↔ iki halka merkezi → dönme (Kabsch, iki vektör + vektörel çarpım). KİMLİK: iki
       eşlemeden aşağı bakan kameranın görüntü sağı = −X varsayımına (`baslangic_pozu`) YAKIN olan;
    2. en büyük bileşen TEK halka (öbürü kapalı): her halka kimliği için varsayılan duruşu o ışına en kısa yoldan döndüren poz;
    3. varsayılan poz. Çözücü sırayla dener, ilk geçerli poz kazanır."""
    p0 = baslangic_pozu(model)
    R0, _ = cv2.Rodrigues(p0[:3])
    C = np.asarray(model.kamera_tahmini, np.float64)
    K_ters = np.linalg.inv(K)
    sirali = sorted(bilesenler, key=lambda b: -b["alan"])

    def isin(b):
        r = K_ters @ np.array([*b["merkez"], 1.0])
        return r / np.linalg.norm(r)

    def yon(h):
        a = np.asarray(h.merkez) - (0.0, h.yukseklik / 2.0, 0.0) - C
        return a / np.linalg.norm(a)

    def poz(R):
        rv, _ = cv2.Rodrigues(R)
        return np.concatenate([rv.ravel(), -R @ C])

    adaylar = []
    if len(sirali) >= 2 and len(model.halkalar) >= 2:
        b = np.array([isin(x) for x in sirali[:2]])
        en_iyi = None
        for sira in ((0, 1), (1, 0)):
            a = np.array([yon(model.halkalar[i]) for i in sira])
            R = _kabsch(np.vstack([a, np.cross(a[0], a[1])]), np.vstack([b, np.cross(b[0], b[1])]))
            if en_iyi is None or float(np.trace(R @ R0.T)) > en_iyi[0]:
                en_iyi = (float(np.trace(R @ R0.T)), R)
        adaylar.append(poz(en_iyi[1]))
    if sirali:
        b = isin(sirali[0])
        for h in model.halkalar:
            adaylar.append(poz(_hizala(R0 @ yon(h), b) @ R0))
    adaylar.append(p0)
    return adaylar


def _halka_artiklari(noktalar: np.ndarray, h: Halka, R, t, C, K, K_ters) -> np.ndarray:
    """Kenar pikseli → ışın → halkanın üst / alt yüz düzlemi → en yakın daire noktası (dış ya da iç kenar) → izdüşüm farkı (px).
    Dört adaydan (üst/alt × dış/iç) en küçüğü — siluet üst kenarla alt kenarın birleşimidir (bobinin yan duvarı görünür)."""
    r = np.column_stack([noktalar, np.ones(len(noktalar))]) @ K_ters.T @ R  # dünya yönleri (R.T @ r)
    en_iyi = np.full(len(noktalar), np.inf)
    for y0 in (h.merkez[1], h.merkez[1] - h.yukseklik):
        with np.errstate(divide="ignore", invalid="ignore"):
            s = (y0 - C[1]) / r[:, 1]
        P = C + s[:, None] * r
        dx, dz = P[:, 0] - h.merkez[0], P[:, 2] - h.merkez[2]
        for d in (0.0, h.bant):
            rx, rz = h.rx - d, h.rz - d
            with np.errstate(divide="ignore", invalid="ignore"):
                rho = np.hypot(dx / rx, dz / rz)
                Q = np.column_stack([h.merkez[0] + dx / rho, np.full(len(dx), y0), h.merkez[2] + dz / rho])
            e = np.linalg.norm(_izdus(Q, R, t, K) - noktalar, axis=1)
            e = np.where(np.isfinite(e) & (s > 0), e, np.inf)
            en_iyi = np.minimum(en_iyi, e)
    return en_iyi


def _yumusak(r: np.ndarray, f: float) -> np.ndarray:
    """soft-L1 kaybını en küçük kareler artığına çevir (Σ r̃² = Σ 2f²(√(1+(r/f)²) − 1)); sonsuz artık f·10'a kırpılır."""
    r = np.where(np.isfinite(r), r, 10.0 * f)
    return f * np.sqrt(2.0 * (np.sqrt(1.0 + (r / f) ** 2) - 1.0))


def _lm(f, x0, adim, *, azami: int = 30, tol: float = 1e-6):
    """`sabit_duzlem._lm` ile aynı Levenberg–Marquardt + GÖRELİ durma ölçütü (sağlam kayıpla binlerce kenar noktası ölçülemeyecek
    kadar küçük adımlarla ilerler — ölçüldü: 30 yinelemenin hepsi harcanıyordu)."""
    x = np.asarray(x0, dtype=np.float64).copy()
    r = f(x)
    c = float(r @ r)
    lam = 1e-3
    for _ in range(azami):
        J = np.empty((r.size, x.size))
        for j in range(x.size):
            d = np.zeros_like(x)
            d[j] = adim[j]
            J[:, j] = (f(x + d) - r) / adim[j]
        A = J.T @ J
        g = J.T @ r
        yeni = None
        while lam < 1e10:
            dx = -np.linalg.solve(A + lam * np.diag(np.diag(A) + 1e-12), g)
            rn = f(x + dx)
            cn = float(rn @ rn)
            if np.isfinite(cn) and cn < c:
                yeni = (x + dx, rn, cn)
                lam = max(lam / 10.0, 1e-12)
                break
            lam *= 10.0
        if yeni is None:
            break
        dur = (c - yeni[2]) <= tol * c
        x, r, c = yeni
        if dur:
            break
    return x


def _coz(p0, K, gozlem_halka: dict, gozlem_centik: dict, model: IsaretModeli, f: float) -> np.ndarray:
    K_ters = np.linalg.inv(K)
    halka = {h.ad: h for h in model.halkalar}
    centik = {c.ad: np.asarray(c.nokta, np.float64).reshape(1, 3) for c in model.centikler}

    def artik(p):
        R, t, C = _poz_R_C(p)
        parca = [_yumusak(_halka_artiklari(n, halka[ad], R, t, C, K, K_ters), f) for ad, n in gozlem_halka.items()]
        for ad, px in gozlem_centik.items():
            e = _izdus(centik[ad], R, t, K)[0] - px
            parca.append(_yumusak(np.nan_to_num(e, nan=1e3), f) * CENTIK_AGIRLIK)
        return np.concatenate(parca)

    return _lm(artik, p0, [1e-4] * 3 + [0.05] * 3)


# ── bulucular ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def halka_bilesenleri(und_bgr) -> list[dict]:
    """Düzeltilmiş kare → yeşil bant bileşenleri: her biri kenar noktaları (dış sınır + delikler, tam çözünürlük px) + alan + ağırlık
    merkezi. Kısmen kapalı halka birkaç parça verebilir (her parça ayrı eşlenir)."""
    h, w = und_bgr.shape[:2]
    o = min(1.0, CALISMA_GENISLIGI / float(w))
    kucuk = (
        cv2.resize(und_bgr, (max(1, round(w * o)), max(1, round(h * o))), interpolation=cv2.INTER_AREA)
        if o < 1.0
        else und_bgr
    )
    hsv = cv2.cvtColor(kucuk, cv2.COLOR_BGR2HSV)
    m = cv2.inRange(hsv, HALKA_HSV_ALT, HALKA_HSV_UST)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, lab, st, cen = cv2.connectedComponentsWithStats(m)
    asgari = HALKA_ASGARI_ALAN_ORANI * m.shape[0] * m.shape[1]
    out = []
    for i in range(1, n):
        if st[i, cv2.CC_STAT_AREA] < asgari:
            continue
        x0, y0, bw, bh = (int(v) for v in st[i, :4])
        bil = (lab[y0 : y0 + bh, x0 : x0 + bw] == i).astype(np.uint8)
        kont, _ = cv2.findContours(bil, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        pts = np.concatenate([k.reshape(-1, 2) for k in kont]).astype(np.float64) + (x0, y0)
        adim = max(1, len(pts) // 200)
        out.append(
            {
                "noktalar": (pts[::adim] + 0.5) / o - 0.5,
                "alan": float(st[i, cv2.CC_STAT_AREA]) / (o * o),
                "merkez": ((cen[i] + 0.5) / o - 0.5).tolist(),
            }
        )
    return out


def _olcek(und_bgr) -> float:
    return float(und_bgr.shape[1]) / TABAN_GENISLIK


def centik_ara(und_bgr, beklenen, yaricap: float = CENTIK_ARAMA_PX):
    """Beklenen piksel çevresinde koyu (siyah klips) leke → ağırlık merkezi (kare pikseli) ya da None. Kör arama YOK (KI0: kabin dışı
    somunları yakalıyordu) — kimlik, tanımdaki 3B yerin izdüşümünden. `yaricap` ve alan sınırları TABAN_GENISLIK pikselinde."""
    h, w = und_bgr.shape[:2]
    o = _olcek(und_bgr)
    yaricap = yaricap * o
    u, v = (float(a) for a in beklenen)
    if not (math.isfinite(u) and math.isfinite(v)):
        return None
    x0, y0 = max(0, int(u - yaricap)), max(0, int(v - yaricap))
    x1, y1 = min(w, int(u + yaricap) + 1), min(h, int(v + yaricap) + 1)
    if x1 - x0 < 3 or y1 - y0 < 3:
        return None
    hsv = cv2.cvtColor(und_bgr[y0:y1, x0:x1], cv2.COLOR_BGR2HSV)
    koyu = ((hsv[..., 2] < CENTIK_V_UST) & (hsv[..., 1] < CENTIK_S_UST)).astype(np.uint8)
    koyu = cv2.morphologyEx(koyu, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, _lab, st, cen = cv2.connectedComponentsWithStats(koyu)
    aday = [
        (float(np.hypot(cen[i][0] + x0 - u, cen[i][1] + y0 - v)), cen[i])
        for i in range(1, n)
        if CENTIK_ALAN[0] * o * o <= st[i, cv2.CC_STAT_AREA] <= CENTIK_ALAN[1] * o * o
    ]
    aday = [a for a in aday if a[0] <= yaricap]
    if not aday:
        return None
    _d, c = min(aday, key=lambda a: a[0])
    return np.array([c[0] + x0, c[1] + y0], np.float64)


def _esle(bilesenler, model, p, K, kapi_px) -> dict:
    """Bileşen → halka kimliği: bileşenin kenar noktalarının tahmini halkalara ORTANCA artığı en küçük olan (kapı altında)."""
    R, t, C = _poz_R_C(p)
    K_ters = np.linalg.inv(K)
    gozlem: dict = {}
    for b in bilesenler:
        skor = [
            (float(np.median(_halka_artiklari(b["noktalar"], h, R, t, C, K, K_ters))), h.ad) for h in model.halkalar
        ]
        d, ad = min(skor)
        if d <= kapi_px:
            gozlem.setdefault(ad, []).append(b["noktalar"])
    return {ad: np.concatenate(v) for ad, v in gozlem.items()}


def _kapsam(noktalar, h: Halka, R, C, K_ters, ic_nokta) -> float:
    """İç nokta kenarlarının halka çevresindeki açısal kapsamı (dilim oranı; düzlemde, üst yüz)."""
    if not ic_nokta.any():
        return 0.0
    r = np.column_stack([noktalar[ic_nokta], np.ones(int(ic_nokta.sum()))]) @ K_ters.T @ R
    s = (h.merkez[1] - C[1]) / r[:, 1]
    P = C + s[:, None] * r
    aci = np.arctan2(P[:, 2] - h.merkez[2], P[:, 0] - h.merkez[0])
    dilim = np.floor((aci + math.pi) / (2 * math.pi) * HALKA_DILIM).astype(int) % HALKA_DILIM
    return len(set(dilim.tolist())) / float(HALKA_DILIM)


def _dene(und_bgr, bilesen, K, model: IsaretModeli, p0) -> dict:
    """Bir başlangıçtan: halka eşle (geniş kapı) → halkalarla kaba çözüm → yeniden eşle (dar kapı) → klipsleri izdüşüm çevresinde ara
    → ortak ince çözüm. Halka hiç eşlenmezse klipsler geniş pencerede aranır ve ≥ 4 klipsle PnP + RANSAC başlangıcı kurulur."""
    p = np.asarray(p0, np.float64).ravel()
    o = _olcek(und_bgr)
    gozlem = _esle(bilesen, model, p, K, ESLEME_GENIS_PX * o)
    if gozlem:
        p = _coz(p, K, gozlem, {}, model, KAYIP_KABA_PX * o)
        gozlem = _esle(bilesen, model, p, K, ESLEME_DAR_PX * o)
    R, t, _C = _poz_R_C(p)
    pencere = CENTIK_ARAMA_PX if gozlem else 2.0 * CENTIK_ARAMA_PX
    centik_px = {}
    for c in model.centikler:
        q = centik_ara(und_bgr, _izdus(np.asarray(c.nokta).reshape(1, 3), R, t, K)[0], pencere)
        if q is not None:
            centik_px[c.ad] = q
    if not gozlem and len(centik_px) >= 4:
        nesne = np.array([next(c.nokta for c in model.centikler if c.ad == ad) for ad in centik_px], np.float64)
        ok, rv, tv, ic = cv2.solvePnPRansac(
            nesne,
            np.array(list(centik_px.values()), np.float64),
            K,
            None,
            rvec=p[:3].copy().reshape(3, 1),
            tvec=p[3:].copy().reshape(3, 1),
            useExtrinsicGuess=True,
            reprojectionError=CENTIK_ARTIK_ESIGI_PX * o,
            flags=cv2.SOLVEPNP_ITERATIVE,
        )
        if ok and ic is not None and len(ic) >= 4:
            p = np.concatenate([rv.ravel(), tv.ravel()])
            centik_px = {ad: centik_px[ad] for i, ad in enumerate(centik_px) if i in set(ic.ravel().tolist())}
    if gozlem or len(centik_px) >= 4:
        p = _coz(p, K, gozlem, centik_px, model, KAYIP_INCE_PX * o)
    return kalite(p, K, model, gozlem, centik_px, olcek=o)


def poz_coz(und_bgr, K_yeni, model: IsaretModeli, *, onceki=None) -> dict:
    """Düzeltilmiş kare + yeni K → işaret pozu + kalite. `onceki` (rvec + tvec, 6) varsa önce ondan başlanır (kayıtlı poz); poz
    geçersizse (kamera çok oynamış) soğuk başlangıçla yeniden denenir, iyi olan döner.

    @return {"gecerli", "neden", "R", "rvec", "t_mm", "kamera_konumu_mm", "halkalar": {ad: {...}}, "centikler": {ad: {...}},
             "gorunen", "toplam", "rms_px", "azami_px", "sure_ms"}. `gecerli` False ise poz KULLANILMAZ / KAYDEDİLMEZ."""
    t0 = time.perf_counter()
    K = np.asarray(K_yeni, np.float64).reshape(3, 3)
    bilesen = halka_bilesenleri(und_bgr)
    adaylar = ([np.asarray(onceki, np.float64).ravel()] if onceki is not None else []) + soguk_adaylar(
        bilesen, model, K
    )
    sonuc = None
    for p0 in adaylar:
        s = _dene(und_bgr, bilesen, K, model, p0)
        if sonuc is None or s["gecerli"] or s["gorunen"] > sonuc["gorunen"]:
            sonuc = s
        if sonuc["gecerli"]:
            break
    sonuc["sure_ms"] = round((time.perf_counter() - t0) * 1000.0, 1)
    return sonuc


def kalite(p, K, model: IsaretModeli, gozlem: dict, centik_px: dict, *, olcek: float = 1.0) -> dict:
    """Pozun kalitesi: halka başına iç-nokta RMS'i + açısal kapsam, klips artığı → görünen işaretler + `gecerli` + neden kodu. Artıklar
    TABAN_GENISLIK pikseline çevrilir (`olcek` = kare genişliği / 1920) — eşikler ve dosyadaki değerler kare boyutundan bağımsız."""
    R, t, C = _poz_R_C(p)
    K_ters = np.linalg.inv(K)
    halkalar, artiklar = {}, []
    for h in model.halkalar:
        n = gozlem.get(h.ad)
        if n is None:
            halkalar[h.ad] = {"gorundu": False, "kapsam": 0.0, "rms_px": None}
            continue
        e = _halka_artiklari(n, h, R, t, C, K, K_ters) / olcek
        ic = e <= 3.0 * HALKA_ARTIK_ESIGI_PX
        rms = float(np.sqrt(np.mean(e[ic] ** 2))) if ic.any() else float("inf")
        kap = _kapsam(n, h, R, C, K_ters, ic)
        gor = bool(kap >= HALKA_ASGARI_KAPSAM and rms <= HALKA_ARTIK_ESIGI_PX)
        halkalar[h.ad] = {
            "gorundu": gor,
            "kapsam": round(kap, 3),
            "rms_px": round(rms, 3) if math.isfinite(rms) else None,
        }
        if gor:
            artiklar.extend(e[ic].tolist())
    centikler = {}
    for c in model.centikler:
        q = centik_px.get(c.ad)
        if q is None:
            centikler[c.ad] = {"gorundu": False, "px": None, "artik_px": None}
            continue
        e = float(np.linalg.norm(_izdus(np.asarray(c.nokta).reshape(1, 3), R, t, K)[0] - q)) / olcek
        gor = bool(math.isfinite(e) and e <= CENTIK_ARTIK_ESIGI_PX)
        centikler[c.ad] = {
            "gorundu": gor,
            "px": [round(float(a), 2) for a in q],
            "artik_px": round(e, 2) if math.isfinite(e) else None,
        }
        if gor:
            artiklar.append(e)
    nh = sum(v["gorundu"] for v in halkalar.values())
    nc = sum(v["gorundu"] for v in centikler.values())
    yeterli = _yeterli(nh, nc)
    taban_y = min(c.nokta[1] for c in model.centikler) if model.centikler else min(h.merkez[1] for h in model.halkalar)
    kamera_ustte = bool(np.all(np.isfinite(C)) and C[1] > taban_y + 100.0)
    if not kamera_ustte:
        neden = "cozum_yok"
    elif yeterli:
        neden = None
    elif nh + nc == 0 and not gozlem and not centik_px:
        neden = "isaret_yok"
    elif nh + nc == 0:
        neden = "artik_yuksek"
    else:
        neden = "isaret_az"
    rv = np.asarray(p[:3], np.float64)
    return {
        "gecerli": neden is None,
        "neden": neden,
        "R": R.tolist(),
        "rvec": rv.tolist(),
        "t_mm": t.tolist(),
        "kamera_konumu_mm": [round(float(v), 2) for v in C],
        "halkalar": halkalar,
        "centikler": centikler,
        "gorunen": int(nh + nc),
        "toplam": int(model.toplam),
        "rms_px": round(float(np.sqrt(np.mean(np.square(artiklar)))), 3) if artiklar else None,
        "azami_px": round(float(np.max(artiklar)), 3) if artiklar else None,
        "tanim_sha256": model.tanim_sha256,
    }


def _yeterli(nh: int, nc: int) -> bool:
    return nh >= 2 or (nh == 1 and nc >= TEK_HALKA_ASGARI_CENTIK) or nc >= YALNIZ_CENTIK_ASGARI


def yazim_yeterli(sonuc: dict) -> bool:
    """KA KP3: çözüm dosyaya kendiliğinden YAZILACAK kadar iyi mi (`gecerli` + rms ≤ `OTOMATIK_YAZIM_RMS_PX` + işaret sayısı)."""
    return yazim_red_nedeni(sonuc) is None


def yazim_red_nedeni(sonuc: dict) -> str | None:
    """TE-1 (Y522): çözüm neden YAZILAMAZ — None (yazılabilir) · "yetersiz" (geçersiz çözüm ya da halka / klips SAYISI yetmiyor —
    işaretler gerçekten görünmüyor / örtülü) · "kamera_yeri" (işaretler YETERİNCE görünüyor ama artık (rms) yazım sınırının üstünde —
    kamera kayıtlı yerinden oynamış / kabin tanımıyla uyuşmuyor). Tezgâh 15-12'de ikincisi "örtüyor olabilir" diye YANLIŞ söyleniyordu."""
    if not sonuc.get("gecerli"):
        return "yetersiz"
    nh = sum(1 for v in (sonuc.get("halkalar") or {}).values() if v.get("gorundu"))
    nc = sum(1 for v in (sonuc.get("centikler") or {}).values() if v.get("gorundu"))
    if not ((nh >= 2 and nc >= YAZIM_IKI_HALKA_ASGARI_CENTIK) or (nh == 1 and nc >= YAZIM_TEK_HALKA_ASGARI_CENTIK)):
        return "yetersiz"
    rms = sonuc.get("rms_px")
    if rms is None or not float(rms) <= OTOMATIK_YAZIM_RMS_PX:
        return "kamera_yeri"
    return None


def kayitli_kalite_yeterli(isaret) -> bool:
    """Dosyadaki işaret özetinin kalitesi (YÜKLEYİCİ denetimi — elle değiştirilmiş / eksik kalite alanı pozu AÇMAZ): görünen halka ve
    klipsler kayıtlı artıklarından bu modülün eşikleriyle YENİDEN sayılır (dosyadaki `gorundu` bayrağına tek başına güvenilmez)."""
    try:
        nh = sum(
            1
            for v in isaret["halkalar"].values()
            if v.get("gorundu") is True
            and float(v["rms_px"]) <= HALKA_ARTIK_ESIGI_PX
            and float(v["kapsam"]) >= HALKA_ASGARI_KAPSAM
        )
        nc = sum(
            1
            for v in isaret["centikler"].values()
            if v.get("gorundu") is True and float(v["artik_px"]) <= CENTIK_ARTIK_ESIGI_PX
        )
    except (AttributeError, KeyError, TypeError, ValueError):
        return False
    return _yeterli(nh, nc)


def poz_farki(a: dict, b: dict) -> tuple[float, float]:
    """İki poz (R + kamera_konumu_mm) arasındaki ham fark → (lens mm, dönme derece) — yalnız RAPOR (işaretler neredeyse eş düzlemli:
    ölçüldü, sabit kamerada ham dönme 0,5°'ye dek titrer ama numune düzleminde etkisi ≤ 1 mm → karar `harita_farki_mm` ile)."""
    Ra, Rb = np.asarray(a["R"], np.float64).reshape(3, 3), np.asarray(b["R"], np.float64).reshape(3, 3)
    Ca, Cb = np.asarray(a["kamera_konumu_mm"], np.float64), np.asarray(b["kamera_konumu_mm"], np.float64)
    c = (float(np.trace(Ra @ Rb.T)) - 1.0) / 2.0
    return float(np.linalg.norm(Ca - Cb)), math.degrees(math.acos(max(-1.0, min(1.0, c))))


def harita_farki_mm(a: dict, b: dict) -> float:
    """İki kalibrasyonun (`sabit_duzlem` sözlüğü) piksel → kabin eşlemesi farkı: düzeltilmiş karede 5 × 4 ızgara pikseli, kabin
    tabanında ve 10 cm yukarısında → en büyük yer farkı (mm). "Kamera oynamış" kararı bununla (`POZ_FARK_MM`). Boyut farklı → ValueError."""
    ha, hb = sd.DuzlemHaritasi(a), sd.DuzlemHaritasi(b)
    if ha.boyut != hb.boyut:
        raise ValueError("kare boyutu farkli")
    w, h = ha.boyut
    taban = -ha.ext_cm[1] * 10.0 / 2.0
    en = 0.0
    for y in (taban, taban + 100.0):
        for u in np.linspace(0.15, 0.85, 5) * w:
            for v in np.linspace(0.15, 0.85, 4) * h:
                try:
                    d = ha.kabin_noktasi((u, v), y, kabin_siniri=False) - hb.kabin_noktasi(
                        (u, v), y, kabin_siniri=False
                    )
                except sd.KesisimGecersiz:
                    continue
                en = max(en, float(np.linalg.norm(d)))
    return en


def isaretli_kare(und_bgr, K_yeni, model: IsaretModeli, sonuc: dict, genislik: int = 1280):
    """Ekran karesi: tahmini halkalar (görünen yeşil / görünmeyen gri) + klipsler (numaralı daire) — küçültülmüş BGR."""
    o = min(1.0, float(genislik) / float(und_bgr.shape[1]))
    img = cv2.resize(und_bgr, (round(und_bgr.shape[1] * o), round(und_bgr.shape[0] * o)), interpolation=cv2.INTER_AREA)
    K = np.asarray(K_yeni, np.float64).reshape(3, 3)
    R = np.asarray(sonuc["R"], np.float64).reshape(3, 3)
    t = np.asarray(sonuc["t_mm"], np.float64)
    aci = np.linspace(0.0, 2.0 * math.pi, 120)
    for h in model.halkalar:
        renk = (60, 220, 60) if sonuc["halkalar"][h.ad]["gorundu"] else (150, 150, 150)
        P = np.column_stack(
            [h.merkez[0] + h.rx * np.cos(aci), np.full_like(aci, h.merkez[1]), h.merkez[2] + h.rz * np.sin(aci)]
        )
        q = _izdus(P, R, t, K) * o
        if np.all(np.isfinite(q)):
            cv2.polylines(img, [np.round(q).astype(np.int32)], True, renk, 2, cv2.LINE_AA)
    for c in model.centikler:
        q = _izdus(np.asarray(c.nokta).reshape(1, 3), R, t, K)[0] * o
        if not np.all(np.isfinite(q)):
            continue
        renk = (60, 220, 60) if sonuc["centikler"][c.ad]["gorundu"] else (150, 150, 150)
        m = (int(round(q[0])), int(round(q[1])))
        cv2.circle(img, m, 12, renk, 2, cv2.LINE_AA)
        cv2.putText(img, c.ad, (m[0] + 14, m[1] + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, renk, 1, cv2.LINE_AA)
    return img
