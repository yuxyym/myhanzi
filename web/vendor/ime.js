/*
 * Inline Chinese IME
 * Copyright (c) 2012 Herman Schaaf
 * Modifications copyright (c) 2026 yuxyym
 * SPDX-License-Identifier: LGPL-3.0-only
 */

(function () {
    var PAGE = 5, cache = {}; // cache is shared by all instances
    var URL = 'https://inputtools.google.com/request?ie=utf-8&oe=utf-8&app=demopage';
    var ITC = {simplified: 'zh-t-i0-pinyin', traditional: 'zh-hant-t-i0-pinyin'};
    var PUNCT = {',': '\uFF0C', '.': '\u3002', '?': '\uFF1F', '!': '\uFF01', ':': '\uFF1A', ';': '\uFF1B'};
    var COPY = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight',
        'textTransform', 'textIndent', 'textAlign', 'wordSpacing', 'tabSize',
        'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];

    function make(tag, cls, parent) {
        var node = document.createElement(tag);
        if (cls) node.className = cls;
        if (parent) parent.appendChild(node);
        return node;
    }
    function jsonp(text, itc, num, done, fail) {
        var name = 'cime' + Date.now() + Math.floor(Math.random() * 1e6);
        var script = make('script');
        var timer = setTimeout(function () { finish(); fail(); }, 4000);
        function finish() {
            clearTimeout(timer);
            script.remove();
            window[name] = function () {}; // ignore a late reply
        }
        window[name] = function (rep) { finish(); done(rep); };
        script.onerror = function () { finish(); fail(); };
        script.src = URL + '&text=' + encodeURIComponent(text) + '&itc=' + itc + '&num=' + num + '&cb=' + name;
        document.head.appendChild(script);
    }

    function IME(el, options) {
        var active = options.active !== false;
        var traditional = !!options.input && options.input.initial === 'traditional';
        var buf = '', start = 0, page = 0, current = 0;
        var waiting = false, queue = [];
        var box = make('div', 'cime-box', document.body), list = make('ol', '', box);
        var lines = make('div', '', document.body);
        var mirror = make('div', 'cime-mirror', document.body);
        box.hidden = true;

        function itc() { return traditional ? ITC.traditional : ITC.simplified; }
        function lookup(text) { return cache[itc() + '|' + text]; }

        /* ---------- text editing ---------- */
        function replace(from, to, text) {
            var top = el.scrollTop;
            el.value = el.value.slice(0, from) + text + el.value.slice(to);
            el.selectionStart = el.selectionEnd = from + text.length;
            el.scrollTop = top;
            el.dispatchEvent(new Event('input', {bubbles: true}));
        }
        function setBuffer(next) { // the pinyin lives inside the field itself
            replace(start, start + buf.length, next);
            buf = next;
            page = current = 0;
            if (!buf) return end();
            render();    // show the letters and window immediately
            load();      // candidates follow when they arrive
        }
        function end() { // whatever is in the field stays there
            buf = '';
            page = current = 0;
            waiting = false;
            queue = [];
            box.hidden = true;
            lines.textContent = '';
        }

        /* ---------- candidates ---------- */
        function load() {
            var text = buf, need = (page + 1) * PAGE, hit = lookup(text);
            var code = itc();
            if (hit && (hit.words.length > need || hit.done)) return;
            var num = need < 11 ? 11 : 50;
            var key = code + '|' + text + '|' + num;
            if (load.pending[key]) return;
            load.pending[key] = true;
            jsonp(text, code, num, function (rep) {
                delete load.pending[key];
                if (!rep || rep[0] !== 'SUCCESS') return fail(text);
                var r = rep[1][0], meta = r[3] || {};
                var lens = meta.matched_length || r[2] || [];
                cache[code + '|' + text] = {words: r[1], lens: lens, done: r[1].length < num || num >= 50};
                if (text !== buf || code !== itc()) return; // stale reply, keep it cached only
                render();
                if (waiting) resume();
            }, function () {
                delete load.pending[key];
                fail(text);
            });
        }
        load.pending = {};

        function fail(text) {
            if (text !== buf) return;
            var typed = queue.join('').replace(/[^ -~]|Enter|Backspace/g, '');
            end(); // keep the pinyin, and anything typed while waiting
            replace(el.selectionStart, el.selectionEnd, typed);
        }
        function resume() {
            waiting = false;
            var keys = queue;
            queue = [];
            select(current);
            while (keys.length) {
                if (waiting) { queue = queue.concat(keys); return; }
                var k = keys.shift();
                if (!handle(k)) replace(el.selectionStart, el.selectionEnd, k.length === 1 ? k : k === 'Enter' ? '\n' : '');
            }
        }
        function select(i) {
            var hit = lookup(buf);
            if (!hit) { current = i; waiting = true; return; } // never pick from an old list
            var n = page * PAGE + i, word = hit.words[n];
            if (word === undefined) return;
            var rest = buf.slice(hit.lens[n] || buf.length).replace(/^'/, '');
            replace(start, start + buf.length, word + rest);
            start += word.length;
            buf = rest;
            page = current = 0;
            if (buf) { render(); load(); } else end();
        }
        function move(step) {
            var hit = lookup(buf);
            if (!hit) return;
            var n = page * PAGE + current + step;
            if (n < 0 || n >= hit.words.length) return;
            page = Math.floor(n / PAGE);
            current = n % PAGE;
            render();
            load();
        }
        function turn(step) {
            move(step * PAGE - current);
        }

        /* ---------- drawing ---------- */
        function render() {
            var hit = lookup(buf);
            box.classList.toggle('cime-loading', !hit);
            if (hit) {
                list.textContent = '';
                hit.words.slice(page * PAGE, (page + 1) * PAGE).forEach(function (w, i) {
                    var li = make('li', i === current ? 'cime-current' : '', list);
                    li.setAttribute('data-i', i);
                    make('b', '', li).textContent = i + 1;
                    li.appendChild(document.createTextNode(w));
                });
            } else if (box.hidden) {
                list.innerHTML = '<li>\u2026</li>';
            }
            position();
        }
        function position() {
            if (!buf) return;
            var cs = window.getComputedStyle(el), m = mirror;
            COPY.forEach(function (p) { m.style[p] = cs[p]; });
            var area = el.nodeName === 'TEXTAREA';
            m.style.whiteSpace = area ? 'pre-wrap' : 'pre';
            m.style.width = area ? (el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) + 'px' : 'auto';
            var span = document.createElement('span');
            span.textContent = buf;
            m.textContent = el.value.slice(0, start);
            m.appendChild(span);

            var base = m.getBoundingClientRect(), field = el.getBoundingClientRect();
            var x = field.left + window.pageXOffset + el.clientLeft - el.scrollLeft;
            var y = field.top + window.pageYOffset + el.clientTop - el.scrollTop;
            var rects = span.getClientRects(), last;
            lines.textContent = '';
            Array.prototype.forEach.call(rects, function (r) {
                last = {left: x + r.left - base.left, top: y + r.bottom - base.top};
                var line = make('div', 'cime-underline', lines);
                line.style.cssText = 'left:' + last.left + 'px;top:' + last.top + 'px;width:' + r.width + 'px';
            });
            box.hidden = false;
            var max = window.pageXOffset + document.documentElement.clientWidth - box.offsetWidth - 4;
            box.style.left = Math.max(0, Math.min(x + rects[0].left - base.left, max)) + 'px';
            box.style.top = last.top + 4 + 'px';
        }

        /* ---------- keyboard ---------- */
        function handle(key) {
            if (waiting) { queue.push(key); return true; }
            if (/^[a-z]$/i.test(key) && (buf || key === key.toLowerCase())) {
                if (!buf) {
                    replace(el.selectionStart, el.selectionEnd, '');
                    start = el.selectionStart;
                }
                if (buf.length < 40) setBuffer(buf + key.toLowerCase());
                return true;
            }
            if (!buf) {
                if (!PUNCT[key]) return false;
                replace(el.selectionStart, el.selectionEnd, PUNCT[key]);
                return true;
            }
            if (key === ' ') select(current);
            else if (key >= '1' && key <= '5' && key.length === 1) select(key - 1);
            else if (key === 'Backspace') setBuffer(buf.slice(0, -1));
            else if (key === 'Escape') setBuffer('');
            else if (key === 'Enter') end();
            else if (key === 'ArrowLeft') move(-1);
            else if (key === 'ArrowRight') move(1);
            else if (key === '-' || key === ',' || key === 'PageUp') turn(-1);
            else if (key === '=' || key === '.' || key === 'PageDown') turn(1);
            else if (key === "'") setBuffer(buf + key);
            else { if (key !== 'Shift') end(); return false; }
            return true;
        }

        el.addEventListener('keydown', function (e) {
            if (!active || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
            // the text or caret was changed by something else: drop the composition
            if (buf && (el.value.substr(start, buf.length) !== buf || el.selectionStart !== start + buf.length)) end();
            if (handle(e.key)) e.preventDefault();
        });
        ['blur', 'mousedown', 'paste', 'cut', 'drop'].forEach(function (type) { el.addEventListener(type, end); });
        el.addEventListener('scroll', position);
        window.addEventListener('resize', position);
        window.addEventListener('scroll', position);

        box.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep focus in the field
        box.addEventListener('click', function (e) {
            var li = e.target.closest('li[data-i]');
            if (li && lookup(buf)) select(+li.getAttribute('data-i'));
        });

        /* ---------- toggles ---------- */
        var bar = make('div', 'cime-toolbar');
        el.parentNode.insertBefore(bar, el.nextSibling);
        function checkbox(text, checked, onChange) {
            var label = make('label', '', bar), input = make('input', '', label);
            input.type = 'checkbox';
            input.checked = checked;
            input.addEventListener('change', function () {
                end();
                onChange(input.checked);
                el.focus();
            });
            label.appendChild(document.createTextNode(' ' + text));
        }
        if (options.allowHide !== false) checkbox('IME Active', active, function (v) { active = v; });
        if (!options.input || options.input.allowChange !== false) checkbox('Traditional Characters', traditional, function (v) { traditional = v; });

        el.setAttribute('autocomplete', 'off');
        el.setAttribute('autocapitalize', 'off');
        el.spellcheck = false;
    }

    window.chineseInput = function (target, options) {
        var els = typeof target === 'string' ? document.querySelectorAll(target) : [target];
        Array.prototype.forEach.call(els, function (el) { new IME(el, options || {}); });
    };
})();