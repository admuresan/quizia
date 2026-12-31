// Collapse state for Media tab playback controls. Default is collapsed.
(function () {
    'use strict';

    if (typeof Editor === 'undefined') window.Editor = {};

    const STORAGE_KEY = 'quizia.editor.playbackCollapse';

    function loadOpen() {
        try {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function saveOpen(open) {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(open));
        } catch (e) {}
    }

    function scopePrefix(self) {
        const quiz = self && self.getCurrentQuiz ? self.getCurrentQuiz() : null;
        const quizId = (quiz && quiz.id) || 'quiz';
        const pageIndex = self && self.getCurrentPageIndex ? self.getCurrentPageIndex() : 0;
        return quizId + ':' + pageIndex + ':';
    }

    function stateKey(self, kind, id) {
        return scopePrefix(self) + kind + ':' + String(id || '');
    }

    function isExpanded(self, kind, id) {
        return loadOpen()[stateKey(self, kind, id)] === true;
    }

    function setExpanded(self, kind, id, expanded) {
        const open = loadOpen();
        const key = stateKey(self, kind, id);
        if (expanded) open[key] = true;
        else delete open[key];
        saveOpen(open);
    }

    function apply(header, body, expanded) {
        header.dataset.collapsed = expanded ? 'false' : 'true';
        header.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        body.style.display = expanded ? 'flex' : 'none';
        const icon = header.querySelector('.playback-collapse-icon');
        if (icon) icon.style.transform = expanded ? 'rotate(0deg)' : 'rotate(-90deg)';
    }

    function makeHeader(title) {
        const header = document.createElement('button');
        header.type = 'button';
        header.className = 'playback-collapse-header';
        header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:0.5rem;width:100%;padding:0;border:none;background:transparent;cursor:pointer;text-align:left;font:inherit;color:#333;';
        const label = document.createElement('span');
        label.className = 'playback-collapse-title';
        label.textContent = title;
        label.style.cssText = 'font-weight:600;font-size:1rem;';
        const icon = document.createElement('span');
        icon.className = 'playback-collapse-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = '▼';
        icon.style.cssText = 'font-size:0.75rem;color:#607d8b;transition:transform 0.2s;';
        header.appendChild(label);
        header.appendChild(icon);
        return header;
    }

    function attach(self, wrap, header, body, kind, id) {
        header.addEventListener('click', function (event) {
            event.preventDefault();
            const nextExpanded = header.dataset.collapsed === 'true';
            setExpanded(self, kind, id, nextExpanded);
            apply(header, body, nextExpanded);
        });
        apply(header, body, isExpanded(self, kind, id));
        wrap.appendChild(header);
        wrap.appendChild(body);
    }

    Editor.PlaybackCollapse = {
        isExpanded: isExpanded,
        setExpanded: setExpanded,
        makeHeader: makeHeader,
        attach: attach
    };
})();
