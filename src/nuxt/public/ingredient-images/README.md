# Ingredient images

Static 512x512 WebP ingredient images served at `/ingredient-images/<slug>.webp`.

- Source: [Ingredient Atlas](https://huggingface.co/datasets/ionicam/ingredient-atlas) (`ionmesca/ingredient-atlas`).
- License: **CC0-1.0** for both metadata and AI-generated images (code MIT).
- Mapping: Swedish ingredient names → Atlas slug in
  [`shared/utils/ingredient-images.ts`](../../shared/utils/ingredient-images.ts).
- Names without a mapped image fall back to the ingredient's initial letter in the UI.
