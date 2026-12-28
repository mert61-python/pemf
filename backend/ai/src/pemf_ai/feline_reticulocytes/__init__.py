# Author: mertaygn, cglrgrkn
"""pemf_ai.feline_reticulocytes — kan yaymasinda retikulosit sayimi (YOLOv8s).

Tespit: router dogrudan ultralytics YOLO(onnx) ile kosar (bkz. backend/server/src/pemf_backend/api/ai_router.py).
Bu paket XAI icin import edilir: xai_retikulosit_isi_haritasi (tespit hedefli HiRes-CAM; Faz 2, AI1.X2).
"""
from .inference_feline_reticulocytes import xai_retikulosit_isi_haritasi  # noqa: F401
