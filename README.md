# SatSet Dock

![SatSet Dock: anchor point, layer, align, edit and timing tools in one After Effects panel](assets/thumbnail.jpg)

SatSet Dock is a panel for After Effects 2025 and later. It puts the layer jobs that usually take a trip through menus, like moving an anchor point, precomposing, aligning or splitting text, on single buttons.

## What's in the dock

The dock is a stack of cards. Drag them into the order you like, remove the ones you don't use, and add them back, all from Edit layout.

**Anchor Point.** Nine buttons move the anchor point of the selected layers to a corner, an edge or the centre. Shift-click also aligns the layer to the comp; Option-click (Alt on Windows) aligns it to the selection.

**Layer.**
- Precomp nests the selection in a new comp, and Uncomp unpacks a precomp into the current comp.
- Duplicate Comp copies a comp with every comp inside it, as many times as you ask. Main, Intro and Logo become Main 01, Intro 01 and Logo 01, and editing one set leaves the others alone.
- To Shape turns text or vector layers into shape layers.
- Null parents the selection to a new null at the playhead.
- Crop Comp trims a precomp to its content.
- Resize Comp switches the comp to 16:9, 9:16 or 1:1, and can undo the last resize.
- Object Along Path moves a layer along a path drawn with the Pen tool.
- Solid colour recolours the selected solids with the system colour picker.

**Align.** Align layers to the comp or to the selection: left, centre or right, and top, centre or bottom. Distribute spaces layers evenly by their edges or centres.

**Edit.** Flip layers horizontally or vertically, swap fill and stroke on text and shape layers, and select every layer that matches the first one you picked. Split a text layer into one layer per character, word or line.

**Timing.** Sequence staggers the selected layers by a set number of frames, bottom to top, top to bottom or in random order, and can move several layers per step. Arrange starts the selected layers at the playhead.

**More tools.** Paste Image adds the image on your clipboard as a layer. Screenshot saves the current frame as a PNG. Each one saves into a folder you choose.

The top bar shows how much disk cache After Effects is using and clears it with one click. Settings turns tooltips, sounds and the icon glow on or off and checks for updates.

## Install

1. Download `SatSet-Dock-<version>.zip` from [Releases](../../releases), or from the [`dist`](dist) folder, and unzip it.
2. Quit After Effects.
3. Copy the `com.satset.dock` folder into the Adobe extensions folder, replacing any older copy:
   - macOS: `~/Library/Application Support/Adobe/CEP/extensions/`
   - Windows: `%APPDATA%\Adobe\CEP\extensions\`
4. Open After Effects and choose Window › Extensions › SatSet Dock.

The folder is signed, so After Effects loads it without debug mode. `INSTALL.txt` in the zip repeats these steps.

## Updates

The dock reads `latest.json` from this repo's `main` branch once a day. When a newer version is out, a banner shows the notes from the latest GitHub release. Download update fetches the zip, installs it and restarts the dock. This needs "Allow Scripts to Write Files and Access Network" turned on in After Effects.
Version 1.0.1 and older open the release page instead, so install 1.0.2 by hand once.
`latest.json` is signed with the same key as the extension, and the dock only installs a zip whose hash matches that notice.

## Making a release

The signing key stays outside the repo, in `../signing/` (or the folder named by `SATSET_SIGNING`).

1. `python3 tools/release.py 1.0.1 "What changed, one line"`
   This sets the version everywhere, builds `dist/SatSet-Dock-1.0.1.zip` and writes `latest.json`.
2. Delete the previous `.zip` from `dist/`, commit everything except `latest.json`, tag `v1.0.1` and push.
3. On GitHub, publish a release for the tag, name it `v1.0.1` and attach the `.zip`. Its notes appear in the dock's banner.
4. Commit and push `latest.json`. Docks see the update within a day.

Pushing `latest.json` before the release exists would send people to a missing page, so it goes last.

## Layout

- `extension/`: the panel as installed (`CSXS/manifest.xml`, `index.html`, `panel.js`, `jsx/host.jsx`, ...)
- `tools/release.py`: versioning, packaging and the signed update notice
- `tools/sign_zxp.py`: signs the extension without Adobe's ZXPSignCmd
- `tools/INSTALL.txt`: the install steps packed into each `.zip`
- `tools/repo.json`: the GitHub owner and repo the dock checks
- `assets/thumbnail.html`: source of the README image; serve the repo folder and capture it at 1920×1080
