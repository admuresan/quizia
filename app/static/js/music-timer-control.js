// Music Timer control lines for the editor and live control page.
(function () {
    'use strict';

    const sample = {
        audio: null,
        elementId: null,
        controlId: null,
        control: null,
        clip: null,
        timer: null,
        players: {},
        durationByUrl: {},
        heldCounts: {}
    };

    const runtimeClocks = {};

    function parentData(element, options) {
        const parentId = element.parent_id || element.id;
        const page = options && options.page;
        if (page && page.elements && page.elements[parentId]) {
            return Object.assign({ id: parentId }, page.elements[parentId]);
        }
        return element;
    }

    function songUrl(element) {
        if (window.MediaPlayer && window.MediaPlayer.mediaUrlFromElement) {
            return window.MediaPlayer.mediaUrlFromElement(element);
        }
        const props = (element && element.properties) || {};
        const raw = (element && (element.media_url || element.src || element.url)) ||
            props.media_url || props.src || props.url ||
            (element && (element.filename || element.file_name)) ||
            props.filename || props.file_name || '';
        if (!raw) return '';
        if (window.Editor && Editor.Utils && Editor.Utils.normalizeMediaUrl) {
            return Editor.Utils.normalizeMediaUrl(raw);
        }
        if (!String(raw).startsWith('http') && !String(raw).startsWith('/') && !String(raw).startsWith('blob:')) {
            return '/api/media/serve/' + raw;
        }
        return raw;
    }

    function formatTime(seconds) {
        if (!isFinite(seconds) || seconds < 0) return '0:00';
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return mins + ':' + String(secs).padStart(2, '0');
    }

    function clipFor(control, duration) {
        if (window.MusicTimer && window.MusicTimer.resolveClip) {
            return window.MusicTimer.resolveClip(control, duration);
        }
        return { start: 0, end: duration || null, fade: null, clipLength: duration || null };
    }

    function clipLength(control, duration) {
        const clip = clipFor(control, duration);
        if (clip.clipLength != null) return clip.clipLength;
        if (duration) return Math.max(0, duration - (clip.start || 0));
        return 0;
    }

    function ensureSampleAudio() {
        if (sample.audio) return sample.audio;
        sample.audio = new Audio();
        sample.audio.preload = 'auto';
        sample.audio.style.display = 'none';
        document.body.appendChild(sample.audio);
        return sample.audio;
    }

    function playerKey(elementId, controlId) {
        return String(elementId || '') + '::' + String(controlId || '');
    }

    function paintPlayer(ui, elapsed, length, playing) {
        if (!ui) return;
        if (ui.button) {
            ui.button.innerHTML = playing ? '⏸' : '▶';
            ui.button.classList.toggle('playing', !!playing);
        }
        if (ui.time) ui.time.textContent = formatTime(elapsed) + ' / ' + formatTime(length);
        if (ui.fill) ui.fill.style.width = (length ? Math.max(0, Math.min(100, (elapsed / length) * 100)) : 0) + '%';
    }

    function readPlayerControl(wrap) {
        if (!wrap) return null;
        if (wrap._musicTimerControl) return wrap._musicTimerControl;
        try {
            return wrap.dataset.control ? JSON.parse(wrap.dataset.control) : null;
        } catch (e) {
            return null;
        }
    }

    function sampleElapsed() {
        const audio = sample.audio;
        if (!audio || !sample.clip) return 0;
        let elapsed = Math.max(0, (audio.currentTime || 0) - (sample.clip.start || 0));
        if (sample.clip.clipLength != null) elapsed = Math.min(sample.clip.clipLength, elapsed);
        return elapsed;
    }

    function paintCountLabel(elementId, control, value) {
        const label = document.getElementById('music-timer-count-' + elementId);
        if (!label) return;
        if (!control || !control.show_countdown || !window.MusicTimer) {
            label.textContent = '';
            return;
        }
        label.style.color = control.text_color || '#000000';
        label.style.fontSize = (control.text_size || 24) + 'px';
        label.style.fontFamily = control.font_family || 'Arial';
        label.style.fontWeight = 'bold';
        label.textContent = window.MusicTimer.formatCountdown(
            value,
            control.countdown_increment,
            control.prefix,
            control.suffix
        );
    }

    function restoreSampleCounts() {
        Object.keys(sample.heldCounts).forEach(function (elementId) {
            const held = sample.heldCounts[elementId];
            if (!held || !held.control || !held.control.show_countdown) {
                delete sample.heldCounts[elementId];
                paintCountLabel(elementId, null, 0);
                return;
            }
            paintCountLabel(elementId, held.control, held.value);
        });
    }

    function paintSampleCount(ended) {
        const elementId = sample.elementId;
        const control = sample.control;
        if (!elementId || !control) {
            restoreSampleCounts();
            return;
        }
        if (!control.show_countdown || !window.MusicTimer) {
            delete sample.heldCounts[elementId];
            paintCountLabel(elementId, null, 0);
            return;
        }
        const elapsed = ended && sample.clip && sample.clip.clipLength != null
            ? sample.clip.clipLength
            : sampleElapsed();
        const value = window.MusicTimer.countdownValue(control, elapsed);
        sample.heldCounts[elementId] = { control: control, value: value };
        paintCountLabel(elementId, control, value);
    }

    function paintSamplePlayers() {
        const audio = sample.audio;
        document.querySelectorAll('.music-timer-player').forEach(function (wrap) {
            const button = wrap.querySelector('.music-timer-sample-btn');
            if (!button) return;
            const control = readPlayerControl(wrap);
            if (!control) return;
            const url = wrap.dataset.url || '';
            const duration = (audio && sample.controlId === control.id && isFinite(audio.duration))
                ? audio.duration
                : (sample.durationByUrl[url] || 0);
            const length = clipLength(control, duration);
            wrap.dataset.clipLength = String(length);
            const active = sample.elementId === button.dataset.elementId && sample.controlId === control.id;
            let elapsed = 0;
            if (active && audio && sample.clip) {
                elapsed = sampleElapsed();
                if (length) elapsed = Math.min(length, elapsed);
            }
            paintPlayer({
                button: button,
                time: wrap.querySelector('.music-timer-time'),
                fill: wrap.querySelector('.music-timer-progress > div')
            }, elapsed, length, active && audio && !audio.paused);
        });
        paintSampleCount(false);
    }

    function stopSampleTimer() {
        if (sample.timer) {
            clearInterval(sample.timer);
            sample.timer = null;
        }
    }

    function stopSample(reset, ended) {
        stopSampleTimer();
        paintSampleCount(!!ended);
        if (sample.audio) {
            sample.audio.pause();
            sample.audio.volume = 1;
            if (reset && sample.clip) {
                try { sample.audio.currentTime = sample.clip.start || 0; } catch (e) {}
            }
        }
        if (reset) {
            sample.controlId = null;
            sample.control = null;
            sample.clip = null;
        }
        paintSamplePlayers();
        restoreSampleCounts();
    }

    function startSampleMonitor() {
        stopSampleTimer();
        sample.timer = setInterval(function () {
            const audio = sample.audio;
            if (!audio || !sample.clip) return;
            const now = audio.currentTime || 0;
            if (sample.clip.fade && sample.clip.end != null) {
                const fadeStart = sample.clip.end - sample.clip.fade;
                if (now >= fadeStart) {
                    const remain = Math.max(0, sample.clip.end - now);
                    audio.volume = sample.clip.fade > 0 ? remain / sample.clip.fade : 0;
                } else {
                    audio.volume = 1;
                }
            }
            if (sample.clip.end != null && now >= sample.clip.end - 0.03) {
                stopSample(true, true);
                return;
            }
            paintSamplePlayers();
            restoreSampleCounts();
        }, 50);
    }

    function loadDuration(url, done) {
        if (!url) {
            done(0);
            return;
        }
        if (sample.durationByUrl[url]) {
            done(sample.durationByUrl[url]);
            return;
        }
        const probe = new Audio();
        probe.preload = 'metadata';
        probe.src = url;
        const finish = function () {
            const duration = isFinite(probe.duration) ? probe.duration : 0;
            if (duration) sample.durationByUrl[url] = duration;
            done(duration);
        };
        if (probe.readyState >= 1 && isFinite(probe.duration)) {
            finish();
            return;
        }
        probe.addEventListener('loadedmetadata', finish, { once: true });
        probe.addEventListener('error', function () { done(0); }, { once: true });
    }

    function beginSample(element, control) {
        const url = songUrl(element);
        if (!url || !control) return;
        const audio = ensureSampleAudio();
        const sameClip = sample.elementId === element.id && sample.controlId === control.id && sample.clip;
        if (sameClip && audio.paused && sample.clip.end != null && audio.currentTime < sample.clip.end - 0.05 &&
            audio.currentTime >= (sample.clip.start || 0) - 0.05) {
            audio.volume = 1;
            audio.play().then(function () {
                startSampleMonitor();
                paintSamplePlayers();
                restoreSampleCounts();
            }).catch(function () { stopSample(false); });
            return;
        }
        stopSample(false);
        sample.elementId = element.id;
        sample.controlId = control.id;
        sample.control = control;
        sample.url = url;
        if (audio.getAttribute('src') !== url && audio.src !== url) {
            audio.src = url;
        }
        const startPlayback = function () {
            const duration = isFinite(audio.duration) ? audio.duration : 0;
            if (duration) sample.durationByUrl[url] = duration;
            const clip = clipFor(control, duration);
            sample.clip = clip;
            audio.volume = 1;
            try { audio.currentTime = clip.start || 0; } catch (e) {}
            audio.play().then(function () {
                startSampleMonitor();
                paintSamplePlayers();
                restoreSampleCounts();
            }).catch(function () { stopSample(true); });
        };
        if (audio.readyState >= 1 && isFinite(audio.duration)) {
            startPlayback();
        } else {
            audio.addEventListener('loadedmetadata', startPlayback, { once: true });
            audio.addEventListener('error', function () { stopSample(true); }, { once: true });
            try { audio.load(); } catch (e) { stopSample(true); }
        }
    }

    function toggleSample(element, control) {
        if (sample.elementId === element.id && sample.controlId === control.id && sample.audio && !sample.audio.paused) {
            stopSample(false);
            return;
        }
        beginSample(element, control);
    }

    function createPlayerShell(control, options) {
        options = options || {};
        const wrap = document.createElement('div');
        wrap.className = 'music-timer-player';
        wrap.style.cssText = 'display:flex;flex-direction:column;gap:0.35rem;width:100%;';

        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:0.5rem;width:100%;';

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'music-timer-play-btn';
        button.innerHTML = '▶';
        button.style.cssText = 'width:32px;height:32px;border-radius:50%;background:#2196F3;color:white;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:0.9rem;flex-shrink:0;';
        button.onmouseover = function () { button.style.background = '#1976D2'; };
        button.onmouseout = function () { button.style.background = '#2196F3'; };

        const time = document.createElement('div');
        time.className = 'music-timer-time';
        time.textContent = '0:00 / 0:00';
        time.style.cssText = 'font-size:0.85rem;color:#666;min-width:74px;font-variant-numeric:tabular-nums;flex-shrink:0;';

        const progressBar = document.createElement('div');
        progressBar.className = 'music-timer-progress';
        progressBar.style.cssText = 'flex:1;height:6px;background:#e0e0e0;border-radius:3px;cursor:pointer;position:relative;overflow:hidden;';
        const fill = document.createElement('div');
        fill.style.cssText = 'height:100%;background:#2196F3;width:0%;border-radius:3px;';
        progressBar.appendChild(fill);

        row.appendChild(button);
        row.appendChild(time);
        row.appendChild(progressBar);
        wrap.appendChild(row);

        return { wrap: wrap, button: button, time: time, fill: fill, progressBar: progressBar, control: control };
    }

    function createSamplePlayer(element, control) {
        const ui = createPlayerShell(control);
        const url = songUrl(element);
        ui.elementId = element.id;
        ui.url = url;
        ui.wrap.dataset.elementId = element.id;
        ui.wrap.dataset.playControlId = control.id;
        ui.wrap.dataset.url = url;
        ui.wrap._musicTimerControl = control;
        ui.button.dataset.elementId = element.id;
        ui.button.dataset.playControlId = control.id;
        ui.button.classList.add('music-timer-sample-btn');
        ui.button.title = 'Play this control';

        ui.button.onclick = function (event) {
            event.stopPropagation();
            event.preventDefault();
            toggleSample(element, ui.wrap._musicTimerControl || control);
        };
        ui.progressBar.onclick = function (event) {
            event.stopPropagation();
            const duration = (sample.audio && isFinite(sample.audio.duration) && sample.controlId === control.id)
                ? sample.audio.duration
                : (sample.durationByUrl[url] || 0);
            const clip = clipFor(control, duration);
            const length = clipLength(control, duration);
            if (!length) return;
            const rect = ui.progressBar.getBoundingClientRect();
            const percent = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
            const target = (clip.start || 0) + length * percent;
            if (sample.elementId !== element.id || sample.controlId !== control.id) {
                beginSample(element, control);
            }
            const audio = ensureSampleAudio();
            const seek = function () {
                try { audio.currentTime = target; } catch (e) {}
                paintSamplePlayers();
            };
            if (audio.readyState >= 1) seek();
            else audio.addEventListener('loadedmetadata', seek, { once: true });
        };

        loadDuration(url, function (duration) {
            paintPlayer(ui, 0, clipLength(control, duration), false);
            paintSamplePlayers();
        });
        paintSamplePlayers();
        return ui.wrap;
    }

    function refreshSamplePlayers(element) {
        if (!element) return;
        const controls = window.MusicTimer ? window.MusicTimer.playControls(element) : [];
        controls.forEach(function (control) {
            document.querySelectorAll('.music-timer-player[data-element-id="' + element.id + '"][data-play-control-id="' + control.id + '"]').forEach(function (wrap) {
                wrap._musicTimerControl = control;
            });
            if (sample.elementId === element.id && sample.controlId === control.id) {
                sample.control = control;
            }
            if (sample.heldCounts[element.id] && sample.heldCounts[element.id].control &&
                sample.heldCounts[element.id].control.id === control.id) {
                sample.heldCounts[element.id].control = control;
            }
        });
        paintSamplePlayers();
        restoreSampleCounts();
    }

    function emitPlay(elementId, playControlId, playing) {
        if (!window.socket || !window.roomCode) return;
        window.socket.emit('quizmaster_control_element', {
            room_code: window.roomCode,
            element_id: elementId,
            action: playing ? 'pause' : 'play',
            play_control_id: playControlId
        });
    }

    function stopRuntimeClock(elementId) {
        const clock = runtimeClocks[elementId];
        if (clock && clock.timer) clearInterval(clock.timer);
        delete runtimeClocks[elementId];
    }

    function paintRuntimePlayers(elementId) {
        const clock = runtimeClocks[elementId];
        document.querySelectorAll('.music-timer-player[data-element-id="' + elementId + '"]').forEach(function (wrap) {
            const controlId = wrap.dataset.playControlId;
            const ui = {
                button: wrap.querySelector('.music-timer-play-btn'),
                time: wrap.querySelector('.music-timer-time'),
                fill: wrap.querySelector('.music-timer-progress > div')
            };
            const length = parseFloat(wrap.dataset.clipLength) || 0;
            const active = !!(clock && clock.playing && clock.controlId === controlId);
            const elapsed = active ? Math.max(0, (Date.now() - clock.startedAt) / 1000) : 0;
            paintPlayer(ui, active ? Math.min(length || elapsed, elapsed) : 0, length, active);
        });
    }

    function setPlaying(elementId, playControlId, playing) {
        if (playing) {
            stopRuntimeClock(elementId);
            runtimeClocks[elementId] = {
                playing: true,
                controlId: playControlId,
                startedAt: Date.now(),
                timer: setInterval(function () {
                    const clock = runtimeClocks[elementId];
                    if (!clock) return;
                    const wrap = document.querySelector('.music-timer-player[data-element-id="' + elementId + '"][data-play-control-id="' + playControlId + '"]');
                    const length = wrap ? (parseFloat(wrap.dataset.clipLength) || 0) : 0;
                    paintRuntimePlayers(elementId);
                    if (length && (Date.now() - clock.startedAt) / 1000 >= length) {
                        setPlaying(elementId, null, false);
                    }
                }, 100)
            };
        } else {
            stopRuntimeClock(elementId);
        }
        paintRuntimePlayers(elementId);
        document.querySelectorAll('.music-timer-play-btn[data-element-id="' + elementId + '"]').forEach(function (btn) {
            if (btn.classList.contains('music-timer-sample-btn')) return;
            const active = !!playing && btn.dataset.playControlId === playControlId;
            btn.innerHTML = active ? '⏸' : '▶';
            btn.classList.toggle('playing', active);
        });
    }

    function bindRuntimeButton(button, elementId, playControlId) {
        button.onclick = function (event) {
            event.stopPropagation();
            event.preventDefault();
            const stopping = button.classList.contains('playing') || button.innerHTML === '⏸';
            emitPlay(elementId, playControlId, stopping);
            setPlaying(elementId, playControlId, !stopping);
        };
    }

    function appendControlPlayer(container, parent, control, index, runtime) {
        const parentId = parent.id;
        const label = document.createElement('div');
        label.textContent = window.MusicTimer.controlLabel(control, index);
        label.style.cssText = 'font-size:0.9rem;font-weight:600;';
        container.appendChild(label);

        if (!runtime) {
            container.appendChild(createSamplePlayer(parent, control));
            return;
        }

        const ui = createPlayerShell(control);
        ui.wrap.dataset.elementId = parentId;
        ui.wrap.dataset.playControlId = control.id;
        ui.button.dataset.elementId = parentId;
        ui.button.dataset.playControlId = control.id;
        bindRuntimeButton(ui.button, parentId, control.id);
        container.appendChild(ui.wrap);

        const url = songUrl(parent);
        loadDuration(url, function (duration) {
            const length = clipLength(control, duration);
            ui.wrap.dataset.clipLength = String(length);
            paintPlayer(ui, 0, length, false);
            paintRuntimePlayers(parentId);
        });
    }

    function render(container, element, options) {
        options = options || {};
        const parent = parentData(element, options);
        const parentId = element.parent_id || element.id;
        parent.id = parentId;
        const controls = window.MusicTimer ? window.MusicTimer.playControls(parent) : [];
        container.innerHTML = '';
        container.style.backgroundColor = 'white';
        container.style.border = '2px solid #2196F3';
        container.style.borderRadius = '8px';
        container.style.padding = '0.75rem';
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
        container.style.gap = '0.55rem';
        container.style.boxSizing = 'border-box';
        container.style.overflow = 'auto';

        const title = document.createElement('div');
        title.style.cssText = 'display:flex;align-items:center;gap:0.5rem;font-weight:bold;font-size:1.05rem;color:#2196F3;padding-bottom:0.4rem;border-bottom:2px solid #2196F3;';
        const titleText = document.createElement('span');
        titleText.textContent = parent.element_name || element.element_name || 'Music Timer';
        titleText.style.flex = '1';
        title.appendChild(titleText);
        const runtime = !!(options.socket || window.socket) && !!window.roomCode && options.mode === 'control';
        if (runtime && window.MediaLoadIndicator) {
            title.appendChild(window.MediaLoadIndicator.create(parentId));
        }
        container.appendChild(title);

        if (!controls.length) {
            const empty = document.createElement('div');
            empty.textContent = 'No play controls';
            empty.style.cssText = 'color:#666;font-size:0.9rem;';
            container.appendChild(empty);
            return;
        }

        controls.forEach(function (control, index) {
            const block = document.createElement('div');
            block.style.cssText = 'display:flex;flex-direction:column;gap:0.25rem;';
            appendControlPlayer(block, parent, control, index, runtime);
            container.appendChild(block);
        });
    }

    function appendAppearanceLines(controlItem, displayElement, isRuntime) {
        if (!controlItem || !displayElement || displayElement.type !== 'music_timer') return;
        const wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex;flex-direction:column;gap:0.45rem;width:100%;margin-top:0.35rem;';
        const controls = window.MusicTimer ? window.MusicTimer.playControls(displayElement) : [];
        controls.forEach(function (control, index) {
            const block = document.createElement('div');
            block.style.cssText = 'display:flex;flex-direction:column;gap:0.2rem;padding-left:0.25rem;';
            appendControlPlayer(block, displayElement, control, index, isRuntime);
            wrap.appendChild(block);
        });
        controlItem.style.flexWrap = 'wrap';
        controlItem.appendChild(wrap);
    }

    window.MusicTimerControl = {
        render: render,
        appendAppearanceLines: appendAppearanceLines,
        setPlaying: setPlaying,
        createSamplePlayer: createSamplePlayer,
        refreshSamplePlayers: refreshSamplePlayers,
        restoreSampleCounts: restoreSampleCounts,
        stopSample: function () { stopSample(true); },
        toggleSample: toggleSample
    };
})();
