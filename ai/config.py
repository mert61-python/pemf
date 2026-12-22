"""
AI System Configuration
Contains all configuration parameters for the PEMF AI system including
dataset URLs, model hyperparameters, and system paths.
"""

import logging
import os

try:
    import torch
except ImportError:
    torch = None
from pathlib import Path

logger = logging.getLogger(__name__)

# ==================== DIRECTORY STRUCTURE ====================
BASE_DIR = Path(__file__).parent

# Program Files içinde yazma izni (PermissionError) hatası almamak için
# çalışma zamanı (runtime) dosyaları kullanıcı dizininde (APPDATA) saklanmalıdır.
_app_data_base = Path(os.environ.get("APPDATA", os.path.expanduser("~"))) / "PEMF_GUI" / "ai"

DATA_DIR = _app_data_base / "data" / "datasets"
MODELS_DIR = _app_data_base / "models" / "saved_models"
LOGS_DIR = _app_data_base / "logs"
RESULTS_DIR = _app_data_base / "results"

# Create directories if they don't exist
try:
    for directory in [DATA_DIR, MODELS_DIR, LOGS_DIR, RESULTS_DIR]:
        directory.mkdir(parents=True, exist_ok=True)
except Exception:
    pass

# ==================== DATASET CONFIGURATION ====================
DATASETS = {
    "physiozoo": {
        "name": "PhysioZoo",
        "url": "https://physionet.org/static/published-projects/",
        "github": "https://github.com/physiozoo/physiozoo",
        "description": "Dog, rabbit, and mouse ECG database with MATLAB toolbox (MHRV)",
        "species": ["dog", "rabbit", "mouse"],
        "format": "wfdb",
        "local_path": DATA_DIR / "physiozoo",
        "features": ["HRV time/freq/nonlinear", "R-peak detection", "RR filtering", "DFA", "MSE"],
    },
    "zenodo_paws": {
        "name": "Zenodo Paws in Pain",
        "url": "https://zenodo.org/record/",
        "description": "Dog pain assessment with ECG correlation",
        "species": ["dog"],
        "format": "csv",
        "local_path": DATA_DIR / "zenodo_paws",
    },
    "mitbih": {
        "name": "MIT-BIH Arrhythmia Database",
        "url": "https://physionet.org/content/mitdb/1.0.0/",
        "description": "Human ECG for transfer learning",
        "species": ["human"],
        "format": "wfdb",
        "local_path": DATA_DIR / "mitbih",
    },
    "alivecor": {
        "name": "AliveCor Veterinary",
        "url": "https://www.alivecor.com/",
        "description": "Veterinary ECG validation dataset",
        "species": ["dog", "cat"],
        "format": "proprietary",
        "local_path": DATA_DIR / "alivecor",
    },
}

# ==================== MODEL ARCHITECTURES ====================
MODELS = {
    "ecg_autoencoder": {
        "input_size": 2500,  # 10 seconds at 250 Hz
        "hidden_layers": [512, 256, 128, 64],
        "latent_dim": 32,
        "activation": "relu",
        "dropout": 0.2,
        "batch_norm": True,
    },
    "pemf_predictor": {
        "input_features": 45,  # 15 HRV + 15 PEMF sensor + 15 context
        "hidden_layers": [256, 128, 64, 32],
        "output_size": 11,  # freq(1) + 8_intensities + duration(1) + confidence(1)
        "activation": "relu",
        "dropout": 0.3,
        "batch_norm": True,
    },
    "realtime_monitor": {
        "sequence_length": 30,  # 30 time steps
        "input_features": 20,  # Combined ECG + PEMF features
        "lstm_hidden": 64,
        "lstm_layers": 2,
        "output_size": 3,  # Normal, Warning, Critical
        "dropout": 0.2,
        "bidirectional": True,
    },
}


# ==================== DEVICE CONFIGURATION ====================
def get_device():
    """
    Returns 'cpu' for GUI/ONNX-only builds (no torch dependency).
    """
    if torch is not None:
        if hasattr(torch, 'cuda') and torch.cuda.is_available():
            device = torch.device("cuda")
            logger.info("Using GPU: %s", torch.cuda.get_device_name(0))
        elif hasattr(torch, 'backends') and hasattr(torch.backends, 'mps') and torch.backends.mps.is_available():
            device = torch.device("mps")
            logger.info("Using Apple Silicon GPU")
        else:
            device = torch.device("cpu")
            logger.info("Using CPU")
        return device
    else:
        logger.info("Torch not available, using CPU (ONNX/GUI mode)")
        return 'cpu'


DEVICE = get_device()

# ==================== LOGGING CONFIGURATION ====================
LOGGING = {
    "level": "INFO",  # DEBUG, INFO, WARNING, ERROR, CRITICAL
    "format": "%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    "handlers": {"console": True, "file": True, "file_path": LOGS_DIR / "ai_system.log"},
    "max_bytes": 10485760,  # 10 MB
    "backup_count": 5,
}

# ==================== PERFORMANCE OPTIMIZATION ====================
PERFORMANCE = {
    "num_workers": 4,  # DataLoader workers
    "pin_memory": False,
    "prefetch_factor": 2,
    "persistent_workers": True,
    "cache_preprocessed": True,  # Cache preprocessed signals
    "cache_dir": DATA_DIR / "cache",
}

if __name__ == "__main__":
    print("AI Configuration Loaded Successfully")
    print(f"Base Directory: {BASE_DIR}")
    print(f"Data Directory: {DATA_DIR}")
    print(f"Models Directory: {MODELS_DIR}")
    print(f"Device: {DEVICE}")
    print(f"\nAvailable Datasets: {list(DATASETS.keys())}")
    print(f"Available Models: {list(MODELS.keys())}")
