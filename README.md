# SatSet Dock

![SatSet Dock: anchor point, layer, align, edit and timing tools in one After Effects panel](assets/thumbnail.jpg)

An After Effects panel (CEP, After Effects 25 and later) with anchor point, layer, alignment, edit and timing tools.

## Install

Download the latest `.zxp` from [Releases](../../releases) and install it with a ZXP installer.

## Updates

The dock reads `latest.json` from this repo's `main` branch once a day. It shows "Download update" in its settings when a newer version is out, and the button opens the release page.
`latest.json` is signed with the same key as the `.zxp`, and the dock only believes a notice signed with that key that links to this repo's releases.

## Making a release

The signing key stays outside the repo, in `../signing/` (or the folder named by `SATSET_SIGNING`).

1. `python3 tools/release.py 1.0.1 "What changed, one line"`
   This sets the version everywhere, builds `dist/SatSet-Dock-1.0.1.zxp` and writes `latest.json`.
2. Commit everything except `latest.json`, tag `v1.0.1` and push.
3. On GitHub, publish a release for the tag and attach the `.zxp`.
4. Commit and push `latest.json`. Docks see the update within a day.

Pushing `latest.json` before the release exists would send people to a missing page, so it goes last.

## Layout

- `extension/`: the panel as installed (`CSXS/manifest.xml`, `index.html`, `panel.js`, `jsx/host.jsx`, ...)
- `tools/release.py`: versioning, packaging and the signed update notice
- `tools/sign_zxp.py`: builds a signed `.zxp` without Adobe's ZXPSignCmd
- `tools/repo.json`: the GitHub owner and repo the dock checks
- `assets/thumbnail.html`: source of the README image; serve the repo folder and capture it at 1920×1080
