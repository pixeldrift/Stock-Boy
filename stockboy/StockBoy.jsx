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

    var VERSION = "0.2";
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
    //  3. SWAP  (not implemented yet)
    // =====================================================================

    function replaceFootage() {
        alert("Swap with Purchased isn't built yet.\nSee PLAN.md, Phase 2.");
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
            rows.push({
                fileName: safeDecode(fileName),
                provider: hit ? hit.provider : "Unknown",
                assetId: hit ? hit.assetId : "",
                status: hit ? hit.status : "UNKNOWN",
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
