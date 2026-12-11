// StockBoy
// An After Effects script for managing stock footage:
//   preview precomps -> source tagging -> swap with purchased clips -> usage report
// by Nathan D. B. Pizar (nathan@pizar.net)
//
// Run via File > Scripts > Run Script File, or copy into
//   .../Scripts/ScriptUI Panels/  to make it dockable (Window menu).
//
// NOTE: ExtendScript is ES3. No Object.keys, Array.indexOf, forEach, JSON, etc.

(function (thisObj) {

    var VERSION = "0.3";
    var TAG_SEPARATOR = " - ";

    // =====================================================================
    //  PROVIDERS  (single source of truth: dropdown, detection, tag stripping)
    //  idPattern: null  -> detect provider only, no stable ID/URL
    //  url: {id} is replaced with the asset ID (patterns carried over from
    //       earlier drafts; not yet verified against the live sites)
    // =====================================================================
    var PROVIDERS = [
        { name: "Shutterstock", keys: ["shutterstock"],              idPattern: "digits",   url: "https://www.shutterstock.com/video/clip/{id}" },
        { name: "AdobeStock",   keys: ["adobestock", "adobe_stock", "adobe stock"], idPattern: "digits", url: "https://stock.adobe.com/video/{id}" },
        { name: "Pond5",        keys: ["pond5"],                     idPattern: "digits",   url: "https://www.pond5.com/stock-footage/item/{id}" },
        { name: "Alamy",        keys: ["alamy"],                     idPattern: "alnum",    url: "https://www.alamy.com/stock-video/id/{id}" },
        { name: "VideoHive",    keys: ["videohive"],                 idPattern: "digits",   url: "https://videohive.net/item/-/{id}" },
        { name: "iStockPhoto",  keys: ["istock"],                    note: "Manual lookup required (no stable public purchase URL)" },
        { name: "Getty",        keys: ["getty"],                     note: "Manual lookup required (no stable public purchase URL)" },
        { name: "Storyblocks",  keys: ["storyblocks"],               note: "Manual lookup required (subscription library)" },
        { name: "Artlist",      keys: ["artlist"],                   note: "Manual lookup required (subscription library)" },
        { name: "MotionArray",  keys: ["motionarray", "motion_array"], note: "Manual lookup required (subscription library)" },
        { name: "Envato",       keys: ["envato"],                    note: "Manual lookup required (subscription library)" },
        { name: "Artgrid",      keys: ["artgrid"],                   note: "Manual lookup required (subscription library)" },
        { name: "Filmsupply",   keys: ["filmsupply"],                note: "Manual lookup required (no stable public purchase URL)" },
        { name: "PremiumBeat",  keys: ["premiumbeat"],               note: "Manual lookup required (no stable public purchase URL)" },
        { name: "Unsplash",     keys: ["unsplash"],                  note: "Free asset (no purchase required)" }
    ];

    var AUTO_DETECT_LABEL = "-Auto-Detect from Filename-";

    // =====================================================================
    //  UI
    // =====================================================================
    var ui = buildUI(thisObj);

    ui.precompButton.onClick = precompFootage;
    ui.tagSourceButton.onClick = tagFootageSource;
    ui.replaceFootageButton.onClick = replaceFootage;
    ui.reportButton.onClick = reportFootage;

    if (ui.win instanceof Window) {
        ui.win.center();
        ui.win.show();
    } else {
        ui.win.layout.layout(true);
        ui.win.onResizing = ui.win.onResize = function () { this.layout.resize(); };
    }

    function buildUI(host) {
        var win = (host instanceof Panel)
            ? host
            : new Window("palette", "StockBoy v" + VERSION, undefined, { resizeable: true });
        win.orientation = "column";
        win.alignChildren = ["center", "top"];
        win.spacing = 10;
        win.margins = 16;

        function makeSection(title) {
            var p = win.add("panel", undefined, title);
            p.orientation = "column";
            p.alignChildren = ["left", "top"];
            p.spacing = 10;
            p.margins = 20;
            p.alignment = ["fill", "top"];
            return p;
        }

        function makeRadioRow(parent) {
            var g = parent.add("group");
            g.orientation = "row";
            g.alignChildren = ["center", "center"];
            g.spacing = 10;
            g.margins = 0;
            g.alignment = ["center", "top"];
            return g;
        }

        // 1: Precomps
        var s1 = makeSection("1:  Precompose preview footage");
        var precompButton = s1.add("button", undefined, "Create Footage Precomps");
        precompButton.alignment = ["center", "top"];
        var sizeRow = makeRadioRow(s1);
        var radioHD = sizeRow.add("radiobutton", undefined, "HD");
        radioHD.value = true;
        var radio4k = sizeRow.add("radiobutton", undefined, "4K");

        // 2: Tag source
        var s2 = makeSection("2:  Identify what site your clips are from");
        var tagSourceButton = s2.add("button", undefined, "Tag Stock Source");
        tagSourceButton.alignment = ["center", "top"];
        var names = [AUTO_DETECT_LABEL];
        for (var i = 0; i < PROVIDERS.length; i++) names.push(PROVIDERS[i].name);
        var stockSourcesList = s2.add("dropdownlist", undefined, names);
        stockSourcesList.selection = 0;
        stockSourcesList.alignment = ["center", "top"];

        // 3: Swap
        var s3 = makeSection("3:  Replace previews with purchased clips");
        var replaceFootageButton = s3.add("button", undefined, "Swap with Purchased");
        replaceFootageButton.alignment = ["center", "top"];
        var modeGroup = s3.add("group");
        modeGroup.orientation = "column";
        modeGroup.alignChildren = ["left", "top"];
        modeGroup.spacing = 4;
        modeGroup.margins = 0;
        modeGroup.alignment = ["center", "top"];
        var radioSwapFootage = modeGroup.add("radiobutton", undefined, "Footage layers (swap footage for footage)");
        var radioSwapInside = modeGroup.add("radiobutton", undefined, "Inside footage precomps (precomps stay)");
        var radioSwapPrecomp = modeGroup.add("radiobutton", undefined, "Precomps -> purchased clip");
        radioSwapInside.value = true;

        // 4: Report
        var s4 = makeSection("4:  Create a list of all utilized footage");
        var reportButton = s4.add("button", undefined, "Generate Footage Report");
        reportButton.alignment = ["center", "top"];
        var fmtRow = makeRadioRow(s4);
        var radioPlain = fmtRow.add("radiobutton", undefined, "Plain Text");
        radioPlain.value = true;
        var radioHtml = fmtRow.add("radiobutton", undefined, "HTML");

        return {
            win: win,
            precompButton: precompButton,
            radioHD: radioHD,
            radio4k: radio4k,
            tagSourceButton: tagSourceButton,
            stockSourcesList: stockSourcesList,
            replaceFootageButton: replaceFootageButton,
            radioSwapFootage: radioSwapFootage,
            radioSwapInside: radioSwapInside,
            radioSwapPrecomp: radioSwapPrecomp,
            reportButton: reportButton,
            radioPlain: radioPlain,
            radioHtml: radioHtml
        };
    }

    // =====================================================================
    //  PROJECT HELPERS
    // =====================================================================

    // True for footage backed by a real file (not solids / placeholders).
    function isFileFootage(item) {
        return item instanceof FootageItem && item.file !== null && item.file !== undefined;
    }

    // A comp made by this tool: exactly one layer, sourced from file footage.
    function isFootagePrecomp(item) {
        return item instanceof CompItem && item.numLayers === 1 &&
               item.layer(1).source && isFileFootage(item.layer(1).source);
    }

    // The footage item behind an item: itself, or the single layer of a footage precomp.
    function getUnderlyingFootage(item) {
        if (isFileFootage(item)) return item;
        if (isFootagePrecomp(item)) return item.layer(1).source;
        return null;
    }

    // project.items is flat (includes items inside folders).
    function collectProjectItems(filterFn) {
        var out = [];
        var items = app.project.items;
        for (var i = 1; i <= items.length; i++) {
            if (filterFn(items[i])) out.push(items[i]);
        }
        return out;
    }

    function findFolderByName(name) {
        var found = collectProjectItems(function (it) {
            return it instanceof FolderItem && it.name === name;
        });
        return found.length ? found[0] : null;
    }

    function getOrCreateFolder(name) {
        return findFolderByName(name) || app.project.items.addFolder(name);
    }

    function getSelectedProjectItems(filterFn) {
        return collectProjectItems(function (it) { return it.selected && filterFn(it); });
    }

    function pluralize(n, word) {
        return n + " " + word + (n === 1 ? "" : "s");
    }

    // =====================================================================
    //  DETECTION
    // =====================================================================

    function safeDecode(s) {
        try { return decodeURI(s); } catch (e) { return s; }
    }

    function longestDigitRun(s) {
        var runs = s.match(/\d+/g);
        if (!runs) return "";
        var best = "";
        for (var i = 0; i < runs.length; i++) {
            if (runs[i].length > best.length) best = runs[i];
        }
        return best;
    }

    // Returns { provider, assetId, url, note, status } or null.
    function detectStockAsset(fileName) {
        var name = safeDecode(fileName).toLowerCase();

        for (var p = 0; p < PROVIDERS.length; p++) {
            var prov = PROVIDERS[p];
            var hitKey = null;
            for (var k = 0; k < prov.keys.length; k++) {
                if (name.indexOf(prov.keys[k]) !== -1) { hitKey = prov.keys[k]; break; }
            }
            if (!hitKey) continue;

            var assetId = "";
            if (prov.idPattern === "digits") {
                assetId = longestDigitRun(name);
                if (assetId.length < 6) assetId = "";
            } else if (prov.idPattern === "alnum") {
                // Strip the provider keyword first so it can't match itself.
                var rest = name.split(hitKey).join(" ");
                var m = rest.match(/[a-z0-9]{6,}/);
                assetId = m ? m[0].toUpperCase() : "";
            }

            return {
                provider: prov.name,
                assetId: assetId,
                url: (assetId && prov.url) ? prov.url.replace("{id}", assetId) : "",
                note: prov.note || (assetId ? "" : "Provider recognised but no asset ID found in filename"),
                status: /preview|watermark/.test(name) ? "PREVIEW" : "UNKNOWN"
            };
        }
        return null;
    }

    // =====================================================================
    //  1. PRECOMPS
    // =====================================================================

    // Footage to precomp: selected in project panel -> footage in selected
    // layers of the active comp -> (confirmed) everything in the project.
    function getFootageForPrecomp() {
        var chosen = getSelectedProjectItems(isFileFootage);
        if (chosen.length) return chosen;

        var comp = app.project.activeItem;
        if (comp instanceof CompItem) {
            var layers = comp.selectedLayers;
            for (var i = 0; i < layers.length; i++) {
                if (layers[i].source && isFileFootage(layers[i].source)) chosen.push(layers[i].source);
            }
            if (chosen.length) return chosen;
        }

        var all = collectProjectItems(isFileFootage);
        if (all.length && !confirm("Nothing is selected.\n\nCreate precomps for all " + pluralize(all.length, "footage item") + " in the project?")) {
            return [];
        }
        return all;
    }

    function precompFootage() {
        if (!app.project) return;
        var footageList = getFootageForPrecomp();
        if (!footageList.length) {
            alert("No footage found to precompose.");
            return;
        }

        var resolution = ui.radioHD.value ? [1920, 1080] : [3840, 2160];
        var seen = {};      // keyed by file path, so same-named clips from different folders stay distinct
        var created = [];

        app.beginUndoGroup("Create Footage Precomps");
        try {
            var previewFolder = getOrCreateFolder("Preview Footage");
            var compsFolder = getOrCreateFolder("Footage Comps");

            for (var i = 0; i < footageList.length; i++) {
                var footage = footageList[i];
                var key = footage.file.fsName;
                if (seen[key]) continue;
                seen[key] = true;

                // Stills report duration/frameRate of 0, which addComp rejects.
                var duration = footage.duration > 0 ? footage.duration : 5;
                var frameRate = footage.frameRate > 0 ? footage.frameRate : 24;

                var precomp = app.project.items.addComp(footage.name, resolution[0], resolution[1],
                                                        footage.pixelAspect, duration, frameRate);
                var layer = precomp.layers.add(footage);

                var fit = 100 * Math.min(resolution[0] / footage.width, resolution[1] / footage.height);
                layer.transform.scale.setValue([fit, fit]);

                footage.parentFolder = previewFolder;
                precomp.parentFolder = compsFolder;
                created.push(precomp);
            }
        } finally {
            app.endUndoGroup();
        }

        // Select the new precomps in the project panel.
        var all = app.project.items;
        for (var s = 1; s <= all.length; s++) all[s].selected = false;
        for (var c = 0; c < created.length; c++) created[c].selected = true;

        alert("Created " + pluralize(created.length, "precomp") + " in the 'Footage Comps' folder.");
    }

    // =====================================================================
    //  2. TAG SOURCE
    // =====================================================================

    // Remove a provider prefix we previously added so re-tagging doesn't stack.
    function stripTag(name) {
        for (var i = 0; i < PROVIDERS.length; i++) {
            var pn = PROVIDERS[i].name;
            if (name.indexOf(pn + TAG_SEPARATOR) === 0) return name.substring(pn.length + TAG_SEPARATOR.length);
        }
        return name;
    }

    function getTaggableItems(filterSelected) {
        var test = function (it) { return getUnderlyingFootage(it) !== null; };
        return filterSelected ? getSelectedProjectItems(test) : collectProjectItems(test);
    }

    function tagItems(items, fixedProvider) {
        var tagged = 0, skipped = 0;
        app.beginUndoGroup("Tag Footage Source");
        try {
            for (var i = 0; i < items.length; i++) {
                var provider = fixedProvider;
                if (!provider) {
                    var hit = detectStockAsset(getUnderlyingFootage(items[i]).file.name);
                    provider = hit ? hit.provider : null;
                }
                if (!provider) { skipped++; continue; }
                items[i].name = provider + TAG_SEPARATOR + stripTag(items[i].name);
                tagged++;
            }
        } finally {
            app.endUndoGroup();
        }
        var msg = "Tagged " + pluralize(tagged, "item") + (fixedProvider ? " with source: " + fixedProvider : "") + ".";
        if (skipped) msg += "\n" + pluralize(skipped, "item") + " skipped (provider not recognised from filename).";
        alert(msg);
    }

    function tagFootageSource() {
        if (!app.project) return;
        var sel = ui.stockSourcesList.selection;
        var provider = (sel && sel.index > 0) ? sel.text : null; // null => auto-detect

        var items = getTaggableItems(true);
        if (items.length) {
            tagItems(items, provider);
            return;
        }

        var all = getTaggableItems(false);
        if (!all.length) {
            alert("No footage or footage precomps found in the project.");
            return;
        }
        showTagAllDialog(all, provider);
    }

    function showTagAllDialog(allItems, provider) {
        var dlg = new Window("dialog", "No Selection");
        dlg.alignChildren = ["fill", "top"];
        dlg.add("statictext", undefined, "Nothing is selected. Tag all " + pluralize(allItems.length, "item") + " in the project?");
        var row = dlg.add("group");
        row.alignment = "right";
        row.add("button", undefined, "Cancel", { name: "cancel" });
        var ok = row.add("button", undefined, "Tag All", { name: "ok" });
        ok.onClick = function () { dlg.close(1); };
        if (dlg.show() === 1) tagItems(allItems, provider);
    }

    // =====================================================================
    //  3. SWAP
    //
    //  Selection rules (button press):
    //    - Selected clips that look like purchased/final versions are the
    //      REPLACEMENTS; the placeholders are found in the project.
    //    - Selected clips that look like previews are the TARGETS; the
    //      replacements come from the "Purchased" folder (or are imported).
    //    - Nothing selected: all previews, replaced from the "Purchased" folder.
    //  Swap modes (workflows):
    //    footage  - layers using the preview footage directly (outside footage precomps)
    //    inside   - the footage layer inside each footage precomp (precomps stay)
    //    precomp  - layers using a footage precomp become the purchased clip itself
    // =====================================================================

    var PURCHASED_FOLDER = "Purchased";
    var PREVIEW_FOLDER = "Preview Footage";
    var PURCHASED_LABEL = 9; // green

    var NAME_STOP_WORDS = { preview: 1, watermark: 1, watermarked: 1, lowres: 1, proxy: 1, comp: 1, wm: 1,
                            hd: 1, fhd: 1, uhd: 1, "4k": 1, "2k": 1, video: 1, final: 1, licensed: 1,
                            purchased: 1, clean: 1 };
    var PREVIEW_WORDS = { preview: 1, watermark: 1, watermarked: 1, wm: 1, lowres: 1, proxy: 1, comp: 1 };

    function nameTokens(fileName) {
        var s = safeDecode(fileName).toLowerCase().replace(/\.[^\.]+$/, "");
        var raw = s.split(/[^a-z0-9]+/);
        var out = [];
        for (var i = 0; i < raw.length; i++) if (raw[i]) out.push(raw[i]);
        return out;
    }

    function isPreviewName(fileName) {
        var t = nameTokens(fileName);
        for (var i = 0; i < t.length; i++) if (PREVIEW_WORDS[t[i]]) return true;
        return false;
    }

    // Filename minus preview/resolution noise, so "clip_preview.mov" ~ "clip_4K.mov".
    function normalizeStem(fileName) {
        var t = nameTokens(fileName), keep = [];
        for (var i = 0; i < t.length; i++) {
            if (NAME_STOP_WORDS[t[i]] || /^\d{3,4}p$/.test(t[i])) continue;
            keep.push(t[i]);
        }
        return keep.join("_");
    }

    // Keys used to pair a preview with its purchased clip: asset ID first, filename stem second.
    function matchKeys(fileName) {
        var keys = [];
        var hit = detectStockAsset(fileName);
        if (hit && hit.assetId) keys.push("id:" + hit.provider + ":" + hit.assetId.toLowerCase());
        var stem = normalizeStem(fileName);
        if (stem) keys.push("stem:" + stem);
        return keys;
    }

    function sharedKey(a, b, prefix) {
        for (var i = 0; i < a.length; i++) {
            if (a[i].indexOf(prefix) !== 0) continue;
            for (var j = 0; j < b.length; j++) if (a[i] === b[j]) return true;
        }
        return false;
    }

    // Pair each target with exactly one replacement (matched by asset ID, else by name stem).
    // Items only need .file.name and .file.fsName.
    function matchPairs(targets, replacements) {
        var pairs = [], unmatched = [], ambiguous = [], used = {};
        var rKeys = [];
        for (var r = 0; r < replacements.length; r++) rKeys.push(matchKeys(replacements[r].file.name));

        for (var t = 0; t < targets.length; t++) {
            var tk = matchKeys(targets[t].file.name);
            var byId = [], byStem = [];
            for (var i = 0; i < replacements.length; i++) {
                if (replacements[i].file.fsName === targets[t].file.fsName) continue;
                if (sharedKey(tk, rKeys[i], "id:")) byId.push(i);
                else if (sharedKey(tk, rKeys[i], "stem:")) byStem.push(i);
            }
            var cands = byId.length ? byId : byStem;

            // several project items pointing at the same file are not a real ambiguity
            var distinct = [], seen = {};
            for (var c = 0; c < cands.length; c++) {
                var path = replacements[cands[c]].file.fsName;
                if (!seen[path]) { seen[path] = true; distinct.push(cands[c]); }
            }

            if (distinct.length === 1) {
                pairs.push({ target: targets[t], replacement: replacements[distinct[0]] });
                used[distinct[0]] = true;
            } else if (distinct.length > 1) ambiguous.push(targets[t]);
            else unmatched.push(targets[t]);
        }

        var spare = [];
        for (var u = 0; u < replacements.length; u++) if (!used[u]) spare.push(replacements[u]);
        return { pairs: pairs, unmatched: unmatched, ambiguous: ambiguous, unusedReplacements: spare };
    }

    // New scale that keeps the on-screen footprint when the source changes size.
    // effW/effH: footprint of the old source in the units the layer scale applies to.
    function computeSwapScale(oldScale, effW, effH, newW, newH) {
        var ratio = Math.min(effW / newW, effH / newH);
        var out = [oldScale[0] * ratio, oldScale[1] * ratio];
        if (oldScale.length > 2) out.push(oldScale[2]);
        return out;
    }

    function isInFolderNamed(item, name) {
        var f = item.parentFolder, lname = name.toLowerCase();
        while (f && f !== app.project.rootFolder) {
            if (f.name.toLowerCase() === lname) return true;
            f = f.parentFolder;
        }
        return false;
    }

    function isPreviewFootage(item) {
        if (isInFolderNamed(item, PURCHASED_FOLDER)) return false;
        return isPreviewName(item.file.name) || isInFolderNamed(item, PREVIEW_FOLDER);
    }

    function addSelectedFootage(item, out) {
        var i;
        if (item instanceof FolderItem) {
            for (i = 1; i <= item.items.length; i++) addSelectedFootage(item.items[i], out);
            return;
        }
        var footage = getUnderlyingFootage(item);
        if (!footage) return;
        for (i = 0; i < out.length; i++) if (out[i].id === footage.id) return;
        out.push(footage);
    }

    function getSelectedFootage() {
        var out = [], sel = app.project.selection;
        for (var i = 0; i < sel.length; i++) addSelectedFootage(sel[i], out);
        return out;
    }

    function hasMatchIn(item, pool) {
        return matchPairs([item], pool).pairs.length > 0;
    }

    function importPurchasedFiles() {
        var files = File.openDialog("Select the purchased footage files to import", "", true);
        if (!files) return [];
        if (!(files instanceof Array)) files = [files];

        var items = [];
        app.beginUndoGroup("Import Purchased Footage");
        try {
            var folder = getOrCreateFolder(PURCHASED_FOLDER);
            var existing = collectProjectItems(isFileFootage);
            for (var i = 0; i < files.length; i++) {
                var item = null;
                for (var e = 0; e < existing.length; e++) {
                    if (existing[e].file.fsName === files[i].fsName) { item = existing[e]; break; }
                }
                try {
                    if (!item) item = app.project.importFile(new ImportOptions(files[i]));
                    item.parentFolder = folder;
                    if (isFileFootage(item)) items.push(item);
                } catch (err) { /* unsupported file type: skip */ }
            }
        } finally {
            app.endUndoGroup();
        }
        return items;
    }

    // Decide which clips are targets (previews) and which are replacements (purchased).
    function resolveSwapSets() {
        var all = collectProjectItems(isFileFootage);
        var previewPool = [], purchasedPool = [], i;
        for (i = 0; i < all.length; i++) {
            if (isInFolderNamed(all[i], PURCHASED_FOLDER)) purchasedPool.push(all[i]);
            else if (isPreviewFootage(all[i])) previewPool.push(all[i]);
        }

        var selPurchased = [], selPreview = [], sel = getSelectedFootage();
        for (i = 0; i < sel.length; i++) {
            if (isInFolderNamed(sel[i], PURCHASED_FOLDER)) selPurchased.push(sel[i]);
            else if (isPreviewFootage(sel[i])) selPreview.push(sel[i]);
            else if (hasMatchIn(sel[i], previewPool)) selPurchased.push(sel[i]);   // final-looking and has a placeholder
            else selPreview.push(sel[i]);
        }

        var targets, replacements, replacementsSelected = false;
        if (selPurchased.length) {
            replacements = selPurchased;
            replacementsSelected = true;
            targets = selPreview.length ? selPreview : previewPool;
        } else if (selPreview.length) {
            targets = selPreview;
            replacements = purchasedPool;
        } else {
            targets = previewPool;
            replacements = purchasedPool;
        }

        if (!targets.length) {
            alert("No preview footage found.\n\nFootage inside a '" + PREVIEW_FOLDER + "' folder, or with 'preview' / 'watermark' in the filename, counts as a preview. " +
                  "You can also select the clips to replace.");
            return null;
        }

        if (!replacements.length) {
            if (!confirm("No clips found in a '" + PURCHASED_FOLDER + "' folder.\n\nImport your purchased files now?")) return null;
            replacements = importPurchasedFiles();
            if (!replacements.length) return null;
        }
        return { targets: targets, replacements: replacements, replacementsSelected: replacementsSelected };
    }

    function getSwapMode() {
        if (ui.radioSwapFootage.value) return "footage";
        if (ui.radioSwapPrecomp.value) return "precomp";
        return "inside";
    }

    // Index every layer in the project once: { comp, layer, srcId, inPrecomp }.
    function buildLayerIndex() {
        var layers = [], precompsByFootage = {};
        var comps = collectProjectItems(function (it) { return it instanceof CompItem; });
        for (var c = 0; c < comps.length; c++) {
            var comp = comps[c];
            var isPre = isFootagePrecomp(comp);
            if (isPre) {
                var fid = comp.layer(1).source.id;
                if (!precompsByFootage[fid]) precompsByFootage[fid] = [];
                precompsByFootage[fid].push(comp);
            }
            for (var l = 1; l <= comp.numLayers; l++) {
                var layer = comp.layer(l);
                if (layer.source) layers.push({ comp: comp, layer: layer, srcId: layer.source.id, inPrecomp: isPre });
            }
        }
        return { layers: layers, precompsByFootage: precompsByFootage };
    }

    // Layers to change for one preview clip, with the footprint needed to rescale.
    function jobsFor(mode, target, index) {
        var jobs = [], i;
        if (mode === "footage" || mode === "inside") {
            for (i = 0; i < index.layers.length; i++) {
                var e = index.layers[i];
                if (e.srcId !== target.id) continue;
                if ((mode === "inside") !== e.inPrecomp) continue;
                jobs.push({ comp: e.comp, layer: e.layer, effW: target.width, effH: target.height });
            }
        } else {
            var pres = index.precompsByFootage[target.id] || [];
            for (var p = 0; p < pres.length; p++) {
                var inner = pres[p].layer(1), s = inner.transform.scale.value;
                var effW = target.width * Math.abs(s[0]) / 100, effH = target.height * Math.abs(s[1]) / 100;
                for (i = 0; i < index.layers.length; i++) {
                    if (index.layers[i].srcId !== pres[p].id) continue;
                    jobs.push({ comp: index.layers[i].comp, layer: index.layers[i].layer, effW: effW, effH: effH });
                }
            }
        }
        return jobs;
    }

    function swapLayer(job, newSource) {
        var layer = job.layer, tr = layer.transform;
        var scaleProp = tr.scale, anchorProp = tr.anchorPoint;
        var old = layer.source;
        var oldScale = scaleProp.value, oldAnchor = anchorProp.value;
        var canScale = scaleProp.numKeys === 0 && !scaleProp.expressionEnabled;
        var canAnchor = anchorProp.numKeys === 0 && !anchorProp.expressionEnabled &&
                        Math.abs(oldAnchor[0] - old.width / 2) < 1 && Math.abs(oldAnchor[1] - old.height / 2) < 1;

        layer.replaceSource(newSource, true);

        if (canScale) scaleProp.setValue(computeSwapScale(oldScale, job.effW, job.effH, newSource.width, newSource.height));
        if (canAnchor) {
            var na = [newSource.width / 2, newSource.height / 2];
            if (oldAnchor.length > 2) na.push(oldAnchor[2]);
            anchorProp.setValue(na);
        }
        return canScale;
    }

    function shortName(item) { return safeDecode(item.file.name); }

    function replaceFootage() {
        if (!app.project) return;
        var sets = resolveSwapSets();
        if (!sets) return;

        var result = matchPairs(sets.targets, sets.replacements);

        // Nothing matched against what's in the project: maybe the purchased files aren't imported yet.
        if (!result.pairs.length && !sets.replacementsSelected &&
            confirm("None of the previews match the purchased clips in the project.\n\nImport purchased files now?")) {
            var imported = importPurchasedFiles();
            if (imported.length) result = matchPairs(sets.targets, sets.replacements.concat(imported));
        }

        // One clip vs one clip with no recognisable link: let the user pair them by hand.
        if (!result.pairs.length && sets.targets.length === 1 && sets.replacements.length === 1 &&
            sets.targets[0].file.fsName !== sets.replacements[0].file.fsName &&
            confirm("Couldn't match these automatically. Swap them anyway?\n\n" +
                    shortName(sets.targets[0]) + "  ->  " + shortName(sets.replacements[0]))) {
            result.pairs.push({ target: sets.targets[0], replacement: sets.replacements[0] });
            result.unmatched = [];
        }

        if (!result.pairs.length) {
            alert("No preview could be matched to a purchased clip.\n\nClips are paired by the asset ID in the filename, " +
                  "or by an identical name once words like 'preview' and '4K' are ignored.");
            return;
        }

        var mode = getSwapMode();
        var index = buildLayerIndex();
        var plan = [], totalJobs = 0;
        for (var i = 0; i < result.pairs.length; i++) {
            var jobs = jobsFor(mode, result.pairs[i].target, index);
            plan.push({ pair: result.pairs[i], jobs: jobs });
            totalJobs += jobs.length;
        }
        if (!totalJobs) {
            alert("Matched " + pluralize(result.pairs.length, "clip") + ", but nothing in the project uses them in the chosen swap mode.\n" +
                  "Try another mode.");
            return;
        }

        // Dry-run summary
        var modeText = { footage: "footage layers", inside: "layers inside footage precomps", precomp: "precomps (replaced by the clip itself)" }[mode];
        var msg = "Swap " + pluralize(totalJobs, "layer") + " (" + modeText + ") for " + pluralize(plan.length, "purchased clip") + "?\n\n";
        for (var m = 0; m < plan.length && m < 10; m++) {
            msg += shortName(plan[m].pair.target) + "  ->  " + shortName(plan[m].pair.replacement) + "  (" + pluralize(plan[m].jobs.length, "layer") + ")\n";
        }
        if (plan.length > 10) msg += "...and " + (plan.length - 10) + " more\n";
        if (result.unmatched.length) msg += "\n" + pluralize(result.unmatched.length, "preview") + " with no purchased match will be left alone.";
        if (result.ambiguous.length) msg += "\n" + pluralize(result.ambiguous.length, "preview") + " matched several purchased clips and will be left alone.";
        if (!confirm(msg)) return;

        // Apply
        var done = 0, failed = [], fixedByHand = 0;
        app.beginUndoGroup("Swap with Purchased");
        try {
            for (var p = 0; p < plan.length; p++) {
                var rep = plan[p].pair.replacement;
                for (var j = 0; j < plan[p].jobs.length; j++) {
                    var job = plan[p].jobs[j];
                    try {
                        if (!swapLayer(job, rep)) fixedByHand++;
                        done++;
                    } catch (err) {
                        failed.push(job.comp.name + " / " + job.layer.name + ": " + err.message);
                    }
                }
                try { rep.label = PURCHASED_LABEL; } catch (e2) { /* label is cosmetic */ }
            }
        } finally {
            app.endUndoGroup();
        }

        var out = "Swapped " + pluralize(done, "layer") + ".";
        if (fixedByHand) out += "\n" + pluralize(fixedByHand, "layer") + " have animated/expression scale and weren't resized. Check them.";
        if (failed.length) out += "\n\nFailed (" + failed.length + "):\n" + failed.slice(0, 8).join("\n");
        alert(out);
    }

    // =====================================================================
    //  4. REPORT
    // =====================================================================

    // Walk a comp and its sub-comps, collecting unique file footage (keyed by path).
    function collectUsedFootage(rootComp) {
        var found = {};
        var order = [];
        var visited = {};

        function walk(comp) {
            if (visited[comp.id]) return; // guards against comps referenced twice
            visited[comp.id] = true;
            for (var i = 1; i <= comp.numLayers; i++) {
                var src = comp.layer(i).source;
                if (!src) continue;
                if (isFileFootage(src)) {
                    var path = src.file.fsName;
                    if (!found[path]) {
                        found[path] = { file: src.file, item: src };
                        order.push(path);
                    }
                } else if (src instanceof CompItem) {
                    walk(src);
                }
            }
        }

        walk(rootComp);
        var list = [];
        for (var j = 0; j < order.length; j++) list.push(found[order[j]]);
        return list;
    }

    function buildRows(used) {
        var rows = [];
        for (var i = 0; i < used.length; i++) {
            var fileName = used[i].file.name;
            var hit = detectStockAsset(fileName);
            var licensed = isInFolderNamed(used[i].item, PURCHASED_FOLDER);
            rows.push({
                fileName: safeDecode(fileName),
                provider: hit ? hit.provider : "Unknown",
                assetId: hit ? hit.assetId : "",
                status: licensed ? "LICENSED" : (hit ? hit.status : "UNKNOWN"),
                url: hit ? hit.url : "",
                note: hit ? hit.note : "",
                path: used[i].file.fsName
            });
        }
        return rows;
    }

    function rowsToText(rows) {
        var lines = [];
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var line = r.provider + (r.assetId ? " " + r.assetId : "") + "  |  " + r.status + "  |  " + r.fileName;
            if (r.url) line += "  |  " + r.url;
            else if (r.note) line += "  |  " + r.note;
            lines.push(line);
        }
        return lines.join("\n");
    }

    function escapeHtml(s) {
        return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    function rowsToHtml(rows, compName) {
        var h = "<!DOCTYPE html>\n<html><head><meta charset=\"utf-8\"><title>StockBoy Report</title></head><body>\n";
        h += "<h2>Footage used in " + escapeHtml(compName) + "</h2>\n";
        h += "<table border=\"1\" cellpadding=\"4\" cellspacing=\"0\">\n";
        h += "<tr><th>Provider</th><th>Asset ID</th><th>Status</th><th>File</th><th>Link / Note</th></tr>\n";
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var link = r.url ? "<a href=\"" + escapeHtml(r.url) + "\">" + escapeHtml(r.url) + "</a>" : escapeHtml(r.note);
            h += "<tr><td>" + escapeHtml(r.provider) + "</td><td>" + escapeHtml(r.assetId) + "</td><td>" +
                 escapeHtml(r.status) + "</td><td>" + escapeHtml(r.fileName) + "</td><td>" + link + "</td></tr>\n";
        }
        return h + "</table>\n</body></html>\n";
    }

    function reportFootage() {
        var comp = app.project ? app.project.activeItem : null;
        if (!(comp instanceof CompItem)) {
            alert("Please open or select a composition.");
            return;
        }
        var used = collectUsedFootage(comp);
        if (!used.length) {
            alert("No footage found in this composition or its sub-comps.");
            return;
        }
        var rows = buildRows(used);
        var asHtml = ui.radioHtml.value;
        showReportWindow(asHtml ? rowsToHtml(rows, comp.name) : rowsToText(rows), rows.length, asHtml);
    }

    function copyToClipboard(text) {
        // Go through a temp file so quotes, &, | and newlines in the text can't break the shell command.
        var tmp = new File(Folder.temp.fsName + "/stockboy_clip.txt");
        try {
            tmp.encoding = "UTF-8";
            tmp.open("w");
            tmp.write(text);
            tmp.close();
            var cmd = ($.os.indexOf("Windows") !== -1)
                ? 'cmd.exe /c clip < "' + tmp.fsName + '"'
                : 'pbcopy < "' + tmp.fsName + '"';
            system.callSystem(cmd);
        } catch (e) {
            alert("Failed to copy to clipboard: " + e.message);
        } finally {
            if (tmp.exists) tmp.remove();
        }
    }

    function saveReportToFile(text, asHtml) {
        var f = File.saveDialog("Save report", asHtml ? "HTML:*.html" : "Text:*.txt");
        if (!f) return;
        f.encoding = "UTF-8";
        if (f.open("w")) {
            f.write(text);
            f.close();
            if (asHtml) f.execute();
        } else {
            alert("Couldn't write to " + f.fsName);
        }
    }

    function showReportWindow(report, count, asHtml) {
        var win = new Window("palette", "Footage Source Report", undefined, { resizeable: true });
        win.orientation = "column";
        win.alignChildren = ["fill", "top"];

        win.add("statictext", undefined, "Found " + pluralize(count, "unique footage item") + " used in this comp and its sub-comps.");

        var box = win.add("edittext", undefined, report, { multiline: true, scrollable: true });
        box.alignment = ["fill", "fill"];
        box.preferredSize = [420, 220];

        var row = win.add("group");
        row.alignment = "right";
        row.add("button", undefined, "Copy to Clipboard").onClick = function () { copyToClipboard(box.text); };
        row.add("button", undefined, "Save...").onClick = function () { saveReportToFile(box.text, asHtml); };
        row.add("button", undefined, "Close").onClick = function () { win.close(); };

        win.onResizing = win.onResize = function () { this.layout.resize(); };
        win.center();
        win.show();
    }

})(this);
