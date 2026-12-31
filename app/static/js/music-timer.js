// Shared Music Timer helpers for the editor and runtime views.
(function () {
    'use strict';

    const FONTS = [
        'Arial', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana',
        'Helvetica', 'Comic Sans MS', 'Trebuchet MS', 'Impact', 'Tahoma'
    ];

    function isMusicTimer(element) {
        return !!(element && (element.type === 'music_timer' || element.type === 'music_timer_control'));
    }

    function propsOf(element) {
        if (!element) return {};
        return element.properties && typeof element.properties === 'object' ? element.properties : element;
    }

    function newId() {
        return 'play-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
    }

    function defaultPlayControl() {
        return {
            id: newId(),
            name: '',
            start: '',
            end: '',
            fade: '',
            show_countdown: false,
            countdown_start: 0,
            countdown_increment: 0.1,
            countdown_end: '',
            font_family: 'Arial',
            text_color: '#000000',
            text_size: 24,
            prefix: '',
            suffix: ''
        };
    }

    function normalizePlayControl(raw) {
        const base = defaultPlayControl();
        const src = raw && typeof raw === 'object' ? raw : {};
        return {
            id: src.id || base.id,
            name: src.name != null ? String(src.name) : '',
            start: src.start == null ? '' : src.start,
            end: src.end == null ? '' : src.end,
            fade: src.fade == null ? '' : src.fade,
            show_countdown: !!src.show_countdown,
            countdown_start: src.countdown_start === '' || src.countdown_start == null ? 0 : src.countdown_start,
            countdown_increment: src.countdown_increment === '' || src.countdown_increment == null ? 0.1 : src.countdown_increment,
            countdown_end: src.countdown_end == null ? '' : src.countdown_end,
            font_family: src.font_family || 'Arial',
            text_color: src.text_color || '#000000',
            text_size: src.text_size || 24,
            prefix: src.prefix != null ? String(src.prefix) : '',
            suffix: src.suffix != null ? String(src.suffix) : ''
        };
    }

    function playControls(element) {
        const props = propsOf(element);
        const list = props.play_controls || element.play_controls || [];
        return Array.isArray(list) ? list.map(normalizePlayControl) : [];
    }

    function hasSong(element) {
        const props = propsOf(element);
        return !!(props.media_url || props.src || props.url || props.filename || props.file_name ||
            element.media_url || element.src || element.filename || element.file_name);
    }

    function ensurePlayControls(element) {
        if (!element) return [];
        if (!element.properties || typeof element.properties !== 'object') {
            element.properties = {};
        }
        let list = playControls(element);
        if (hasSong(element) && list.length === 0) {
            list = [defaultPlayControl()];
        }
        element.properties.play_controls = list;
        element.play_controls = list;
        return list;
    }

    function numberOrEmpty(value) {
        if (value === '' || value == null) return null;
        const parsed = parseFloat(value);
        return isNaN(parsed) ? null : parsed;
    }

    function resolveClip(control, duration) {
        const fileDuration = duration > 0 ? duration : 0;
        let start = numberOrEmpty(control && control.start);
        let end = numberOrEmpty(control && control.end);
        let fade = numberOrEmpty(control && control.fade);
        if (start == null || start < 0) start = 0;
        if (fileDuration && start > fileDuration) start = fileDuration;
        if (end == null || (fileDuration && end > fileDuration)) end = fileDuration || null;
        if (end != null && end < start) end = start;
        if (fade != null && fade < 0) fade = null;
        const clipLength = end != null ? Math.max(0, end - start) : null;
        if (fade != null && clipLength != null && fade > clipLength) fade = clipLength;
        return { start: start, end: end, fade: fade, clipLength: clipLength };
    }

    function decimalPlaces(increment) {
        const value = parseFloat(increment);
        if (!value || value % 1 === 0) return 0;
        const text = String(value);
        return text.indexOf('.') >= 0 ? text.split('.')[1].length : 0;
    }

    function formatCountdown(value, increment, prefix, suffix) {
        const step = parseFloat(increment) || 0.1;
        const places = decimalPlaces(step);
        const rounded = Math.round((parseFloat(value) || 0) / step) * step;
        return String(prefix || '') + rounded.toFixed(places) + String(suffix || '');
    }

    function countdownValue(control, elapsed) {
        const startValue = parseFloat(control.countdown_start);
        const increment = parseFloat(control.countdown_increment) || 0.1;
        const base = isNaN(startValue) ? 0 : startValue;
        const steps = Math.floor(Math.max(0, elapsed) / Math.abs(increment || 0.1));
        let value = base + steps * increment;
        const endRaw = control && control.countdown_end;
        if (endRaw !== '' && endRaw != null) {
            const endValue = parseFloat(endRaw);
            if (!isNaN(endValue)) {
                value = increment < 0 ? Math.max(value, endValue) : Math.min(value, endValue);
            }
        }
        return value;
    }

    function shapeOf(element) {
        const props = propsOf(element);
        return props.shape || element.shape || 'rectangle';
    }

    function renderShape(container, element) {
        if (!container || !element) return null;
        const props = propsOf(element);
        const shape = shapeOf(element);
        const fill = props.fill_color || element.fill_color || '#ddd';
        const border = props.border_color || element.border_color || '#999';
        const borderWidth = props.border_width != null ? props.border_width : (element.border_width || 2);
        container.innerHTML = '';
        container.style.display = 'flex';
        container.style.alignItems = 'center';
        container.style.justifyContent = 'center';
        container.style.boxSizing = 'border-box';
        container.style.overflow = 'hidden';

        if (shape === 'circle') {
            container.style.borderRadius = '50%';
            container.style.backgroundColor = fill;
            container.style.border = borderWidth + 'px solid ' + border;
        } else if (shape === 'triangle') {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('width', '100%');
            svg.setAttribute('height', '100%');
            svg.setAttribute('viewBox', '0 0 ' + (element.width || 200) + ' ' + (element.height || 100));
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
            path.setAttribute('points', ((element.width || 200) / 2) + ',0 ' + (element.width || 200) + ',' + (element.height || 100) + ' 0,' + (element.height || 100));
            path.setAttribute('fill', fill);
            path.setAttribute('stroke', border);
            path.setAttribute('stroke-width', String(borderWidth));
            svg.appendChild(path);
            container.appendChild(svg);
            container.style.border = 'none';
            container.style.backgroundColor = 'transparent';
            container.style.position = container.style.position || 'absolute';
        } else {
            container.style.borderRadius = '0';
            container.style.backgroundColor = fill;
            container.style.border = borderWidth + 'px solid ' + border;
        }

        const label = document.createElement('div');
        label.className = 'music-timer-count';
        label.id = 'music-timer-count-' + element.id;
        label.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;';
        container.appendChild(label);

        const audio = document.createElement('audio');
        audio.id = 'audio-' + element.id;
        audio.preload = 'auto';
        audio.style.display = 'none';
        const src = (window.MediaPlayer && window.MediaPlayer.mediaUrlFromElement)
            ? window.MediaPlayer.mediaUrlFromElement(element)
            : (props.media_url || element.media_url || props.src || element.src || '');
        if (src) audio.src = src;
        container.appendChild(audio);
        return label;
    }

    function controlLabel(control, index) {
        const name = control && control.name ? String(control.name).trim() : '';
        return name || ('Play ' + (index + 1));
    }

    window.MusicTimer = {
        FONTS: FONTS,
        isMusicTimer: isMusicTimer,
        defaultPlayControl: defaultPlayControl,
        normalizePlayControl: normalizePlayControl,
        playControls: playControls,
        ensurePlayControls: ensurePlayControls,
        resolveClip: resolveClip,
        formatCountdown: formatCountdown,
        countdownValue: countdownValue,
        renderShape: renderShape,
        controlLabel: controlLabel,
        hasSong: hasSong,
        propsOf: propsOf
    };
})();
