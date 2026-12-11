# StockBoy – status & plan

## What exists (`StockBoy.jsx`, v0.2)
| Step | Status |
|---|---|
| 1 Precomp (HD/4K) | Working (untested in AE) |
| 2 Tag source (manual dropdown, or auto-detect from filename) | Working (untested in AE) |
| 3 Swap with purchased | **Stub** |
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
2. **"Swap with Purchased" button** (all versions) – still a stub.
3. **Tag "Select Source Site" guard / Tag All dialog** (03) – kept; "Tag All" now confirms count.
4. `StockTrader copy.jsx` TODOs, none implemented:
   - Group report by provider
   - Flag missing purchase links
   - "Get Lucky" auto-lookup button
   - Prompt for inconclusive matches (several numbers in a filename)
   - PREVIEW / LICENSED / UNKNOWN status (only PREVIEW/UNKNOWN is knowable from a filename)
5. 03's TODO: expand the Footage Comps folder (AE scripting can't expand folders; new precomps are now selected instead).

## Open questions / risks
- Purchase URL patterns are carried over from the draft and **unverified**; Shutterstock/Adobe/Alamy formats in particular may differ.
- Original precomp step doesn't swap comp layers to the new precomps. Is that intended (precomps are just swap targets) or should layers in the active comp be replaced?
- Where do purchased files live? (drives swap design)

## Next steps
**Phase 0 – verify (small)**
- Smoke-test each button in AE with the `BeanStock/Stock Test.aep` project and a few dummy previews.
- Verify purchase URLs; fix patterns.

**Phase 1 – data model (before swap)**
- One `scanProject()` returning `[{item, footage, path, provider, assetId, status, usedIn[]}]`;
  tag, report and swap all consume it (this is the refactor, done when the shape is known).

**Phase 2 – Swap (the core feature)**
- UI: folder picker for purchased files (+ remember last folder).
- Match preview -> purchased by asset ID (filename contains same ID, ignoring "preview"/"watermark"/resolution tokens).
- Apply with `footage.replaceSource(newFile, false)` so every layer/precomp keeps its effects & keyframes.
- Handle size mismatch (re-fit scale), duration mismatch, and unmatched files (list for the user).
- Dry-run summary dialog before applying; single undo group.
- Mark swapped items LICENSED (rename or label colour) so the report can show PREVIEW vs LICENSED.

**Phase 3 – Report upgrades**
- Group by provider, flag missing links, status column from labels, CSV option.
- Ambiguity prompt when a filename has several candidate IDs.

**Phase 4 – Polish**
- Persist settings (HD/4K, report format) via `app.settings`.
- Split into modules + build step, README with install steps, version bump.
