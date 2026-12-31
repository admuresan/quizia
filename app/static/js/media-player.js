// Display media player: decode audio before play so tracks start on time.
(function () {
    'use strict';

    const buffers = {};
    const pendingLoads = {};
    const sessions = {};
    const htmlPlayers = {};
    const playTokens = {};
    let audioContext = null;

    function nextPlayToken(elementId) {
        playTokens[elementId] = (playTokens[elementId] || 0) + 1;
        return playTokens[elementId];
    }

    function isCurrentPlay(elementId, token) {
        return playTokens[elementId] === token;
    }

    function getContext() {
        if (!audioContext) {
            const Ctor = window.AudioContext || window.webkitAudioContext;
            if (!Ctor) {
                return null;
            }
            audioContext = new Ctor();
        }
        if (audioContext.state === 'suspended') {
            audioContext.resume().catch(function () {});
        }
        return audioContext;
    }

    function normalizeUrl(url) {
        if (!url) return '';
        if (window.UrlUtils && window.UrlUtils.normalizeMediaUrl) {
            return window.UrlUtils.normalizeMediaUrl(url);
        }
        return url;
    }

    function mediaUrlFromElement(elementData) {
        if (!elementData) return '';
        const props = elementData.properties || {};
        const candidates = [
            elementData.media_url, elementData.src, elementData.url,
            props.media_url, props.src, props.url,
            elementData.file_name, elementData.filename,
            props.file_name, props.filename
        ];
        let src = '';
        for (let i = 0; i < candidates.length; i++) {
            const value = candidates[i];
            if (!value || String(value).indexOf('link_') === 0) continue;
            src = value;
            break;
        }
        if (src && !src.startsWith('http') && !src.startsWith('/') && !src.startsWith('blob:')) {
            src = '/api/media/serve/' + src;
        }
        return normalizeUrl(src);
    }

    function findHtmlMedia(elementId) {
        const namedVideo = document.getElementById('video-' + elementId);
        return document.getElementById('audio-' + elementId) ||
            (namedVideo && namedVideo.tagName === 'VIDEO' ? namedVideo : null) ||
            (document.getElementById(elementId) && (
                document.getElementById(elementId).querySelector('audio') ||
                document.getElementById(elementId).querySelector('video')
            ));
    }

    function isVideoElement(elementId, elementData) {
        if (elementData) {
            const type = elementData.media_type || elementData.type;
            if (type === 'video') return true;
            if (type === 'audio' || type === 'music_timer') return false;
        }
        const media = findHtmlMedia(elementId);
        return !!(media && media.tagName === 'VIDEO');
    }

    function waitForHtmlReady(media, timeoutMs) {
        return new Promise(function (resolve, reject) {
            if (!media) {
                reject(new Error('Media element missing'));
                return;
            }
            if (media.readyState >= 3) {
                resolve(media);
                return;
            }
            let settled = false;
            const finish = function (ok, err) {
                if (settled) return;
                settled = true;
                media.removeEventListener('canplaythrough', onReady);
                media.removeEventListener('loadeddata', onReady);
                media.removeEventListener('error', onError);
                clearTimeout(timer);
                if (ok) resolve(media);
                else reject(err || new Error('Media failed to load'));
            };
            const onReady = function () {
                if (media.readyState >= 2) finish(true);
            };
            const onError = function () {
                finish(false, new Error('Media load error'));
            };
            media.addEventListener('canplaythrough', onReady);
            media.addEventListener('loadeddata', onReady);
            media.addEventListener('error', onError);
            if (media.readyState === 0) {
                try { media.load(); } catch (e) {}
            }
            const timer = setTimeout(function () {
                if (media.readyState >= 2) finish(true);
                else finish(false, new Error('Media buffer timeout'));
            }, timeoutMs || 15000);
        });
    }

    const progressListeners = {};

    function reportProgress(elementId, percent) {
        const listeners = progressListeners[elementId] || [];
        listeners.forEach(function (listener) {
            try { listener(percent); } catch (e) {}
        });
    }

    function onProgress(elementId, listener) {
        if (typeof listener !== 'function') return;
        if (!progressListeners[elementId]) progressListeners[elementId] = [];
        progressListeners[elementId].push(listener);
    }

    function readBodyWithProgress(elementId, res) {
        const total = parseInt(res.headers.get('Content-Length') || '0', 10) || 0;
        if (!res.body || !res.body.getReader) {
            return res.arrayBuffer().then(function (data) {
                reportProgress(elementId, 100);
                return data;
            });
        }
        const reader = res.body.getReader();
        const chunks = [];
        let received = 0;
        function pump() {
            return reader.read().then(function (result) {
                if (result.done) {
                    const bytes = new Uint8Array(received);
                    let offset = 0;
                    chunks.forEach(function (chunk) {
                        bytes.set(chunk, offset);
                        offset += chunk.length;
                    });
                    reportProgress(elementId, 100);
                    return bytes.buffer;
                }
                chunks.push(result.value);
                received += result.value.length;
                if (total > 0) {
                    reportProgress(elementId, Math.min(99, Math.round((received / total) * 100)));
                }
                return pump();
            });
        }
        return pump();
    }

    function preloadAudio(elementId, url) {
        const src = normalizeUrl(url);
        if (!src) {
            return Promise.reject(new Error('Missing audio URL'));
        }
        if (buffers[elementId] && buffers[elementId].url === src) {
            reportProgress(elementId, 100);
            return Promise.resolve(buffers[elementId].buffer);
        }
        if (pendingLoads[elementId]) {
            return pendingLoads[elementId];
        }
        reportProgress(elementId, 0);
        pendingLoads[elementId] = fetch(src, { cache: 'force-cache' })
            .then(function (res) {
                if (!res.ok) throw new Error('Failed to fetch audio: ' + res.status);
                return readBodyWithProgress(elementId, res);
            })
            .then(function (data) {
                const ctx = getContext();
                if (!ctx) throw new Error('Web Audio unavailable');
                return ctx.decodeAudioData(data.slice(0));
            })
            .then(function (buffer) {
                buffers[elementId] = { url: src, buffer: buffer };
                delete pendingLoads[elementId];
                delete progressListeners[elementId];
                return buffer;
            })
            .catch(function (err) {
                delete pendingLoads[elementId];
                delete progressListeners[elementId];
                throw err;
            });
        return pendingLoads[elementId];
    }

    function stopSession(elementId, emitEnded) {
        const session = sessions[elementId];
        if (!session) return;
        if (session.source) {
            try { session.source.onended = null; session.source.stop(); } catch (e) {}
        }
        if (session.html) {
            try { session.html.pause(); } catch (e) {}
        }
        if (session.raf) {
            cancelAnimationFrame(session.raf);
        }
        delete sessions[elementId];
        if (emitEnded && typeof session.onEnded === 'function') {
            session.onEnded(elementId);
        }
    }

    function playDecoded(elementId, buffer, options) {
        const ctx = getContext();
        if (!ctx) {
            return Promise.reject(new Error('Web Audio unavailable'));
        }
        const paused = sessions[elementId];
        const offset = (options.offset != null)
            ? options.offset
            : (paused && paused.paused ? paused.pausedOffset : 0);
        stopSession(elementId, false);
        const gain = ctx.createGain();
        gain.gain.value = options.volume != null ? options.volume : 1;
        gain.connect(ctx.destination);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = !!options.loop;
        source.connect(gain);
        if (options.duration != null && options.duration > 0 && !options.loop) {
            source.start(0, offset, options.duration);
        } else {
            source.start(0, offset);
        }
        const startedAt = ctx.currentTime;
        sessions[elementId] = {
            source: source,
            gain: gain,
            startedAt: startedAt,
            offset: offset,
            loop: !!options.loop,
            duration: buffer.duration,
            onEnded: options.onEnded,
            html: null
        };
        source.onended = function () {
            const current = sessions[elementId];
            if (!current || current.source !== source) return;
            delete sessions[elementId];
            if (typeof options.onEnded === 'function') {
                options.onEnded(elementId);
            }
        };
        return Promise.resolve();
    }

    function playHtml(elementId, media, options) {
        stopSession(elementId, false);
        htmlPlayers[elementId] = media;
        if (options.volume != null) media.volume = options.volume;
        media.loop = !!options.loop;
        sessions[elementId] = {
            source: null,
            html: media,
            onEnded: options.onEnded
        };
        const onEnded = function () {
            media.removeEventListener('ended', onEnded);
            if (sessions[elementId] && sessions[elementId].html === media) {
                delete sessions[elementId];
            }
            if (typeof options.onEnded === 'function') {
                options.onEnded(elementId);
            }
        };
        media.addEventListener('ended', onEnded);
        const offset = options.offset || 0;
        return waitForHtmlReady(media, 15000).then(function () {
            if (!sessions[elementId] || sessions[elementId].html !== media) {
                return;
            }
            if (offset > 0) {
                try { media.currentTime = offset; } catch (e) {}
            }
            if (options.duration != null && options.duration > 0) {
                const stopAt = offset + options.duration;
                const onTime = function () {
                    if (media.currentTime >= stopAt) {
                        media.removeEventListener('timeupdate', onTime);
                        media.pause();
                        onEnded();
                    }
                };
                media.addEventListener('timeupdate', onTime);
            }
            return media.play();
        });
    }

    function play(elementId, elementData, options) {
        options = options || {};
        const volume = options.volume;
        const loop = options.loop;
        const onEnded = options.onEnded;
        const onStarted = options.onStarted;

        const token = nextPlayToken(elementId);
        const start = function () {
            if (!isCurrentPlay(elementId, token)) {
                return;
            }
            if (isVideoElement(elementId, elementData)) {
                if (window.VideoLinks && window.VideoLinks.play) {
                    return window.VideoLinks.play(elementId, {
                        volume: volume,
                        loop: loop,
                        offset: options.offset || 0,
                        onEnded: onEnded
                    });
                }
                const video = findHtmlMedia(elementId);
                return playHtml(elementId, video, { volume: volume, loop: loop, offset: options.offset || 0, duration: options.duration, onEnded: onEnded });
            }
            const url = mediaUrlFromElement(elementData) || (findHtmlMedia(elementId) && findHtmlMedia(elementId).currentSrc);
            return preloadAudio(elementId, url).then(function (buffer) {
                if (!isCurrentPlay(elementId, token)) {
                    return;
                }
                return playDecoded(elementId, buffer, {
                    volume: volume,
                    loop: loop,
                    offset: options.offset || 0,
                    duration: options.duration,
                    onEnded: onEnded
                });
            }).catch(function (err) {
                if (!isCurrentPlay(elementId, token)) {
                    return;
                }
                console.warn('[MediaPlayer] Decode failed, falling back to HTML audio:', err);
                const audio = findHtmlMedia(elementId);
                return playHtml(elementId, audio, { volume: volume, loop: loop, offset: options.offset || 0, duration: options.duration, onEnded: onEnded });
            });
        };

        return Promise.resolve()
            .then(function () {
                const ctx = getContext();
                if (ctx && ctx.state === 'suspended') {
                    return ctx.resume();
                }
            })
            .then(start)
            .then(function () {
                if (!isCurrentPlay(elementId, token)) {
                    return;
                }
                if (typeof onStarted === 'function') onStarted(elementId);
            });
    }

    function pause(elementId) {
        nextPlayToken(elementId);
        if (window.VideoLinks && window.VideoLinks.getPlayer && window.VideoLinks.getPlayer(elementId)) {
            window.VideoLinks.pause(elementId);
            return;
        }
        const session = sessions[elementId];
        if (!session) {
            const media = findHtmlMedia(elementId);
            if (media) media.pause();
            return;
        }
        if (session.source && audioContext) {
            const elapsed = audioContext.currentTime - session.startedAt;
            const offset = session.loop
                ? ((session.offset + elapsed) % session.duration)
                : Math.min(session.duration, session.offset + elapsed);
            stopSession(elementId, false);
            sessions[elementId] = { pausedOffset: offset, paused: true };
            return;
        }
        if (session.html) {
            const offset = session.html.currentTime || 0;
            session.html.pause();
            sessions[elementId] = { pausedOffset: offset, paused: true, html: session.html, onEnded: session.onEnded };
        }
    }

    function resume(elementId, elementData, options) {
        const session = sessions[elementId];
        const offset = session && session.paused ? session.pausedOffset : 0;
        return play(elementId, elementData, Object.assign({}, options, { offset: offset }));
    }

    function stopAll() {
        Object.keys(playTokens).forEach(function (elementId) {
            nextPlayToken(elementId);
        });
        Object.keys(sessions).forEach(function (elementId) {
            nextPlayToken(elementId);
            stopSession(elementId, false);
        });
        document.querySelectorAll('audio, video').forEach(function (media) {
            try { media.pause(); } catch (e) {}
        });
        if (window.VideoLinks && window.VideoLinks.stopAll) {
            window.VideoLinks.stopAll();
        }
    }

    function isTrackedMedia(elementData) {
        if (!elementData) return false;
        const type = elementData.type || elementData.media_type;
        return type === 'audio' || type === 'video' || type === 'music_timer' ||
            elementData.media_type === 'audio' || elementData.media_type === 'video';
    }

    function videoPercent(media) {
        if (!media || !media.duration || !isFinite(media.duration) || media.duration <= 0) return 0;
        let end = 0;
        for (let i = 0; i < media.buffered.length; i++) {
            end = Math.max(end, media.buffered.end(i));
        }
        return Math.min(99, Math.round((end / media.duration) * 100));
    }

    function waitForFileVideo(media, elementId) {
        return new Promise(function (resolve, reject) {
            if (!media) {
                reject(new Error('Video element missing'));
                return;
            }
            if (media.readyState >= 4) {
                reportProgress(elementId, 100);
                resolve(media);
                return;
            }
            let settled = false;
            const finish = function (ok, err) {
                if (settled) return;
                settled = true;
                media.removeEventListener('canplaythrough', onReady);
                media.removeEventListener('error', onError);
                media.removeEventListener('progress', onProgressEvent);
                clearTimeout(timer);
                if (ok) {
                    reportProgress(elementId, 100);
                    resolve(media);
                } else reject(err || new Error('Video failed to load'));
            };
            const onReady = function () { finish(true); };
            const onError = function () { finish(false, new Error('Video load error')); };
            const onProgressEvent = function () { reportProgress(elementId, videoPercent(media)); };
            media.addEventListener('canplaythrough', onReady);
            media.addEventListener('error', onError);
            media.addEventListener('progress', onProgressEvent);
            reportProgress(elementId, videoPercent(media));
            media.preload = 'auto';
            if (media.readyState === 0) {
                try { media.load(); } catch (e) {}
            }
            const timer = setTimeout(function () {
                if (media.readyState >= 3) finish(true);
                else finish(false, new Error('Video buffer timeout'));
            }, 20000);
        });
    }

    function waitForEmbed(elementId) {
        return new Promise(function (resolve, reject) {
            const player = window.VideoLinks && window.VideoLinks.getPlayer
                ? window.VideoLinks.getPlayer(elementId)
                : null;
            const iframe = player && player.media;
            if (!iframe) {
                reject(new Error('Video embed missing'));
                return;
            }
            if (iframe.dataset.embedReady === '1') {
                resolve(iframe);
                return;
            }
            const onLoad = function () {
                iframe.dataset.embedReady = '1';
                resolve(iframe);
            };
            iframe.addEventListener('load', onLoad, { once: true });
            setTimeout(function () {
                iframe.removeEventListener('load', onLoad);
                reject(new Error('Video embed timeout'));
            }, 20000);
        });
    }

    function whenPlayable(elementId, elementData, progressListener) {
        if (!isTrackedMedia(elementData)) return Promise.resolve();
        onProgress(elementId, progressListener);
        const type = elementData.type || elementData.media_type;
        if (type === 'video' || elementData.media_type === 'video') {
            const player = window.VideoLinks && window.VideoLinks.getPlayer
                ? window.VideoLinks.getPlayer(elementId)
                : null;
            if (player && player.kind !== 'file') return waitForEmbed(elementId);
            const media = (player && player.media) || document.getElementById('video-' + elementId) || findHtmlMedia(elementId);
            return waitForFileVideo(media, elementId);
        }
        const url = mediaUrlFromElement(elementData);
        if (!url) return Promise.reject(new Error('Missing audio URL'));
        return preloadAudio(elementId, url);
    }

    function preloadPage(page) {
        if (!page || !page.elements) return Promise.resolve();
        const jobs = [];
        Object.keys(page.elements).forEach(function (elementId) {
            const elementData = page.elements[elementId];
            const type = elementData.media_type || elementData.type;
            if (type === 'audio' || type === 'music_timer') {
                const url = mediaUrlFromElement(elementData);
                if (url) {
                    jobs.push(preloadAudio(elementId, url).catch(function (err) {
                        console.warn('[MediaPlayer] Preload failed for', elementId, err);
                    }));
                }
            } else if (type === 'video') {
                if (window.VideoLinks && window.VideoLinks.preload) {
                    window.VideoLinks.preload(elementId);
                } else {
                    const media = findHtmlMedia(elementId);
                    if (media) {
                        media.preload = 'auto';
                        if (media.readyState === 0) {
                            try { media.load(); } catch (e) {}
                        }
                    }
                }
            }
        });
        return Promise.all(jobs);
    }

    function isPlaying(elementId) {
        if (window.VideoLinks && window.VideoLinks.isPlaying && window.VideoLinks.isPlaying(elementId)) {
            return true;
        }
        const session = sessions[elementId];
        return !!(session && !session.paused);
    }

    function unlock() {
        const ctx = getContext();
        if (ctx && ctx.state === 'suspended') {
            return ctx.resume();
        }
        return Promise.resolve();
    }

    function stop(elementId) {
        nextPlayToken(elementId);
        stopSession(elementId, false);
        const media = findHtmlMedia(elementId);
        if (media) {
            try { media.pause(); } catch (e) {}
        }
    }

    function getCurrentTime(elementId) {
        const session = sessions[elementId];
        if (session && session.source && audioContext) {
            return session.offset + Math.max(0, audioContext.currentTime - session.startedAt);
        }
        if (session && session.html) return session.html.currentTime || 0;
        const media = findHtmlMedia(elementId);
        return media ? (media.currentTime || 0) : 0;
    }

    function setVolume(elementId, volume) {
        const session = sessions[elementId];
        const next = Math.max(0, Math.min(1, volume));
        if (session && session.gain) session.gain.gain.value = next;
        if (session && session.html) session.html.volume = next;
    }

    window.MediaPlayer = {
        play: play,
        pause: pause,
        resume: resume,
        stop: stop,
        stopAll: stopAll,
        preloadPage: preloadPage,
        preloadAudio: preloadAudio,
        whenPlayable: whenPlayable,
        onProgress: onProgress,
        isTrackedMedia: isTrackedMedia,
        isPlaying: isPlaying,
        getCurrentTime: getCurrentTime,
        setVolume: setVolume,
        unlock: unlock,
        mediaUrlFromElement: mediaUrlFromElement
    };
})();
