(function () {
    var TITLE="SatSet Dock", settingsSection="WorkflowDock_v1", direction=0;
    function activeComp() {
        var item = app.project && app.project.activeItem;
        if (!(item instanceof CompItem)) throw new Error("Open a composition first.");
        return item;
    }

    function selectedLayers(comp, min) {
        var layers = comp.selectedLayers;
        if (layers.length < min) throw new Error(min === 1 ? "Select a layer first." : "Select at least " + min + " layers.");
        var result = [];
        for (var i = 0; i < layers.length; i++) result.push(layers[i]);
        return result;
    }

    function action(name, callback) {
        return function () {
            app.beginUndoGroup(TITLE + " - " + name);
            try { callback(); }
            catch (error) { alert(name + ": " + error.toString()); }
            finally { app.endUndoGroup(); }
        };
    }

    function require2D(layer) {
        if (layer.locked) throw new Error('Unlock "' + layer.name + '" first.');
        if (layer.threeDLayer || !layer.property("ADBE Transform Group")) {
            throw new Error('"' + layer.name + '" must be a 2D layer.');
        }
    }

    function transform(layer, name) {
        return layer.property("ADBE Transform Group").property(name);
    }

    function checkEditable(property) {
        if (!property || property.expressionEnabled) throw new Error("This property has an enabled expression or cannot be edited.");
    }

    function setAtTime(property, time, value) {
        checkEditable(property);
        if (property.numKeys) property.setValueAtTime(time, value);
        else property.setValue(value);
    }

    function positionValue(layer, time) {
        var position = transform(layer, "ADBE Position");
        if (position.dimensionsSeparated) {
            return [transform(layer, "ADBE Position_0").valueAtTime(time, false),
                transform(layer, "ADBE Position_1").valueAtTime(time, false)];
        }
        return position.valueAtTime(time, false);
    }

    function setPosition(layer, time, value) {
        var position = transform(layer, "ADBE Position");
        if (position.dimensionsSeparated) {
            setAtTime(transform(layer, "ADBE Position_0"), time, value[0]);
            setAtTime(transform(layer, "ADBE Position_1"), time, value[1]);
        } else setAtTime(position, time, value);
    }

    function checkPosition(layer, requireStatic) {
        require2D(layer);
        var position = transform(layer, "ADBE Position"), properties = [position];
        if (position.dimensionsSeparated) properties = [transform(layer, "ADBE Position_0"), transform(layer, "ADBE Position_1")];
        for (var i = 0; i < properties.length; i++) {
            checkEditable(properties[i]);
            if (requireStatic && properties[i].numKeys) throw new Error('"' + layer.name + '" needs a static Position for this action.');
        }
        if (layer.parent) require2D(layer.parent);
    }

    function checkSelectionHierarchy(layers) {
        for (var i = 0; i < layers.length; i++) {
            var parent = layers[i].parent;
            while (parent) {
                for (var j = 0; j < layers.length; j++) {
                    if (parent === layers[j]) throw new Error("Select either the parent or its child, not both, for this action.");
                }
                parent = parent.parent;
            }
        }
    }

    function compDeltaToParent(layer, dx, dy) {
        if (!layer.parent) return [dx, dy];
        require2D(layer.parent);
        var a = layer.parent.compPointToSource([0, 0]);
        var b = layer.parent.compPointToSource([dx, dy]);
        return [b[0] - a[0], b[1] - a[1]];
    }

    function moveByComp(layer, time, dx, dy) {
        require2D(layer);
        var delta = compDeltaToParent(layer, dx, dy);
        var position = positionValue(layer, time);
        position[0] += delta[0];
        position[1] += delta[1];
        setPosition(layer, time, position);
    }

    function layerBounds(layer, time, rect) {
        require2D(layer);
        if (!rect) rect = layer.sourceRectAtTime(time, false);
        var corners = [
            [rect.left, rect.top], [rect.left + rect.width, rect.top],
            [rect.left, rect.top + rect.height], [rect.left + rect.width, rect.top + rect.height]
        ];
        var left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
        for (var i = 0; i < corners.length; i++) {
            var point = layer.sourcePointToComp(corners[i]);
            left = Math.min(left, point[0]); right = Math.max(right, point[0]);
            top = Math.min(top, point[1]); bottom = Math.max(bottom, point[1]);
        }
        return {layer: layer, left: left, right: right, top: top, bottom: bottom};
    }

    function allBounds(layers, time) {
        var result = [];
        for (var i = 0; i < layers.length; i++) result.push(layerBounds(layers[i], time));
        return result;
    }

    function unionBounds(bounds) {
        var out = {left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity};
        for (var i = 0; i < bounds.length; i++) {
            out.left = Math.min(out.left, bounds[i].left); out.right = Math.max(out.right, bounds[i].right);
            out.top = Math.min(out.top, bounds[i].top); out.bottom = Math.max(out.bottom, bounds[i].bottom);
        }
        return out;
    }

    function axisValue(bounds, axis, fraction) {
        var first = axis === "x" ? bounds.left : bounds.top;
        var last = axis === "x" ? bounds.right : bounds.bottom;
        return first + (last - first) * fraction;
    }

    function align(axis, fraction, alignToComp) {
        var comp = activeComp();
        var layers = selectedLayers(comp, alignToComp ? 1 : 2);
        var bounds = allBounds(layers, comp.time);
        checkSelectionHierarchy(layers);
        for (var c = 0; c < layers.length; c++) checkPosition(layers[c], false);
        var target = alignToComp ? {left: 0, right: comp.width, top: 0, bottom: comp.height} : unionBounds(bounds);
        var reference = axisValue(target, axis, fraction);
        for (var i = 0; i < bounds.length; i++) {
            var delta = reference - axisValue(bounds[i], axis, fraction);
            moveByComp(bounds[i].layer, comp.time, axis === "x" ? delta : 0, axis === "y" ? delta : 0);
        }
    }

    function distribute(axis, fraction) {
        var comp = activeComp();
        var layers = selectedLayers(comp, 3), bounds = allBounds(layers, comp.time);
        checkSelectionHierarchy(layers);
        for (var c = 0; c < layers.length; c++) checkPosition(layers[c], false);
        bounds.sort(function (a, b) { return axisValue(a, axis, fraction) - axisValue(b, axis, fraction); });
        var start = axisValue(bounds[0], axis, fraction);
        var end = axisValue(bounds[bounds.length - 1], axis, fraction);
        for (var i = 1; i < bounds.length - 1; i++) {
            var delta = start + (end - start) * i / (bounds.length - 1) - axisValue(bounds[i], axis, fraction);
            moveByComp(bounds[i].layer, comp.time, axis === "x" ? delta : 0, axis === "y" ? delta : 0);
        }
    }

    function alignAnchor(fx, fy, alignToComp) {
        var comp = activeComp();
        var layers = selectedLayers(comp, alignToComp ? 1 : 2);
        var bounds = allBounds(layers, comp.time);
        checkSelectionHierarchy(layers);
        for (var i = 0; i < layers.length; i++) checkPosition(layers[i], false);
        var target = alignToComp ? {left: 0, right: comp.width, top: 0, bottom: comp.height} : unionBounds(bounds);
        var targetX = axisValue(target, "x", fx), targetY = axisValue(target, "y", fy);
        for (var j = 0; j < bounds.length; j++) {
            moveByComp(bounds[j].layer, comp.time,
                targetX - axisValue(bounds[j], "x", fx),
                targetY - axisValue(bounds[j], "y", fy));
        }
    }

    function offsetPositionProperty(property, component, amount) {
        checkEditable(property);
        if (property.numKeys) {
            for (var key = 1; key <= property.numKeys; key++) {
                var value = property.keyValue(key);
                if (component === null) value += amount;
                else { value = value.slice(0); value[component] += amount; }
                property.setValueAtKey(key, value);
            }
        } else {
            var current = property.value;
            if (component === null) current += amount;
            else { current = current.slice(0); current[component] += amount; }
            property.setValue(current);
        }
    }

    // Each layer keeps its place on screen, so parents and their children can be selected together.
    // Layers it can't move (3D, locked, animated Anchor, Scale or Rotation) are skipped and named.
    function anchor(fx, fy) {
        var comp = activeComp();
        var layers = selectedLayers(comp, 1), ready = [], skipped = [], firstError = null, i;
        for (i = 0; i < layers.length; i++) {
            try {
                checkPosition(layers[i], false);
                var a = transform(layers[i], "ADBE Anchor Point"), s = transform(layers[i], "ADBE Scale"), r = transform(layers[i], "ADBE Rotate Z");
                checkEditable(a); checkEditable(s); checkEditable(r);
                if (a.numKeys || s.numKeys || r.numKeys) throw new Error('"' + layers[i].name + '" needs static Anchor, Scale and Rotation.');
                ready.push(layers[i]);
            } catch (cannot) {
                if (!firstError) firstError = cannot;
                skipped.push(layers[i].name);
            }
        }
        if (!ready.length) throw firstError;
        for (i = 0; i < ready.length; i++) {
            var layer = ready[i];
            var anchorPoint = transform(layer, "ADBE Anchor Point");
            var rect = layer.sourceRectAtTime(comp.time, false);
            var old = anchorPoint.value;
            var desired = [rect.left + rect.width * fx, rect.top + rect.height * fy];
            var before = layer.sourcePointToComp([old[0], old[1]]);
            var after = layer.sourcePointToComp(desired);
            var delta = compDeltaToParent(layer, after[0] - before[0], after[1] - before[1]);
            var position = transform(layer, "ADBE Position");
            if (position.dimensionsSeparated) {
                offsetPositionProperty(transform(layer, "ADBE Position_0"), null, delta[0]);
                offsetPositionProperty(transform(layer, "ADBE Position_1"), null, delta[1]);
            } else {
                offsetPositionProperty(position, 0, delta[0]);
                offsetPositionProperty(position, 1, delta[1]);
            }
            anchorPoint.setValue(desired);
        }
        if (!skipped.length) return "";
        return "Anchor moved on " + ready.length + (ready.length === 1 ? " layer" : " layers") + ". Skipped " + skipped.join(", ") +
               ": 3D, locked, or animated Anchor, Scale or Rotation.";
    }

    function uniqueProjectName(base) {
        var name = base, suffix = 2, found = true;
        while (found) {
            found = false;
            for (var i = 1; i <= app.project.numItems; i++) {
                if (app.project.item(i).name === name) { found = true; break; }
            }
            if (found) { name = base + " " + suffix; suffix++; }
        }
        return name;
    }

    function precomposeSelected() {
        var comp = activeComp(), layers = selectedLayers(comp, 1), indices = [];
        for (var i = 0; i < layers.length; i++) {
            if (layers[i].locked) throw new Error('Unlock "' + layers[i].name + '" first.');
            indices.push(layers[i].index);
        }
        indices.sort(function (a, b) { return a - b; });
        var base = layers.length === 1 ? layers[0].name + " Precomp" : "Precomp";
        comp.layers.precompose(indices, uniqueProjectName(base), true);
    }

    // The comp and every comp nested inside it, each listed once.
    function collectComps(comp, list, seen) {
        if (seen[comp.id]) return;
        seen[comp.id] = true;
        list.push(comp);
        for (var i = 1; i <= comp.numLayers; i++) {
            var source = comp.layer(i).source;
            if (source instanceof CompItem) collectComps(source, list, seen);
        }
    }

    // "Main 01" counts on from "Main"; two comps that would end up with the same base keep their full names.
    function copyBases(originals) {
        var bases = [], count = {}, i;
        for (i = 0; i < originals.length; i++) {
            bases[i] = originals[i].name.replace(/ \d\d$/, "");
            count["n:" + bases[i]] = (count["n:" + bases[i]] || 0) + 1;
        }
        for (i = 0; i < originals.length; i++) if (count["n:" + bases[i]] > 1) bases[i] = originals[i].name;
        return bases;
    }

    function pointExpressionsAtCopies(group, names) {
        var count = 0, i;
        try {
            if (group.canSetExpression && group.expression) {
                var was = group.expression, enabled = group.expressionEnabled;
                var now = was.replace(/\bcomp\(\s*(["'])(.*?)\1\s*\)/g, function (all, quote, name) {
                    return names["n:" + name] ? "comp(" + quote + names["n:" + name] + quote + ")" : all;
                });
                if (now !== was) { group.expression = now; if (!enabled) group.expressionEnabled = false; }
            }
        } catch (ignore) {}
        try { count = group.numProperties || 0; } catch (ignore2) {}
        for (i = 1; i <= count; i++) {
            var child = null;
            try { child = group.property(i); } catch (ignore3) {}
            if (child) pointExpressionsAtCopies(child, names);
        }
    }

    function swapSource(layer, source) {
        var locked = layer.locked;
        if (locked) layer.locked = false;
        try { layer.replaceSource(source, false); }
        finally { if (locked) layer.locked = true; }
    }

    // Copies comps with everything nested inside, so an edit in one set never reaches another.
    // Selected precomp layers come first; otherwise it uses the comps selected in the Project panel.
    function duplicateComps(copies) {
        if (!isFinite(copies) || Math.floor(copies) !== copies || copies < 1 || copies > 50) throw new Error("Copies must be a whole number from 1 to 50.");
        var active = app.project.activeItem, layers = [], tops = [], i, j, n;
        if (active instanceof CompItem) {
            var picked = active.selectedLayers;
            for (i = 0; i < picked.length; i++) if (picked[i].source instanceof CompItem) layers.push(picked[i]);
        }
        for (i = 0; i < layers.length; i++) {
            if (layers[i].locked) throw new Error('Unlock "' + layers[i].name + '" first.');
            tops.push(layers[i].source);
        }
        if (!tops.length) {
            var selection = app.project.selection;
            for (i = 0; i < selection.length; i++) if (selection[i] instanceof CompItem) tops.push(selection[i]);
        }
        if (!tops.length && active instanceof CompItem && !active.selectedLayers.length) tops.push(active);
        if (!tops.length) throw new Error("Select a comp in the Project panel, or a precomp layer in the timeline.");

        var originals = [], seen = {};
        for (i = 0; i < tops.length; i++) collectComps(tops[i], originals, seen);
        var bases = copyBases(originals), taken = {}, made = [], newLayers = [], newTops = [], number = 0;
        for (i = 1; i <= app.project.numItems; i++) taken["n:" + app.project.item(i).name] = true;

        try {
            var above = layers.slice(0);
            for (n = 0; n < copies; n++) {
                // One free number for the whole set, so Main 03 always holds Intro 03 and Logo 03.
                var suffix, free = false;
                while (!free) {
                    number++;
                    suffix = " " + (number < 10 ? "0" : "") + number;
                    free = true;
                    for (i = 0; i < bases.length; i++) if (taken["n:" + bases[i] + suffix]) { free = false; break; }
                }
                var copyOf = {}, names = {}, set = [];
                for (i = 0; i < originals.length; i++) {
                    var copy = originals[i].duplicate();
                    made.push(copy); set.push(copy);
                    copy.name = bases[i] + suffix;
                    taken["n:" + copy.name] = true;
                    copyOf[originals[i].id] = copy;
                    if (!names["n:" + originals[i].name]) names["n:" + originals[i].name] = copy.name;
                }
                for (i = 0; i < set.length; i++) {
                    for (j = 1; j <= set[i].numLayers; j++) {
                        var layer = set[i].layer(j), source = layer.source;
                        if (source instanceof CompItem && copyOf[source.id]) swapSource(layer, copyOf[source.id]);
                        pointExpressionsAtCopies(layer, names);
                    }
                }
                for (i = 0; i < layers.length; i++) {
                    var twin = above[i].duplicate();
                    newLayers.push(twin);
                    twin.replaceSource(copyOf[layers[i].source.id], false);
                    above[i] = twin;
                }
                for (i = 0; i < tops.length; i++) newTops.push(copyOf[tops[i].id]);
            }
        } catch (err) {
            for (i = newLayers.length - 1; i >= 0; i--) { try { newLayers[i].remove(); } catch (gone) {} }
            for (i = made.length - 1; i >= 0; i--) { try { made[i].remove(); } catch (gone2) {} }
            throw err;
        }

        if (layers.length) {
            for (i = 0; i < layers.length; i++) layers[i].selected = false;
            for (i = 0; i < newLayers.length; i++) newLayers[i].selected = true;
        } else {
            for (i = 0; i < tops.length; i++) tops[i].selected = false;
            for (i = 0; i < newTops.length; i++) newTops[i].selected = true;
        }
        var inside = originals.length - 1, many = newTops.length > 1, message = "Made " + newTops[0].name;
        if (many) message += (newTops.length === 2 ? " and " : " to ") + newTops[newTops.length - 1].name;
        if (tops.length === 1 && inside) message += ", " + (many ? "each " : "") + "with its own " + inside + (inside === 1 ? " comp" : " comps") + " inside";
        return message + ".";
    }

    function hasExpressions(group) {
        if (!group) return false;
        try { if (group.canSetExpression && group.expressionEnabled) return true; } catch (ignore) {}
        var count = 0;
        try { count = group.numProperties || 0; } catch (ignore2) {}
        for (var i = 1; i <= count; i++) {
            var child;
            try { child = group.property(i); } catch (ignore3) { continue; }
            if (hasExpressions(child)) return true;
        }
        return false;
    }

    function hasLayerReferences(group) {
        if (!group) return false;
        try {
            if (typeof PropertyValueType !== "undefined" &&
                group.propertyValueType === PropertyValueType.LAYER_INDEX &&
                (group.numKeys || group.value)) return true;
        } catch (ignore) {}
        var count = 0;
        try { count = group.numProperties || 0; } catch (ignore2) {}
        for (var i = 1; i <= count; i++) {
            var child;
            try { child = group.property(i); } catch (ignore3) { continue; }
            if (hasLayerReferences(child)) return true;
        }
        return false;
    }

    function checkStaticValue(property, expected, label) {
        if (!property || property.expressionEnabled || property.numKeys) throw new Error("Uncomp requires static " + label + ".");
        var actual = property.value;
        if (typeof expected.length === "number") {
            if (!actual || typeof actual.length !== "number" || actual.length < expected.length) throw new Error("Unsupported " + label + ".");
            for (var i = 0; i < expected.length; i++) {
                if (Math.abs(actual[i] - expected[i]) > 0.001) throw new Error("Uncomp requires the precomp layer's " + label + " to be unchanged.");
            }
        } else if (Math.abs(actual - expected) > 0.001) {
            throw new Error("Uncomp requires the precomp layer's " + label + " to be unchanged.");
        }
    }

    // Move layer contents into the containing comp without editing the source comp.
    // The original is retained when AE's flattening/compositing can change pixels.
    function copyTransformProperty(source, target) {
        if (!source || !target) return;
        if (source.dimensionsSeparated) throw new Error("Uncomp cannot copy separated Position dimensions yet.");
        if (source.numKeys) {
            for (var k = 1; k <= source.numKeys; k++) {
                target.setValueAtTime(source.keyTime(k), source.keyValue(k));
                try { target.setInterpolationTypeAtKey(k, source.keyInInterpolationType(k), source.keyOutInterpolationType(k)); } catch (ignore) {}
                try { target.setTemporalEaseAtKey(k, source.keyInTemporalEase(k), source.keyOutTemporalEase(k)); } catch (ignore2) {}
                try { target.setSpatialTangentsAtKey(k, source.keyInSpatialTangent(k), source.keyOutSpatialTangent(k)); } catch (ignore3) {}
                try { target.setTemporalContinuousAtKey(k, source.keyTemporalContinuous(k)); } catch (ignore4) {}
                try { target.setTemporalAutoBezierAtKey(k, source.keyTemporalAutoBezier(k)); } catch (ignore5) {}
                try { target.setSpatialContinuousAtKey(k, source.keySpatialContinuous(k)); } catch (ignore6) {}
                try { target.setSpatialAutoBezierAtKey(k, source.keySpatialAutoBezier(k)); } catch (ignore7) {}
                try { target.setRovingAtKey(k, source.keyRoving(k)); } catch (ignore8) {}
            }
        } else target.setValue(source.value);
        if (source.expressionEnabled && target.canSetExpression) {
            target.expression = source.expression;
            target.expressionEnabled = true;
        }
    }

    function precompNeedsController(layer, source, comp) {
        if (layer.parent || layer.threeDLayer || source.width !== comp.width || source.height !== comp.height) return true;
        try {
            checkStaticValue(transform(layer, "ADBE Anchor Point"), [source.width / 2, source.height / 2], "Anchor Point");
            checkStaticValue(transform(layer, "ADBE Position"), [comp.width / 2, comp.height / 2], "Position");
            checkStaticValue(transform(layer, "ADBE Scale"), [100, 100], "Scale");
            checkStaticValue(transform(layer, "ADBE Rotate Z"), 0, "Rotation");
            return false;
        } catch (ignore) { return true; }
    }

    function copyLayerIndexProperties(source, target, sourceLayers, copies) {
        if (!source || !target) return;
        var isLayerIndex = false;
        try { isLayerIndex = typeof PropertyValueType !== "undefined" && source.propertyValueType === PropertyValueType.LAYER_INDEX; } catch (ignoreType) {}
        if (isLayerIndex) {
            try {
                var keys = source.numKeys || 0;
                for (var k = 0; k <= keys; k++) {
                    if (keys && k === 0) continue;
                    var index = keys ? source.keyValue(k) : source.value;
                    var mapped = index > 0 && index <= sourceLayers.length ? copies[index - 1].index : 0;
                    if (keys) target.setValueAtKey(k, mapped); else target.setValue(mapped);
                }
                return;
            } catch (err) { throw new Error("Could not reconnect a layer reference: " + err.toString()); }
        }
        var count = 0;
        try { count = source.numProperties || 0; } catch (ignore) {}
        for (var i = 1; i <= count; i++) {
            var from, to;
            try { from = source.property(i); to = target.property(i); } catch (ignore2) { continue; }
            copyLayerIndexProperties(from, to, sourceLayers, copies);
        }
    }

    function uncompSelected() {
        var comp = activeComp(), layers = selectedLayers(comp, 1);
        if (layers.length !== 1) throw new Error("Select one precomp layer to Uncomp.");
        var precomp = layers[0], source = precomp.source;
        if (!(source instanceof CompItem)) throw new Error("Select a precomp layer to Uncomp.");
        if (precomp.locked || !precomp.enabled) throw new Error("Enable and unlock the selected precomp first.");
        if (precomp.stretch !== 100 || precomp.timeRemapEnabled)
            throw new Error("Uncomp cannot preserve time stretch or time remapping yet.");
        if (transform(precomp, "ADBE Position").dimensionsSeparated)
            throw new Error("Uncomp cannot copy separated Position dimensions yet.");
        if (!source.numLayers) throw new Error("The selected precomp has no layers.");

        var children = [], copies = [], controller = null, complex = false, i;
        var effects = precomp.property("ADBE Effect Parade"), masks = precomp.property("ADBE Mask Parade");
        if ((effects && effects.numProperties) || (masks && masks.numProperties) || precomp.hasTrackMatte ||
            precomp.isTrackMatte || precomp.adjustmentLayer || precomp.guideLayer || precomp.collapseTransformation ||
            precomp.threeDLayer || (precomp.motionBlur && comp.motionBlur) ||
            source.width !== comp.width || source.height !== comp.height ||
            (source.frameRate && comp.frameRate && Math.abs(source.frameRate - comp.frameRate) > 0.0001) ||
            (source.pixelAspect && comp.pixelAspect && Math.abs(source.pixelAspect - comp.pixelAspect) > 0.0001) ||
            (typeof BlendingMode !== "undefined" && precomp.blendingMode !== BlendingMode.NORMAL)) complex = true;
        try { checkStaticValue(transform(precomp, "ADBE Opacity"), 100, "Opacity"); } catch (ignore) { complex = true; }
        for (i = 1; i <= comp.numLayers; i++) {
            var outside = comp.layer(i);
            if (outside !== precomp && (outside.parent === precomp || outside.trackMatteLayer === precomp)) complex = true;
        }
        for (i = 1; i <= source.numLayers; i++) {
            var child = source.layer(i), parent = child.parent, matte = null, matteType = null;
            try { matte = child.trackMatteLayer; matteType = child.trackMatteType; } catch (ignore2) {}
            if (!matte && child.hasTrackMatte && i > 1) { matte = source.layer(i - 1); matteType = child.trackMatteType; }
            if (child.threeDLayer || child.adjustmentLayer || child.guideLayer ||
                child.matchName === "ADBE Camera Layer" || child.matchName === "ADBE Light Layer" ||
                hasExpressions(child) || hasExpressions(child.property("ADBE Transform Group")) || hasExpressions(child.property("ADBE Effect Parade")) ||
                hasExpressions(child.property("ADBE Text Properties")) || hasExpressions(child.property("ADBE Root Vectors Group")) ||
                (typeof BlendingMode !== "undefined" && child.blendingMode && child.blendingMode !== BlendingMode.NORMAL)) complex = true;
            children.push({ layer: child, parent: parent, matte: matte, matteType: matteType, locked: child.locked,
                start: Math.max(precomp.inPoint, precomp.startTime + child.inPoint),
                end: Math.min(precomp.outPoint, precomp.startTime + child.outPoint) });
        }
        function childIndex(layer) {
            for (var j = 0; j < children.length; j++) if (children[j].layer === layer) return j;
            return -1;
        }
        var originalEnabled = precomp.enabled;
        try {
            if (precompNeedsController(precomp, source, comp)) {
                controller = comp.layers.addNull();
                controller.name = precomp.name + " - Transform";
                controller.threeDLayer = !!precomp.threeDLayer;
                controller.moveBefore(precomp);
                var propNames = ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Rotate Z"];
                if (precomp.threeDLayer) propNames = propNames.concat(["ADBE Orientation", "ADBE Rotate X", "ADBE Rotate Y"]);
                for (i = 0; i < propNames.length; i++) copyTransformProperty(transform(precomp, propNames[i]), transform(controller, propNames[i]));
                if (precomp.parent) controller.setParentWithJump(precomp.parent);
                if (hasExpressions(precomp.property("ADBE Transform Group"))) complex = true;
            }
            for (i = 0; i < children.length; i++) {
                var entry = children[i];
                try {
                    if (entry.locked) entry.layer.locked = false;
                    if (entry.parent) entry.layer.setParentWithJump(null);
                    var known = [];
                    for (var kn = 1; kn <= comp.numLayers; kn++) known.push(comp.layer(kn));
                    entry.layer.copyToComp(comp);
                } finally {
                    try { if (entry.parent) entry.layer.setParentWithJump(entry.parent); }
                    finally { if (entry.locked) entry.layer.locked = true; }
                }
                var copy = null;
                for (var cn = 1; cn <= comp.numLayers && !copy; cn++) {
                    var candidate = comp.layer(cn), seen = false;
                    for (var kk = 0; kk < known.length; kk++) if (known[kk] === candidate) { seen = true; break; }
                    if (!seen) copy = candidate;
                }
                if (!copy) throw new Error('Could not copy "' + entry.layer.name + '" out of the precomp.');
                copies.push(copy);
                if (copy.locked) copy.locked = false;
                copy.startTime = copy.startTime + precomp.startTime;
                if (entry.end > entry.start) { copy.inPoint = entry.start; copy.outPoint = entry.end; }
                else copy.enabled = false; // Still copy hidden parents and mattes needed by visible children.
                copy.moveBefore(precomp);
            }
            for (i = 0; i < children.length; i++) {
                var parentIndex = childIndex(children[i].parent);
                if (parentIndex >= 0) copies[i].setParentWithJump(copies[parentIndex]);
                else if (controller) copies[i].setParentWithJump(controller);
            }
            for (i = 0; i < children.length; i++) {
                var matteIndex = childIndex(children[i].matte);
                if (matteIndex >= 0) {
                    if (typeof copies[i].setTrackMatte === "function") copies[i].setTrackMatte(copies[matteIndex], children[i].matteType);
                    else { copies[i].trackMatteType = children[i].matteType; complex = true; }
                }
                copyLayerIndexProperties(children[i].layer, copies[i], children, copies);
            }
            if (complex) { precomp.enabled = false; precomp.selected = false; } else precomp.remove();
            if (controller) controller.selected = false;
            for (i = 0; i < copies.length; i++) {
                copies[i].selected = true;
                copies[i].locked = children[i].locked;
            }
            if (complex) return "Layers extracted. Original precomp kept disabled: check 3D, effects, expressions, or compositing.";
            return "";
        } catch (err) {
            try { precomp.enabled = originalEnabled; } catch (ignore3) {}
            for (i = copies.length - 1; i >= 0; i--) {
                try { copies[i].locked = false; copies[i].remove(); } catch (ignore4) {}
            }
            if (controller) try { controller.remove(); } catch (ignore5) {}
            throw err;
        }
    }

    function flip(axis) {
        var comp = activeComp(), layers = selectedLayers(comp, 1);
        for (var c = 0; c < layers.length; c++) {
            require2D(layers[c]); checkEditable(transform(layers[c], "ADBE Scale"));
        }
        for (var i = 0; i < layers.length; i++) {
            require2D(layers[i]);
            var prop = transform(layers[i], "ADBE Scale"); checkEditable(prop);
            if (prop.numKeys) {
                for (var k = 1; k <= prop.numKeys; k++) { var keyed = prop.keyValue(k); keyed[axis] *= -1; prop.setValueAtKey(k, keyed); }
            } else { var value = prop.value; value[axis] *= -1; prop.setValue(value); }
        }
    }

    function isTextLayer(layer) {
        try { return !!layer.property("ADBE Text Properties"); } catch (ignore) { return false; }
    }

    function isShapeLayer(layer) {
        try { return !!layer.property("ADBE Root Vectors Group"); } catch (ignore) { return false; }
    }

    function nullSelection(comp, layers) {
        var roots = [], boxes = [], parent = null, useWorld = false, is3D = false;
        var selected = {}, i;
        for (i = 0; i < layers.length; i++) selected[layers[i].index] = true;
        for (i = 0; i < layers.length; i++) {
            var layer = layers[i], ancestor = layer, hasSelectedAncestor = false;
            while (ancestor) {
                if (ancestor.threeDLayer || ancestor.matchName === "ADBE Camera Layer" || ancestor.matchName === "ADBE Light Layer") is3D = true;
                ancestor = ancestor.parent;
                if (ancestor && selected[ancestor.index]) hasSelectedAncestor = true;
            }
            if (!hasSelectedAncestor) {
                if (layer.locked) throw new Error('Unlock "' + layer.name + '" first.');
                if (roots.length && layer.parent !== parent) throw new Error("Select layers with the same parent to group them under one Null.");
                parent = layer.parent;
                roots.push(layer);
            }
            // A camera, light, audio-only layer, or existing null has a pivot rather than artwork bounds.
            var rect, pivot = [0, 0, 0];
            if (layer.nullLayer || layer.hasVideo === false || !layer.sourceRectAtTime) {
                var anchor = transform(layer, "ADBE Anchor Point");
                if (anchor) pivot = anchor.valueAtTime(comp.time, false);
                rect = {left:pivot[0], top:pivot[1], width:0, height:0};
            } else {
                rect = layer.sourceRectAtTime(comp.time, isShapeLayer(layer));
            }
            boxes.push({layer:layer, rect:rect, z:pivot[2] || 0});
            // sourcePointToComp has a first-character limitation on text layers.
            if (isTextLayer(layer) || layer.locked) useWorld = true;
        }
        return {roots:roots, parent:parent, boxes:boxes, is3D:is3D, useWorld:is3D || useWorld || (parent && isTextLayer(parent))};
    }

    function nullCenter(comp, selection, position) {
        var boxes = selection.boxes, i, box, rect;
        if (!boxes.length) return [comp.width / 2, comp.height / 2];
        if (!selection.useWorld) {
            var bounds = [];
            for (i = 0; i < boxes.length; i++) bounds.push(layerBounds(boxes[i].layer, comp.time, boxes[i].rect));
            var union = unionBounds(bounds), center = [axisValue(union, "x", 0.5), axisValue(union, "y", 0.5)];
            return selection.parent ? selection.parent.compPointToSource(center) : center;
        }
        // ExtendScript has no layer.toWorld(). Sample once on the new Null, using
        // current layer indices and the host's own 3D, text and parenting transforms.
        var data = [];
        for (i = 0; i < boxes.length; i++) {
            box = boxes[i]; rect = box.rect;
            data.push("[" + [box.layer.index, rect.left, rect.top, rect.width, rect.height, box.z].join(",") + "]");
        }
        var expression = [
            "var boxes = [" + data.join(",") + "], low = [Infinity,Infinity,Infinity], high = [-Infinity,-Infinity,-Infinity];",
            "for (var i=0; i<boxes.length; i++) {",
            "  var b=boxes[i], target=thisComp.layer(b[0]);",
            "  for (var j=0; j<4; j++) {",
            "    var p=target.toWorld([b[1]+(j%2)*b[3], b[2]+Math.floor(j/2)*b[4], b[5]], time);",
            "    for (var d=0; d<3; d++) { var v=d<p.length?p[d]:0; low[d]=Math.min(low[d],v); high[d]=Math.max(high[d],v); }",
            "  }", "}",
            "var center=[(low[0]+high[0])/2,(low[1]+high[1])/2,(low[2]+high[2])/2];",
            selection.parent ? "center=thisComp.layer(" + selection.parent.index + ").fromWorld(center,time);" : "",
            selection.is3D ? "[center[0],center[1],center.length>2?center[2]:0];" : "[center[0],center[1]];"
        ].join("\n");
        try {
            position.expression = expression;
            var value = position.valueAtTime(comp.time, false);
            if (position.expressionError || !position.expressionEnabled) throw new Error("Could not measure the selection center. " + (position.expressionError || ""));
            return value;
        } finally { position.expression = ""; }
    }

    function createNull() {
        var comp = activeComp(), layers = selectedLayers(comp, 0), selection = nullSelection(comp, layers);
        var control = null, i;
        try {
            // Flat selections can be measured before the layer stack changes.
            var center = selection.useWorld ? null : nullCenter(comp, selection, null);
            control = comp.layers.addNull();
            control.name = "Null";
            control.label = 2; // Yellow in AE's default label palette.
            if (comp.time > 0 && comp.time < control.outPoint) { control.inPoint = comp.time; control.outPoint = Math.min(control.outPoint, comp.duration); }
            if (selection.is3D) control.threeDLayer = true;
            if (selection.parent) control.setParentWithJump(selection.parent);
            var w = control.source ? control.source.width : 100, h = control.source ? control.source.height : 100;
            transform(control, "ADBE Anchor Point").setValue(selection.is3D ? [w/2, h/2, 0] : [w/2, h/2]);
            var position = transform(control, "ADBE Position");
            if (selection.useWorld) center = nullCenter(comp, selection, position);
            for (i = 0; i < center.length; i++) if (!isFinite(center[i])) throw new Error("Invalid selection center.");
            position.setValue(center);
            // AE compensates child transforms when assigning .parent. Only reparent roots.
            var topLayer = null;
            for (i = 0; i < selection.roots.length; i++) {
                var root = selection.roots[i];
                root.parent = control;
                if (!topLayer || root.index < topLayer.index) topLayer = root;
            }
            if (topLayer) control.moveBefore(topLayer);
        } catch (error) {
            if (control) {
                try {
                    for (i = selection.roots.length - 1; i >= 0; i--)
                        if (selection.roots[i].parent === control) selection.roots[i].parent = selection.parent;
                    control.remove();
                    for (i = 0; i < layers.length; i++) if (!layers[i].locked) layers[i].selected = true;
                } catch (restoreError) { throw new Error("Use Undo to restore the previous layer setup. " + error.toString()); }
            }
            throw error;
        }
    }

    function shapePaintPlan(group, plans) {
        if (!group) return;
        var fill = null, stroke = null, i, p;
        for (i = 1; i <= group.numProperties; i++) {
            p = group.property(i);
            if (p.matchName === "ADBE Vector Graphic - Fill" && !fill) fill = p;
            if (p.matchName === "ADBE Vector Graphic - Stroke" && !stroke) stroke = p;
        }
        if (fill || stroke) {
            var fc = fill ? fill.property("ADBE Vector Fill Color") : null;
            var sc = stroke ? stroke.property("ADBE Vector Stroke Color") : null;
            if (fc) { checkEditable(fc); if (fc.numKeys) throw new Error("Swap needs static shape fill colors."); }
            if (sc) { checkEditable(sc); if (sc.numKeys) throw new Error("Swap needs static shape stroke colors."); }
            var strokeWidth = stroke ? stroke.property("ADBE Vector Stroke Width") : null;
            var strokeVisible = !!(stroke && stroke.enabled);
            if (strokeVisible && strokeWidth && !strokeWidth.numKeys && strokeWidth.value <= 0) strokeVisible = false;
            plans.push({group: group, fillIndex: fill ? fill.propertyIndex : 0, strokeIndex: stroke ? stroke.propertyIndex : 0,
                fillOn: !!(fill && fill.enabled), strokeOn: strokeVisible,
                fillColor: fc ? fc.value : null, strokeColor: sc ? sc.value : null});
        }
        for (i = 1; i <= group.numProperties; i++) {
            p = group.property(i);
            if (p.matchName === "ADBE Vector Group") shapePaintPlan(p.property("ADBE Vectors Group"), plans);
        }
    }

    function applyShapeSwap(plan) {
        if (!plan.fillOn && !plan.strokeOn) return false;
        var group = plan.group, fill, stroke;
        if (!plan.fillIndex && plan.strokeOn) {
            if (!group.canAddProperty("ADBE Vector Graphic - Fill")) throw new Error("Cannot add a fill to this shape group.");
            fill = group.addProperty("ADBE Vector Graphic - Fill"); plan.fillIndex = fill.propertyIndex;
        }
        if (!plan.strokeIndex && plan.fillOn) {
            if (!group.canAddProperty("ADBE Vector Graphic - Stroke")) throw new Error("Cannot add a stroke to this shape group.");
            stroke = group.addProperty("ADBE Vector Graphic - Stroke"); plan.strokeIndex = stroke.propertyIndex;
        }
        // Adding a shape property invalidates sibling references, so reacquire them by index.
        fill = plan.fillIndex ? group.property(plan.fillIndex) : null;
        stroke = plan.strokeIndex ? group.property(plan.strokeIndex) : null;
        if (plan.strokeOn) fill.property("ADBE Vector Fill Color").setValue(plan.strokeColor);
        if (plan.fillOn) {
            stroke.property("ADBE Vector Stroke Color").setValue(plan.fillColor);
            var width = stroke.property("ADBE Vector Stroke Width");
            if (width && !width.numKeys && width.value <= 0) width.setValue(2);
        }
        if (fill) fill.enabled = plan.strokeOn;
        if (stroke) stroke.enabled = plan.fillOn;
        return true;
    }

    function swapTextDocument(doc) {
        var text = String(doc.text), count = 0, i;
        if (doc.characterRange && text.length) {
            for (i = 0; i < text.length; i++) {
                var c = doc.characterRange(i, i + 1), f = c.applyFill, s = c.applyStroke;
                if (!f && !s) continue;
                var a = f ? c.fillColor : null, b = s ? c.strokeColor : null;
                if (s) c.fillColor = b;
                if (f) c.strokeColor = a;
                c.applyFill = !!s; c.applyStroke = !!f;
                if (f && c.strokeWidth <= 0) c.strokeWidth = 2;
                count++;
            }
        } else {
            var fillOn = doc.applyFill, strokeOn = doc.applyStroke;
            if (!fillOn && !strokeOn) return false;
            var fillColor = fillOn ? doc.fillColor : null, strokeColor = strokeOn ? doc.strokeColor : null;
            if (strokeOn) doc.fillColor = strokeColor;
            if (fillOn) doc.strokeColor = fillColor;
            doc.applyFill = !!strokeOn; doc.applyStroke = !!fillOn;
            if (fillOn && doc.strokeWidth <= 0) doc.strokeWidth = 2;
            count++;
        }
        return count > 0;
    }

    function swapFillStroke() {
        var comp = activeComp(), layers = selectedLayers(comp, 1), shapes = [], texts = [], i, p;
        for (i = 0; i < layers.length; i++) {
            if (layers[i].locked) throw new Error('Unlock "' + layers[i].name + '" first.');
            if (isTextLayer(layers[i])) {
                p = layers[i].property("ADBE Text Properties").property("ADBE Text Document");
                checkEditable(p);
                if (p.numKeys) throw new Error("Swap needs static Source Text. Animated text is not changed.");
                texts.push(p);
            } else if (isShapeLayer(layers[i])) shapePaintPlan(layers[i].property("ADBE Root Vectors Group"), shapes);
        }
        var count = 0;
        for (i = 0; i < texts.length; i++) {
            var doc = texts[i].value;
            if (swapTextDocument(doc)) { texts[i].setValue(doc); count++; }
        }
        // Process deepest groups first, before adding sibling properties higher in the tree.
        for (i = shapes.length - 1; i >= 0; i--) if (applyShapeSwap(shapes[i])) count++;
        if (!count) throw new Error("Select a text or shape layer with a solid fill or stroke.");
    }

    function createShapes() {
        var comp = activeComp(), layers = selectedLayers(comp, 1), converted = 0;
        for (var i = 0; i < layers.length; i++) {
            var layer = layers[i], command = 0;
            if (layer.matchName === "ADBE Text Layer") command = 3781;
            else if (layer.source && layer.source.file && /\.(ai|eps|pdf)$/i.test(layer.source.file.name)) command = 3973;
            if (!command) continue;
            for (var j = 1; j <= comp.numLayers; j++) comp.layer(j).selected = false;
            layer.selected = true;
            var before = comp.numLayers;
            app.executeCommand(command);
            if (comp.numLayers > before) converted++;
        }
        if (!converted) throw new Error("Select text or an Illustrator/vector footage layer that After Effects can convert.");
    }


    function findProperty(group, matchName) {
        for (var i = 1; i <= group.numProperties; i++) {
            var item = group.property(i);
            if (item.matchName === matchName) return true;
            if (item.numProperties && findProperty(item, matchName)) return true;
        }
        return false;
    }

    function smartSelection() {
        var comp = activeComp(), layers = selectedLayers(comp, 1), sample = layers[0];
        var dialog = new Window("dialog", "Smart Selection");
        dialog.orientation = "column"; dialog.alignChildren = ["fill", "top"];
        dialog.add("statictext", undefined, "Match the first selected layer:");
        var mode = dialog.add("dropdownlist", undefined, ["Layer type", "Layer label color", "Layer name", "Selected property"]);
        mode.selection = 0;
        var row = dialog.add("group"); row.alignment = "right";
        row.add("button", undefined, "Cancel", {name: "cancel"});
        row.add("button", undefined, "Select", {name: "ok"});
        if (dialog.show() !== 1) return;
        var choice = mode.selection.index, matchName = "";
        if (choice === 3) {
            if (!sample.selectedProperties.length) throw new Error("Select one property on the reference layer first.");
            matchName = sample.selectedProperties[0].matchName;
        }
        for (var i = 1; i <= comp.numLayers; i++) {
            var candidate = comp.layer(i), match = false;
            if (choice === 0) match = candidate.matchName === sample.matchName;
            if (choice === 1) match = candidate.label === sample.label;
            if (choice === 2) match = candidate.name === sample.name;
            if (choice === 3) match = findProperty(candidate, matchName);
            candidate.selected = match;
        }
    }

    function composedTextParts(doc, mode) {
        var text = String(doc.text), lines = [], out = [], i, j;
        if (doc.composedLineRange && doc.composedLineCount > 0) {
            for (i = 0; i < doc.composedLineCount; i++) {
                var range = doc.composedLineRange(i, i + 1);
                lines.push({start: range.characterStart, end: range.characterEnd, index: i});
            }
        } else {
            var rx = /[^\r\n]*(?:\r\n|\r|\n|$)/g, match;
            while ((match = rx.exec(text)) && match[0].length) lines.push({start: match.index, end: match.index + match[0].length, index: lines.length});
        }
        for (i = 0; i < lines.length; i++) {
            var line = lines[i], end = line.end;
            while (end > line.start && /[\r\n]/.test(text.charAt(end - 1))) end--;
            if (end <= line.start) continue;
            if (mode === 2) {
                if (/\S/.test(text.substring(line.start, end))) out.push({start: line.start, end: end, line: line.index, lineStart: line.start});
            } else if (mode === 0) {
                var chunk = text.substring(line.start, end), words = /\S+/g, m;
                while ((m = words.exec(chunk)) !== null) out.push({start: line.start + m.index, end: line.start + m.index + m[0].length, line: line.index, lineStart: line.start});
            } else {
                for (j = line.start; j < end; j++) {
                    var start = j, code = text.charCodeAt(j);
                    if (code >= 0xD800 && code <= 0xDBFF && j + 1 < end) {
                        var next = text.charCodeAt(j + 1); if (next >= 0xDC00 && next <= 0xDFFF) j++;
                    }
                    if (!/\s/.test(text.substring(start, j + 1))) out.push({start: start, end: j + 1, line: line.index, lineStart: line.start});
                }
            }
        }
        return out;
    }

    function keepTextRange(doc, start, end) {
        var text = String(doc.text);
        if (doc.characterRange) {
            if (end < text.length) doc.characterRange(end, text.length).text = "";
            if (start > 0) doc.characterRange(0, start).text = "";
        } else doc.text = text.substring(start, end);
        return doc;
    }

    function textDocumentProperty(layer) {
        return layer.property("ADBE Text Properties").property("ADBE Text Document");
    }

    function baselineXY(doc, line) {
        var data = doc.baselineLocs, idx = line * 4;
        if (!data || data.length < idx + 4 || !isFinite(data[idx]) || Math.abs(data[idx]) > 10000000 || Math.abs(data[idx + 1]) > 10000000) {
            throw new Error("Cannot measure this text line. Check for empty or overflowing text.");
        }
        return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
    }

    function splitText(mode) {
        var comp = activeComp(), layers = selectedLayers(comp, 1), jobs = [], madeAll = [], disabled = [], i;
        for (i = 0; i < layers.length; i++) {
            if (!isTextLayer(layers[i])) continue;
            var layer = layers[i]; require2D(layer); checkPosition(layer, true);
            var source = textDocumentProperty(layer); checkEditable(source);
            if (source.numKeys) throw new Error("Split needs static Source Text.");
            var scale = transform(layer, "ADBE Scale"), rot = transform(layer, "ADBE Rotate Z");
            checkEditable(scale); checkEditable(rot);
            if (scale.numKeys || rot.numKeys) throw new Error("Split needs static Scale and Rotation.");
            var doc = source.value, parts = composedTextParts(doc, mode);
            if (!parts.length) throw new Error("No visible text to split in " + layer.name + ".");
            if (parts.length > 250) throw new Error("Split is limited to 250 items per layer.");
            var baselines = [];
            for (var j = 0; j < parts.length; j++) {
                if (!baselines[parts[j].line]) baselines[parts[j].line] = baselineXY(doc, parts[j].line);
            }
            jobs.push({layer: layer, source: source, text: String(doc.text), parts: parts, baselines: baselines});
        }
        if (!jobs.length) throw new Error("Select a text layer before using Split.");
        try {
            for (i = 0; i < jobs.length; i++) {
                var job = jobs[i], probe = job.layer.duplicate();
                madeAll.push(probe); probe.enabled = false; probe.name = "Workflow temporary measurement";
                var probeProp = textDocumentProperty(probe);
                // AE inserts each duplicate directly above its source. Create the
                // last text part first so the first part ends up at the bottom.
                for (var n = job.parts.length - 1; n >= 0; n--) {
                    var item = job.parts[n], advance = 0, base = job.baselines[item.line];
                    if (item.start > item.lineStart) {
                        var measureDoc = keepTextRange(job.source.value, item.lineStart, item.start);
                        measureDoc.justification = ParagraphJustification.LEFT_JUSTIFY;
                        probeProp.setValue(measureDoc);
                        var measureBase = baselineXY(probeProp.value, 0);
                        advance = measureBase[2] - measureBase[0];
                    }
                    var copy = job.layer.duplicate(); madeAll.push(copy);
                    var copyProp = textDocumentProperty(copy), copyDoc = keepTextRange(job.source.value, item.start, item.end);
                    copyProp.setValue(copyDoc); copy.name = job.text.substring(item.start, item.end);
                    var newBase = baselineXY(copyProp.value, 0);
                    var expected = job.layer.sourcePointToComp([base[0] + advance, base[1]]);
                    var actual = copy.sourcePointToComp([newBase[0], newBase[1]]);
                    moveByComp(copy, comp.time, expected[0] - actual[0], expected[1] - actual[1]);
                }
                for (var q = madeAll.length - 1; q >= 0; q--) if (madeAll[q] === probe) { madeAll.splice(q, 1); break; }
                probe.remove();
                disabled.push({layer: job.layer, enabled: job.layer.enabled}); job.layer.enabled = false;
            }
        } catch (error) {
            for (i = madeAll.length - 1; i >= 0; i--) try { madeAll[i].remove(); } catch (ignoreRemove) {}
            for (i = 0; i < disabled.length; i++) try { disabled[i].layer.enabled = disabled[i].enabled; } catch (ignoreRestore) {}
            throw error;
        }
    }

    function orderedLayers(layers) {
        layers.sort(function (a, b) { return a.index - b.index; });
        if (direction === 0) layers.reverse();
        if (direction === 2) {
            for (var i = layers.length - 1; i > 0; i--) {
                var j = Math.floor(Math.random() * (i + 1)), temp = layers[i]; layers[i] = layers[j]; layers[j] = temp;
            }
        }
        return layers;
    }

    function captureKey(property, index) {
        var key = {time: property.keyTime(index), value: property.keyValue(index),
            inType: property.keyInInterpolationType(index), outType: property.keyOutInterpolationType(index),
            inEase: property.keyInTemporalEase(index), outEase: property.keyOutTemporalEase(index)};
        try { key.temporalContinuous = property.keyTemporalContinuous(index); key.temporalAuto = property.keyTemporalAutoBezier(index); } catch (ignore) {}
        if (property.isSpatial) {
            try { key.inTangent = property.keyInSpatialTangent(index); key.outTangent = property.keyOutSpatialTangent(index);
                key.spatialContinuous = property.keySpatialContinuous(index); key.spatialAuto = property.keySpatialAutoBezier(index); key.roving = property.keyRoving(index); } catch (ignoreSpatial) {}
        }
        try { key.label = property.keyLabel(index); } catch (ignoreLabel) {}
        return key;
    }

    function visitSelectedKeyProperties(layers, visit) {
        for (var i = 0; i < layers.length; i++) {
            if (layers[i].locked) throw new Error('Unlock "' + layers[i].name + '" first.');
            var selected = layers[i].selectedProperties;
            for (var j = 0; j < selected.length; j++) {
                var prop = selected[j], indices;
                try { indices = prop.selectedKeys; } catch (ignoreSelectedKeys) { continue; }
                if (prop.propertyType !== PropertyType.PROPERTY || !indices || !indices.length) continue;
                visit(prop, layers[i], indices);
            }
        }
    }

    function gatherKeyProperties(layers) {
        var found = [];
        visitSelectedKeyProperties(layers, function (prop, layer, indices) {
            var keys = [], copyIndices = [];
            for (var k = 0; k < indices.length; k++) { copyIndices.push(indices[k]); keys.push(captureKey(prop, indices[k])); }
            copyIndices.sort(function (a, b) { return a - b; });
            found.push({property:prop, layer:layer, keys:keys, selectedIndices:copyIndices});
        });
        return found;
    }

    function validateKeyMoves(items, minTime) {
        if (minTime === undefined) minTime = 0;
        for (var i = 0; i < items.length; i++) {
            var item = items[i], prop = item.property, targets = [];
            for (var k = 0; k < item.keys.length; k++) {
                var key = item.keys[k], target = key.target !== undefined ? key.target : key.time + (item.delta || 0);
                if (target < minTime - 0.000001) throw new Error("A keyframe would move before the composition start.");
                for (var t = 0; t < targets.length; t++) if (Math.abs(targets[t] - target) < 0.000001) throw new Error("Two selected keyframes would overlap. Increase Offset or reduce Step.");
                targets.push(target);
                for (var n = 1; n <= prop.numKeys; n++) {
                    var selected = false;
                    for (var s = 0; s < item.selectedIndices.length; s++) if (item.selectedIndices[s] === n) { selected = true; break; }
                    if (!selected && Math.abs(prop.keyTime(n) - target) < 0.000001) throw new Error("Moving keyframes would overwrite an unselected keyframe.");
                }
            }
        }
    }

    function writeKey(property, key, time) {
        property.setValueAtTime(time, key.value);
        var index = property.nearestKeyIndex(time);
        property.setInterpolationTypeAtKey(index, key.inType, key.outType);
        try { property.setTemporalEaseAtKey(index, key.inEase, key.outEase); } catch (ignoreEase) {}
        try { property.setTemporalContinuousAtKey(index, key.temporalContinuous); property.setTemporalAutoBezierAtKey(index, key.temporalAuto); } catch (ignoreTemporal) {}
        if (property.isSpatial && key.inTangent) {
            try { property.setSpatialTangentsAtKey(index, key.inTangent, key.outTangent);
                property.setSpatialContinuousAtKey(index, key.spatialContinuous); property.setSpatialAutoBezierAtKey(index, key.spatialAuto); } catch (ignoreSpatial) {}
        }
        try { if (key.label !== undefined) property.setLabelAtKey(index, key.label); } catch (ignoreLabel) {}
        try { property.setSelectedAtKey(index, true); } catch (ignoreSelection) {}
    }

    function applyKeyMoves(items, minTime) {
        validateKeyMoves(items, minTime);
        for (var i = 0; i < items.length; i++) {
            var item = items[i], prop = item.property, changed = false;
            for (var k = 0; k < item.keys.length; k++) {
                var target = item.keys[k].target !== undefined ? item.keys[k].target : item.keys[k].time + (item.delta || 0);
                if (Math.abs(target - item.keys[k].time) > 0.000001) changed = true;
            }
            if (!changed) continue;
            for (k = item.selectedIndices.length - 1; k >= 0; k--) prop.removeKey(item.selectedIndices[k]);
            for (var j = 0; j < item.keys.length; j++) {
                target = item.keys[j].target !== undefined ? item.keys[j].target : item.keys[j].time + (item.delta || 0);
                writeKey(prop, item.keys[j], target);
            }
            if (prop.isSpatial) for (var r = 0; r < item.keys.length; r++) {
                target = item.keys[r].target !== undefined ? item.keys[r].target : item.keys[r].time + (item.delta || 0);
                try { if (item.keys[r].roving !== undefined) prop.setRovingAtKey(prop.nearestKeyIndex(target), item.keys[r].roving); } catch (ignoreRoving) {}
            }
        }
    }

    function sequence(offsetFrames, step) {
        var comp = activeComp(), layers = orderedLayers(selectedLayers(comp, 1)), props = gatherKeyProperties(layers);
        var interval = offsetFrames * comp.frameDuration, i, j;
        if (props.length) {
            var used = [], earliest = Infinity;
            for (i = 0; i < layers.length; i++) for (j = 0; j < props.length; j++) {
                if (props[j].layer === layers[i]) { used.push(layers[i]); break; }
            }
            if (used.length === 1) {
                var times = [];
                for (i = 0; i < props.length; i++) for (j = 0; j < props[i].keys.length; j++) {
                    var time = props[i].keys[j].time, exists = false;
                    for (var t = 0; t < times.length; t++) if (Math.abs(times[t] - time) < 0.000001) exists = true;
                    if (!exists) times.push(time);
                }
                if (times.length < 2) throw new Error("Select at least two keyframes to sequence one layer.");
                if (!interval) throw new Error("Use a non-zero Offset when sequencing keyframes on one layer.");
                times.sort(function (a, b) { return a - b; });
                for (i = 0; i < props.length; i++) for (j = 0; j < props[i].keys.length; j++) {
                    for (t = 0; t < times.length; t++) if (Math.abs(times[t] - props[i].keys[j].time) < 0.000001) break;
                    // Step groups layers; individual keys remain distinct on one layer.
                    props[i].keys[j].target = times[0] + t * interval;
                }
            } else {
                var first = [];
                for (i = 0; i < used.length; i++) {
                    first[i] = Infinity;
                    for (j = 0; j < props.length; j++) if (props[j].layer === used[i]) {
                        for (var k = 0; k < props[j].keys.length; k++) first[i] = Math.min(first[i], props[j].keys[k].time);
                    }
                    earliest = Math.min(earliest, first[i]);
                }
                for (i = 0; i < used.length; i++) for (j = 0; j < props.length; j++) if (props[j].layer === used[i]) {
                    for (k = 0; k < props[j].keys.length; k++) props[j].keys[k].target = earliest + Math.floor(i / step) * interval + props[j].keys[k].time - first[i];
                }
            }
            applyKeyMoves(props, comp.displayStartTime || 0);
        } else {
            if (layers.length < 2) throw new Error("Select at least two layers or two keyframes to sequence.");
            var base = Infinity;
            for (i = 0; i < layers.length; i++) { if (layers[i].locked) throw new Error('Unlock "' + layers[i].name + '" first.'); base = Math.min(base, layers[i].inPoint); }
            for (i = 0; i < layers.length; i++) layers[i].startTime += base + Math.floor(i / step) * interval - layers[i].inPoint;
        }
    }

    function arrangeToPlayhead() {
        var comp = activeComp(), layers = selectedLayers(comp, 1), props = gatherKeyProperties(layers), i, j, k;
        if (props.length) {
            // Each layer keeps the relative timing of its own selected keys,
            // but the first selected key on that layer starts at the playhead.
            for (i = 0; i < layers.length; i++) {
                var first = Infinity;
                for (j = 0; j < props.length; j++) if (props[j].layer === layers[i]) {
                    for (k = 0; k < props[j].keys.length; k++) first = Math.min(first, props[j].keys[k].time);
                }
                if (first === Infinity) continue;
                for (j = 0; j < props.length; j++) if (props[j].layer === layers[i]) {
                    for (k = 0; k < props[j].keys.length; k++) props[j].keys[k].target = comp.time + props[j].keys[k].time - first;
                }
            }
            applyKeyMoves(props, comp.displayStartTime || 0);
        } else {
            for (i = 0; i < layers.length; i++) {
                if (layers[i].locked) throw new Error('Unlock "' + layers[i].name + '" first.');
            }
            for (i = 0; i < layers.length; i++) layers[i].startTime += comp.time - layers[i].inPoint;
        }
    }

    function shellQuote(value) {
        return "'" + value.replace(/'/g, "'\\''") + "'";
    }

    // Release zips come only from GitHub release downloads; the pattern also keeps the shell command free of quotes.
    var RELEASE_ZIP = /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\/releases\/download\/[A-Za-z0-9._-]+\/SatSet-Dock-\d+\.\d+\.\d+\.zip$/;
    var isMac = $.os.indexOf("Mac") === 0;

    function updateDownload(url) {
        if (!RELEASE_ZIP.test(url)) throw new Error("That download is not a SatSet Dock release.");
        var dir = new Folder(Folder.temp.fsName + "/satset-update-" + new Date().getTime());
        if (!dir.create()) throw new Error("Could not make a folder for the download.");
        var zip = new File(dir.fsName + "/update.zip");
        system.callSystem(isMac ? "/usr/bin/curl -fsSL --max-time 120 -o " + shellQuote(zip.fsName) + " " + shellQuote(url)
            : 'curl.exe -fsSL --max-time 120 -o "' + zip.fsName + '" "' + url + '"');
        if (!zip.exists || zip.length < 1024) throw new Error("The download did not finish. Check your connection and try again.");
        return zip.fsName;
    }

    function copyTree(from, to, skip) {
        if (!to.exists && !to.create()) throw new Error("Could not write to " + to.fsName);
        var items = from.getFiles();
        for (var i = 0; i < items.length; i++) {
            var item = items[i], rel = decodeURI(item.name);
            if (skip && skip[rel]) continue;
            if (item instanceof Folder) { copyTree(item, new Folder(to.fsName + "/" + rel), null); continue; }
            var dest = new File(to.fsName + "/" + rel);
            if (dest.exists) dest.remove();
            if (!item.copy(dest.fsName)) throw new Error("Could not write " + rel + ". Close other apps using the dock folder and try again.");
        }
    }

    // Unzips a downloaded release over the dock; the manifest and inventory go last, so a half-done install never looks complete.
    function updateInstall(zipPath, version, rootPath) {
        var zip = new File(zipPath), root = new Folder(rootPath);
        if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Unknown update version.");
        if (!zip.exists || decodeURI(zip.name) !== "update.zip" || zip.fsName.indexOf(Folder.temp.fsName) !== 0) throw new Error("The downloaded update is missing.");
        if (!new File(root.fsName + "/CSXS/manifest.xml").exists || !/com\.satset\.dock$/.test(decodeURI(root.name))) throw new Error("Could not locate SatSet Dock.");
        var stage = new Folder(zip.parent.fsName + "/unzipped");
        if (!stage.create()) throw new Error("Could not unpack the update.");
        system.callSystem(isMac ? "/usr/bin/ditto -x -k " + shellQuote(zip.fsName) + " " + shellQuote(stage.fsName)
            : 'tar.exe -xf "' + zip.fsName + '" -C "' + stage.fsName + '"');
        var src = new Folder(stage.fsName + "/com.satset.dock"), manifest = new File(src.fsName + "/CSXS/manifest.xml");
        if (!manifest.exists) throw new Error("The update could not be unpacked.");
        manifest.encoding = "UTF-8"; manifest.open("r"); var text = manifest.read(); manifest.close();
        if (text.indexOf('ExtensionBundleVersion="' + version + '"') < 0) throw new Error("The download holds a different version.");
        copyTree(src, root, {"CSXS": true, "update.json": true});
        copyTree(new Folder(src.fsName + "/CSXS"), new Folder(root.fsName + "/CSXS"), null);
        var inv = new File(src.fsName + "/update.json"), invDest = new File(root.fsName + "/update.json");
        if (inv.exists) { if (invDest.exists) invDest.remove(); inv.copy(invDest.fsName); }
        return version;
    }

    function nextImageNumber(folder) {
        for (var n = 1; n < 1000000; n++) {
            var digits = n < 10 ? "0" + n : String(n), base = "img_" + digits;
            var output = new File(folder.fsName + "/" + base + ".png"), exists = output.exists;
            for (var i = 1; !exists && i <= app.project.numItems; i++) {
                var itemName = app.project.item(i).name.toLowerCase();
                if (itemName === base || itemName === base + ".png") exists = true;
            }
            if (!exists) return {base: base, file: output};
        }
        throw new Error("No available img_XX filename was found.");
    }

    // An explicit Browse selection lasts for the life of the panel. Without
    // one, each project defaults to the folder containing its current AEP.
    var pasteFolderOverride = null;
    function choosePasteFolder() {
        var projectFolder = app.project.file ? app.project.file.parent : null;
        var start = (pasteFolderOverride && pasteFolderOverride.exists) ? pasteFolderOverride : projectFolder;
        if (!start || !start.exists) start = Folder.myDocuments;
        var selected = start.selectDlg("Choose where to save pasted images");
        if (selected) pasteFolderOverride = selected;
        return selected;
    }

    function pasteImage() {
        if ($.os.toLowerCase().indexOf("mac") < 0) throw new Error("Paste Image currently supports macOS.");
        var comp = activeComp();
        var folder = pasteFolderOverride || (app.project.file ? app.project.file.parent : null);
        if (!folder) folder = choosePasteFolder();
        if (!folder) return; // User cancelled the folder picker.
        if (!folder.exists) throw new Error("The selected folder is not available. Choose another folder using Browse.");
        var stamp = new Date().getTime(), naming = nextImageNumber(folder), output = naming.file;
        var script = new File(Folder.temp.fsName + "/workflow_clipboard_" + stamp + ".applescript");
        script.encoding = "UTF-8";
        if (!script.open("w")) throw new Error("Could not write the clipboard helper. Enable scripting file access in After Effects settings.");
        script.write('on run argv\nset targetPath to item 1 of argv\nset fileRef to missing value\ntry\nset imageData to the clipboard as «class PNGf»\nset fileRef to open for access POSIX file targetPath with write permission\nset eof fileRef to 0\nwrite imageData to fileRef\nclose access fileRef\nreturn "OK"\non error errMsg\ntry\nif fileRef is not missing value then close access fileRef\nend try\nreturn "ERROR: " & errMsg\nend try\nend run\n');
        script.close();
        try {
            var result = system.callSystem("/usr/bin/osascript " + shellQuote(script.fsName) + " " + shellQuote(output.fsName));
            if (result.indexOf("OK") < 0 || !output.exists || !output.length) {
                if (output.exists) output.remove();
                throw new Error("No PNG image was found on the clipboard. Copy a screenshot or PNG image and try again. " + result);
            }
            var footage = app.project.importFile(new ImportOptions(output));
            footage.name = naming.base;
            var pasted = comp.layers.add(footage); pasted.name = naming.base;
        } finally { if (script.exists) script.remove(); }
    }

    var screenshotFolderOverride = null;

    function chooseScreenshotFolder() {
        var projectFolder = app.project.file ? app.project.file.parent : null;
        var start = (screenshotFolderOverride && screenshotFolderOverride.exists) ? screenshotFolderOverride : projectFolder;
        if (!start || !start.exists) start = Folder.myDocuments;
        var selected = start.selectDlg("Choose where to save screenshots");
        if (selected) screenshotFolderOverride = selected;
        return selected;
    }

    function nextScreenshotFile(folder) {
        for (var n = 1; n < 1000000; n++) {
            var number = n < 10 ? "0" + n : String(n);
            var candidate = new File(folder.fsName + "/screenshot_" + number + ".png");
            if (!candidate.exists) return candidate;
        }
        throw new Error("No available screenshot_XX filename was found.");
    }

    function pngDimensions(file) {
        file.encoding = "BINARY";
        if (!file.open("r")) throw new Error("The rendered PNG could not be opened.");
        var data;
        try { data = file.read(24); } finally { file.close(); }
        if (data.length < 24 || data.charCodeAt(0) !== 137 || data.substr(1, 3) !== "PNG" ||
            data.charCodeAt(4) !== 13 || data.charCodeAt(5) !== 10 ||
            data.charCodeAt(6) !== 26 || data.charCodeAt(7) !== 10 || data.substr(12, 4) !== "IHDR")
            throw new Error("After Effects did not render a valid PNG file.");
        function u32(offset) {
            return data.charCodeAt(offset) * 16777216 + data.charCodeAt(offset + 1) * 65536 +
                   data.charCodeAt(offset + 2) * 256 + data.charCodeAt(offset + 3);
        }
        return [u32(16), u32(20)];
    }

    function makeScreenshotTempFolder() {
        for (var i = 0; i < 100; i++) {
            var name = "satset_capture_" + new Date().getTime() + "_" + Math.floor(Math.random() * 1000000);
            var folder = new Folder(Folder.temp.fsName + "/" + name);
            if (!folder.exists) {
                if (!folder.create()) throw new Error("Could not create a temporary screenshot folder.");
                return folder;
            }
        }
        throw new Error("Could not allocate a temporary screenshot folder.");
    }

    function applyScreenshotPngTemplate(item) {
        // After Effects' OutputModule format is not settable through scripting.
        // Try a user PNG template, followed by AE's built-in PNG templates.
        var names = ["SatSet PNG", "PNG Sequence with Alpha", "PNG Sequence",
                     "_HIDDEN X-Factor 16", "_HIDDEN X-Factor 16 Premul",
                     "_HIDDEN X-Factor 8", "_HIDDEN X-Factor 8 Premul"];
        for (var i = 0; i < names.length; i++) {
            try {
                var om = item.outputModule(1);
                om.applyTemplate(names[i]);
                // Do not trust a user-named preset if its format is not PNG.
                var format = String(item.outputModule(1).getSetting("Format-str")).toLowerCase();
                if (format.indexOf("png") >= 0) return item.outputModule(1);
            } catch (ignoreTemplate) {}
        }
        throw new Error("No PNG output template was found. Create an Output Module template named SatSet PNG with PNG Sequence format.");
    }

    function takeScreenshot() {
        var comp = activeComp();
        var folder = screenshotFolderOverride || (app.project.file ? app.project.file.parent : null);
        if (!folder) folder = chooseScreenshotFolder();
        if (!folder) return null;
        if (!folder.exists) throw new Error("The screenshot folder is unavailable. Choose another folder using Browse.");

        var queue = app.project.renderQueue;
        if (queue.rendering) throw new Error("Wait until the current render finishes before taking a screenshot.");
        var disabled = [], item = null, temporary = null, rendered = null, success = false;
        try {
            // Temporarily unqueue only items that were already queued.
            for (var i = 1; i <= queue.numItems; i++) {
                var other = queue.item(i);
                if (other.status === RQItemStatus.QUEUED) {
                    other.render = false;
                    disabled.push(other);
                }
            }
            temporary = makeScreenshotTempFolder();
            item = queue.items.add(comp);
            item.applyTemplate("Best Settings");
            item.setSetting("Quality", "Best");
            var firstTime = comp.displayStartTime || 0;
            var lastTime = firstTime + Math.max(0, comp.duration - comp.frameDuration);
            item.timeSpanDuration = comp.frameDuration;
            item.timeSpanStart = Math.max(firstTime, Math.min(comp.time, lastTime));
            item.skipFrames = 0;
            var outputModule = applyScreenshotPngTemplate(item);
            outputModule.file = new File(temporary.fsName + "/satset_frame.png");
            item.render = true;
            queue.render();
            if (item.status !== RQItemStatus.DONE) throw new Error("Screenshot render was stopped or failed.");

            // Sequence templates may append frame digits after the extension.
            var files = temporary.getFiles();
            for (var j = 0; j < files.length; j++) {
                if (files[j] instanceof File && /\.png(?:\d+)?$/i.test(files[j].name) && files[j].length > 24) {
                    if (rendered) throw new Error("The screenshot render returned more than one image.");
                    rendered = files[j];
                }
            }
            if (!rendered) throw new Error("After Effects did not produce a screenshot PNG.");
            var size = pngDimensions(rendered);
            if (size[0] !== comp.width || size[1] !== comp.height)
                throw new Error("The PNG was not rendered at full composition resolution. Check the SatSet PNG output template.");
            var destination = nextScreenshotFile(folder);
            if (!rendered.copy(destination.fsName)) throw new Error("Could not save the screenshot to the selected folder.");
            if (!destination.exists || destination.length !== rendered.length)
                throw new Error("The screenshot copy could not be verified.");
            success = true;
            return destination.fsName;
        } finally {
            if (item) { try { item.remove(); } catch (ignoreRemove) {} }
            for (var k = 0; k < disabled.length; k++) { try { disabled[k].render = true; } catch (ignoreRestore) {} }
            if (temporary && temporary.exists) {
                // Keep any rendered data if export failed so it can be recovered.
                if (success && rendered && rendered.exists) { try { rendered.remove(); } catch (ignoreFile) {} }
                try { if (temporary.getFiles().length === 0) temporary.remove(); } catch (ignoreFolder) {}
            }
        }
    }


(function () {
    // Registrazione globale su $.global (necessario per app.scheduleTask in ExtendScript)
    if (typeof $.global.satsetCepCache === "undefined") {
        $.global.satsetCepCache = {};
    }
    var fc = $.global.satsetCepCache;

    fc.initialLabel = "\uD83D\uDD95 CACHE";    // 🖕 CACHE
    fc.byeLabel     = "BYE BYE \uD83D\uDC4B";   // BYE BYE 👋
    fc.isBusy       = false;
    fc.currentStep  = 0;
    fc.totalSteps   = 40; // 40 step da 25ms = 1000ms (1 secondo esatto)
    fc.fadeStep     = 0;
    fc.totalFade    = 10;

    // Stato lettura cache (eseguita SOLO al passaggio del mouse sul pannello: zero timer in background)
    fc.usedCacheMB       = 0;
    fc.maxCacheMB        = 102400;
    fc.cacheRatio        = 0;
    fc.cachePercent      = 0;
    fc.lastScanTime      = 0;
    fc.isHovering        = false;
    fc.mouseX            = -1;
    fc.mouseY            = -1;
    fc.configInitialized = false;
    fc.bucketRoots       = [];
    fc.recentSliceSums   = [];
    fc.currentSlice      = 0;

    // Se era rimasto attivo un timer dalla versione precedente, lo cancella subito
    if (typeof fc.monitorTaskId !== "undefined" && fc.monitorTaskId !== null) {
        try { app.cancelTask(fc.monitorTaskId); } catch (e) {}
        fc.monitorTaskId = null;
    }

    fc.resetBuckets = function() {
        var c = $.global.satsetCepCache;
        c.recentSliceSums = [];
        c.currentSlice = 0;
    };
    fc.resetBuckets();

    // Converte un numero 0..255 in stringa esadecimale a 2 cifre ("00".."ff")
    fc.toHex2 = function(n) {
        var h = n.toString(16).toLowerCase();
        return (h.length < 2) ? ("0" + h) : h;
    };

    // Lettura sicura di una preferenza stringa
    fc.getPrefString = function(section, key) {
        try {
            if (typeof PREFType !== "undefined" && app.preferences.havePref(section, key, PREFType.PREF_Type_MACHINE_SPECIFIC)) {
                return app.preferences.getPrefAsString(section, key, PREFType.PREF_Type_MACHINE_SPECIFIC);
            }
        } catch (e) {}
        try {
            if (typeof PREFType !== "undefined" && app.preferences.havePref(section, key, PREFType.PREF_Type_MACHINE_INDEPENDENT)) {
                return app.preferences.getPrefAsString(section, key, PREFType.PREF_Type_MACHINE_INDEPENDENT);
            }
        } catch (e) {}
        try {
            if (app.preferences.havePref(section, key)) {
                return app.preferences.getPrefAsString(section, key);
            }
        } catch (e) {}
        return "";
    };

    // Lettura sicura di una preferenza numerica (legge prima come stringa perché in Prefs.txt è tra virgolette es. "93")
    fc.getPrefNumber = function(section, key) {
        var str = fc.getPrefString(section, key);
        if (str !== "") {
            var parsed = parseFloat(str);
            if (!isNaN(parsed) && parsed > 0) return parsed;
        }
        var val = 0;
        try {
            if (typeof PREFType !== "undefined" && app.preferences.havePref(section, key, PREFType.PREF_Type_MACHINE_SPECIFIC)) {
                val = app.preferences.getPrefAsLong(section, key, PREFType.PREF_Type_MACHINE_SPECIFIC);
                if (val > 0 && val < 1000000) return val;
            }
        } catch (e) {}
        return 0;
    };

    // Dato un percorso "Disk Cache - ...", individua la cartella che contiene i bucket "00".."ff"
    fc.resolveBucketRoot = function(diskCacheFolder) {
        if (!diskCacheFolder || !diskCacheFolder.exists) return null;
        if ((new Folder(diskCacheFolder.fsName + "/00")).exists ||
            (new Folder(diskCacheFolder.fsName + "/0f")).exists ||
            (new Folder(diskCacheFolder.fsName + "/ff")).exists) {
            return diskCacheFolder.fsName;
        }
        // In alcune versioni (es. CC 2018) i bucket "00".."ff" sono dentro una sottocartella {GUID}
        var subs = [];
        try { subs = diskCacheFolder.getFiles(); } catch (e) {}
        if (subs) {
            for (var i = 0; i < subs.length; i++) {
                if (subs[i] instanceof Folder) {
                    if ((new Folder(subs[i].fsName + "/00")).exists ||
                        (new Folder(subs[i].fsName + "/ff")).exists) {
                        return subs[i].fsName;
                    }
                }
            }
        }
        // An arbitrary folder is not evidence of a cache: do not report a
        // misleading 0 MB when the bucket layout could not be found.
        return null;
    };

    fc.addBucketRoot = function(diskCacheFolder) {
        var c = $.global.satsetCepCache;
        var rootFs = c.resolveBucketRoot(diskCacheFolder);
        if (!rootFs) return;
        var lower = rootFs.toLowerCase();
        for (var i = 0; i < c.bucketRoots.length; i++) {
            if (c.bucketRoots[i].toLowerCase() === lower) return;
        }
        c.bucketRoots.push(rootFs);
    };

    // Cerca la cartella Disk Cache della versione di After Effects in esecuzione
    fc.collectFromAEFolder = function(aeFolder) {
        if (!aeFolder || !aeFolder.exists) return;
        var c = $.global.satsetCepCache;

        // Identifica la versione corrente di AE (es. "26.3" o "15.1")
        var verStr = String(app.version || "");
        var verMatch = verStr.match(/^(\d+\.\d+)/);
        var exactVer = verMatch ? verMatch[1] : "";
        var majorMatch = verStr.match(/^(\d+)/);
        var majorVer = majorMatch ? majorMatch[1] : "";

        // 1. Prova prima la sottocartella esatta della versione attiva (es. .../After Effects/26.3)
        if (exactVer !== "") {
            var exactFolder = new Folder(aeFolder.fsName + "/" + exactVer);
            if (exactFolder.exists) {
                var dcList = [];
                try { dcList = exactFolder.getFiles("*Disk Cache*"); } catch (e) {}
                if (dcList && dcList.length > 0) {
                    for (var d = 0; d < dcList.length; d++) {
                        if (dcList[d] instanceof Folder) c.addBucketRoot(dcList[d]);
                    }
                    if (c.bucketRoots.length > 0) return;
                }
            }
        }

        // 2. Altrimenti cerca nelle sottocartelle della stessa major version (es. "15.x" o "26.x")
        var children = [];
        try { children = aeFolder.getFiles(); } catch (e) {}
        if (!children) return;

        for (var i = 0; i < children.length; i++) {
            var ch = children[i];
            if (ch instanceof Folder) {
                var chName = decodeURI(ch.name);
                var chLower = chName.toLowerCase();
                if (chLower.indexOf("disk cache") !== -1) {
                    c.addBucketRoot(ch);
                } else if (majorVer === "" || chName.indexOf(majorVer + ".") === 0) {
                    var sub = [];
                    try { sub = ch.getFiles("*Disk Cache*"); } catch (e) {}
                    if (sub) {
                        for (var j = 0; j < sub.length; j++) {
                            if (sub[j] instanceof Folder) c.addBucketRoot(sub[j]);
                        }
                    }
                }
            }
        }
    };

    // Inizializza la configurazione una sola volta all'avvio
    fc.initCacheConfig = function() {
        var c = $.global.satsetCepCache;
        c.bucketRoots = [];

        try {
            // 1. Legge Max Disk Cache Size in GB (es. "93" -> 95232 MB)
            var maxVal = 0;
            var sizeKeys = ["Max Size 3", "Max Size 4", "Max Size 5", "Max Size 2", "Max Size 1", "Max Size"];
            for (var s = 0; s < sizeKeys.length; s++) {
                maxVal = c.getPrefNumber("Disk Cache Controls", sizeKeys[s]);
                if (maxVal > 0) break;
            }
            if (maxVal <= 0) maxVal = 100;
            c.maxCacheMB = (maxVal <= 2048) ? (maxVal * 1024) : maxVal;

            // 2. Legge Folder dalle preferenze (es. "Folder 7")
            var basePath = "";
            var folderKeys = ["Folder 7", "Folder 8", "Folder 9", "Folder 6", "Folder 5", "Folder 4", "Folder 3", "Folder 2", "Folder 1", "Folder"];
            for (var f = 0; f < folderKeys.length; f++) {
                var p = c.getPrefString("Disk Cache Controls", folderKeys[f]);
                if (p && p !== "") {
                    var tf = new Folder(p);
                    if (tf.exists) {
                        basePath = p;
                        break;
                    }
                }
            }

            if (basePath !== "") {
                var baseFolder = new Folder(basePath);
                if (baseFolder.exists) {
                    c.collectFromAEFolder(new Folder(baseFolder.fsName + "/Adobe/After Effects"));
                    c.collectFromAEFolder(new Folder(baseFolder.fsName + "/After Effects"));

                    // A configured custom folder may itself be the bucket root.
                    if (c.bucketRoots.length === 0 &&
                        ((new Folder(baseFolder.fsName + "/00")).exists ||
                         (new Folder(baseFolder.fsName + "/0f")).exists ||
                         (new Folder(baseFolder.fsName + "/ff")).exists)) {
                        c.addBucketRoot(baseFolder);
                    }
                    // Avoid scanning the base directory if a cache was found above.
                    var directDC = [];
                    if (c.bucketRoots.length === 0) {
                        try { directDC = baseFolder.getFiles("*Disk Cache*"); } catch (e) {}
                    }
                    if (directDC) {
                        for (var j = 0; j < directDC.length; j++) {
                            if (directDC[j] instanceof Folder) {
                                c.addBucketRoot(directDC[j]);
                            }
                        }
                    }

                    var tempFs = (Folder.temp && Folder.temp.exists) ? Folder.temp.fsName : "";
                    var userDataFs = (Folder.userData && Folder.userData.exists) ? Folder.userData.fsName : "";
                    if (c.bucketRoots.length === 0 && baseFolder.fsName !== tempFs && baseFolder.fsName !== userDataFs &&
                        String(baseFolder.name).toLowerCase().indexOf("cache") !== -1) {
                        c.addBucketRoot(baseFolder);
                    }
                }
            }

            // 3. Fallback sui percorsi standard Adobe se necessario
            if (c.bucketRoots.length === 0 && Folder.temp && Folder.temp.exists) {
                c.collectFromAEFolder(new Folder(Folder.temp.fsName + "/Adobe/After Effects"));
            }
        } catch (err) {}

        c.configInitialized = true;
    };

    // Costruisce un tracciato rettangolare con angoli arrotondati (compatibile con tutte le versioni di AE)
    fc.buildRoundRectPath = function(g, x, y, w, h, r) {
        var radius = Math.max(0, Math.min(r, w / 2, h / 2));
        var steps = 8;
        var halfPi = Math.PI / 2;
        var i, ang;

        g.newPath();

        // Angolo in alto a destra (da -90° a 0°)
        var cxTR = x + w - radius;
        var cyTR = y + radius;
        g.moveTo(x + radius, y);
        g.lineTo(cxTR, y);
        for (i = 1; i <= steps; i++) {
            ang = -halfPi + (halfPi * i / steps);
            g.lineTo(cxTR + Math.cos(ang) * radius, cyTR + Math.sin(ang) * radius);
        }

        // Angolo in basso a destra (da 0° a 90°)
        var cxBR = x + w - radius;
        var cyBR = y + h - radius;
        g.lineTo(x + w, cyBR);
        for (i = 1; i <= steps; i++) {
            ang = halfPi * i / steps;
            g.lineTo(cxBR + Math.cos(ang) * radius, cyBR + Math.sin(ang) * radius);
        }

        // Angolo in basso a sinistra (da 90° a 180°)
        var cxBL = x + radius;
        var cyBL = y + h - radius;
        g.lineTo(cxBL, y + h);
        for (i = 1; i <= steps; i++) {
            ang = halfPi + (halfPi * i / steps);
            g.lineTo(cxBL + Math.cos(ang) * radius, cyBL + Math.sin(ang) * radius);
        }

        // Angolo in alto a sinistra (da 180° a 270°)
        var cxTL = x + radius;
        var cyTL = y + radius;
        g.lineTo(x, cyTL);
        for (i = 1; i <= steps; i++) {
            ang = Math.PI + (halfPi * i / steps);
            g.lineTo(cxTL + Math.cos(ang) * radius, cyTL + Math.sin(ang) * radius);
        }

        g.closePath();
    };

    // Forza il ridisegno immediato del pulsante con l'overlay sopra il mouse
    fc.refreshHoverUI = function() {
        var c = $.global.satsetCepCache;
        if (!c.btn) return;
        try { c.btn.notify("onDraw"); } catch (e) {}
        try { if (c.win && c.win.update) c.win.update(); } catch (e) {}
    };

    // Misura un singolo bucket esadecimale (es. "00") in ~0.5ms
    fc.measureSingleBucket = function(hex) {
        var c = $.global.satsetCepCache;
        var sum = 0;
        for (var r = 0; r < c.bucketRoots.length; r++) {
            var bf = new Folder(c.bucketRoots[r] + "/" + hex);
            if (bf.exists) {
                var files = null;
                try { files = bf.getFiles(); } catch (e) {}
                if (files) {
                    for (var i = 0; i < files.length; i++) {
                        var f = files[i];
                        try {
                            if (f instanceof File) {
                                var len = f.length;
                                if (len > 0) sum += len;
                            }
                        } catch (e) {}
                    }
                }
            }
        }
        return sum;
    };

    // Esegue la lettura rapida (chiamata SOLO quando il mouse entra/sta sopra il pannello)
    fc.scanBucketSlice = function() {
        var c = $.global.satsetCepCache;
        if (!c.configInitialized) {
            c.initCacheConfig();
        }
        if (c.bucketRoots.length === 0) {
            c.usedCacheMB = 0;
            c.cacheRatio = 0;
            c.cachePercent = 0;
            return;
        }

        // Scansiona 16 bucket distanziati di 16 (1/16 esatto dei 256 bucket, ~6ms)
        var slice = c.currentSlice % 16;
        var sliceBytes = 0;
        for (var k = 0; k < 16; k++) {
            var bucketIdx = (k * 16) + slice;
            var hex = c.toHex2(bucketIdx);
            sliceBytes += c.measureSingleBucket(hex);
        }
        c.currentSlice = (slice + 1) % 16;

        // Finestra mobile sulle ultime 2 letture per reattività immediata all'hover
        if (sliceBytes === 0 && c.measureSingleBucket("00") === 0 && c.measureSingleBucket("80") === 0) {
            c.recentSliceSums = [0];
        } else {
            c.recentSliceSums.push(sliceBytes);
            if (c.recentSliceSums.length > 2) {
                c.recentSliceSums.shift();
            }
        }

        var sumSlices = 0;
        for (var s = 0; s < c.recentSliceSums.length; s++) {
            sumSlices += c.recentSliceSums[s];
        }
        var avgSliceBytes = (c.recentSliceSums.length > 0) ? (sumSlices / c.recentSliceSums.length) : 0;

        var totalBytes = avgSliceBytes * 16;
        c.usedCacheMB = totalBytes / (1024 * 1024);
        c.cacheRatio = (c.maxCacheMB > 0) ? Math.max(0, Math.min(1, c.usedCacheMB / c.maxCacheMB)) : 0;
        c.cachePercent = Math.round(c.cacheRatio * 100);
    };

})();
    function mapValue(prop, fn) {
        if (prop.numKeys) { for (var k = 1; k <= prop.numKeys; k++) prop.setValueAtKey(k, fn(prop.keyValue(k))); }
        else prop.setValue(fn(prop.value));
    }

    // Moves every unparented layer so comp point (cx, cy) lands on (nx, ny), scaled by f around it.
    // Child layers follow their parents; keyframes, separated dimensions and spatial tangents are all mapped.
    function remapRootLayers(comp, cx, cy, nx, ny, f) {
        var mx = function (x) { return nx + (x - cx) * f; }, my = function (y) { return ny + (y - cy) * f; };
        var mapXY = function (v) { v = v.slice(0); v[0] = mx(v[0]); v[1] = my(v[1]); return v; };
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer.parent) continue;
            var wasLocked = layer.locked;
            if (wasLocked) layer.locked = false;
            try {
                var pos = transform(layer, "ADBE Position");
                if (!pos) continue;
                if (pos.dimensionsSeparated) {
                    mapValue(transform(layer, "ADBE Position_0"), mx);
                    mapValue(transform(layer, "ADBE Position_1"), my);
                } else {
                    mapValue(pos, mapXY);
                    if (f !== 1 && pos.numKeys && pos.isSpatial) {
                        for (var k = 1; k <= pos.numKeys; k++) {
                            var tin = pos.keyInSpatialTangent(k).slice(0), tout = pos.keyOutSpatialTangent(k).slice(0);
                            for (var d = 0; d < 2; d++) { tin[d] *= f; tout[d] *= f; }
                            pos.setSpatialTangentsAtKey(k, tin, tout);
                        }
                    }
                }
                // A camera or light's Anchor Point is its point of interest, in comp space.
                if (layer.matchName === "ADBE Camera Layer" || layer.matchName === "ADBE Light Layer") {
                    var poi = transform(layer, "ADBE Anchor Point");
                    if (poi) mapValue(poi, mapXY);
                } else if (f !== 1) {
                    var scale = transform(layer, "ADBE Scale");
                    if (scale) mapValue(scale, function (v) { v = v.slice(0); for (var d = 0; d < v.length; d++) v[d] *= f; return v; });
                }
            } finally { if (wasLocked) layer.locked = true; }
        }
    }

    // Area the precomp's visible layers cover, sampled across its duration so moving content is kept.
    function contentBounds(src) {
        var saved = src.time, out = {left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity};
        var steps = Math.max(1, Math.min(60, Math.round(src.duration * src.frameRate)));
        try {
            for (var s = 0; s <= steps; s++) {
                var t = Math.min(src.duration - src.frameDuration, src.duration * s / steps);
                src.time = t;
                for (var i = 1; i <= src.numLayers; i++) {
                    var L = src.layer(i);
                    if (!L.enabled || !L.hasVideo || L.guideLayer || L.adjustmentLayer || L.nullLayer ||
                        L instanceof CameraLayer || L instanceof LightLayer || t < L.inPoint || t >= L.outPoint) continue;
                    var b;
                    // 3D layers have no flat bounds; count them as filling the frame.
                    try { b = L.threeDLayer ? {left: 0, top: 0, right: src.width, bottom: src.height} : layerBounds(L, t); } catch (noBounds) { continue; }
                    out = unionBounds([out, b]);
                }
            }
        } finally { src.time = saved; }
        return out;
    }

    // Values of a property: one per keyframe, or the static value.
    function readValues(prop) {
        var out = [];
        if (prop.numKeys) { for (var k = 1; k <= prop.numKeys; k++) out.push(prop.keyValue(k)); }
        else out.push(prop.value);
        return out;
    }

    function writeValues(prop, values, fn) {
        if (prop.numKeys) { for (var k = 1; k <= prop.numKeys; k++) prop.setValueAtKey(k, fn(values[k - 1])); }
        else prop.setValue(fn(values[0]));
    }

    // Anchor points and masks of every layer that uses src, read before src is resized.
    // After Effects re-centres those layers itself on resize, so they are written back from this record instead.
    function recordPrecompUsers(src) {
        var record = [], users = src.usedIn;
        for (var u = 0; u < users.length; u++) {
            for (var i = 1; i <= users[u].numLayers; i++) {
                var L = users[u].layer(i);
                if (L.source !== src) continue;
                var masks = L.property("ADBE Mask Parade"), shapes = [];
                for (var m = 1; masks && m <= masks.numProperties; m++) {
                    var prop = masks.property(m).property("ADBE Mask Shape");
                    shapes.push({prop: prop, values: readValues(prop)});
                }
                record.push({layer: L, anchor: readValues(L.transform.anchorPoint), shapes: shapes});
            }
        }
        return record;
    }

    // Moves each recorded layer's anchor and masks by (-dx, -dy) from their old values, so the picture stays put.
    function restorePrecompUsers(record, dx, dy) {
        var shiftPoint = function (v) { v = v.slice(0); v[0] -= dx; v[1] -= dy; return v; };
        var shiftShape = function (shape) {
            var vs = shape.vertices;
            for (var k = 0; k < vs.length; k++) vs[k] = [vs[k][0] - dx, vs[k][1] - dy];
            shape.vertices = vs; return shape;
        };
        for (var i = 0; i < record.length; i++) {
            var r = record[i], locked = r.layer.locked;
            r.layer.locked = false;
            writeValues(r.layer.transform.anchorPoint, r.anchor, shiftPoint);
            for (var s = 0; s < r.shapes.length; s++) writeValues(r.shapes[s].prop, r.shapes[s].values, shiftShape);
            r.layer.locked = locked;
        }
    }

    // Shrinks each selected precomp to its visible content. The precomp layers keep their place in every comp.
    function cropPrecomps() {
        var picked = activeComp().selectedLayers, sources = [], i, j, notes = [];
        for (i = 0; i < picked.length; i++) {
            var src = picked[i].source, seen = false;
            for (j = 0; j < sources.length; j++) if (sources[j] === src) seen = true;
            if (src instanceof CompItem && !seen) sources.push(src);
        }
        if (!sources.length) throw new Error("Select a precomp layer. Crop Comp trims that precomp to its content.");
        for (i = 0; i < sources.length; i++) {
            var c = sources[i], b = contentBounds(c);
            var left = Math.max(0, Math.floor(b.left)), top = Math.max(0, Math.floor(b.top));
            var w = Math.min(c.width, Math.ceil(b.right)) - left, h = Math.min(c.height, Math.ceil(b.bottom)) - top;
            if (!(w >= 4 && h >= 4)) { notes.push('"' + c.name + '" has nothing visible to crop to.'); continue; }
            if (left === 0 && top === 0 && w === c.width && h === c.height) { notes.push('"' + c.name + '" already fits its content.'); continue; }
            var users = recordPrecompUsers(c);
            remapRootLayers(c, left, top, 0, 0, 1);
            c.width = w; c.height = h;
            restorePrecompUsers(users, left, top);
            notes.push('"' + c.name + '" cropped to ' + w + "×" + h + ".");
        }
        return notes.join(" ");
    }

    // Resizes the active comp, or the source of one selected precomp layer, keeping content centred.
    function resizeComp(width, height, scaleNested) {
        width = Math.round(Number(width)); height = Math.round(Number(height));
        if (!(width >= 4 && width <= 30000 && height >= 4 && height <= 30000)) throw new Error("Invalid comp size.");
        var comp = activeComp(), picked = comp.selectedLayers, target = comp;
        if (picked.length === 1 && picked[0].source instanceof CompItem) target = picked[0].source;
        var oldW = target.width, oldH = target.height;
        var scale = scaleNested ? Math.min(width / oldW, height / oldH) : 1;
        remapRootLayers(target, oldW / 2, oldH / 2, width / 2, height / 2, scale);
        target.width = width; target.height = height;
        return (target === comp ? "Comp" : '"' + target.name + '"') + " resized to " + width + "×" + height +
               (scale !== 1 ? ", layers scaled to " + Math.round(scale * 1000) / 10 + "%." : ".");
    }

    // Expression path from a layer down to one of its properties, by match name or index.
    function expressionPath(property) {
        var parts = [];
        for (var p = property; p && p.parentProperty; p = p.parentProperty) {
            var parent = p.parentProperty;
            parts.unshift(parent.propertyType === PropertyType.INDEXED_GROUP ? "(" + p.propertyIndex + ")" : '("' + p.matchName + '")');
        }
        return parts.join("");
    }

    function findPathProperty(layers) {
        for (var i = 0; i < layers.length; i++) {
            var props = layers[i].selectedProperties;
            for (var j = 0; j < props.length; j++) {
                var mn = props[j].matchName;
                if (mn === "ADBE Vector Shape" || mn === "ADBE Mask Shape") return {layer:layers[i], prop:props[j]};
                if (mn === "ADBE Vector Shape - Group") return {layer:layers[i], prop:props[j].property("ADBE Vector Shape")};
                if (mn === "ADBE Mask Atom") return {layer:layers[i], prop:props[j].property("ADBE Mask Shape")};
            }
        }
        for (i = 0; i < layers.length; i++) {
            if (layers[i].mask && layers[i].mask.numProperties) return {layer:layers[i], prop:layers[i].mask(1).property("ADBE Mask Shape")};
        }
        return null;
    }

    function alongPath() {
        var comp = activeComp(), layers = selectedLayers(comp, 2), found = findPathProperty(layers), target = null, i;
        if (!found) throw new Error("Select a mask or shape path, and the layer that should follow it.");
        for (i = 0; i < layers.length; i++) if (layers[i] !== found.layer) { if (target) throw new Error("Select only one layer to follow the path."); target = layers[i]; }
        if (!target) throw new Error("Also select the layer that should follow the path.");
        if (target.locked) throw new Error('Unlock "' + target.name + '" first.');
        var position = transform(target, "ADBE Position");
        if (position.dimensionsSeparated) throw new Error('Turn off Separate Dimensions on "' + target.name + '" first.');
        var slider = target.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
        slider.name = "Along Path";
        var amount = slider.property("ADBE Slider Control-0001");
        amount.setValueAtTime(target.inPoint, 0);
        amount.setValueAtTime(target.outPoint, 100);
        var source = 'var L = thisComp.layer(' + found.layer.index + '), p = L' + expressionPath(found.prop) + ';\n' +
                     'var t = clamp(effect("Along Path")(1) / 100, 0, 1);\n';
        var point = 'var pt = L.toComp(p.pointOnPath(t));\nif (hasParent) pt = parent.fromComp(pt);\n';
        position.expression = source + point + (target.threeDLayer ? '[pt[0], pt[1], value[2]]' : 'pt');
        var rotation = transform(target, "ADBE Rotate Z");
        rotation.expression = source + 'var a = L.toComp(p.pointOnPath(t)), b = L.toComp(p.pointOnPath(t) + p.tangentOnPath(t));\n' +
                              'value + radiansToDegrees(Math.atan2(b[1] - a[1], b[0] - a[0]));';
        return '"' + target.name + '" now follows the path. Animate its Along Path slider to retime it.';
    }

    function selectedSolids() {
        var layers = activeComp().selectedLayers, solids = [];
        for (var i = 0; i < layers.length; i++) {
            var src = layers[i].source;
            if (src && src.mainSource instanceof SolidSource) solids.push(src.mainSource);
        }
        if (!solids.length) throw new Error("Select a solid layer first.");
        return solids;
    }

    function toHex(c) {
        var s = "#";
        for (var i = 0; i < 3; i++) s += ("0" + Math.round(Math.max(0, Math.min(1, c[i])) * 255).toString(16)).slice(-2);
        return s;
    }

    // The first selected solid's colour, or "" when none is selected.
    function solidRead() {
        try { return toHex(selectedSolids()[0].color); } catch (none) { return ""; }
    }

    // Opens the panel's picker: remembers every selected solid's colour for Cancel, returns "#rrggbb|count".
    function solidOpen() {
        var solids = selectedSolids(), saved = [];
        for (var i = 0; i < solids.length; i++) saved.push({source: solids[i], color: solids[i].color.slice(0)});
        $.global.SatSetSolidSaved = saved;
        return toHex(solids[0].color) + "|" + solids.length;
    }

    function solidSet(hex, commit) {
        hex = String(hex).replace("#", "");
        if (!/^[0-9a-fA-F]{6}$/.test(hex)) throw new Error("Enter a 6-digit hex colour.");
        var n = parseInt(hex, 16), rgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
        // The solids the picker opened for, even if the timeline selection changed while it was open.
        var saved = $.global.SatSetSolidSaved, solids = [];
        if (saved && saved.length) { for (var s = 0; s < saved.length; s++) solids.push(saved[s].source); }
        else solids = selectedSolids();
        for (var i = 0; i < solids.length; i++) { try { solids[i].color = rgb; } catch (deleted) {} }
        if (!commit) return "";
        $.global.SatSetSolidSaved = null;
        hex = "#" + hex.toUpperCase();
        return solids.length === 1 ? "Solid colour changed to " + hex + "." : solids.length + " solids recoloured to " + hex + ".";
    }

    // The system colour picker, opened on the first selected solid; the result recolours every selected solid.
    function solidPick() {
        var solids = selectedSolids(), c = solids[0].color, start = 0, i;
        for (i = 0; i < 3; i++) start = start * 256 + Math.round(Math.max(0, Math.min(1, c[i])) * 255);
        var picked = $.colorPicker(start);
        if (picked < 0) return "";
        var rgb = [((picked >> 16) & 255) / 255, ((picked >> 8) & 255) / 255, (picked & 255) / 255];
        for (i = 0; i < solids.length; i++) solids[i].color = rgb;
        var hex = toHex(rgb).toUpperCase();
        return hex + "|" + (solids.length === 1 ? "Solid colour changed to " + hex + "." : solids.length + " solids recoloured to " + hex + ".");
    }

    // "keep" leaves the picker's solids remembered: used before OK and when Preview is switched off.
    function solidRevert(keep) {
        var saved = $.global.SatSetSolidSaved || [];
        for (var i = 0; i < saved.length; i++) { try { saved[i].source.color = saved[i].color; } catch (gone) {} }
        if (keep !== "keep") $.global.SatSetSolidSaved = null;
        return "";
    }

    function satsetRun(command, a, b, c, d) {
        var noUndo = {ping:true, browsePaste:true, browseScreenshot:true, screenshot:true, cache:true, cacheEstimate:true, solidRead:true, solidOpen:true, solidPreview:true, solidRevert:true, undo:true, updateDownload:true, updateInstall:true};
        var grouped = false, result = "";
        try {
            if (!noUndo[command]) { app.beginUndoGroup("SatSet Dock - " + command); grouped = true; }
            switch (command) {
                case "ping": result = "ready"; break;
                case "anchor": result = anchor(Number(a), Number(b)); break;
                case "anchorAlign":
                    if ((c !== "comp" && c !== "selection") || !isFinite(Number(a)) || !isFinite(Number(b)))
                        throw new Error("Invalid anchor alignment.");
                    alignAnchor(Number(a), Number(b), c === "comp");
                    break;
                case "align":
                    if (a === "both") { align("x", 0.5, b === "comp"); align("y", 0.5, b === "comp"); }
                    else align(a, Number(b), c === "comp");
                    break;
                case "distribute": distribute(a, Number(b)); break;
                case "precomp": precomposeSelected(); break;
                case "uncomp": result = uncompSelected() || ""; break;
                case "duplicateComp": result = duplicateComps(Number(a)); break;
                case "flip": flip(Number(a)); break;
                case "null": createNull(); break;
                case "shapes": createShapes(); break;
                case "split": splitText(Number(a)); break;
                case "smart": smartSelection(); break;
                case "swap": swapFillStroke(); break;
                case "arrange": arrangeToPlayhead(); break;
                case "sequence":
                    var offset=Number(a), step=Number(b), dir=Number(c);
                    if (!isFinite(offset) || Math.floor(offset)!==offset || !isFinite(step) || step<1 || Math.floor(step)!==step || dir<0 || dir>2)
                        throw new Error("Offset must be whole frames and Step must be a positive whole number.");
                    direction=dir; sequence(offset,step); break;
                case "crop": result = cropPrecomps(); break;
                case "resizeComp": result = resizeComp(a, b, c === "1"); break;
                case "alongPath": result = alongPath(); break;
                case "solidOpen": result = solidOpen(); break;
                case "solidPreview": result = solidSet(a, false); break;
                case "solidColor": $.global.SatSetSolidSaved = null; result = a ? solidSet(a, true) : solidPick(); break;
                case "solidRead": result = solidRead(); break;
                case "solidRevert": result = solidRevert(a); break;
                case "undo": app.executeCommand(16); break;
                case "updateDownload": result = updateDownload(a); break;
                case "updateInstall": result = updateInstall(a, b, c); break;
                case "browsePaste": var pf=choosePasteFolder(); result=pf ? pf.fsName : ""; break;
                case "browseScreenshot": var sf=chooseScreenshotFolder(); result=sf ? sf.fsName : ""; break;
                case "paste": pasteImage(); break;
                case "screenshot": result=takeScreenshot() || ""; break;
                case "cache":
                    var parts=String(app.version).split("."), major=parseInt(parts[0],10)||0, minor=parseInt(parts[1],10)||0;
                    if (major>24 || (major===24 && minor>=3)) app.purge(PurgeTarget.ALL_CACHES);
                    else { try { app.executeCommand(10200); } catch(ignore) {} app.purge(PurgeTarget.ALL_CACHES); }
                    $.global.satsetCepCache.resetBuckets(); $.global.satsetCepCache.usedCacheMB=0;
                    $.global.satsetCepCache.configInitialized=false; $.global.satsetCepCache.bucketRoots=[];
                    break;
                case "cacheEstimate":
                    var cache=$.global.satsetCepCache;
                    // Retry discovery if the cache folder did not exist on a previous scan.
                    if (!cache.bucketRoots.length) cache.configInitialized=false;
                    cache.scanBucketSlice();
                    result=cache.bucketRoots.length ? String(Math.round(cache.usedCacheMB)) : "";
                    break;
                default: throw new Error("Unknown command: " + command);
            }
            return "OK:" + result;
        } catch (err) { return "ERROR:" + err.toString(); }
        finally { if (grouped) app.endUndoGroup(); }
    }
    $.global.SatSetDockCEP = {version:"1.0.2", run:satsetRun};

})();
