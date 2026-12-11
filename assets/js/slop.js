/*
 * AI slop mode.
 *
 * The normal site is the default. The "AI slop" button adds the `slop` class to
 * <html> and remembers the choice in localStorage, so it sticks across pages.
 * Everything this script adds to the page carries the `slop-only` class, which
 * is hidden unless slop mode is on, and every effect stops when it is turned off.
 *
 * Effects (first version):
 *  - cards that come loose, pinned at their top left corner and swinging (drag them)
 *  - headings that "regenerate" with a typing cursor
 *  - fake disclaimers that type themselves out and then delete themselves
 *  - a "hallucination confidence" meter on a couple of paragraphs
 *  - a half-finished look: TODO notes, a section that never finishes loading,
 *    a paragraph that trails off and then resumes
 *
 * prefers-reduced-motion: no swinging, typing or shimmer; the skin stays static.
 */
(function () {
    "use strict";

    var KEY = "slop-mode";
    var root = document.documentElement;
    var motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

    var state = {
        built: false,
        timers: [],
        raf: null,
        swingers: [],
        typing: [],
        meters: []
    };

    function reducedMotion() {
        return !!(motionQuery && motionQuery.matches);
    }

    function isOn() {
        return root.classList.contains("slop");
    }

    function rand(min, max) {
        return min + Math.random() * (max - min);
    }

    function pick(list) {
        return list[Math.floor(Math.random() * list.length)];
    }

    function shuffle(list) {
        var a = list.slice();
        for (var i = a.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var t = a[i]; a[i] = a[j]; a[j] = t;
        }
        return a;
    }

    function later(fn, ms) {
        var id = setTimeout(fn, ms);
        state.timers.push(id);
        return id;
    }

    function clearTimers() {
        state.timers.forEach(function (id) { clearTimeout(id); });
        state.timers = [];
    }

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function slopOnly(node) {
        node.classList.add("slop-only");
        node.setAttribute("aria-hidden", "true");
        return node;
    }

    function main() {
        return document.querySelector("main.content");
    }

    /* Paragraphs of the content that is showing right now. */
    function visibleParagraphs(minLength) {
        var m = main();
        if (!m) return [];
        return Array.prototype.filter.call(m.querySelectorAll("p"), function (p) {
            if (p.closest(".slop-only, .post-body--default.has-slop-alt, .info, .pagination")) return false;
            return p.textContent.trim().length >= (minLength || 0);
        });
    }

    /* ------------------------------------------------------------------ */
    /* One-time additions to the page (hidden outside slop mode)          */
    /* ------------------------------------------------------------------ */

    var TODOS = [
        "TODO: add more neon",
        "FIXME: this section passes the vibe check, barely",
        "TODO(ai): delete this note before the human sees it",
        "// is this a blog or a terminal? yes",
        "TODO: make the boxes stop swinging (won't fix)",
        "NOTE: citations available upon hallucination"
    ];

    function addStatusBar(m) {
        var bar = slopOnly(el("div", "slop-statusbar"));
        bar.innerHTML =
            '<span class="slop-statusbar__dot"></span>' +
            "<span>slop-o-matic v0.1</span>" +
            "<span>temperature: 1.9</span>" +
            "<span>tokens remaining: ∞</span>" +
            '<span class="slop-statusbar__blink">regenerating vibes…</span>';
        m.insertBefore(bar, m.firstChild);
    }

    function addTodos(m) {
        var anchors = Array.prototype.filter.call(m.querySelectorAll("h2, h3, .post, .entries, p"), function (n) {
            return !n.closest(".slop-only, .post-body--default.has-slop-alt");
        });
        if (!anchors.length) return;
        var count = Math.min(2, anchors.length);
        var chosen = shuffle(anchors).slice(0, count);
        var notes = shuffle(TODOS);
        chosen.forEach(function (anchor, i) {
            var note = slopOnly(el("div", "slop-todo", notes[i]));
            note.style.setProperty("--slop-tilt", rand(-4, 4).toFixed(1) + "deg");
            anchor.parentNode.insertBefore(note, anchor.nextSibling);
        });
    }

    function addLoadingSection(m) {
        var paras = visibleParagraphs(40);
        var anchor = paras.length ? paras[Math.floor(paras.length / 2)] : m.querySelector(".post, .entries");
        if (!anchor) return;
        var box = slopOnly(el("div", "slop-loading"));
        box.innerHTML =
            '<div class="slop-loading__label">Generating section 7 of 6<span class="slop-dots"></span></div>' +
            '<div class="slop-skeleton"></div>' +
            '<div class="slop-skeleton slop-skeleton--short"></div>' +
            '<div class="slop-skeleton"></div>';
        anchor.parentNode.insertBefore(box, anchor.nextSibling);
    }

    /* Split one long paragraph so it trails off and then resumes. The text itself is untouched. */
    function addTrailingParagraph() {
        var paras = visibleParagraphs(160);
        if (!paras.length) return;
        var p = pick(paras);
        var walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, null);
        var node;
        while ((node = walker.nextNode())) {
            if (node.parentNode.closest("code, a")) continue;
            var text = node.nodeValue;
            if (text.length < 80) continue;
            var cut = text.indexOf(" ", Math.floor(text.length / 2));
            if (cut < 0) continue;
            var rest = node.splitText(cut);
            var marker = slopOnly(el("span", "slop-trail"));
            marker.innerHTML = '…<span class="slop-trail__note">[generation paused. resuming]</span>';
            rest.parentNode.insertBefore(marker, rest);
            return;
        }
    }

    function addMeters() {
        var paras = shuffle(visibleParagraphs(120)).slice(0, 2);
        paras.forEach(function (p) {
            var meter = slopOnly(el("div", "slop-meter"));
            meter.innerHTML =
                '<span class="slop-meter__label">hallucination confidence</span>' +
                '<span class="slop-meter__track"><span class="slop-meter__fill"></span></span>' +
                '<span class="slop-meter__value"></span>';
            p.parentNode.insertBefore(meter, p);
            var m = { node: meter, value: Math.round(rand(55, 99)) };
            setMeter(m, m.value);
            state.meters.push(m);
        });
    }

    function setMeter(m, value) {
        m.value = Math.max(3, Math.min(100, value));
        m.node.querySelector(".slop-meter__fill").style.width = m.value + "%";
        m.node.querySelector(".slop-meter__value").textContent = m.value + "%";
    }

    function addToast() {
        var toast = slopOnly(el("div", "slop-toast"));
        toast.innerHTML = '<span class="slop-toast__icon">⚠</span><span class="slop-toast__text"></span><span class="slop-cursor"></span>';
        document.body.appendChild(toast);
        state.toast = toast;
    }

    /* ------------------------------------------------------------------ */
    /* Swinging cards                                                     */
    /* ------------------------------------------------------------------ */

    var SWING_SELECTORS = [
        ".posts > .post",
        ".entries > li",
        ".post .highlight",
        ".post pre",
        ".post table",
        ".post blockquote",
        ".post p > img",
        ".slop-todo",
        ".slop-loading",
        ".sidebar-about"
    ];
    var MAX_SWINGERS = 12;

    function collectSwingers() {
        var found = [];
        SWING_SELECTORS.forEach(function (sel) {
            Array.prototype.forEach.call(document.querySelectorAll(sel), function (n) {
                // code inside a highlight wrapper swings with its wrapper
                if (n.tagName === "PRE" && n.parentNode.closest(".highlight")) return;
                // an image can't hold the pin, so swing the paragraph it sits in alone
                if (n.tagName === "IMG") {
                    if (n.parentNode.textContent.trim()) return;
                    n = n.parentNode;
                }
                if (found.indexOf(n) === -1 && !n.closest(".post-body--default.has-slop-alt")) found.push(n);
            });
        });
        return shuffle(found).slice(0, MAX_SWINGERS).map(function (n) {
            n.classList.add("slop-swing");
            var pin = slopOnly(el("span", "slop-pin"));
            n.appendChild(pin);
            return {
                node: n,
                pin: pin,
                angle: rand(-8, 8),
                velocity: 0,
                rest: rand(-3, 3),
                // smaller things swing faster
                stiffness: rand(6, 14),
                dragging: false
            };
        });
    }

    function applyAngle(s) {
        s.node.style.setProperty("--slop-angle", s.angle.toFixed(2) + "deg");
    }

    var lastTime = 0;
    function swingLoop(time) {
        var dt = lastTime ? Math.min(0.05, (time - lastTime) / 1000) : 0.016;
        lastTime = time;
        state.swingers.forEach(function (s) {
            if (s.dragging) return;
            // damped pendulum around a slightly crooked resting angle, with the odd random shove
            var accel = -s.stiffness * Math.sin((s.angle - s.rest) * Math.PI / 180) * 57.3 - 1.1 * s.velocity;
            if (Math.random() < 0.004) s.velocity += rand(-60, 60);
            s.velocity += accel * dt;
            s.angle += s.velocity * dt;
            if (s.angle > 35) { s.angle = 35; s.velocity *= -0.4; }
            if (s.angle < -35) { s.angle = -35; s.velocity *= -0.4; }
            applyAngle(s);
        });
        state.raf = requestAnimationFrame(swingLoop);
    }

    function pivotOf(node) {
        var saved = node.style.transform;
        node.style.transform = "none";
        var r = node.getBoundingClientRect();
        node.style.transform = saved;
        return { x: r.left, y: r.top };
    }

    function enableDrag(s) {
        var start = null;
        var moved = false;
        var lastAngle = 0;
        var lastStamp = 0;

        function pointerAngle(e, pivot) {
            return Math.atan2(e.clientY - pivot.y, e.clientX - pivot.x) * 180 / Math.PI;
        }

        s.onDown = function (e) {
            if (!isOn() || reducedMotion() || e.button !== 0) return;
            if (e.target.closest("input, textarea, select, .copy-button, .copy-success")) return;
            var pivot = pivotOf(s.node);
            start = { x: e.clientX, y: e.clientY, pivot: pivot, a0: pointerAngle(e, pivot), angle0: s.angle };
            moved = false;
        };
        s.onMove = function (e) {
            if (!start) return;
            if (!moved && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) < 6) return;
            if (!moved) {
                moved = true;
                s.dragging = true;
                s.node.classList.add("slop-dragging");
                lastAngle = s.angle;
                lastStamp = performance.now();
            }
            e.preventDefault();
            var a = start.angle0 + (pointerAngle(e, start.pivot) - start.a0);
            s.angle = Math.max(-60, Math.min(60, a));
            var now = performance.now();
            if (now > lastStamp) s.velocity = (s.angle - lastAngle) / ((now - lastStamp) / 1000);
            lastAngle = s.angle;
            lastStamp = now;
            applyAngle(s);
        };
        s.onUp = function () {
            if (!start) return;
            start = null;
            if (moved) {
                s.dragging = false;
                s.node.classList.remove("slop-dragging");
                s.velocity = Math.max(-400, Math.min(400, s.velocity));
                // a drag shouldn't also follow a link
                s.suppressClickUntil = performance.now() + 400;
            }
        };
        s.node.addEventListener("click", function (e) {
            if (s.suppressClickUntil && performance.now() < s.suppressClickUntil) {
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);
        s.node.addEventListener("pointerdown", s.onDown);
        window.addEventListener("pointermove", s.onMove, { passive: false });
        window.addEventListener("pointerup", s.onUp);
        window.addEventListener("pointercancel", s.onUp);
    }

    function startSwinging() {
        state.swingers.forEach(function (s) {
            if (reducedMotion()) {
                s.angle = s.rest;
            }
            applyAngle(s);
        });
        if (!reducedMotion() && !state.raf) {
            lastTime = 0;
            state.raf = requestAnimationFrame(swingLoop);
        }
    }

    function stopSwinging() {
        if (state.raf) cancelAnimationFrame(state.raf);
        state.raf = null;
        state.swingers.forEach(function (s) {
            s.dragging = false;
            s.node.classList.remove("slop-dragging");
        });
    }

    /* ------------------------------------------------------------------ */
    /* Headings that regenerate                                           */
    /* ------------------------------------------------------------------ */

    /* The element whose text we can safely retype: a heading, or its only link, holding plain text. */
    function textTarget(h) {
        var target = h;
        if (h.children.length === 1 && h.children[0].tagName === "A" && h.textContent.trim() === h.children[0].textContent.trim()) {
            target = h.children[0];
        }
        if (target.children.length) return null;
        var text = target.textContent.trim();
        if (!text || text.length > 90) return null;
        return target;
    }

    function headingTargets() {
        var m = main();
        if (!m) return [];
        var list = [];
        Array.prototype.forEach.call(m.querySelectorAll("h1, h2, h3"), function (h) {
            if (h.closest(".slop-only, .post-body--default.has-slop-alt")) return;
            var t = textTarget(h);
            if (t) list.push(t);
        });
        return list;
    }

    function inView(node) {
        var r = node.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight;
    }

    function regenerate(target) {
        if (target.dataset.slopBusy) return;
        var original = target.dataset.slopText || target.textContent;
        target.dataset.slopText = original;
        target.dataset.slopBusy = "1";
        // keep the heading's height while it is retyped, so the page below doesn't jump
        var block = target.closest("h1, h2, h3") || target;
        block.style.minHeight = block.offsetHeight + "px";
        target.setAttribute("aria-label", original);
        target.classList.add("slop-typing");
        var i = original.length;
        function erase() {
            if (!isOn()) return restoreHeading(target);
            i -= 2;
            target.textContent = original.slice(0, Math.max(0, i));
            if (i > 0) later(erase, 22);
            else later(retype, 380);
        }
        function retype() {
            if (!isOn()) return restoreHeading(target);
            i += 1;
            target.textContent = original.slice(0, i);
            if (i < original.length) later(retype, rand(25, 70));
            else later(function () { restoreHeading(target); }, 600);
        }
        erase();
    }

    function restoreHeading(target) {
        if (target.dataset.slopText) target.textContent = target.dataset.slopText;
        (target.closest("h1, h2, h3") || target).style.minHeight = "";
        target.classList.remove("slop-typing");
        target.removeAttribute("aria-label");
        delete target.dataset.slopBusy;
    }

    function scheduleHeadings() {
        later(function () {
            if (!isOn()) return;
            var visible = headingTargets().filter(inView);
            if (visible.length) regenerate(pick(visible));
            scheduleHeadings();
        }, rand(6000, 11000));
    }

    /* ------------------------------------------------------------------ */
    /* Disclaimers that type themselves out and then delete themselves    */
    /* ------------------------------------------------------------------ */

    var DISCLAIMERS = [
        "As an AI language model, I can't confirm a human wrote this blog.",
        "Disclaimer: some of these CTF flags may be hallucinated.",
        "I apologize for the confusion. The previous heading was correct.",
        "Certainly! Here is a cyberpunk version of a perfectly good website.",
        "Note: this paragraph is approximately 12% vibes.",
        "Regenerating response. Please do not perceive the layout.",
        "This content was reviewed by a human. Source: trust me."
    ];

    function showDisclaimer() {
        var toast = state.toast;
        if (!toast || !isOn()) return;
        var textNode = toast.querySelector(".slop-toast__text");
        var message = pick(DISCLAIMERS);
        toast.classList.add("slop-toast--visible");
        if (reducedMotion()) {
            textNode.textContent = message;
            later(function () { toast.classList.remove("slop-toast--visible"); }, 5000);
            return;
        }
        var i = 0;
        textNode.textContent = "";
        function type() {
            if (!isOn()) return;
            i += 1;
            textNode.textContent = message.slice(0, i);
            if (i < message.length) later(type, rand(20, 55));
            else later(erase, 2600);
        }
        function erase() {
            if (!isOn()) return;
            i -= 2;
            textNode.textContent = message.slice(0, Math.max(0, i));
            if (i > 0) later(erase, 15);
            else later(function () { toast.classList.remove("slop-toast--visible"); }, 250);
        }
        type();
    }

    function scheduleDisclaimers(first) {
        later(function () {
            showDisclaimer();
            scheduleDisclaimers(false);
        }, first ? 4000 : rand(22000, 40000));
    }

    function scheduleMeters() {
        if (reducedMotion() || !state.meters.length) return;
        later(function () {
            if (!isOn()) return;
            state.meters.forEach(function (m) { setMeter(m, m.value + Math.round(rand(-9, 9))); });
            scheduleMeters();
        }, rand(1200, 2200));
    }

    /* ------------------------------------------------------------------ */
    /* On / off                                                           */
    /* ------------------------------------------------------------------ */

    function build() {
        if (state.built) return;
        state.built = true;
        var m = main();
        if (m) {
            addStatusBar(m);
            addTodos(m);
            addLoadingSection(m);
            addTrailingParagraph();
            addMeters();
        }
        addToast();
        state.swingers = collectSwingers();
        state.swingers.forEach(enableDrag);
    }

    function start() {
        build();
        clearTimers();
        startSwinging();
        if (!reducedMotion()) scheduleHeadings();
        scheduleDisclaimers(true);
        scheduleMeters();
    }

    function stop() {
        clearTimers();
        stopSwinging();
        Array.prototype.forEach.call(document.querySelectorAll("[data-slop-text]"), restoreHeading);
        if (state.toast) state.toast.classList.remove("slop-toast--visible");
    }

    function syncButton() {
        var btn = document.getElementById("slop-toggle");
        if (btn) btn.setAttribute("aria-pressed", isOn() ? "true" : "false");
    }

    function setMode(on) {
        root.classList.toggle("slop", on);
        try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (e) {}
        syncButton();
        if (on) start(); else stop();
    }

    function init() {
        var btn = document.getElementById("slop-toggle");
        if (btn) {
            btn.addEventListener("click", function () { setMode(!isOn()); });
        }
        syncButton();
        if (isOn()) start();
        if (motionQuery && motionQuery.addEventListener) {
            motionQuery.addEventListener("change", function () {
                if (isOn()) { stop(); start(); }
            });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
