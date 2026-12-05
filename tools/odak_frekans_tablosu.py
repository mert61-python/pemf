# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""ODAK FREKANS BAŞINA ALAN TABLOSU ÜRETİCİ (istem 92 FT1 · Y418, sahip 04-12: "frekans başına CST tablosu eklensin").

NE ÜRETİR: `alan_tablosu_f<f>.npz` (ör. f76 / f107 / f147) — ürünün 100 Hz `alan_tablosu.npz`'siyle AYNI ızgara / normalleştirme / CST
bobin sırası / birim (mT, bobin akımı başına, Eylül işaretli gerçel B). AI MODEL KATMANINA gider (Y282: git'e GİRMEZ).

YÖNTEM — FARK (sayıyla seçildi, DENETIM\\FREKANS-TABLOSU.md FT1): T_f = T_100 + D_f,  D_f = s_100·(s_f·F_f / k_I − F_100) / k_c
  F_f   CST çözümü (her bobin tek başına 10 V sinüs, f Hz; kaba 10 mm dışa aktarım) — küresel faz (mod 180°) çıkarılmış GERÇEL B, mT
  k_I   CST bobininin akım oranı I_f / I_100 = cos φ_f / cos φ_100 (CST bobinleri saf RL: B'nin fazı akımın fazı — CF4) → akım BAŞINA
        normalleştirme; gerçek bobinin akım oranı ürünün RL modelinde (`alan.AlanModeli`, genlik tarafı) — tabloda İKİ KEZ sayılmaz
  k_c   bobin başına ölçek: yeni CST ↔ ürün tablosu (uyarım birimi farkı, ~0,235; güçlü noktalarda |F_100| / |T_100| medyanı)
  s     işaret: F_100 ürün tablosuyla, F_f F_100 ile AYNI yönde (küresel faz mod 180° belirsizliği)
  D_f yalnız ÇERÇEVE GİRDABI etkisidir (akım başına B biçimi / ölçeği, CF4 Tablo 1: ≤ %2–3). Doğrudan yöntem (T_f = F_f / (k_I·k_c))
  seçilmedi: yeni CST ↔ ürün tablosu model farkı (medyan %0,5–1,0, p99 ≤ %5,7) frekans etkisinden BÜYÜK → 100 Hz'den sıçrama yapardı.
  Kaba ızgara ürün ızgarasından küçük (kabin üstünün 50 mm'si yok) → D_f ürün düğümlerine üç doğrusal ara değerlemeyle, kapsam DIŞINDA
  kenar değerine kırpılarak taşınır (kapsam dışı düğüm oranı tabloya yazılır).

KAYIT: her tabloda `uretim` (JSON) — girdi dosyalarının SHA-256'sı, taban tablonun kimliği + SHA-256'sı, bu aracın SHA-256'sı, komut
satırı, bobin başına k_c / k_I / faz / işaret, fark istatistiği. Yazım BELİRLENİMCİ (sabit zip zamanı) → aynı girdi aynı bayt.

KULLANIM
    python tools/odak_frekans_tablosu.py --cst <coil*_B_f<f>_kaba.txt dizini (f100 dahil)> \\
        --taban release_assets/ai_models/ai_hub/odak/veri/alan_tablosu.npz --cikti <dizin> [--frekanslar 76 107 147]
Çıkış kodu 0 = yazıldı · 2 = girdi hatası (eksik dosya / düzgün olmayan ızgara / taban uyumsuz)."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import sys
import zipfile

import numpy as np

#: CST bobin sırası (1..7) — ürün tablosunun son ekseni bu sırada (`ai_hub.odak.alan`, `DENETIM\\odak\\cst_fantom\\betikler\\ucleme.py`).
BOBINLER = ("coil1", "coil1_1", "coil1_1_1", "coil1_2", "coil1_2_1", "coil1_2_1_1", "coil1_2_1_2")
TEMEL_FREKANS = 100
VARSAYILAN_FREKANSLAR = (76, 107, 147)
#: güçlü nokta eşiği (bobinin en büyük |B|'sine göre) — ölçek / işaret / istatistik yalnız bunlarda.
GUCLU_ESIK = 0.2
#: belirlenimci zip zamanı.
ZIP_ZAMANI = (1980, 1, 1, 0, 0, 0)


class GirdiHatasi(Exception):
    """Eksik / bozuk CST dışa aktarımı ya da taban tabloyla uyumsuz girdi."""


def tablo_adi(f) -> str:
    return f"alan_tablosu_f{int(f)}.npz"


def dosya_ozeti(yol) -> str:
    h = hashlib.sha256()
    with open(yol, "rb") as fh:
        for parca in iter(lambda: fh.read(1 << 20), b""):
            h.update(parca)
    return h.hexdigest()


def cst_oku(yol):
    """CST ASCII dışa aktarımı (2 başlık satırı; x y z BxRe BxIm ByRe ByIm BzRe BzIm, T) → P (n, 3) mm, b (n, 3) karmaşık T."""
    if not os.path.isfile(yol):
        raise GirdiHatasi(f"CST dışa aktarımı yok: {yol}")
    d = np.loadtxt(yol, skiprows=2, dtype=float, ndmin=2)
    if d.shape[1] != 9:
        raise GirdiHatasi(f"beklenen 9 sütun, {d.shape[1]} var: {yol}")
    return d[:, :3], d[:, 3::2] + 1j * d[:, 4::2]


def izgara(P, V):
    """Düzgün ızgara noktaları (n, 3) + değerler (n, ...) → G (nx, ny, nz, ...), kök (3,), adım (mm)."""
    eks = [np.unique(np.round(P[:, i], 3)) for i in range(3)]
    if any(len(e) < 2 for e in eks):
        raise GirdiHatasi("ızgara her eksende en az 2 nokta ister")
    adim = float(np.median(np.diff(eks[0])))
    if not all(np.allclose(np.diff(e), adim, atol=1e-2) for e in eks) or len(P) != np.prod([len(e) for e in eks]):
        raise GirdiHatasi("ızgara düzgün değil")
    idx = [np.rint((P[:, i] - eks[i][0]) / adim).astype(int) for i in range(3)]
    G = np.zeros(tuple(len(e) for e in eks) + V.shape[1:], V.dtype)
    G[idx[0], idx[1], idx[2]] = V
    return G, np.array([e[0] for e in eks]), adim


def kuresel_faz(b) -> float:
    """Küresel faz (mod 180°): en güçlü %10 noktanın baskın bileşen fazlarının 2θ ortalaması / 2 (ürün tablosunun normalleştirmesi)."""
    m = np.linalg.norm(np.abs(b), axis=1)
    comp = b[m >= np.quantile(m, 0.9)]
    ph = np.angle(comp[np.arange(len(comp)), np.argmax(np.abs(comp), axis=1)])
    return float(np.angle(np.mean(np.exp(2j * ph))) / 2)


def ucdogrusal(G, kok, adim, P):
    """G (nx, ny, nz, ...) ızgarası, P (n, 3) → (n, ...) üç doğrusal; ızgara dışı kenara kırpılır."""
    idx, tt = [], []
    for ax in range(3):
        f = (P[:, ax] - kok[ax]) / adim
        i = np.clip(np.floor(f).astype(int), 0, G.shape[ax] - 2)
        idx.append(i)
        tt.append(np.clip(f - i, 0.0, 1.0))
    (i, j, k), (tx, ty, tz) = idx, tt
    out = 0.0
    for a, wa in ((0, 1 - tx), (1, tx)):
        for b, wb in ((0, 1 - ty), (1, ty)):
            for c, wc in ((0, 1 - tz), (1, tz)):
                w = wa * wb * wc
                out = out + w.reshape((-1,) + (1,) * (G.ndim - 3)) * G[i + a, j + b, k + c]
    return out


def taban_oku(yol) -> dict:
    z = np.load(yol)
    return {
        "B": z["B"].astype(np.float32),
        "kok": np.array([float(z["x0"]), float(z["y0"]), float(z["z0"])]),
        "adim": float(z["adim_mm"]),
        "kimlik": str(z["kimlik"]),
        "eylul_ref_yon_cst": np.asarray(z["eylul_ref_yon_cst"], dtype=float),
        "sha256": dosya_ozeti(yol),
    }


def _isaret(a, b) -> float:
    return 1.0 if float(np.sum(a * b)) >= 0.0 else -1.0


def bobin_farki(cst_dizin: str, ad: str, c: int, f, T: dict, P_urun) -> tuple:
    """Bir bobin, bir frekans → ürün düğümlerinde fark D (N, 3) mT + bilgi + okunan dosyalar."""
    yol_f = os.path.join(cst_dizin, f"{ad}_B_f{int(f)}_kaba.txt")
    yol_t = os.path.join(cst_dizin, f"{ad}_B_f{TEMEL_FREKANS}_kaba.txt")
    P, b100 = cst_oku(yol_t)
    Pf, bf = cst_oku(yol_f)
    if Pf.shape != P.shape or not np.allclose(Pf, P):
        raise GirdiHatasi(f"{ad}: {int(f)} Hz ızgarası 100 Hz ile aynı değil")
    th100, thf = kuresel_faz(b100), kuresel_faz(bf)
    F100 = np.real(b100 * np.exp(-1j * th100)) * 1e3
    Ff = np.real(bf * np.exp(-1j * thf)) * 1e3
    T_k = ucdogrusal(T["B"][..., c], T["kok"], T["adim"], P)
    ust = T["kok"] + (np.array(T["B"].shape[:3]) - 1) * T["adim"]
    ic = np.all((P >= T["kok"] - 1e-6) & (P <= ust + 1e-6), axis=1)
    nT = np.linalg.norm(T_k, axis=1)
    if not ic.any() or not np.any(nT[ic] > 0):
        raise GirdiHatasi(f"{ad}: CST ızgarası ürün tablosuyla örtüşmüyor")
    guclu = ic & (nT > GUCLU_ESIK * nT[ic].max())
    s100 = _isaret(F100[guclu], T_k[guclu])
    sf = _isaret(Ff, F100)
    kI = float(np.cos(thf) / np.cos(th100))
    kc = float(np.median(np.linalg.norm(F100[guclu], axis=1) / nT[guclu]))
    D = s100 * (sf * Ff / kI - F100) / kc
    G, kok, adim = izgara(P, D)
    bilgi = {
        "cst_bobin": c + 1,
        "ad": ad,
        "k_c": round(kc, 6),
        "k_I": round(kI, 6),
        "faz_100_derece": round(float(np.degrees(th100)), 3),
        "faz_f_derece": round(float(np.degrees(thf)), 3),
        "isaret_100": int(s100),
        "isaret_f": int(sf),
    }
    return ucdogrusal(G, kok, adim, P_urun), bilgi, (yol_t, yol_f), (kok, kok + (np.array(G.shape[:3]) - 1) * adim)


def npz_yaz(yol: str, diziler: dict) -> None:
    """Belirlenimci .npz (sabit zip zamanı, ada göre sıralı, sıkıştırılmış) — `np.load` ile okunur."""
    with zipfile.ZipFile(yol, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for ad in sorted(diziler):
            zi = zipfile.ZipInfo(ad + ".npy", date_time=ZIP_ZAMANI)
            zi.compress_type = zipfile.ZIP_DEFLATED
            buf = io.BytesIO()
            np.lib.format.write_array(buf, np.asanyarray(diziler[ad]), allow_pickle=False)
            zf.writestr(zi, buf.getvalue())


def tablo_uret(cst_dizin: str, taban_yolu: str, f, komut: str = "") -> tuple[dict, dict]:
    """→ (npz dizileri, özet). D_f ürün düğümlerinde; T_f = T_100 + D_f (float16, tabanla aynı)."""
    T = taban_oku(taban_yolu)
    nx, ny, nz = T["B"].shape[:3]
    ii = np.stack(np.meshgrid(np.arange(nx), np.arange(ny), np.arange(nz), indexing="ij"), -1).reshape(-1, 3)
    P_urun = T["kok"] + ii * T["adim"]
    D = np.zeros(T["B"].shape, np.float32)
    bobin, girdiler, kapsam = [], {}, None
    for c, ad in enumerate(BOBINLER):
        Dc, bilgi, yollar, kapsam = bobin_farki(cst_dizin, ad, c, f, T, P_urun)
        D[..., c] = Dc.reshape(nx, ny, nz, 3)
        nT = np.linalg.norm(T["B"][..., c], axis=-1).reshape(-1)
        g = nT > GUCLU_ESIK * nT.max()
        oran = np.linalg.norm(Dc, axis=1)[g] / nT[g] * 100.0
        bilgi["fark_yuzde_guclu"] = [
            round(float(np.median(oran)), 3),
            round(float(np.percentile(oran, 99)), 3),
            round(float(oran.max()), 3),
        ]
        bobin.append(bilgi)
        for y in yollar:
            girdiler[os.path.basename(y)] = dosya_ozeti(y)
    disarda = ~np.all((P_urun >= kapsam[0] - 1e-6) & (P_urun <= kapsam[1] + 1e-6), axis=1)
    B = (T["B"] + D).astype(np.float16)
    kimlik = hashlib.sha256(B.tobytes() + f"|{int(f)}|{T['kimlik']}".encode("ascii")).hexdigest()[:16]
    ozet = {
        "f_hz": float(f),
        "kimlik": kimlik,
        "taban_kimlik": T["kimlik"],
        "taban_sha256": T["sha256"],
        "arac": "tools/odak_frekans_tablosu.py",
        "arac_sha256": dosya_ozeti(os.path.abspath(__file__)),
        "komut": komut,
        "yontem": "fark: T_f = T_100 + s_100*(s_f*F_f/k_I - F_100)/k_c (akim basina; k_I = cos phi_f / cos phi_100, CST saf RL)",
        "kapsam_disi_dugum_orani": round(float(disarda.mean()), 4),
        "girdiler": dict(sorted(girdiler.items())),
        "bobin": bobin,
    }
    diziler = {
        "B": B,
        "x0": np.float64(T["kok"][0]),
        "y0": np.float64(T["kok"][1]),
        "z0": np.float64(T["kok"][2]),
        "adim_mm": np.float64(T["adim"]),
        "kimlik": np.array(kimlik),
        "f_hz": np.float64(f),
        "taban_kimlik": np.array(T["kimlik"]),
        "eylul_ref_yon_cst": T["eylul_ref_yon_cst"],
        "kaynak": np.array(f"CST fantom kutusu (istem 84 CF1) {int(f)} Hz fark + {T['kimlik']}"),
        "uretim": np.array(json.dumps(ozet, ensure_ascii=False, sort_keys=True)),
    }
    return diziler, ozet


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ODAK frekans başına alan tablosu (FT1)")
    ap.add_argument("--cst", required=True, help="coil*_B_f<f>_kaba.txt dizini (f100 dahil)")
    ap.add_argument("--taban", required=True, help="ürünün 100 Hz alan_tablosu.npz'si")
    ap.add_argument("--cikti", required=True, help="tabloların yazılacağı dizin")
    ap.add_argument("--frekanslar", type=int, nargs="+", default=list(VARSAYILAN_FREKANSLAR))
    a = ap.parse_args(argv)
    komut = "python tools/odak_frekans_tablosu.py " + " ".join(sys.argv[1:] if argv is None else argv)
    try:
        os.makedirs(a.cikti, exist_ok=True)
        for f in a.frekanslar:
            if f == TEMEL_FREKANS:
                raise GirdiHatasi("100 Hz taban tablodur; frekans listesine yazılmaz")
            diziler, ozet = tablo_uret(a.cst, a.taban, f, komut)
            yol = os.path.join(a.cikti, tablo_adi(f))
            npz_yaz(yol, diziler)
            ozet["dosya"], ozet["sha256"], ozet["bayt"] = tablo_adi(f), dosya_ozeti(yol), os.path.getsize(yol)
            print(json.dumps(ozet, ensure_ascii=False, sort_keys=True), flush=True)
    except GirdiHatasi as e:
        print(f"[frekans-tablosu] HATA: {e}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":  # pragma: no cover — komut satırı girişi (main testli)
    sys.exit(main())
