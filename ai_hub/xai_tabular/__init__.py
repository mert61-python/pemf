"""xai_tabular — tabular/regression modeller icin ortak XAI araclari.

Kapsam:
  - shap_wrapper       : Tree / Deep / Linear / Kernel Explainer switcher
  - ig_torch           : Captum Integrated Gradients (PyTorch MLP/tabnet vb.)
  - feature_ranking    : top-N |attribution| CSV + bar plot
  - gene_ranking       : RNA-seq ozel (gene symbol map + top-N gen listesi)

Kullanim (PEMF vendored kopya, 2026-08-26 — ai_hub paketi icinden):

    from ai_hub.xai_tabular.shap_wrapper import explain_shap
    from ai_hub.xai_tabular.feature_ranking import top_features_csv, bar_plot

Y369 (sahip 04-12): hocanin EM doz modelleriyle birlikte `em_sensitivity` / `em_runtime` SILINDI.
"""
from .shap_wrapper import explain_shap, ShapResult
from .feature_ranking import top_features_csv, bar_plot

__all__ = [
    "explain_shap",
    "ShapResult",
    "top_features_csv",
    "bar_plot",
]
