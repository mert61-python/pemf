# -*- coding: utf-8 -*-
"""Görüntü analizinin NUMARALI bulguları — gömülü uç (`ai_router`) ile GPU servisi AYNI alanı verir (TG1b-3).

Yeni tasarımda sonuç görüntüsünün üstünde yalnız numara durur; adı yanındaki listede, ekranın kendi dilinde yazar. Yanıttaki
`image_findings` bunun verisidir: yazısız görüntü, boyutu ve her bulgu için sıra no, sınıf anahtarı, güven, o görüntünün pikselinde
kutu / merkez. YALNIZ-EK: eski alanlar ve çizili kök görüntü değişmez (eski telefon sürümü ve PDF raporu onları kullanır). Adındaki
"image" bilerek: eski istemciler bu kökü taşıyan alanı analiz geçmişine yazmaz (`frontend/ui/src/utils/aiDetail.ts` `isHeavyKey`)."""

from __future__ import annotations

import base64


def finding(class_key: str, confidence=None, *, box=None, center=None, scale: float = 1.0) -> dict:
    """Bir bulgu. `box` (x1, y1, x2, y2) ve `center` (x, y) analizin görüntüsünde, `scale` = gösterilen / analiz edilen genişlik.
    Merkez verilmezse kutunun ortası. `confidence` None = bu hat güven üretmiyor (uydurma sayı yazılmaz)."""
    if center is None:
        center = ((box[0] + box[2]) / 2.0, (box[1] + box[3]) / 2.0)
    return {
        "class_key": str(class_key),
        "confidence": None if confidence is None else round(float(confidence), 3),
        "box": None if box is None else [round(float(v) * scale, 1) for v in box],
        "center": [round(float(v) * scale, 1) for v in center],
    }


def yolo_findings(results, class_key) -> list[dict]:
    """YOLO sonuçlarının kutuları, modelin verdiği sırada. `class_key(sınıf no)` → anahtar; None dönen sınıf atlanır."""
    return [
        finding(key, box.conf[0], box=[float(v) for v in box.xyxy[0]])
        for r in results
        for box in (r.boxes if r.boxes is not None else ())
        if (key := class_key(int(box.cls[0]))) is not None
    ]


def detection_findings(detections) -> list[dict]:
    """Böbrek CT tespitleri (`class_name`, `conf`, `bbox_xyxy`), yanıttaki sırada."""
    return [finding(d["class_name"], d["conf"], box=d["bbox_xyxy"]) for d in detections]


def organ_findings(organs: dict, scale: float) -> list[dict]:
    """Kedi organları, organ numarası sırasında (yanıtın `organs` listesiyle aynı). Hat organ için kutu değil nokta verir."""
    return [
        finding(o["name"], o.get("reliability"), center=o["pixel_xy"], scale=scale)
        for _, o in sorted(organs.items(), key=lambda kv: int(kv[0]))
    ]


def region_block(result, ctx: dict, root_size: dict, encode) -> dict:
    """Fantom bölgeleri: önce tümörler (T1..Tn), sonra sağlıklı bölgeler. Klasik görüntü işleme güven üretmez → `confidence` None.
    `encode(kare)` → (JPEG baytı, {"image_w", "image_h"}); tespit yoksa kök görüntü zaten girdinin kendisidir (`root_size`)."""
    if not result.success:
        return block([], root_size["image_w"], root_size["image_h"])
    data, size = encode(ctx["img_und"])
    scale = size["image_w"] / ctx["img_und"].shape[1]
    items = []
    for class_key, regions in (("tumor", result.tumor_regions), ("healthy", result.healthy_regions)):
        for r in regions:
            x, y, w, h = r.bbox_px
            items.append(finding(class_key, box=(x, y, x + w, y + h), center=r.centroid_px, scale=scale))
    return block(items, size["image_w"], size["image_h"], base64.b64encode(data).decode("ascii"))


def block(findings: list[dict], width: int, height: int, image_base64: str | None = None) -> dict:
    """Yanıttaki `image_findings`: bulgular 1'den numaralanır. `image_base64` None = yanıtın kök `image_base64`ü zaten yazısız."""
    return {
        "image_base64": image_base64,
        "image_w": int(width),
        "image_h": int(height),
        "items": [{"no": no, **f} for no, f in enumerate(findings, 1)],
    }
