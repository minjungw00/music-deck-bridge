# Rebuild Music Deck Bridge for Firefox

Use an empty directory on Linux with Node.js 24, npm 11 and Python 3.10 or newer.
Python uses only the standard library. Extract the source archive and run these
commands next to this README.

```sh
npm ci
npm run build-for-amo
```

The upload ZIP is in `dist/amo/`. Compare the extracted files with the submitted
extension. The package version in the npm script sets the Firefox manifest
version. The version in package.json identifies the product and is used for
the local Stream Deck connection.

The shared browser sources live in `chrome-extension/`. The build uses esbuild
to bundle the player entry point and metadata reader. The Python packager selects
the extension files, converts the Chromium manifest and background worker for
Firefox, sets the Firefox desktop minimum to 142 and writes the ZIP.
No signing credentials, browser or Stream Deck installation are needed to build.

To test standalone controls, grant access to music.youtube.com, open YouTube
Music, select a playable track and use the toolbar popup. The optional Windows
companion connects over loopback on port 17864 by default.
