# Valheim Build Inspector

A standalone, **100% client-side** 3D viewer and analyzer for Valheim `.rewind` (SearsCatalog / Comfy / Infinity Hammer ZDO snapshots) and `.blueprint` (PlanBuild) files.

**Zero backend. Zero uploads.** Every byte is parsed locally inside your browser — your builds never leave your device.

## What You Can Do

- **Drag & drop any `.rewind` or `.blueprint` file** — including extensionless `.rewind` snapshots, or multiple builds at once into the Multi-Build Tray.
- **Inspect in 3D with Valheim-native coordinates** — left-handed Unity/Valheim basis (`+X` East, `+Y` Up, `+Z` North) with an interactive `E / Y / N` compass gizmo:
  - **Left-drag**: orbit around the build
  - **Right-drag / Shift-drag / Middle-drag**: pan & move the rotation pivot
  - **Double-click a piece**: snap the orbit pivot directly to that piece
  - **Scroll**: zoom · **Arrow keys / `R` / `Esc`**: keyboard orbit & reset
- **Auto-detect Ground vs. Sky-Dungeon elevation bands** — switch cleanly between ground structures and high-altitude sky builds (`Y > 500m`), plus drag the **Floor Slice** slider or click any elevation histogram bar to peel roofs and upper stories away.
- **4-Quadrant Build Snapshot**:
  - **Q1 Composition Spectrum** — clickable category bands that highlight directly in 3D
  - **Q2 Elevation & Floor Profile** — clickable height histogram
  - **Q3 Mobs, HP & Event Rules** — creature counts, total HP, and clickable 3D rule checks (pickables, gold-dropping mobs, peak zone density)
  - **Q4 Material Tier Value & Health** — peak pieces per 64×64m zone, light emitters, containers, and FPS risk
- **Client-Side Exports**:
  - **Google Sheets / Excel** — one-click TSV summary row, full piece table, multi-build comparison TSV, and `.csv` download
  - **AI Agent Review Prompt** — structured Markdown summary ready for ChatGPT, Claude, or Gemini
  - **PlanBuild `.blueprint`, Discord Summary, Spatial Anchor JSON, & Spectrum Poster PNG**

## Valheim 1.0.32 (Deep North) & Modded Prefabs

The viewer ships with a compact built-in `prefabs.json` lookup table (`3,458` vanilla prefab hashes) so vanilla `.rewind` files resolve immediately offline.

If your build includes **Valheim 1.0.32 (*Deep North*)** pieces or **modded prefabs**, install the optional companion mod **`BuildInspectorBridge`** from [Thunderstore (`djcdevelopment`)](https://thunderstore.io/c/valheim/p/djcdevelopment/) to dump your live client's `comfy-prefab-dump/v1` JSON, then simply drag and drop that `.json` file onto the viewer. The new hashes merge in memory locally and immediately re-parse your loaded build.

## Local Preview & GitHub Pages

No build step or bundler required — serve the repository root with any static HTTP server:

```bash
python3 -m http.server 8080
```

Push to `main` to deploy automatically via `.github/workflows/pages.yml`.
