# StockBoy – status & plan

## What exists (`StockBoy.jsx`, v0.8)
| Step | Status |
|---|---|
| 1 Precomp (HD/4K) | Working (untested in AE) |
| 2 Tag source (manual dropdown, or auto-detect from filename) | Working (untested in AE) |
| 3 Swap with purchased (3 workflow modes) | Implemented in v0.3 (untested in AE) |
| 4 Report (plain text / HTML, copy, save) | Working (untested in AE) |

Nothing has been run inside After Effects yet — only syntax-checked and the
filename-detection logic tested in Node. **First task: smoke-test in AE.**

## Bugs fixed vs. the BeanStock drafts
- `Object.keys` doesn't exist in ExtendScript (precomp alert would throw) → counter array.
- Folders only created when `i == 0` → get-or-create up front (also reuses existing folders).
- Duplicate detection by name → by file path.
- Stills (duration/fps 0) crashed `addComp` → defaults.
- Implicit globals (`item = ...`) → `var`.
- Tag format unified to `Provider - name`; re-tagging strips the old prefix instead of stacking.
- Tag counts now reflect what was actually tagged; unrecognised items are reported as skipped.
- Dropdown selection of `null` no longer errors.
- Clipboard: wrote via temp file; quotes / `&` / `|` in names no longer break the shell command.
- Report count was off by one (trailing newline); precomp layers' file-less sources (solids) ignored.
- Recursive report walk guards against revisiting a comp.
- Window shown twice; title mismatch ("StockSwapper").
- Dockable: runs as a panel from `ScriptUI Panels/`, falls back to a palette.

## UI features that had no code (found across all versions)
1. **HTML report radio** (03) – was dead; now implemented.
2. **"Swap with Purchased" button** (all versions) – implemented in v0.3, see below.
3. **Tag "Select Source Site" guard / Tag All dialog** (03) – kept; "Tag All" now confirms count.
4. `StockTrader copy.jsx` TODOs, none implemented:
   - Group report by provider
   - Flag missing purchase links
   - "Get Lucky" auto-lookup button
   - Prompt for inconclusive matches (several numbers in a filename)
   - PREVIEW / LICENSED / UNKNOWN status (only PREVIEW/UNKNOWN is knowable from a filename)
5. 03's TODO: expand the Footage Comps folder (AE scripting can't expand folders; new precomps are now selected instead).

## Links (v0.5)
Each report row gets a link plus a confidence label, best first:
1. **metadata** - a provider URL found inside the clip's embedded XMP (read-only, via AdobeXMPScript). Also supplies provider, asset ID and title when the filename is generic.
2. **direct** - built from the asset ID. Only Shutterstock (`/video/clip-{id}`) is backed by the site's own API docs. **direct?** = pattern is a guess (Pond5, VideoHive).
3. **search** - the site's search URL with the asset ID, or title/filename keywords if there's no ID (Adobe Stock, Alamy, iStock, Getty, Storyblocks, Pond5).
4. **web search** - a Google `site:` search, for providers with no known search URL (Artlist, MotionArray, Envato, Artgrid, Filmsupply, PremiumBeat).
"Open Links" button in the report window opens them all in the browser (asks first if more than 5). URLs from metadata are validated before they touch the shell.
Everything is driven by the `PROVIDERS` table, so correcting a pattern is a one-line change.
**Not verified:** every site returned HTTP 403 to automated requests from the dev environment, so no pattern except Shutterstock's has been confirmed. Needs a manual pass in a browser.
Metadata caveats: only XMP is read (not MP4 atoms/EXIF-style tags); many preview files carry none, and some containers can't be opened by XMPFile. Worth checking what real previews from each site contain; that decides how much more to build on it.
Ideas: official APIs (Shutterstock and Adobe Stock both have search-by-ID APIs, needing the user's own key), a "fetch exact link" pass using them, filename-pattern table per provider once real preview names are collected.

## Open questions / risks
- Purchase URL patterns are carried over from the draft and **unverified**; Shutterstock/Adobe/Alamy formats in particular may differ.
- Original precomp step doesn't swap comp layers to the new precomps. Is that intended (precomps are just swap targets) or should layers in the active comp be replaced?
- Where do purchased files live? (drives swap design)

## Next steps
**Phase 0 – verify (small)**
- Smoke-test each button in AE with the `BeanStock/Stock Test.aep` project and a few dummy previews.
- **Verify purchase URLs** (see Links below): click-test one real clip per provider and fix the table at the top of `StockBoy.jsx`.

**Phase 1 – data model (before swap)**
- One `scanProject()` returning `[{item, footage, path, provider, assetId, status, usedIn[]}]`;
  tag, report and swap all consume it (this is the refactor, done when the shape is known).

**Phase 2 – Swap (built in v0.3, needs AE testing)**
Selection rules:
- Selected clips that look purchased (in a `Purchased` folder, or non-preview names that match a preview in the project) = the replacements; placeholders are found in the project.
- Selected clips that look like previews (`Preview Footage` folder, or `preview`/`watermark`/`wm`/`comp`/`proxy` in the filename) = the targets; replacements come from the `Purchased` folder.
- Nothing selected = all previews, replaced from the `Purchased` folder.
- No `Purchased` folder, or nothing matches: asks to import files (file picker -> `Purchased` folder).
- One selected clip vs one selected clip with no recognisable link: offers a manual pair.
Matching: asset ID (provider + ID) first, then filename stem ignoring preview/resolution words. Several different purchased files for one preview = ambiguous, skipped and reported.
Workflow modes (radio buttons):
- Footage layers: layers using preview footage directly (outside footage precomps).
- Inside footage precomps: swap the footage layer in each precomp; precomps stay (default).
- Precomps -> purchased clip: layers using a footage precomp become the clip itself; scale and anchor are recalculated.
Uses `layer.replaceSource`, so effects/keyframes survive. Dry-run summary before applying, one undo group, purchased clips labelled green, report marks anything in `Purchased` as LICENSED. Layers with animated or expression scale are swapped but not resized, and reported.
Resolution-change handling (v0.4, on by default, three checkboxes):
- **Keep on-screen size:** compares old vs new pixel size (k) and divides layer scale by k, keyframes included (half-size preview at 200% -> 250% becomes 100% -> 125% on the full-size clip). Anchor point is remapped the same way.
- **Re-fit masks:** mask paths (and tangents), feather and expansion are remapped into the new source's pixels, keyframes included, relative to the source centre so they stay aligned even if the aspect ratio differs. Works on old-style comps with no precomp.
- **Scale effect sizes** (off by default, always reported): Drop Shadow, Gaussian/Box Blur, Glow, Directional Blur, Bevel Alpha, Stroke, Unsharp Mask pixel values are multiplied by k. Effects that depend on layer size but aren't auto-fixed (Mosaic, Fractal Noise, Turbulent Displace, Lens Flare) are flagged.
- Dry-run summary says how many layers have masks, effects or scale keyframes; afterwards a notes window lists every layer that needs a manual look (expressions on scale/anchor/masks are skipped, not guessed at).
Known gaps: effect property names are matched by English display name (other AE languages won't auto-fix); effect point params, layer styles, expressions that use `sourceRectAtTime`, and track-matte layers aren't adjusted; layer position is assumed to already be right on screen.

Swap back (v0.6, selection-driven since v0.8, no confirmation because the swap record says exactly what was swapped): "Swap Back to Previews" reverts the selection. Select purchased clips to revert them, previews to revert every purchased clip that replaced them, or nothing to revert everything in the `Purchased` folder. It uses the same mode radios and rescale/mask/effect options, so a round trip returns scale to its original values. Each swap writes a line `StockBoy preview=<path>` to the purchased item's project comment, so the record survives save/reopen; without one it falls back to filename matching. In precomp mode the layers go back to the footage precomp. Previews no longer in the project are skipped and listed (re-importing them automatically is a possible follow-up). Swap and swap-back share one dry-run/apply path (`executePlan`) and are each a single undo step.
Duration/timing checks (v0.6, in the dry-run summary and the post-swap notes): purchased clip shorter than the source range the layer plays (accounts for layer start, trim and stretch) is a WARNING with the number of seconds missing; duration differing by more than 10% (different cut or speed); frame-rate mismatch; time remapping on (checked by eye, not computed). Stills are skipped. Clips that are longer are not extended or trimmed automatically.

"Preview results first" (v0.7, checkbox in the swap section, on by default): before any swap (not swap back), a dialog lists every proposed pair as `current clip -> replacement` with a thumbnail, filename, resolution and duration for each side, how it was matched (asset ID or filename), and a checkbox (ticked by default). Five pairs per page, Select All / Select None, Swap (or Swap Back) and Cancel. Only ticked pairs go ahead. Because the dialog is the confirmation, the old text confirmation is skipped; the only remaining prompt is a "clip shorter than the layer needs" warning. Turn the checkbox off to get the old text summary instead.
Thumbnails come from rendering one frame of each clip in a throwaway 192x108 comp with `CompItem.saveFrameToPng` (newer AE versions only); if that isn't available, or a clip can't be rendered, the row shows "no preview" and everything else still works. Thumbnails are built for the first 30 pairs. The temporary comps are removed and leave one entry in the undo history.
Untested in AE: the thumbnail rendering and real ScriptUI layout (the paging and checkbox logic was exercised against a mock).

Still to do for swap: per-pair manual override for ambiguous matches, folder-import option (whole folder, not just files), settings memory.

**Phase 3 – Report upgrades**
- Group by provider, flag missing links, status column from labels, CSV option.
- Ambiguity prompt when a filename has several candidate IDs.

**Phase 4 – Polish**
- Persist settings (HD/4K, report format) via `app.settings`.
- Split into modules + build step, README with install steps, version bump.
