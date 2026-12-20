<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/2d878394-a016-492c-b05f-2ea2b9aa8f06

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## On-device track suggestion model

The author submit page suggests CFP tracks with `Xenova/all-MiniLM-L6-v2`
(quantized) running fully in the browser through `@huggingface/transformers`,
with no backend or API key. The model and ONNX Runtime WASM files are served
from `public/models/`.

If `public/models/` is missing, download the files once:

```
npm run download:model
```

If the model cannot be loaded, the page falls back to keyword-based scoring.
