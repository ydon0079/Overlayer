# Overlayer

Overlayer is an open-source Photoshop UXP plugin for selection-based AI image editing. Select an area, describe the intended change, choose a provider and model, and receive the generated result as a new editable layer with the original selection restored as a layer mask.

## Features

- Local React and Pico CSS interface hosted in a Photoshop UXP WebView.
- Provider adapters for Kie.ai, Grsai, OpenAI, and Google.
- Asynchronous task queue with reload recovery and automatic Photoshop writeback.
- Prompt library and up to 200 local history records.
- Simplified Chinese and English interfaces.
- Photoshop-following, dark, and light themes.
- Provider credentials stored with UXP Secure Storage and never bundled with the plugin.

## Requirements

- Adobe Photoshop 26.0 or later.
- Adobe UXP Developer Tool for loading and packaging the plugin.
- Node.js and npm for local development.

## Development

```powershell
npm.cmd install --prefix ui-prototype
npm.cmd install --prefix uxp-plugin
npm.cmd run ui:check:i18n
npm.cmd run uxp:build
npm.cmd run uxp:smoke
npm.cmd run uxp:validate
```

After building, add `uxp-plugin/manifest.json` to Adobe UXP Developer Tool and load the plugin in Photoshop.

For UI development:

```powershell
npm.cmd run ui:dev
```

## Packaging

Create a clean release staging directory with:

```powershell
npm.cmd run uxp:package
```

The staged plugin is written to `artifacts/release/Overlayer-<version>`. Use Adobe UXP Developer Tool's **Package** action to produce the distributable `.ccx` file. Build artifacts, local research, API credentials, and user data are excluded from source control.

## Architecture

- `ui-prototype/` contains the single React/Pico UI source.
- `uxp-plugin/host/` contains the UXP bridge, Photoshop integration, task system, secure settings, and provider adapters.
- `uxp-plugin/codec/` contains the image codec build entry.
- `docs/` contains product, API, UI, and technical design notes.

Binary image data remains in the UXP host and does not cross the WebView message bridge. Selected image content is sent only to the provider chosen by the user; provider terms and privacy policies still apply.

## Author

Yiming Dong — dongyiming14@gmail.com

## License

Overlayer is released under the [MIT License](LICENSE). Third-party notices are available in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
