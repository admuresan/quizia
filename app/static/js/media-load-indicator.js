// Control-page indicator for media that the display is loading.
(function () {
    'use strict';

    function percentOf(elementId) {
        const percents = window.mediaLoadPercent || {};
        const value = parseInt(percents[elementId], 10);
        if (isNaN(value)) return 0;
        return Math.max(0, Math.min(100, value));
    }

    function paint(node, ready) {
        if (!node) return;
        const percent = ready ? 100 : percentOf(node.dataset.elementId);
        node.dataset.ready = ready ? '1' : '0';
        node.dataset.percent = String(percent);
        node.title = ready ? 'Loaded and ready to play' : ('Loading ' + percent + '%');
        node.setAttribute('aria-label', node.title);
        node.style.border = 'none';
        node.style.background = 'transparent';
        node.style.fontWeight = '700';
        node.style.lineHeight = '1';
        if (ready) {
            node.textContent = '✓';
            node.style.color = '#2e7d32';
            node.style.fontSize = '1.15rem';
            node.style.width = '28px';
        } else {
            node.textContent = percent + '%';
            node.style.color = '#616161';
            node.style.fontSize = '0.75rem';
            node.style.width = '32px';
        }
    }

    function create(elementId) {
        const node = document.createElement('span');
        node.className = 'media-load-indicator';
        node.dataset.elementId = elementId;
        node.style.cssText = 'display:inline-flex;align-items:center;justify-content:flex-end;width:32px;height:18px;flex-shrink:0;margin-left:auto;box-sizing:border-box;';
        const ready = !!(window.mediaReadyState && window.mediaReadyState[elementId]);
        paint(node, ready);
        return node;
    }

    function apply(state, percents) {
        window.mediaReadyState = state || {};
        if (percents) window.mediaLoadPercent = percents;
        document.querySelectorAll('.media-load-indicator').forEach(function (node) {
            paint(node, !!window.mediaReadyState[node.dataset.elementId]);
        });
    }

    function setReady(elementId, ready, percent) {
        if (!window.mediaReadyState) window.mediaReadyState = {};
        if (!window.mediaLoadPercent) window.mediaLoadPercent = {};
        window.mediaReadyState[elementId] = !!ready;
        if (percent != null) window.mediaLoadPercent[elementId] = percent;
        if (ready) window.mediaLoadPercent[elementId] = 100;
        document.querySelectorAll('.media-load-indicator[data-element-id="' + elementId + '"]').forEach(function (node) {
            paint(node, !!ready);
        });
    }

    window.MediaLoadIndicator = {
        create: create,
        apply: apply,
        setReady: setReady
    };
})();
