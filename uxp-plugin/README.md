# Overlayer UXP

Photoshop UXP Host for the Overlayer React/Pico WebView UI.

## Architecture

- `../ui-prototype/` is the only UI source and runs in a local WebView.
- `host/main.js` owns the versioned WebView bridge.
- `host/photoshop-adapter.js` is the only module that reads or mutates Photoshop.
- `host/resource-store.js` keeps pixel and mask buffers behind Host-only resource handles.
- `host/task-store.js` persists recoverable remote-task metadata, masks and ready results in the plugin data folder.
- `host/image-codec.js` is generated from `codec/image-codec-entry.mjs` and converts RGB/RGBA buffers to PNG Base64 and result images back to RGBA.
- `host/api-client.js` owns shared HTTP/error handling, the adapter registry and the unchanged Grsai async adapter.
- `host/openai-adapter.js` maps selections to the official OpenAI Images Edit multipart protocol.
- `host/google-adapter.js` maps selections to the official Google Gemini Interactions background protocol.
- `host/kie-adapter.js` uploads selection PNGs to Kie temporary storage and maps documented Market image models to the unified jobs protocol.
- `host/task-manager.js` owns task state, timeout pause/resume, reload recovery, resource release and Photoshop writeback.
- `host/prompt-store.js` persists the editable prompt library and exposes Host-only CRUD operations.

Binary images never cross `postMessage`. The WebView only receives selection summaries, task state and errors.

## Real generation flow

1. Create a Photoshop selection and enter a Prompt.
2. The Host captures composite RGB/RGBA pixels and the grayscale selection mask.
3. The selected rectangle is encoded as PNG and handed to the selected provider adapter.
4. Grsai submits an async Base64 request and polls its result endpoint.
5. OpenAI submits `multipart/form-data` to Images Edit with the PNG reference plus an alpha mask derived from the Photoshop selection.
6. Google submits a background Gemini Interaction with PNG Base64 input and polls the Interaction resource.
7. Kie uploads the selection (and a mask for Ideogram Edit), creates a Market job and polls `recordInfo`.
8. The returned URL or inline Base64 image is decoded and center-cropped to the captured selection bounds.
9. Photoshop receives a new pixel layer at the original coordinates plus the original selection as a user mask.

The generated layer is placed above the layer that was active when the task started. Recoverable remote tasks survive a plugin/WebView reload; completed results are automatically inserted when the original document is active, otherwise they remain available for manual writeback.

An API Key is required for generation. There is no local-loopback fallback in the production task path.

## CLI workflow

From the workspace root:

```powershell
npm.cmd run uxp:build
npm.cmd run ui:check:i18n
npm.cmd run uxp:smoke
npm.cmd run uxp:validate
npm.cmd run uxp:package
```

For UI development:

```powershell
npm.cmd run ui:dev
```

For continuous WebView and image-codec builds:

```powershell
npm.cmd run uxp:watch
```

The automated checks cover bilingual dictionary completeness, provider ordering, selection capture, private active-task persistence, per-provider secure credentials, Grsai async mapping, OpenAI multipart image/mask upload, Google background Interaction polling and cleanup, Kie temporary upload/job polling, result decoding, timestamped layer naming, 200-record history cleanup, prompt-library CRUD, pixel writeback and layer-mask writeback against a mocked Photoshop runtime. Photoshop itself must still be reloaded through Adobe UXP Developer Tool because no supported UXP load CLI is installed on this machine.

Photoshop 26.0 or newer is required because the local WebView architecture depends on UXP 8.0. The UI follows the Photoshop theme by default and also provides explicit Dark and Light overrides. The interface supports Simplified Chinese and English; the selected locale is persisted with the plugin settings.

## Network permission

The manifest permits dynamic network domains because Grsai and Kie return result URLs from CDN hosts that are not published as a stable complete allowlist. OpenAI uses `api.openai.com`; Google uses `generativelanguage.googleapis.com`; Kie uses `api.kie.ai` and `kieai.redpandaai.co`. Every downloaded result is still required to use HTTPS; localhost/private-network targets, invalid content types, oversized downloads and oversized decoded images are rejected in the Host.
