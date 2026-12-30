# SPARC CatSpine3

`CatSpine3_predicted.nii.gz` is the unmodified automatic segmentation of sample CatSpine3 from the lumbosacral region of a domestic cat. The NIfTI grid has 384 × 770 × 512 voxels at 0.05 × 0.10 × 0.05 mm in file-axis order. It covers an extracted spinal region.

Liang et al. (2025), *Ultra-high resolution multi-modal imaging dataset of postmortem cat spine-MRI-CT-DTI*, SPARC Portal, version 1. [Dataset and full citation](https://discover.pennsieve.io/datasets/482) · [DOI 10.26275/mwdy-ycay](https://doi.org/10.26275/mwdy-ycay) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

The original file is at `files/derivative/sub-CatSpine3/sam-lumbosacral-3/Segmentations/NeuralNetwork-Predicted/CatSpine3_predicted.nii.gz` in the published archive. [Source file](https://sparc-prod-aod-discover-publish50-use1.s3.amazonaws.com/482/files/derivative/sub-CatSpine3/sam-lumbosacral-3/Segmentations/NeuralNetwork-Predicted/CatSpine3_predicted.nii.gz)

SHA-256 `903825680a3a88ad096bf4286e49f13d6bbdc3f29f7d983131e4abd3d5362678`

| Label | Tissue |
|---|---|
| 0 | Background |
| 1 | Ventral roots |
| 2 | Epidural fat |
| 3 | White matter |
| 4 | Dorsal roots |
| 5 | Gray matter |
| 6 | Cerebrospinal fluid |

These values differ from the numbers in the names of the manual mask files (for example `graymatter_1`). They were determined by comparing this volume voxel by voxel with the CatSpine3 masks in `Manual-GroundTruth`. For each tissue, 90–96% of the manual mask voxels carry the label listed here.

[SpIC3D publication and segmentation methods](https://pmc.ncbi.nlm.nih.gov/articles/PMC12570344/)
