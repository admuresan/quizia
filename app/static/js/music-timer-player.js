// Music Timer clip playback, fade, and countdown.
(function () {
    'use strict';

    const sessions = {};
    const heldCounts = {};

    function findData(elementId, elementData) {
        if (elementData) return elementData;
        const quiz = window.quiz;
        if (!quiz || !quiz.pages) return null;
        const pageIndex = typeof window.currentDisplayPageIndex === 'number' ? window.currentDisplayPageIndex : 0;
        const page = quiz.pages[pageIndex];
        if (page && page.elements && page.elements[elementId]) {
            return Object.assign({ id: elementId }, page.elements[elementId]);
        }
        return null;
    }

    function controlById(elementData, playControlId) {
        const list = window.MusicTimer ? window.MusicTimer.playControls(elementData) : [];
        if (playControlId) {
            const match = list.find(function (item) { return item.id === playControlId; });
            if (match) return match;
        }
        return list[0] || null;
    }

    function paintCount(label, control, value) {
        if (!label) return;
        if (!control || !control.show_countdown) {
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

    function setCount(elementId, control, value) {
        if (!control || !control.show_countdown) {
            delete heldCounts[elementId];
        } else {
            heldCounts[elementId] = { control: control, value: value };
        }
        paintCount(document.getElementById('music-timer-count-' + elementId), control, value);
    }

    function restoreHeldCounts() {
        Object.keys(heldCounts).forEach(function (elementId) {
            const held = heldCounts[elementId];
            paintCount(document.getElementById('music-timer-count-' + elementId), held.control, held.value);
        });
    }

    function clearHeldCounts() {
        Object.keys(heldCounts).forEach(function (elementId) {
            delete heldCounts[elementId];
        });
    }

    function stopMonitor(session) {
        if (session && session.timer) {
            clearInterval(session.timer);
            session.timer = null;
        }
    }

    function stop(elementId, ended) {
        const session = sessions[elementId];
        const now = window.MediaPlayer && window.MediaPlayer.getCurrentTime
            ? window.MediaPlayer.getCurrentTime(elementId)
            : 0;
        stopMonitor(session);
        if (window.MediaPlayer && window.MediaPlayer.stop) {
            window.MediaPlayer.stop(elementId);
        } else if (window.MediaPlayer && window.MediaPlayer.pause) {
            window.MediaPlayer.pause(elementId);
        }
        if (session) {
            session.playing = false;
            if (session.control && session.control.show_countdown) {
                const elapsed = Math.max(0, now - (session.clip ? session.clip.start : 0));
                const held = heldCounts[elementId];
                const value = ended && session.clip && session.clip.clipLength != null
                    ? window.MusicTimer.countdownValue(session.control, session.clip.clipLength)
                    : (held ? held.value : window.MusicTimer.countdownValue(session.control, elapsed));
                setCount(elementId, session.control, value);
            } else if (!ended) {
                setCount(elementId, null, 0);
            }
        }
        delete sessions[elementId];
        updateButtons(elementId, null, false);
    }

    function updateButtons(elementId, playControlId, playing) {
        document.querySelectorAll('.music-timer-play-btn[data-element-id="' + elementId + '"]').forEach(function (btn) {
            const active = playing && btn.dataset.playControlId === playControlId;
            btn.innerHTML = active ? '⏸' : '▶';
            btn.classList.toggle('playing', active);
        });
    }

    function tick(elementId) {
        const session = sessions[elementId];
        if (!session || !session.playing || !window.MediaPlayer) return;
        const now = window.MediaPlayer.getCurrentTime ? window.MediaPlayer.getCurrentTime(elementId) : 0;
        const clip = session.clip;
        const elapsed = Math.max(0, now - clip.start);
        if (session.control.show_countdown) {
            setCount(elementId, session.control, window.MusicTimer.countdownValue(session.control, elapsed));
        }
        if (clip.fade && clip.end != null) {
            const fadeStart = clip.end - clip.fade;
            if (now >= fadeStart) {
                const remain = Math.max(0, clip.end - now);
                const volume = clip.fade > 0 ? remain / clip.fade : 0;
                if (window.MediaPlayer.setVolume) window.MediaPlayer.setVolume(elementId, volume);
            }
        }
        if (clip.end != null && now >= clip.end - 0.03) {
            const control = session.control;
            const finalElapsed = Math.max(0, clip.end - clip.start);
            stop(elementId, true);
            if (control.show_countdown) {
                setCount(elementId, control, window.MusicTimer.countdownValue(control, finalElapsed));
            }
            if (typeof session.onEnded === 'function') session.onEnded(elementId);
        }
    }

    function play(elementId, elementData, playControlId, callbacks) {
        callbacks = callbacks || {};
        const data = findData(elementId, elementData);
        if (!data || !window.MusicTimer || !window.MediaPlayer) {
            return Promise.reject(new Error('Music Timer unavailable'));
        }
        const current = sessions[elementId];
        if (current && current.playing && current.control && current.control.id === playControlId) {
            stop(elementId, false);
            if (typeof callbacks.onStopped === 'function') callbacks.onStopped(elementId);
            return Promise.resolve();
        }
        if (current) stop(elementId, false);

        const control = controlById(data, playControlId);
        if (!control) return Promise.reject(new Error('No play control'));

        const url = window.MediaPlayer.mediaUrlFromElement(data);
        return window.MediaPlayer.preloadAudio(elementId, url).then(function (buffer) {
            const clip = window.MusicTimer.resolveClip(control, buffer && buffer.duration);
            const duration = clip.end != null ? Math.max(0.05, clip.end - clip.start) : undefined;
            sessions[elementId] = {
                playing: true,
                control: control,
                clip: clip,
                onEnded: callbacks.onEnded,
                timer: null
            };
            if (control.show_countdown) {
                setCount(elementId, control, window.MusicTimer.countdownValue(control, 0));
            } else {
                setCount(elementId, null, 0);
            }
            return window.MediaPlayer.play(elementId, data, {
                volume: 1,
                offset: clip.start,
                duration: duration,
                onStarted: function () {
                    const session = sessions[elementId];
                    if (!session) return;
                    session.timer = setInterval(function () { tick(elementId); }, 50);
                    updateButtons(elementId, control.id, true);
                    if (typeof callbacks.onStarted === 'function') callbacks.onStarted(elementId, control.id);
                },
                onEnded: function () {
                    const session = sessions[elementId];
                    if (!session) return;
                    const finalElapsed = clip.clipLength != null ? clip.clipLength : 0;
                    stop(elementId, true);
                    if (control.show_countdown) {
                        setCount(elementId, control, window.MusicTimer.countdownValue(control, finalElapsed));
                    }
                    if (typeof callbacks.onEnded === 'function') callbacks.onEnded(elementId);
                }
            });
        });
    }

    function isPlaying(elementId) {
        return !!(sessions[elementId] && sessions[elementId].playing);
    }

    function activeControlId(elementId) {
        return sessions[elementId] && sessions[elementId].playing ? sessions[elementId].control.id : null;
    }

    window.MusicTimerPlayer = {
        play: play,
        stop: stop,
        isPlaying: isPlaying,
        activeControlId: activeControlId,
        updateButtons: updateButtons,
        restoreHeldCounts: restoreHeldCounts,
        clearHeldCounts: clearHeldCounts
    };
})();
