'use strict';

/**
 * Highlights a finding's elements in the page scanned: a ring around each
 * one, numbered as the finding's card lists them, kept in place as the page
 * scrolls. One element shown on its own (opts.solo) is named in a label,
 * the finding's others faded. The overlay
 * lives in a shadow root of its own, so the page's styles cannot reach it,
 * takes no pointer events, and is removed when the highlight is cleared.
 *
 * It runs in the page through the extension's execInTab (main.js): as a
 * function where the browser injects one (Chrome's MV3 refuses code given
 * as a string), as code elsewhere, so the popup and the DevTools panel
 * alike can show it.
 *
 *   execInTab(tabId, A11Y_PAGE_HIGHLIGHT.show(targets, { label, tone, scroll }))
 *   execInTab(tabId, A11Y_PAGE_HIGHLIGHT.clear())
 *
 * A target is { s: selector, h: [shadow host selectors, outermost first],
 * n: its number in the finding, o: how many the finding has }, and may carry its own tone and label
 * (several findings kept at once).
 */
(function () {
    // Two layers: what is hovered or located, and what is kept highlighted
    // (pinned), so a hover comes and goes over the kept ones.
    const OVERLAY_ID = '__surea11y_highlight__';
    const PINNED_ID = '__surea11y_highlight_pinned__';
    // How many boxes one call draws: enough for any finding, and for all of
    // a scan's findings kept at once, few enough for the page to follow
    // them as it scrolls. What is left out is said (main.js, LIMIT).
    const MAX_TARGETS = 500;
    // How many of a finding's elements its card keeps: all a scan reports.
    const MAX_LISTED = 5000;

    // Runs in the page. Kept free of anything outside its arguments.
    function pageHighlight(overlayId, targets, opts) {
        var host = document.getElementById(overlayId);
        if (host && typeof host.__surea11yStop === 'function') host.__surea11yStop();
        if (opts.clear) {
            if (host) host.remove();
            return 0;
        }
        if (!host) {
            host = document.createElement('div');
            host.id = overlayId;
            host.setAttribute('aria-hidden', 'true');
            host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
            (document.body || document.documentElement).appendChild(host);
            host.attachShadow({ mode: 'open' });
        }
        var root = host.shadowRoot;
        root.innerHTML =
            '<style>' +
            ':host{all:initial}' +
            // Drawn outside the element, never over it: a white ring, the
            // tone's ring and a white ring again, so it shows on any
            // background, and a glow beyond. Pinned keeps the same look.
            '.box{position:fixed;box-sizing:border-box;border-radius:4px;background:none;' +
            '--ring:0 0 0 2px rgba(255,255,255,.95),0 0 0 5px var(--c),0 0 0 7px rgba(255,255,255,.9);' +
            'box-shadow:var(--ring),0 0 22px 9px color-mix(in srgb,var(--c) 45%,transparent);' +
            'transition:left .12s,top .12s,width .12s,height .12s;}' +
            '.fail{--c:#d6336c}.cantTell{--c:#c58a00}.pass{--c:#0b6e4c}' +
            '.tag{position:absolute;left:-7px;bottom:100%;margin-bottom:11px;max-width:320px;padding:3px 8px;' +
            'border-radius:6px;background:var(--c);color:#fff;font:600 12px/1.3 system-ui,sans-serif;' +
            'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 0 0 2px #fff,0 4px 12px rgba(0,0,0,.25)}' +
            '.tag.below{bottom:auto;top:100%;margin:11px 0 0}' +
            // The element's number in its finding, at its corner.
            '.num{position:absolute;top:-10px;left:-10px;min-width:17px;height:17px;padding:0 4px;box-sizing:border-box;' +
            'border-radius:9px;background:var(--c);color:#fff;font:700 10px/17px system-ui,sans-serif;text-align:center;' +
            'box-shadow:0 0 0 2px #fff,0 2px 6px rgba(0,0,0,.3)}' +
            '.dim{opacity:.4;box-shadow:var(--ring)}' +
            '.solo{z-index:1}' +
            '.pulse{animation:pulse 1s ease-out 2}' +
            '@keyframes pulse{0%{box-shadow:var(--ring),0 0 0 7px color-mix(in srgb,var(--c) 70%,transparent)}' +
            '100%{box-shadow:var(--ring),0 0 0 30px transparent}}' +
            // A marker on the edge beyond which a highlighted element lies
            // (out of view, or scrolled out of sight in a box): its
            // direction, finding and count; a click scrolls to it.
            '.mk{position:fixed;display:flex;align-items:center;gap:6px;max-width:min(60vw,420px);padding:4px 10px 4px 5px;' +
            'border-radius:999px;background:var(--c);color:#fff;font:600 12px/1.25 system-ui,sans-serif;white-space:nowrap;' +
            'box-shadow:0 0 0 2px #fff,0 6px 16px rgba(0,0,0,.28);pointer-events:auto;cursor:pointer;border:0}' +
            '.mk .ar{flex:none;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:rgba(255,255,255,.24);font-size:13px}' +
            '.mk .lb{overflow:hidden;text-overflow:ellipsis}' +
            '.mk .n{flex:none;padding:0 6px;border-radius:999px;background:rgba(255,255,255,.26);font-size:11px}' +
            '.mk:hover{filter:brightness(1.08)}' +
            '@media (prefers-reduced-motion:reduce){.box{transition:none}.pulse{animation:none}}' +
            // No shadows in forced colours: an outline set off from the element.
            '@media (forced-colors:active){.box{box-shadow:none;outline:3px solid Highlight;outline-offset:3px}' +
            '.dim{opacity:1;outline-style:dashed;outline-width:2px}' +
            '.tag,.mk,.num{forced-color-adjust:none;background:Highlight;color:HighlightText;box-shadow:none;border:2px solid HighlightText}}' +
            '</style>';

        function find(t) {
            var scope = document;
            var hosts = Array.isArray(t.h) ? t.h : [];
            for (var i = 0; i < hosts.length; i++) {
                var h = null;
                try { h = scope.querySelector(hosts[i]); } catch (e) { h = null; }
                if (!h || !h.shadowRoot) return null;
                scope = h.shadowRoot;
            }
            try { return scope.querySelector(t.s); } catch (e) { return null; }
        }

        // One box per element: the findings on it named together, its tone
        // the strongest of theirs (a failure over a question).
        var els = [];
        var meta = [];
        // Each element's target, to find it again if the page replaces it.
        var src = [];
        var RANK = { fail: 0, cantTell: 1, pass: 2 };
        var toneOf = function (t) {
            var tone = t.tone || opts.tone;
            return /^(fail|cantTell|pass)$/.test(tone) ? tone : 'fail';
        };
        (targets || []).forEach(function (t) {
            var el = t && t.s ? find(t) : null;
            if (!el) return;
            var i = els.indexOf(el);
            var label = t.label || opts.label || '';
            if (i < 0) {
                els.push(el);
                src.push(t);
                meta.push({ tone: toneOf(t), labels: label ? [label] : [], num: t.n > 0 ? t.n : 0, of: t.o > 0 ? t.o : 0 });
            } else {
                if (RANK[toneOf(t)] < RANK[meta[i].tone]) meta[i].tone = toneOf(t);
                if (label && meta[i].labels.indexOf(label) < 0) meta[i].labels.push(label);
            }
        });
        // How many elements each finding has: one alone needs no number.
        var countOf = {};
        meta.forEach(function (m) { m.labels.forEach(function (l) { countOf[l] = (countOf[l] || 0) + 1; }); });
        var many = els.length > 1 || meta.some(function (m) { return m.labels.some(function (l) { return countOf[l] > 1; }); });
        var boxes = els.map(function (el, i) {
            var m = meta[i];
            var b = document.createElement('div');
            b.className = 'box ' + m.tone + (opts.pinned ? ' pinned' : '');
            // Numbered when its finding has more than one, kept alone or not.
            if (m.num && (m.of ? m.of > 1 : many)) {
                var num = document.createElement('span');
                num.className = 'num';
                num.textContent = String(m.num);
                b.appendChild(num);
            }
            root.appendChild(b);
            return b;
        });

        // The part of the viewport an element can show in: the viewport, cut
        // by each box around it that clips what overflows it.
        // Bars fixed to the window's top or bottom (a sticky header, a cookie
        // banner): what scrolls under them is out of sight, as past the edge.
        var OVERLAYS = { '__surea11y_highlight__': 1, '__surea11y_highlight_pinned__': 1 };
        function barsNow() {
            var w = window.innerWidth, h = window.innerHeight, out = [];
            [[2, 'top'], [h - 2, 'bottom']].forEach(function (row) {
                [0.15, 0.5, 0.85].forEach(function (fx) {
                    var at = document.elementsFromPoint ? document.elementsFromPoint(w * fx, row[0]) : [];
                    for (var k = 0; k < at.length; k++) {
                        var n = at[k];
                        if (OVERLAYS[n.id]) continue;
                        for (; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
                            var pos = getComputedStyle(n).position;
                            if (pos !== 'fixed' && pos !== 'sticky') continue;
                            var q = n.getBoundingClientRect();
                            var stuck = row[1] === 'top' ? q.top <= 1 : q.bottom >= h - 1;
                            if (stuck && q.width >= w * 0.5 && q.height < h * 0.4 && out.every(function (x) { return x.el !== n; })) out.push({ el: n, side: row[1], q: q });
                            break;
                        }
                        break;
                    }
                });
            });
            return out;
        }
        var bars = [];
        function clipOf(el) {
            var c = { l: 0, t: 0, r: window.innerWidth, b: window.innerHeight, box: null };
            bars.forEach(function (bar) {
                // Not the bar an element is in: a header's own link is seen.
                if (bar.el === el || bar.el.contains(el)) return;
                if (bar.side === 'top') c.t = Math.max(c.t, bar.q.bottom);
                else c.b = Math.min(c.b, bar.q.top);
            });
            var node = el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
            while (node && node !== document.documentElement && node !== document.body) {
                var cs = getComputedStyle(node);
                if (/(auto|scroll|hidden|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) {
                    var q = node.getBoundingClientRect();
                    if (q.width && q.height) {
                        var l = Math.max(c.l, q.left), t = Math.max(c.t, q.top), r = Math.min(c.r, q.right), b = Math.min(c.b, q.bottom);
                        if (l < r && t < b) c = { l: l, t: t, r: r, b: b, box: node };
                    }
                }
                node = node.parentElement || (node.getRootNode && node.getRootNode() !== document && node.getRootNode().host) || null;
            }
            return c;
        }
        var markers = [];
        var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        function pulse(i) {
            var b = boxes[i];
            if (!b) return;
            b.classList.remove('pulse');
            void b.offsetWidth;
            b.classList.add('pulse');
            setTimeout(function () { b.classList.remove('pulse'); }, 2200);
        }
        function goTo(i) {
            var el = els[i];
            if (!el) return;
            el.scrollIntoView({ block: 'center', inline: 'center', behavior: reduce ? 'auto' : 'smooth' });
            pulse(i);
        }
        var ARROW = { top: '\u2191', bottom: '\u2193', left: '\u2190', right: '\u2192' };
        function place() {
            bars = barsNow();
            var words = opts.words || {};
            var say = function (template, fallback, n) { return String(template || fallback).replace('{count}', String(n)); };
            var away = {};
            // Where the numbers shown sit: one that would cover another is
            // left out, so close elements stay readable.
            var badges = [];
            els.forEach(function (el, i) {
                // An element the page has re-drawn: the one now at its selector.
                if (!el.isConnected) {
                    var again = find(src[i]);
                    if (again) { el = again; els[i] = again; }
                }
                var r = el.getBoundingClientRect();
                var b = boxes[i];
                var hidden = r.width === 0 && r.height === 0;
                var c = hidden ? null : clipOf(el);
                var edge = !c ? null
                    : r.bottom <= c.t ? 'top' : r.top >= c.b ? 'bottom' : r.right <= c.l ? 'left' : r.left >= c.r ? 'right' : null;
                b.style.display = hidden || edge ? 'none' : 'block';
                b.style.left = (r.left - 3) + 'px';
                b.style.top = (r.top - 3) + 'px';
                b.style.width = (r.width + 6) + 'px';
                b.style.height = (r.height + 6) + 'px';
                // Cut where it runs under a bar or out of a scrolling box; its
                // glow is left whole on the sides that are not cut.
                if (c && !edge && (r.top < c.t || r.bottom > c.b || r.left < c.l || r.right > c.r)) {
                    var bx0 = r.left - 3, by0 = r.top - 3, bw = r.width + 6, bh = r.height + 6, far = 40;
                    var L = r.left < c.l ? c.l - bx0 : -far, T = r.top < c.t ? c.t - by0 : -far;
                    var R = r.right > c.r ? c.r - bx0 : bw + far, B = r.bottom > c.b ? c.b - by0 : bh + far;
                    b.style.clipPath = 'polygon(' + L + 'px ' + T + 'px,' + R + 'px ' + T + 'px,' + R + 'px ' + B + 'px,' + L + 'px ' + B + 'px)';
                } else {
                    b.style.clipPath = '';
                }
                var badge = b.querySelector('.num');
                if (badge) {
                    var bx = r.left - 13, by = r.top - 13, clash = false;
                    if (!(hidden || edge)) {
                        for (var q = 0; q < badges.length && !clash; q++) {
                            clash = Math.abs(badges[q][0] - bx) < 19 && Math.abs(badges[q][1] - by) < 19;
                        }
                        if (!clash) badges.push([bx, by]);
                    }
                    badge.style.visibility = clash ? 'hidden' : '';
                }
                var tag = b.querySelector('.tag');
                if (tag) tag.classList.toggle('below', r.top - (c ? c.t : 0) < 28);
                if (!edge) return;
                // One marker per finding and edge, at the first such element.
                var label = meta[i].labels[0] || '';
                var key = edge + '|' + label + '|' + c.l + ',' + c.t + ',' + c.r + ',' + c.b;
                if (!away[key]) {
                    var along = edge === 'top' || edge === 'bottom'
                        ? Math.min(Math.max((r.left + r.right) / 2, c.l + 90), c.r - 90)
                        : Math.min(Math.max((r.top + r.bottom) / 2, c.t + 20), c.b - 20);
                    away[key] = { edge: edge, clip: c, along: along, label: label, tone: meta[i].tone, first: i, count: 0 };
                }
                away[key].count += 1;
            });
            markers.forEach(function (m) { m.remove(); });
            markers = [];
            // Each edge (of each clipping box) holds three markers at most,
            // stacked inward, then one for the rest; the hover's markers sit
            // past those of kept highlights on the same edge.
            var used = {};
            var firstAlong = {};
            var other = document.getElementById(overlayId === '__surea11y_highlight__' ? '__surea11y_highlight_pinned__' : '');
            var groups = Object.keys(away).map(function (k) { return away[k]; }).sort(function (a, b) { return a.along - b.along; });
            // Markers on the same line share a stack, whether the line is the
            // window's edge or a scrolling box's that reaches it.
            var lineOf = function (g) {
                var at = g.edge === 'top' ? g.clip.t : g.edge === 'bottom' ? g.clip.b : g.edge === 'left' ? g.clip.l : g.clip.r;
                return g.edge + '|' + Math.round(at / 24);
            };
            groups.forEach(function (g) {
                var slot = lineOf(g);
                if (used[slot] === undefined) {
                    used[slot] = 0;
                    if (other && other.shadowRoot) used[slot] = other.shadowRoot.querySelectorAll('.mk[data-line="' + slot + '"]').length;
                }
                var k = used[slot]++;
                if (firstAlong[slot] === undefined) firstAlong[slot] = g.along;
                var rest = groups.filter(function (x) { return lineOf(x) === slot; });
                if (k > 3) return;
                var extra = k === 3 ? rest.length - 3 : 0;
                if (k === 3 && extra <= 0) return;
                var m = document.createElement('button');
                m.className = 'mk ' + g.tone;
                m.type = 'button';
                m.tabIndex = -1;
                m.setAttribute('data-edge', g.edge);
                m.setAttribute('data-line', slot);
                var ar = document.createElement('span'); ar.className = 'ar'; ar.textContent = ARROW[g.edge];
                var lb = document.createElement('span'); lb.className = 'lb';
                lb.textContent = extra > 0 ? say(words.more, '+{count} more', extra) : (g.label || '');
                m.appendChild(ar); m.appendChild(lb);
                if (!extra && (g.count > 1 || opts.pinned)) {
                    var n = document.createElement('span'); n.className = 'n';
                    n.textContent = (g.count > 1 ? String(g.count) : '') + (g.count > 1 && opts.pinned ? ' \u00b7 ' : '') + (opts.pinned ? (words.pinned || 'pinned') : '');
                    m.appendChild(n);
                }
                var target = extra > 0 ? rest[3].first : g.first;
                m.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); goTo(target); });
                root.appendChild(m);
                markers.push(m);
                // Placed once its size is known: centred on the element along
                // its edge, and kept wholly inside that edge.
                var inset = 10 + k * 34;
                var w = m.offsetWidth, h = m.offsetHeight, st = m.style;
                var within = function (v, lo, hi) { return Math.max(lo, Math.min(v, Math.max(lo, hi))); };
                // "+N more" lines up with the first marker of its stack.
                var along = extra > 0 ? firstAlong[slot] : g.along;
                if (g.edge === 'top' || g.edge === 'bottom') {
                    st.left = within(along - w / 2, g.clip.l + 8, g.clip.r - 8 - w) + 'px';
                    st.top = (g.edge === 'top' ? g.clip.t + inset : g.clip.b - inset - h) + 'px';
                } else {
                    st.top = within(along - h / 2, g.clip.t + 8, g.clip.b - 8 - h) + 'px';
                    st.left = (g.edge === 'left' ? g.clip.l + inset : g.clip.r - inset - w) + 'px';
                }
            });
        }
        var frame = 0;
        function onMove() {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(place);
        }
        place();
        // The boxes follow their elements: on scroll (the page's or a box's
        // within it) and resize, when the page's layout changes (content
        // loaded above, a section opened, a sticky header resized), and, for
        // what moves without telling, a light check a few times a second.
        window.addEventListener('scroll', onMove, true);
        window.addEventListener('resize', onMove);
        var resized = typeof ResizeObserver === 'function' ? new ResizeObserver(onMove) : null;
        if (resized) resized.observe(document.documentElement);
        var changed = typeof MutationObserver === 'function' ? new MutationObserver(onMove) : null;
        if (changed) changed.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
        var timer = setInterval(function () { if (!document.hidden) place(); }, 400);
        host.__surea11yStop = function () {
            cancelAnimationFrame(frame);
            clearInterval(timer);
            if (resized) resized.disconnect();
            if (changed) changed.disconnect();
            window.removeEventListener('scroll', onMove, true);
            window.removeEventListener('resize', onMove);
        };

        // Scroll to one element and pulse its box: the one asked for
        // (opts.focus, a target), else the first when opts.scroll.
        var focus = -1;
        if (opts.focus && opts.focus.s) {
            var want = find(opts.focus);
            focus = want ? els.indexOf(want) : -1;
            if (focus < 0) focus = src.findIndex(function (t) { return t && t.s === opts.focus.s; });
        } else if (opts.scroll && els.length) {
            focus = 0;
        }
        // One element on its own: named, the finding's others faded.
        if (opts.solo && focus >= 0) {
            boxes.forEach(function (b, i) { b.classList.toggle(i === focus ? 'solo' : 'dim', true); });
            if (opts.focusLabel) {
                var fb = boxes[focus];
                var oldNum = fb.querySelector('.num');
                if (oldNum) oldNum.remove();
                var tag = document.createElement('span');
                tag.className = 'tag';
                tag.textContent = opts.focusLabel;
                tag.title = opts.focusLabel;
                fb.appendChild(tag);
                place();
            }
        }
        var shown = true;
        if (focus >= 0) {
            var fr = els[focus].getBoundingClientRect();
            shown = !(fr.width === 0 && fr.height === 0);
            if (shown) goTo(focus);
        }
        // What the page could show: how many elements it found, and whether
        // the one scrolled to has a size to show (not hidden by its styles).
        return { found: els.length, focusFound: focus >= 0, focusShown: focus >= 0 && shown };
    }

    function call(targets, opts) {
        return '(' + pageHighlight.toString() + ')(' +
            JSON.stringify(OVERLAY_ID) + ',' +
            JSON.stringify(targets) + ',' +
            JSON.stringify(opts) + ');';
    }

    // A selector for the document itself, or its head (the page's title,
    // its language): nothing on the page to draw a box around.
    function isPageLevel(selector) {
        const last = String(selector || '').split(',').map((x) => x.trim()).filter(Boolean)
            .map((x) => x.split(/\s*[>+~]\s*|\s+/).pop().toLowerCase().replace(/[.#[:].*$/, ''));
        return last.length > 0 && last.every((tag) => /^(html|head|title|meta|link|base|style|script)$/.test(tag));
    }

    /** The targets of a finding's occurrences, as the page can find them. */
    function targetsOf(nodes) {
        const out = [];
        // Numbered by place in the list, those with no selector counted too.
        let skipped = 0;
        const list = Array.isArray(nodes) ? nodes : [];
        for (const n of list) {
            const s = Array.isArray(n?.target) ? n.target.map(String).filter(Boolean).join(', ') : '';
            if (!s || isPageLevel(s)) { skipped += 1; continue; }
            out.push({ s, h: Array.isArray(n.shadowHostSelectors) ? n.shadowHostSelectors.map(String) : [], n: out.length + skipped + 1, o: list.length });
            if (out.length >= MAX_LISTED) break;
        }
        return out;
    }

    // What execInTab runs: the function and its arguments where the browser
    // can inject a function (MV3 scripting), the same call as code elsewhere.
    function invocation(targets, opts) {
        return { func: pageHighlight, args: [OVERLAY_ID, targets, opts], code: call(targets, opts) };
    }

    function invocationIn(id, targets, opts) {
        return { func: pageHighlight, args: [id, targets, opts], code: callIn(id, targets, opts) };
    }

    function callIn(id, targets, opts) {
        return '(' + pageHighlight.toString() + ')(' + JSON.stringify(id) + ',' +
            JSON.stringify(targets) + ',' + JSON.stringify(opts) + ');';
    }

    const clip = (t) => ({ ...t, label: t.label ? String(t.label).slice(0, 140) : undefined, n: Number.isInteger(t.n) && t.n > 0 ? t.n : undefined, o: Number.isInteger(t.o) && t.o > 0 ? t.o : undefined });

    // The labels' words, from the interface's language: "{count} elements"
    // (always 2 or more) and "+{count} more". Text only, kept short.
    const wordsOf = (words) => {
        if (!words || typeof words !== 'object') return undefined;
        const out = {};
        for (const k of ['elements', 'more', 'pinned']) if (typeof words[k] === 'string') out[k] = words[k].slice(0, 60);
        return out;
    };

    // The one element to scroll to and pulse: a target as targetsOf gives.
    const focusOf = (focus) => (focus && typeof focus.s === 'string' ? { s: focus.s.slice(0, 2000), h: Array.isArray(focus.h) ? focus.h.map(String) : [] } : undefined);

    // solo: the focus alone, named by focusLabel, the others faded.
    function show(targets, { label = '', tone = 'fail', scroll = false, words, focus, solo = false, focusLabel = '' } = {}) {
        const list = (Array.isArray(targets) ? targets : []).slice(0, MAX_TARGETS).map(clip);
        return invocation(list, {
            label: String(label || '').slice(0, 140), tone, scroll: !!scroll, words: wordsOf(words), focus: focusOf(focus),
            solo: !!solo && !!focusOf(focus), focusLabel: String(focusLabel || '').slice(0, 200)
        });
    }

    function clear() {
        return invocation([], { clear: true });
    }

    /** The kept highlights, all at once: each target with its own tone and label. */
    function showPinned(targets, { words, focus } = {}) {
        const list = (Array.isArray(targets) ? targets : []).slice(0, MAX_TARGETS).map(clip);
        return list.length ? invocationIn(PINNED_ID, list, { pinned: true, words: wordsOf(words), focus: focusOf(focus) }) : invocationIn(PINNED_ID, [], { clear: true });
    }

    function clearPinned() {
        return invocationIn(PINNED_ID, [], { clear: true });
    }

    globalThis.A11Y_PAGE_HIGHLIGHT = { show, clear, showPinned, clearPinned, targetsOf, isPageLevel, pageHighlight, OVERLAY_ID, PINNED_ID, LIMIT: MAX_TARGETS };
})();
