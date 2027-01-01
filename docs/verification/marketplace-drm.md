# Marketplace DRM verification

The [public listing](stores.md#current-listings) shows 1.3. The identity and Windows behavior of the Maker Console processed installer remain unverified. The [GitHub release record](releases.md#v130) identifies the original installer and its checksum. The [store record](stores.md) tracks submission and publication.

<a id="required-input"></a>

## Package identity

Follow Elgato's [DRM testing instructions](https://docs.elgato.com/streamdeck/sdk/introduction/distribution/#testing-with-drm), keeping **Publish after review** disabled for a test submission. Download the processed installer from [Maker Console](https://docs.elgato.com/maker-console/managing-products/#versions). Record the Console version ID, processing status, download time and SHA-256 separately from the original uploaded file.

## Windows execution record

1. Record the Windows, browser, Stream Deck and device versions, old plugin version, extension ID and original and processed installer hashes.
2. Back up profiles and settings. Verify the processed version launches without integrity errors, retains pairing and port on upgrade, and reconnects after restart. Check fresh pairing separately. [Settings-preserving installation](../installation.en.md#replacing-plugin-files)
3. Exercise keys and dials, including playback, artwork and saved state. Record the observed results and any redacted failure logs.

Local packager and opaque-manifest SDK fixtures cover packaging and runtime file access. Actual integrity and execution results come from the processed installer.

## Earlier evidence

The October 24, 2026 maintainer report confirmed normal operation of both then-published components. It did not identify the processed version, exact installer hash or individual DRM results. The 1.1.2 submission and the 1.1.3 listing observation also lack those details. [Maintainer report](runtime.md#official-store-components) · [1.1.3 listing observation](stores.md#public-description-correction)
