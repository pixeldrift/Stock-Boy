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

    var VERSION = "0.8";
    var TAG_SEPARATOR = " - ";

    // =====================================================================
    //  PROVIDERS  (single source of truth: dropdown, detection, tag stripping, links)
    //
    //  keys       lowercase fragments that identify the provider in a filename
    //  idPattern  "digits" (longest digit run, 6+) | "alnum" | none
    //  direct     URL straight to the item; {id} = asset ID
    //  directOk   true only where the pattern is backed by the site's own docs
    //  search     site search URL; {q} = asset ID or keywords (URL-encoded)
    //  domain     fallback: a web search restricted to this site
    //  hosts      hostnames recognised when found inside embedded metadata
    //
    //  Link confidence shown in reports: metadata > direct > direct? (unverified)
    //  > search > web search.  Fix a pattern here and every report picks it up.
    // =====================================================================
    var PROVIDERS = [
        { name: "Shutterstock", keys: ["shutterstock"], idPattern: "digits", hosts: ["shutterstock.com"], domain: "shutterstock.com",
          direct: "https://www.shutterstock.com/video/clip-{id}", directOk: true,
          search: "https://www.shutterstock.com/video/search/{q}" },
        { name: "AdobeStock", keys: ["adobestock", "adobe_stock", "adobe stock"], idPattern: "digits", hosts: ["stock.adobe.com"], domain: "stock.adobe.com",
          search: "https://stock.adobe.com/search?k={q}" },
        { name: "Pond5", keys: ["pond5"], idPattern: "digits", hosts: ["pond5.com"], domain: "pond5.com",
          direct: "https://www.pond5.com/stock-footage/item/{id}",
          search: "https://www.pond5.com/search?kw={q}" },
        { name: "Alamy", keys: ["alamy"], idPattern: "alnum", hosts: ["alamy.com"], domain: "alamy.com",
          search: "https://www.alamy.com/search.html?qt={q}" },
        { name: "VideoHive", keys: ["videohive"], idPattern: "digits", hosts: ["videohive.net"], domain: "videohive.net",
          direct: "https://videohive.net/item/-/{id}" },
        { name: "iStockPhoto", keys: ["istock"], idPattern: "digits", hosts: ["istockphoto.com"], domain: "istockphoto.com",
          search: "https://www.istockphoto.com/search/2/film?phrase={q}" },
        { name: "Getty", keys: ["gettyimages", "getty"], idPattern: "digits", hosts: ["gettyimages.com"], domain: "gettyimages.com",
          search: "https://www.gettyimages.com/search/2/film?phrase={q}" },
        { name: "Storyblocks", keys: ["storyblocks", "sbv-"], idPattern: "digits", hosts: ["storyblocks.com"], domain: "storyblocks.com",
          search: "https://www.storyblocks.com/video/search/{q}" },
        { name: "Artlist", keys: ["artlist"], hosts: ["artlist.io"], domain: "artlist.io" },
        { name: "MotionArray", keys: ["motionarray", "motion_array"], hosts: ["motionarray.com"], domain: "motionarray.com" },
        { name: "Envato", keys: ["envato"], hosts: ["elements.envato.com", "envato.com"], domain: "elements.envato.com" },
        { name: "Artgrid", keys: ["artgrid"], hosts: ["artgrid.io"], domain: "artgrid.io" },
        { name: "Filmsupply", keys: ["filmsupply"], hosts: ["filmsupply.com"], domain: "filmsupply.com" },
        { name: "PremiumBeat", keys: ["premiumbeat"], hosts: ["premiumbeat.com"], domain: "premiumbeat.com" },
        { name: "Unsplash", keys: ["unsplash"], hosts: ["unsplash.com"], note: "Free asset (no purchase required)" }
    ];

    var AUTO_DETECT_LABEL = "-Auto-Detect from Filename-";

    // =====================================================================
    //  UI
    // =====================================================================
    var ui = buildUI(thisObj);

    ui.precompButton.onClick = precompFootage;
    ui.tagSourceButton.onClick = tagFootageSource;
    ui.replaceFootageButton.onClick = replaceFootage;
    ui.swapBackButton.onClick = swapBackToPreviews;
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
        var optRescale = s3.add("checkbox", undefined, "Keep on-screen size (rescale to match new clip)");
        optRescale.value = true;
        var optMasks = s3.add("checkbox", undefined, "Re-fit masks to the new clip");
        optMasks.value = true;
        var optEffects = s3.add("checkbox", undefined, "Scale effect sizes (shadow, blur, glow...)");
        optEffects.value = false;
        var optPreview = s3.add("checkbox", undefined, "Preview results first");
        optPreview.value = true;
        var swapBackButton = s3.add("button", undefined, "Swap Back to Previews");
        swapBackButton.alignment = ["center", "top"];
        optRescale.onClick = function () { optMasks.enabled = optEffects.enabled = optRescale.value; };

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
            swapBackButton: swapBackButton,
            radioSwapFootage: radioSwapFootage,
            radioSwapInside: radioSwapInside,
            radioSwapPrecomp: radioSwapPrecomp,
            optPreview: optPreview,
            optRescale: optRescale,
            optMasks: optMasks,
            optEffects: optEffects,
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
                url: "",
                linkKind: "",
                note: prov.note || "",
                status: /preview|watermark/.test(name) ? "PREVIEW" : "UNKNOWN"
            };
        }
        return null;
    }

    // =====================================================================
    //  LINKS + EMBEDDED METADATA
    //  resolveAsset(file) = filename detection, then XMP metadata when the
    //  filename isn't enough, then a purchase link with a confidence label.
    // =====================================================================

    function providerByName(name) {
        for (var i = 0; i < PROVIDERS.length; i++) if (PROVIDERS[i].name === name) return PROVIDERS[i];
        return null;
    }

    function providerByHost(url) {
        var m = url.match(/^https?:\/\/([^\/:?#]+)/i);
        if (!m) return null;
        var host = m[1].toLowerCase();
        for (var i = 0; i < PROVIDERS.length; i++) {
            for (var h = 0; h < PROVIDERS[i].hosts.length; h++) {
                var want = PROVIDERS[i].hosts[h];
                if (host === want || host.length > want.length && host.substring(host.length - want.length - 1) === "." + want) return PROVIDERS[i];
            }
        }
        return null;
    }

    // URLs get handed to the OS shell to open, so only accept plain, boring ones.
    function safeUrl(u) {
        return /^https?:\/\/[A-Za-z0-9\-._~:\/?#@=+,%&]+$/.test(u) ? u : "";
    }

    function decodeEntities(s) {
        return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'");
    }

    // Pull whatever is useful out of an XMP packet's text: a provider URL, provider name, asset ID, title.
    function parseMetadataText(text) {
        var out = { url: "", provider: "", assetId: "", title: "" };
        if (!text) return out;

        var urls = text.match(/https?:\/\/[^\s"'<>\]\)]+/g) || [];
        for (var i = 0; i < urls.length; i++) {
            var u = safeUrl(decodeEntities(urls[i]));
            var pv = u ? providerByHost(u) : null;
            if (pv) { out.url = u; out.provider = pv.name; break; }
        }

        var lower = text.toLowerCase();
        if (!out.provider) {
            for (var p = 0; p < PROVIDERS.length && !out.provider; p++) {
                for (var k = 0; k < PROVIDERS[p].keys.length; k++) {
                    if (lower.indexOf(PROVIDERS[p].keys[k]) !== -1) { out.provider = PROVIDERS[p].name; break; }
                }
            }
        }

        var idm = text.match(/(?:asset|clip|item|media|file|footage)[ _\-]?(?:id|number|no)["'>:=\s]+(\d{6,})/i);
        if (idm) out.assetId = idm[1];
        else if (out.url) out.assetId = longestDigitRun(out.url).length >= 6 ? longestDigitRun(out.url) : "";

        var tm = text.match(/<dc:title>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/);
        if (tm) out.title = decodeEntities(tm[1]).replace(/^\s+|\s+$/g, "");
        return out;
    }

    var xmpState = null; // null = not tried, true/false after loading the library

    function xmpAvailable() {
        if (xmpState !== null) return xmpState;
        try {
            if (typeof ExternalObject.AdobeXMPScript === "undefined") ExternalObject.AdobeXMPScript = new ExternalObject("lib:AdobeXMPScript");
            xmpState = true;
        } catch (e) { xmpState = false; }
        return xmpState;
    }

    // Read-only; returns parsed metadata or null if the file has none / can't be opened.
    function readMetadata(file) {
        if (!xmpAvailable()) return null;
        var xf = null, packet = "";
        try {
            xf = new XMPFile(file.fsName, XMPConstants.UNKNOWN, XMPConstants.OPEN_FOR_READ);
            var xmp = xf.getXMP();
            if (xmp) packet = xmp.serialize();
        } catch (e) {
            packet = "";
        }
        try { if (xf) xf.closeFile(); } catch (e2) { /* nothing to close */ }
        return packet ? parseMetadataText(packet) : null;
    }

    function searchQuery(asset, meta, fileName, prov) {
        if (asset.assetId) return asset.assetId;
        if (meta && meta.title) return meta.title;
        var t = nameTokens(fileName), keep = [];
        for (var i = 0; i < t.length; i++) {
            if (NAME_STOP_WORDS[t[i]] || /^\d{3,4}p$/.test(t[i])) continue;
            if (prov && contains(prov.keys, t[i])) continue;
            keep.push(t[i]);
        }
        return keep.join(" ");
    }

    function attachLink(asset, meta, fileName) {
        var prov = providerByName(asset.provider);
        if (meta && meta.url && (!prov || providerByHost(meta.url) === prov)) {
            asset.url = meta.url;
            asset.linkKind = "metadata";
            return asset;
        }
        if (!prov) return asset;
        if (asset.assetId && prov.direct) {
            asset.url = prov.direct.replace("{id}", asset.assetId);
            asset.linkKind = prov.directOk ? "direct" : "direct?";
            return asset;
        }
        var q = searchQuery(asset, meta, fileName, prov);
        if (!q) return asset;
        if (prov.search) {
            asset.url = prov.search.replace("{q}", encodeURIComponent(q));
            asset.linkKind = "search";
        } else if (prov.domain) {
            asset.url = "https://www.google.com/search?q=" + encodeURIComponent("site:" + prov.domain + " " + q);
            asset.linkKind = "web search";
        }
        return asset;
    }

    var assetCache = {};

    // Full lookup for one file. Cached per path; metadata is only read when the filename isn't conclusive.
    function resolveAsset(file) {
        var key = file.fsName;
        if (assetCache[key]) return assetCache[key];

        var asset = detectStockAsset(file.name);
        var meta = null;
        if (!asset || !asset.assetId) meta = readMetadata(file);

        if (meta && (meta.provider || meta.url)) {
            if (!asset) {
                asset = { provider: meta.provider || "Unknown", assetId: "", url: "", linkKind: "", note: "",
                          status: isPreviewName(file.name) ? "PREVIEW" : "UNKNOWN" };
            }
            if (!asset.assetId && meta.assetId) asset.assetId = meta.assetId;
            if (asset.provider === "Unknown" && meta.provider) asset.provider = meta.provider;
        }
        if (asset) {
            attachLink(asset, meta, file.name);
            if (!asset.url && !asset.note) asset.note = "Provider recognised but no link could be built (no ID in filename or metadata)";
            asset.fromMetadata = !!(meta && (meta.provider || meta.url));
        }
        assetCache[key] = asset;
        return asset;
    }

    // Open a URL in the default browser (validated: it goes through the shell).
    function openUrl(url) {
        var u = safeUrl(url);
        if (!u) return false;
        try {
            system.callSystem(($.os.indexOf("Windows") !== -1) ? 'cmd.exe /c start "" "' + u + '"' : 'open "' + u + '"');
            return true;
        } catch (e) { return false; }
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
                    var hit = resolveAsset(getUnderlyingFootage(items[i]).file);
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
                pairs.push({ target: targets[t], replacement: replacements[distinct[0]], via: byId.length ? "asset ID" : "filename" });
                used[distinct[0]] = true;
            } else if (distinct.length > 1) ambiguous.push(targets[t]);
            else unmatched.push(targets[t]);
        }

        var spare = [];
        for (var u = 0; u < replacements.length; u++) if (!used[u]) spare.push(replacements[u]);
        return { pairs: pairs, unmatched: unmatched, ambiguous: ambiguous, unusedReplacements: spare };
    }

    // ---- Resolution-change math (pure functions) -------------------------
    // Swapping a source for one of a different size: k = how much bigger the new
    // source's pixels are than the old one's, for the same on-screen footprint.
    //   effW/effH: footprint of the old source (in the units the layer scale applies to)
    // Layer scale is multiplied by 1/k; anything measured in layer pixels
    // (anchor, masks, effect sizes) is multiplied by k.
    function computeFactor(effW, effH, newW, newH) {
        return Math.max(newW / effW, newH / effH);
    }

    // Map a layer-space point (or [x, y, z]) from the old source's pixels to the new one's.
    function mapPoint(v, oldC, newC, k) {
        var out = [(v[0] - oldC[0]) * k + newC[0], (v[1] - oldC[1]) * k + newC[1]];
        if (v.length > 2) out.push(v[2] * k);
        return out;
    }

    function scaleValue(v, k) {
        if (typeof v === "number") return v * k;
        var out = [];
        for (var i = 0; i < v.length; i++) out.push(v[i] * k);
        return out;
    }

    // Plain-data version of a mask path, remapped for the new source.
    function mapShapeData(sh, k, oldC, newC) {
        var d = { vertices: [], inTangents: [], outTangents: [], closed: sh.closed };
        for (var i = 0; i < sh.vertices.length; i++) {
            d.vertices.push(mapPoint(sh.vertices[i], oldC, newC, k));
            d.inTangents.push(scaleValue(sh.inTangents[i], k));     // tangents are offsets: scale only
            d.outTangents.push(scaleValue(sh.outTangents[i], k));
        }
        return d;
    }

    function buildShape(d, src) {
        var sh = new Shape();
        sh.vertices = d.vertices;
        sh.inTangents = d.inTangents;
        sh.outTangents = d.outTangents;
        sh.closed = d.closed;
        // variable-width mask feather points (AE 2022+); radii are in pixels
        try {
            if (src.featherSegLocs && src.featherSegLocs.length) {
                sh.featherSegLocs = src.featherSegLocs;
                sh.featherRelSegLocs = src.featherRelSegLocs;
                sh.featherRadii = scaleValue(src.featherRadii, d.k);
                sh.featherInterps = src.featherInterps;
                sh.featherTensions = src.featherTensions;
                sh.featherTypes = src.featherTypes;
                sh.featherRelCornerAngles = src.featherRelCornerAngles;
            }
        } catch (e) { /* older AE: no variable feather */ }
        return sh;
    }

    // Apply fn to a property's value, or to every keyframe value. False if an expression drives it.
    function mapProp(prop, fn) {
        if (!prop) return true;
        if (prop.expressionEnabled) return false;
        if (prop.numKeys > 0) {
            for (var i = 1; i <= prop.numKeys; i++) prop.setValueAtKey(i, fn(prop.keyValue(i)));
        } else {
            prop.setValue(fn(prop.value));
        }
        return true;
    }

    function round2(n) { return Math.round(n * 100) / 100; }

    function contains(arr, x) {
        for (var i = 0; i < arr.length; i++) if (arr[i] === x) return true;
        return false;
    }

    // Effects whose pixel-based values are measured in layer pixels (so they look different
    // when the layer's resolution changes). Property names are the English display names.
    var SIZE_FIX = {
        "ADBE Drop Shadow":      ["Distance", "Softness"],
        "ADBE Gaussian Blur 2":  ["Blurriness"],
        "ADBE Box Blur2":        ["Blur Radius"],
        "ADBE Glo2":             ["Glow Radius"],
        "ADBE Motion Blur":      ["Blur Length"],
        "ADBE Bevel Alpha":      ["Edge Thickness"],
        "ADBE Stroke":           ["Brush Size"],
        "ADBE Unsharp Mask2":    ["Radius"]
    };
    var SIZE_WARN = { "ADBE Mosaic": 1, "ADBE Fractal Noise": 1, "ADBE Turbulent Displace": 1, "ADBE Lens Flare": 1 };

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

    // Layers to change when `replacement` takes the place of preview `target`, with the
    // footprint (effW/effH) of the old source and of the new content (newW/newH, optional).
    function jobsFor(mode, target, replacement, index) {
        var jobs = [], i;
        if (mode === "footage" || mode === "inside") {
            for (i = 0; i < index.layers.length; i++) {
                var e = index.layers[i];
                if (e.srcId !== target.id) continue;
                if ((mode === "inside") !== e.inPrecomp) continue;
                jobs.push({ comp: e.comp, layer: e.layer, effW: target.width, effH: target.height, newSource: replacement });
            }
        } else {
            var pres = index.precompsByFootage[target.id] || [];
            for (var p = 0; p < pres.length; p++) {
                var inner = pres[p].layer(1), sc = inner.transform.scale.value;
                var effW = target.width * Math.abs(sc[0]) / 100, effH = target.height * Math.abs(sc[1]) / 100;
                for (i = 0; i < index.layers.length; i++) {
                    if (index.layers[i].srcId !== pres[p].id) continue;
                    jobs.push({ comp: index.layers[i].comp, layer: index.layers[i].layer, effW: effW, effH: effH, newSource: replacement });
                }
            }
        }
        return jobs;
    }

    // Reverse of jobsFor: layers showing purchased clip `purchased` go back to `preview`
    // (or, in precomp mode, back to the footage precomp that wrapped the preview).
    function jobsBack(mode, purchased, preview, index) {
        var jobs = [], i, e;
        if (mode === "footage" || mode === "inside") {
            for (i = 0; i < index.layers.length; i++) {
                e = index.layers[i];
                if (e.srcId !== purchased.id) continue;
                if ((mode === "inside") !== e.inPrecomp) continue;
                jobs.push({ comp: e.comp, layer: e.layer, effW: purchased.width, effH: purchased.height, newSource: preview });
            }
        } else {
            var pres = index.precompsByFootage[preview.id] || [];
            if (!pres.length) return jobs;
            var sc = pres[0].layer(1).transform.scale.value;
            var newW = preview.width * Math.abs(sc[0]) / 100, newH = preview.height * Math.abs(sc[1]) / 100;
            for (i = 0; i < index.layers.length; i++) {
                e = index.layers[i];
                if (e.srcId !== purchased.id || e.inPrecomp) continue;
                jobs.push({ comp: e.comp, layer: e.layer, effW: purchased.width, effH: purchased.height,
                            newSource: pres[0], newW: newW, newH: newH });
            }
        }
        return jobs;
    }

    function adjustMasks(layer, k, oldC, newC, notes) {
        var parade = layer.property("ADBE Mask Parade");
        if (!parade) return;
        for (var i = 1; i <= parade.numProperties; i++) {
            var m = parade.property(i), ok = true;
            ok = mapProp(m.property("ADBE Mask Shape"), function (sh) {
                var d = mapShapeData(sh, k, oldC, newC);
                d.k = k;
                return buildShape(d, sh);
            }) && ok;
            ok = mapProp(m.property("ADBE Mask Feather"), function (v) { return scaleValue(v, k); }) && ok;
            ok = mapProp(m.property("ADBE Mask Offset"), function (v) { return scaleValue(v, k); }) && ok;
            if (!ok) notes.push("mask '" + m.name + "' has an expression - not re-fitted");
        }
    }

    function adjustEffects(layer, k, fix, notes) {
        var parade = layer.property("ADBE Effect Parade");
        if (!parade) return;
        var others = 0;
        for (var e = 1; e <= parade.numProperties; e++) {
            var fx = parade.property(e), names = SIZE_FIX[fx.matchName];
            if (names) {
                var done = [], todo = [];
                for (var q = 1; q <= fx.numProperties; q++) {
                    var pr = fx.property(q);
                    if (!contains(names, pr.name)) continue;
                    if (fix && mapProp(pr, function (v) { return scaleValue(v, k); })) done.push(pr.name);
                    else todo.push(pr.name);
                }
                if (done.length) notes.push(fx.name + ": " + done.join(", ") + " scaled x" + round2(k));
                if (todo.length) notes.push(fx.name + ": check " + todo.join(", ") + " (needs x" + round2(k) + " to look the same)");
            } else if (SIZE_WARN[fx.matchName]) {
                notes.push(fx.name + ": depends on layer size, check it by eye");
            } else {
                others++;
            }
        }
        if (others) notes.push(pluralize(others, "other effect") + " - spot check");
    }

    // ---- Duration / timing checks --------------------------------------
    function secs(n) { return round2(n) + "s"; }

    // t: { inPoint, outPoint, startTime, stretch, timeRemap, oldDur, newDur, oldFps, newFps }
    // Returns [{ kind: "short" | "differs" | "remap" | "fps", text }]. Stills (duration 0) are skipped.
    function durationIssues(t) {
        var out = [];
        if (t.timeRemap) out.push({ kind: "remap", text: "time remapping is on - check the timing by eye" });
        if (t.newDur > 0 && t.oldDur > 0) {
            var frame = t.newFps > 0 ? 1 / t.newFps : 1 / 24;
            var needed = (t.outPoint - t.startTime) * 100 / Math.abs(t.stretch || 100);
            if (!t.timeRemap && needed > t.newDur + frame) {
                out.push({ kind: "short", text: "purchased clip is " + secs(t.newDur) + " but this layer plays source up to " +
                           secs(needed) + " - the last " + secs(needed - t.newDur) + " will be missing" });
            } else if (Math.abs(t.newDur - t.oldDur) / t.oldDur > 0.1) {
                out.push({ kind: "differs", text: "duration differs (was " + secs(t.oldDur) + ", now " + secs(t.newDur) +
                           ") - check it's the same cut and speed" });
            }
        }
        if (t.oldFps > 0 && t.newFps > 0 && Math.abs(t.oldFps - t.newFps) > 0.01) {
            out.push({ kind: "fps", text: "frame rate differs (was " + round2(t.oldFps) + ", now " + round2(t.newFps) + ")" });
        }
        return out;
    }

    function timingIssuesForJob(job) {
        var layer = job.layer, old = layer.source, nw = job.newSource, remap = false;
        try { remap = layer.timeRemapEnabled; } catch (e) { /* not an AV layer */ }
        return durationIssues({
            inPoint: layer.inPoint, outPoint: layer.outPoint, startTime: layer.startTime, stretch: layer.stretch,
            timeRemap: remap, oldDur: old.duration, newDur: nw.duration, oldFps: old.frameRate, newFps: nw.frameRate
        });
    }

    // Swap one layer's source and (optionally) carry its look across to the new resolution.
    // job.newSource is the replacement; job.newW/newH override its content footprint (precomp round-trips).
    function swapLayer(job, opts) {
        var layer = job.layer, tr = layer.transform, old = layer.source, newSource = job.newSource, notes = [];
        var newW = job.newW || newSource.width, newH = job.newH || newSource.height;
        var oldC = [old.width / 2, old.height / 2], newC = [newSource.width / 2, newSource.height / 2];
        var k = computeFactor(job.effW, job.effH, newW, newH);

        var timing = timingIssuesForJob(job);
        for (var t = 0; t < timing.length; t++) notes.push((timing[t].kind === "short" ? "WARNING: " : "") + timing[t].text);

        layer.replaceSource(newSource, true);
        if (!opts.rescale) return notes;

        if (!mapProp(tr.scale, function (v) {
            var o = [v[0] / k, v[1] / k];
            if (v.length > 2) o.push(v[2]);
            return o;
        })) notes.push("scale has an expression - not resized");

        if (!mapProp(tr.anchorPoint, function (v) { return mapPoint(v, oldC, newC, k); })) {
            notes.push("anchor point has an expression - not adjusted");
        }
        if (opts.masks) adjustMasks(layer, k, oldC, newC, notes);
        adjustEffects(layer, k, opts.effects, notes);
        return notes;
    }

    // ---- Swap records (stored in the purchased item's project comment, so they survive save/reopen)
    var RECORD_TAG = "StockBoy preview=";

    function addSwapRecord(item, previewPath) {
        var c = item.comment || "";
        if (c.indexOf(RECORD_TAG + previewPath) !== -1) return;
        item.comment = c + (c ? "\n" : "") + RECORD_TAG + previewPath;
    }

    function getSwapRecords(item) {
        var lines = (item.comment || "").split(/\r\n|\r|\n/), out = [];
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].indexOf(RECORD_TAG) === 0) out.push(lines[i].substring(RECORD_TAG.length));
        }
        return out;
    }

    // Dry-run timing check: counts and the worst offenders. Returns "" when everything lines up.
    function describeTiming(plan) {
        var counts = { short: 0, differs: 0, remap: 0, fps: 0 }, shortList = [];
        for (var p = 0; p < plan.length; p++) {
            for (var j = 0; j < plan[p].jobs.length; j++) {
                var job = plan[p].jobs[j], issues = timingIssuesForJob(job);
                for (var i = 0; i < issues.length; i++) {
                    counts[issues[i].kind]++;
                    if (issues[i].kind === "short" && shortList.length < 4) shortList.push("  " + job.comp.name + " / " + job.layer.name + ": " + issues[i].text);
                }
            }
        }
        var out = "";
        if (counts.short) out += "WARNING - " + pluralize(counts.short, "layer") + " use more footage than the new clip has:\n" + shortList.join("\n") +
                                 (counts.short > shortList.length ? "\n  ...and " + (counts.short - shortList.length) + " more" : "") + "\n\n";
        if (counts.differs) out += pluralize(counts.differs, "layer") + " swap to a clip with a noticeably different duration.\n";
        if (counts.fps) out += pluralize(counts.fps, "layer") + " swap to a clip with a different frame rate.\n";
        if (counts.remap) out += pluralize(counts.remap, "layer") + " use time remapping - check their timing afterwards.\n";
        return out ? out + "\n" : "";
    }

    // One-line-per-topic summary of what the swap will touch beyond the source itself.
    function describeLayerWork(plan, opts) {
        var masks = 0, fx = 0, warnFx = 0, anim = 0, total = 0;
        for (var p = 0; p < plan.length; p++) {
            for (var j = 0; j < plan[p].jobs.length; j++) {
                var layer = plan[p].jobs[j].layer;
                total++;
                var mp = layer.property("ADBE Mask Parade");
                if (mp && mp.numProperties > 0) masks++;
                if (layer.transform.scale.numKeys > 0) anim++;
                var ep = layer.property("ADBE Effect Parade");
                if (ep) {
                    for (var e = 1; e <= ep.numProperties; e++) {
                        if (SIZE_FIX[ep.property(e).matchName]) { fx++; break; }
                    }
                    for (var w = 1; w <= ep.numProperties; w++) {
                        if (SIZE_WARN[ep.property(w).matchName]) { warnFx++; break; }
                    }
                }
            }
        }
        var timing = describeTiming(plan);
        if (!opts.rescale) return timing + "Rescale is OFF: layers keep their scale numbers, so the new clip's on-screen size will change.";
        var lines = ["Layer scale/anchor will be adjusted to keep the on-screen size" + (anim ? " (" + pluralize(anim, "layer") + " have scale keyframes, which will be converted)." : ".")];
        if (masks) lines.push(opts.masks ? pluralize(masks, "layer") + " with masks will be re-fitted." : pluralize(masks, "layer") + " have masks and will NOT be re-fitted.");
        if (fx) lines.push(opts.effects ? pluralize(fx, "layer") + " have size-dependent effects that will be scaled." : pluralize(fx, "layer") + " have size-dependent effects (shadow/blur/glow...) - NOT adjusted, they'll be listed afterwards.");
        if (warnFx) lines.push(pluralize(warnFx, "layer") + " have effects that depend on layer size and need a manual check.");
        return timing + lines.join("\n");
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
            (ui.optPreview.value || confirm("Couldn't match these automatically. Swap them anyway?\n\n" +
                    shortName(sets.targets[0]) + "  ->  " + shortName(sets.replacements[0])))) {
            result.pairs.push({ target: sets.targets[0], replacement: sets.replacements[0] });
            result.unmatched = [];
        }

        if (!result.pairs.length) {
            alert("No preview could be matched to a purchased clip.\n\nClips are paired by the asset ID in the filename, " +
                  "or by an identical name once words like 'preview' and '4K' are ignored.");
            return;
        }

        var previewed = false;
        if (ui.optPreview.value) {
            var chosen = confirmPairsDialog(result.pairs, {
                title: "Confirm matches", okLabel: "Swap", fromLabel: "Preview  ", toLabel: "Purchased  ",
                intro: "Untick any pair that isn't a good match. Each preview will be replaced by the clip on the right."
            });
            if (!chosen) return;
            if (!chosen.length) { alert("No matches selected."); return; }
            result.pairs = chosen;
            previewed = true;
        }

        var mode = getSwapMode();
        var index = buildLayerIndex();
        var plan = [];
        for (var i = 0; i < result.pairs.length; i++) {
            plan.push({ pair: result.pairs[i],
                        jobs: jobsFor(mode, result.pairs[i].target, result.pairs[i].replacement, index) });
        }

        var left = "";
        if (result.unmatched.length) left += "\n" + pluralize(result.unmatched.length, "preview") + " with no purchased match will be left alone.";
        if (result.ambiguous.length) left += "\n" + pluralize(result.ambiguous.length, "preview") + " matched several purchased clips and will be left alone.";

        executePlan(plan, mode, {
            undoName: "Swap with Purchased",
            confirmed: previewed,
            question: function (jobs, clips, modeText) {
                return "Swap " + pluralize(jobs, "layer") + " (" + modeText + ") for " + pluralize(clips, "purchased clip") + "?";
            },
            extraText: left,
            doneVerb: "Swapped",
            afterPair: function (pair) {
                try { pair.replacement.label = PURCHASED_LABEL; } catch (e) { /* label is cosmetic */ }
                addSwapRecord(pair.replacement, pair.target.file.fsName);
            }
        });
    }

    // ---- "Preview results first" dialog ----------------------------------
    var THUMB_W = 96, THUMB_H = 54, ROWS_PER_PAGE = 5, MAX_THUMB_PAIRS = 30;
    var thumbsSupported = true;

    // Renders one frame of a clip to a small PNG via a throwaway comp. Returns a File or null.
    function makeThumbnail(item) {
        if (!thumbsSupported) return null;
        var comp = null, f = null;
        try {
            var dur = item.duration > 0 ? item.duration : 1;
            comp = app.project.items.addComp("stockboy_thumb", THUMB_W * 2, THUMB_H * 2, 1, dur, 24);
            if (typeof comp.saveFrameToPng !== "function") { thumbsSupported = false; return null; }
            var layer = comp.layers.add(item);
            var fit = 100 * Math.min(comp.width / item.width, comp.height / item.height);
            layer.transform.scale.setValue([fit, fit]);
            f = new File(Folder.temp.fsName + "/stockboy_thumb_" + item.id + ".png");
            comp.saveFrameToPng(dur / 2, f);
            return f.exists ? f : null;
        } catch (e) {
            return null;
        } finally {
            if (comp) { try { comp.remove(); } catch (e2) { /* already gone */ } }
        }
    }

    function clipInfo(item) {
        return item.width + "x" + item.height + (item.duration > 0 ? "  " + round2(item.duration) + "s" : "  still");
    }

    // Shows each proposed pair (current clip -> its replacement) with thumbnails and a checkbox.
    // cfg: { title, intro, okLabel, fromLabel, toLabel }. Returns the ticked pairs, or null if cancelled.
    function confirmPairsDialog(pairs, cfg) {
        var thumbs = [], i;
        var wait = new Window("palette", "StockBoy");
        wait.add("statictext", undefined, "Building previews...");
        wait.show();
        wait.update();
        app.beginUndoGroup("Build match previews");
        try {
            for (i = 0; i < pairs.length; i++) {
                if (i < MAX_THUMB_PAIRS) thumbs.push({ a: makeThumbnail(pairs[i].target), b: makeThumbnail(pairs[i].replacement) });
                else thumbs.push({ a: null, b: null });
            }
        } finally {
            app.endUndoGroup();
            wait.close();
        }

        var checked = [];
        for (i = 0; i < pairs.length; i++) checked.push(true);
        var page = 0, pages = Math.ceil(pairs.length / ROWS_PER_PAGE);

        var dlg = new Window("dialog", cfg.title);
        dlg.orientation = "column";
        dlg.alignChildren = ["fill", "top"];
        dlg.margins = 16;
        dlg.spacing = 10;
        dlg.add("statictext", undefined, cfg.intro);

        var body = dlg.add("group");
        body.orientation = "column";
        body.alignChildren = ["fill", "top"];
        body.spacing = 8;

        var nav = dlg.add("group");
        nav.alignment = "fill";
        var prevBtn = nav.add("button", undefined, "<");
        var pageLabel = nav.add("statictext", undefined, "");
        pageLabel.preferredSize.width = 90;
        var nextBtn = nav.add("button", undefined, ">");
        var allBtn = nav.add("button", undefined, "Select All");
        var noneBtn = nav.add("button", undefined, "Select None");
        prevBtn.preferredSize.width = nextBtn.preferredSize.width = 30;
        var countLabel = dlg.add("statictext", undefined, "");
        countLabel.preferredSize.width = 400;

        var btns = dlg.add("group");
        btns.alignment = "right";
        var okBtn = btns.add("button", undefined, cfg.okLabel, { name: "ok" });
        btns.add("button", undefined, "Cancel", { name: "cancel" });

        function selectedCount() {
            var n = 0;
            for (var c = 0; c < checked.length; c++) if (checked[c]) n++;
            return n;
        }

        function refreshStatus() {
            var n = selectedCount();
            countLabel.text = n + " of " + pairs.length + " selected";
            okBtn.enabled = n > 0;
            pageLabel.text = "Page " + (page + 1) + " of " + pages;
            prevBtn.enabled = page > 0;
            nextBtn.enabled = page < pages - 1;
        }

        function addClipCell(row, item, thumb, label) {
            var cell = row.add("group");
            cell.orientation = "row";
            cell.alignChildren = ["left", "center"];
            cell.spacing = 8;
            if (thumb) {
                var img = cell.add("image", undefined, thumb);
                img.preferredSize = [THUMB_W, THUMB_H];
            } else {
                var ph = cell.add("statictext", undefined, "no preview", { truncate: "end" });
                ph.preferredSize = [THUMB_W, THUMB_H];
            }
            var col = cell.add("group");
            col.orientation = "column";
            col.alignChildren = ["left", "top"];
            col.spacing = 2;
            var nm = col.add("statictext", undefined, shortName(item), { truncate: "middle" });
            nm.preferredSize.width = 170;
            var info = col.add("statictext", undefined, label + clipInfo(item), { truncate: "end" });
            info.preferredSize.width = 170;
        }

        function addRow(idx) {
            var row = body.add("group");
            row.orientation = "row";
            row.alignChildren = ["left", "center"];
            row.spacing = 10;
            var cb = row.add("checkbox", undefined, "");
            cb.value = checked[idx];
            cb.onClick = function () { checked[idx] = cb.value; refreshStatus(); };
            addClipCell(row, pairs[idx].target, thumbs[idx].a, cfg.fromLabel);
            var mid = row.add("group");
            mid.orientation = "column";
            mid.alignChildren = ["center", "center"];
            mid.spacing = 0;
            var arrow = mid.add("statictext", undefined, "→");
            try { arrow.graphics.font = ScriptUI.newFont("dialog", "BOLD", 22); } catch (e) { /* default font */ }
            var via = mid.add("statictext", undefined, pairs[idx].via ? "by " + pairs[idx].via : "", { truncate: "end" });
            via.preferredSize.width = 70;
            via.justify = "center";
            addClipCell(row, pairs[idx].replacement, thumbs[idx].b, cfg.toLabel);
        }

        function renderPage() {
            while (body.children.length) body.remove(body.children[0]);
            var first = page * ROWS_PER_PAGE, last = Math.min(pairs.length, first + ROWS_PER_PAGE);
            for (var r = first; r < last; r++) addRow(r);
            refreshStatus();
            dlg.layout.layout(true);
        }

        prevBtn.onClick = function () { if (page > 0) { page--; renderPage(); } };
        nextBtn.onClick = function () { if (page < pages - 1) { page++; renderPage(); } };
        allBtn.onClick = function () { for (var a = 0; a < checked.length; a++) checked[a] = true; renderPage(); };
        noneBtn.onClick = function () { for (var a = 0; a < checked.length; a++) checked[a] = false; renderPage(); };

        renderPage();
        var accepted = dlg.show() === 1;

        for (i = 0; i < thumbs.length; i++) {
            try { if (thumbs[i].a) thumbs[i].a.remove(); if (thumbs[i].b) thumbs[i].b.remove(); } catch (e3) { /* temp file */ }
        }
        if (!accepted) return null;

        var chosen = [];
        for (i = 0; i < pairs.length; i++) if (checked[i]) chosen.push(pairs[i]);
        return chosen;
    }

    // Shared by swap and swap-back: dry-run summary, confirm, apply in one undo group, report.
    function executePlan(plan, mode, cfg) {
        var totalJobs = 0, i;
        for (i = 0; i < plan.length; i++) totalJobs += plan[i].jobs.length;
        if (!totalJobs) {
            alert("Found the clips, but nothing in the project uses them in the chosen mode.\nTry another mode.");
            return;
        }

        var opts = { rescale: ui.optRescale.value, masks: ui.optMasks.value, effects: ui.optEffects.value };
        if (cfg.silent) {
            // swap back: nothing to confirm, the swap record says exactly what was changed
        } else if (cfg.confirmed) {
            // pairs were already approved in the preview dialog: only stop for serious timing problems
            var tw = describeTiming(plan);
            if (tw.indexOf("WARNING") === 0 && !confirm(tw + "Continue anyway?")) return;
        } else {
            var modeText = { footage: "footage layers", inside: "layers inside footage precomps", precomp: "precomps and the clip itself" }[mode];
            var msg = cfg.question(totalJobs, plan.length, modeText) + "\n\n";
            for (var m = 0; m < plan.length && m < 10; m++) {
                msg += shortName(plan[m].pair.target) + "  ->  " + shortName(plan[m].pair.replacement) + "  (" + pluralize(plan[m].jobs.length, "layer") + ")\n";
            }
            if (plan.length > 10) msg += "...and " + (plan.length - 10) + " more\n";
            msg += (cfg.extraText || "") + "\n\n";
            msg += describeLayerWork(plan, opts);
            if (!confirm(msg)) return;
        }

        var done = 0, failed = [], notes = [];
        app.beginUndoGroup(cfg.undoName);
        try {
            for (var p = 0; p < plan.length; p++) {
                for (var j = 0; j < plan[p].jobs.length; j++) {
                    var job = plan[p].jobs[j];
                    try {
                        var jobNotes = swapLayer(job, opts);
                        for (var n = 0; n < jobNotes.length; n++) notes.push(job.comp.name + " / " + job.layer.name + ": " + jobNotes[n]);
                        done++;
                    } catch (err) {
                        failed.push(job.comp.name + " / " + job.layer.name + ": " + err.message);
                    }
                }
                if (cfg.afterPair) cfg.afterPair(plan[p].pair);
            }
        } finally {
            app.endUndoGroup();
        }

        var out = cfg.doneVerb + " " + pluralize(done, "layer") + ".";
        if (!opts.rescale) out += "\nOn-screen size was NOT preserved (rescale is off).";
        if (failed.length) out += "\n\nFailed (" + failed.length + "):\n" + failed.slice(0, 8).join("\n");
        if (cfg.doneNote) out += "\n\n" + cfg.doneNote;
        if (notes.length) out += "\n\n" + pluralize(notes.length, "note") + " to review (opening list).";
        alert(out);
        if (notes.length || failed.length) {
            showTextWindow("Swap notes", "Check these layers:", failed.concat(notes).join("\n"), false);
        }
    }

    // Put previews back, driven by the selection (no confirmation: the swap record says what was swapped).
    //   - selected purchased clips revert to the preview they replaced
    //   - selected previews revert every purchased clip that replaced them
    //   - nothing selected: every clip in the Purchased folder
    // The record on each purchased clip is used first; filename matching is only a fallback.
    function swapBackToPreviews() {
        if (!app.project) return;
        var all = collectProjectItems(isFileFootage), previewPool = [], purchasedPool = [], i, k;
        for (i = 0; i < all.length; i++) {
            if (isInFolderNamed(all[i], PURCHASED_FOLDER) || getSwapRecords(all[i]).length) purchasedPool.push(all[i]);
            else if (isPreviewFootage(all[i])) previewPool.push(all[i]);
        }

        function projectItemForPath(path) {
            for (var a = 0; a < all.length; a++) if (all[a].file.fsName === path) return all[a];
            return null;
        }

        var pairs = [], problems = [], seen = {};
        function addPair(purchased, preview) {
            if (seen[purchased.id]) return;
            seen[purchased.id] = true;
            pairs.push({ target: purchased, replacement: preview, via: "swap record" });
        }

        // purchased clip -> its preview
        function revertPurchased(clip) {
            var recs = getSwapRecords(clip), preview = null;
            for (var r = 0; r < recs.length && !preview; r++) preview = projectItemForPath(recs[r]);
            if (!preview && !recs.length) {
                var mt = matchPairs([clip], previewPool);
                if (mt.pairs.length) { preview = mt.pairs[0].replacement; }
            }
            if (preview) addPair(clip, preview);
            else problems.push(shortName(clip) + (recs.length ? " (its preview isn't in the project any more)" : " (no swap record and no filename match)"));
        }

        // preview -> every purchased clip that replaced it
        function revertPreview(preview) {
            var found = false;
            for (var c = 0; c < purchasedPool.length; c++) {
                var recs = getSwapRecords(purchasedPool[c]);
                for (var r = 0; r < recs.length; r++) {
                    if (recs[r] === preview.file.fsName) { addPair(purchasedPool[c], preview); found = true; }
                }
            }
            if (!found) {
                var mt = matchPairs([preview], purchasedPool);   // no record: fall back to filename matching
                if (mt.pairs.length) { addPair(mt.pairs[0].replacement, preview); found = true; }
            }
            if (!found) problems.push(shortName(preview) + " (nothing was swapped in for it)");
        }

        var sel = getSelectedFootage();
        if (sel.length) {
            for (i = 0; i < sel.length; i++) {
                var isPurchased = false;
                for (k = 0; k < purchasedPool.length; k++) if (purchasedPool[k].id === sel[i].id) { isPurchased = true; break; }
                if (isPurchased) revertPurchased(sel[i]); else revertPreview(sel[i]);
            }
        } else {
            for (i = 0; i < purchasedPool.length; i++) revertPurchased(purchasedPool[i]);
        }

        if (!pairs.length) {
            alert(problems.length ? "Nothing to swap back:\n" + problems.slice(0, 8).join("\n")
                                  : "No purchased clips found to swap back.\n\nSelect purchased clips or their previews, or keep purchased clips in a '" + PURCHASED_FOLDER + "' folder.");
            return;
        }

        var mode = getSwapMode(), index = buildLayerIndex(), plan = [];
        for (i = 0; i < pairs.length; i++) {
            plan.push({ pair: pairs[i], jobs: jobsBack(mode, pairs[i].target, pairs[i].replacement, index) });
        }
        executePlan(plan, mode, {
            undoName: "Swap Back to Previews",
            silent: true,
            doneVerb: "Reverted",
            doneNote: problems.length ? pluralize(problems.length, "clip") + " skipped:\n" + problems.slice(0, 6).join("\n") : ""
        });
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
            var hit = resolveAsset(used[i].file);
            var licensed = isInFolderNamed(used[i].item, PURCHASED_FOLDER);
            rows.push({
                fileName: safeDecode(fileName),
                provider: hit ? hit.provider : "Unknown",
                assetId: hit ? hit.assetId : "",
                status: licensed ? "LICENSED" : (hit ? hit.status : "UNKNOWN"),
                url: hit ? hit.url : "",
                linkKind: hit ? hit.linkKind : "",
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
            if (r.url) line += "  |  [" + r.linkKind + "] " + r.url;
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
        h += "<tr><th>Provider</th><th>Asset ID</th><th>Status</th><th>File</th><th>Link type</th><th>Link / Note</th></tr>\n";
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var link = r.url ? "<a href=\"" + escapeHtml(r.url) + "\">" + escapeHtml(r.url) + "</a>" : escapeHtml(r.note);
            h += "<tr><td>" + escapeHtml(r.provider) + "</td><td>" + escapeHtml(r.assetId) + "</td><td>" +
                 escapeHtml(r.status) + "</td><td>" + escapeHtml(r.fileName) + "</td><td>" + escapeHtml(r.linkKind) + "</td><td>" + link + "</td></tr>\n";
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
        var links = [];
        for (var li = 0; li < rows.length; li++) if (safeUrl(rows[li].url)) links.push(rows[li].url);
        showReportWindow(asHtml ? rowsToHtml(rows, comp.name) : rowsToText(rows), rows.length, asHtml, links);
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

    function showReportWindow(report, count, asHtml, links) {
        showTextWindow("Footage Source Report", "Found " + pluralize(count, "unique footage item") + " used in this comp and its sub-comps.", report, asHtml, links);
    }

    function showTextWindow(title, headline, report, asHtml, links) {
        var win = new Window("palette", title, undefined, { resizeable: true });
        win.orientation = "column";
        win.alignChildren = ["fill", "top"];

        win.add("statictext", undefined, headline);

        var box = win.add("edittext", undefined, report, { multiline: true, scrollable: true });
        box.alignment = ["fill", "fill"];
        box.preferredSize = [420, 220];

        var row = win.add("group");
        row.alignment = "right";
        row.add("button", undefined, "Copy to Clipboard").onClick = function () { copyToClipboard(box.text); };
        if (links && links.length) {
            row.add("button", undefined, "Open Links (" + links.length + ")").onClick = function () {
                if (links.length > 5 && !confirm("Open " + links.length + " browser tabs?")) return;
                for (var i = 0; i < links.length; i++) openUrl(links[i]);
            };
        }
        row.add("button", undefined, "Save...").onClick = function () { saveReportToFile(box.text, asHtml); };
        row.add("button", undefined, "Close").onClick = function () { win.close(); };

        win.onResizing = win.onResize = function () { this.layout.resize(); };
        win.center();
        win.show();
    }

})(this);
