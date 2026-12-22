"""overlay.py — heatmap + orijinal goruntu blend + dosyaya kaydet."""
from __future__ import annotations
from pathlib import Path
import numpy as np


def heatmap_to_rgb(heatmap: np.ndarray, colormap: str = "jet") -> np.ndarray:
    """(H, W) 0-1 -> (H, W, 3) uint8 RGB (matplotlib colormap)."""
    # PEMF vendoring (2026-08-26): cm.get_cmap 3.7'de deprecated, 3.11'de KALDIRILIYOR
    # (guii matplotlib 3.10.9'da deprecation olculdu) -> kayit-defteri API'si.
    import matplotlib
    hm = np.clip(heatmap, 0.0, 1.0)
    cmap = matplotlib.colormaps[colormap]
    rgba = cmap(hm)                                  # (H, W, 4) float
    return (rgba[..., :3] * 255).astype(np.uint8)


def blend_to_array(image: np.ndarray, heatmap: np.ndarray,
                    alpha: float = 0.4,
                    colormap: str = "jet") -> np.ndarray:
    """Orijinal (H,W,3) RGB uint8 uzerine heatmap alpha-blend — BELLEK-ICI (disk yok).

    PEMF Faz 2 (2026-08-26): endpoint'ler base64 doner (karar #3 anlik gosterim);
    blend_and_save bu cekirdegi kullanir (davranis birebir).
    """
    import cv2
    H, W = image.shape[:2]
    if heatmap.shape[:2] != (H, W):
        heatmap = cv2.resize(heatmap.astype(np.float32), (W, H),
                              interpolation=cv2.INTER_LINEAR)
    hm_rgb = heatmap_to_rgb(heatmap, colormap=colormap)
    return np.clip(image.astype(np.float32) * (1 - alpha)
                   + hm_rgb.astype(np.float32) * alpha, 0, 255).astype(np.uint8)


#: UX-022: termal görüntünün kendi paleti (siyah / mor / kırmızı / sarı / beyaz) ile KARIŞMAYAN tek renk — camgöbeği (RGB).
KONTUR_RENGI = (0, 255, 255)
#: (eşik, kalınlık px @ 224): dış = az etkili (ince) → iç = çok etkili (kalın); arayüz ölçeği "ince ↔ kalın".
KONTUR_SEVIYELERI = ((0.4, 1), (0.6, 2), (0.8, 4))


def kontur_to_array(image: np.ndarray, heatmap: np.ndarray,
                    renk: tuple = KONTUR_RENGI,
                    seviyeler: tuple = KONTUR_SEVIYELERI) -> np.ndarray:
    """UX-022: haritayı görüntüye KARIŞTIRMADAN tek renk eş-değer çizgileri (kontur) olarak çizer — BELLEK-İÇİ.

    Kontur dışındaki her piksel görüntünün AYNISIDIR (termalde "sıcak" kırmızı-sarı ile "modelin baktığı yer" karışmaz).
    Kalınlık görüntü boyuna göre ölçeklenir (224 px tabanı).
    """
    import cv2
    H, W = image.shape[:2]
    if heatmap.shape[:2] != (H, W):
        heatmap = cv2.resize(heatmap.astype(np.float32), (W, H),
                              interpolation=cv2.INTER_LINEAR)
    out = np.ascontiguousarray(image.copy())
    olcek = max(1.0, min(H, W) / 224.0)
    for esik, kalinlik in seviyeler:
        maske = (heatmap >= esik).astype(np.uint8)
        konturlar, _ = cv2.findContours(maske, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        cv2.drawContours(out, konturlar, -1, tuple(int(c) for c in renk), max(1, int(round(kalinlik * olcek))))
    return out


def blend_and_save(image: np.ndarray, heatmap: np.ndarray,
                    out_path: str | Path,
                    alpha: float = 0.4,
                    colormap: str = "jet") -> Path:
    """Orijinal goruntu (RGB uint8) uzerine heatmap'i alpha-blend edip PNG olarak kaydet.

    Args:
        image:      (H, W, 3) RGB uint8
        heatmap:    (h, w) veya (H, W) float 0-1  (h != H ise resize edilir)
        out_path:   yazilacak dosya yolu
        alpha:      heatmap opaklik (default 0.4 -> %40 heatmap + %60 goruntu)
        colormap:   matplotlib colormap adi (default 'jet')

    Returns: kaydedilen dosyanin Path'i.
    """
    import cv2
    blended = blend_to_array(image, heatmap, alpha=alpha, colormap=colormap)

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    # BGR olarak kaydet (cv2 konvansiyonu)
    cv2.imwrite(str(out_path), cv2.cvtColor(blended, cv2.COLOR_RGB2BGR))
    return out_path
