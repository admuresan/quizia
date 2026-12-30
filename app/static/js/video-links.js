// Linked video helpers: parse URLs, render file/embed players, and control playback.
(function(window) {
    'use strict';

    const players = {};

    function normalizeUrl(url) {
        if (!url) return '';
        if (window.UrlUtils && window.UrlUtils.normalizeMediaUrl) {
            return window.UrlUtils.normalizeMediaUrl(url);
        }
        return url;
    }

    function isLinkId(value) {
        return typeof value === 'string' && value.indexOf('link_') === 0;
    }

    function sourceFromElement(element) {
        if (!element) return '';
        const props = element.properties || {};
        const candidates = [
            element.media_url, element.src, element.url,
            props.media_url, props.src, props.url,
            element.file_name, element.filename,
            props.file_name, props.filename
        ];
        let src = '';
        for (let i = 0; i < candidates.length; i++) {
            const value = candidates[i];
            if (!value || isLinkId(value)) continue;
            src = value;
            break;
        }
        if (src && !src.startsWith('http') && !src.startsWith('/') && !src.startsWith('blob:')) {
            src = '/api/media/serve/' + src;
        }
        return normalizeUrl(src);
    }

    function parse(url, options) {
        options = options || {};
        const raw = (url || '').trim();
        const result = {
            kind: 'file',
            originalUrl: raw,
            streamUrl: raw,
            embedUrl: '',
            videoId: '',
            thumbnailUrl: ''
        };
        if (!raw) return result;

        try {
            const parsed = new URL(raw, window.location.origin);
            const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
            const path = parsed.pathname || '';

            if (host === 'youtu.be') {
                result.videoId = path.split('/').filter(Boolean)[0] || '';
            } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
                if (path.startsWith('/embed/') || path.startsWith('/shorts/') || path.startsWith('/live/')) {
                    result.videoId = path.split('/').filter(Boolean)[1] || '';
                } else {
                    result.videoId = parsed.searchParams.get('v') || '';
                }
            }

            if (result.videoId) {
                result.kind = 'youtube';
                result.videoId = result.videoId.replace(/[^a-zA-Z0-9_-]/g, '');
                const origin = encodeURIComponent(window.location.origin);
                result.embedUrl = 'https://www.youtube.com/embed/' + result.videoId +
                    '?enablejsapi=1&rel=0&modestbranding=1&playsinline=1&controls=' +
                    (options.controls ? '1' : '0') + '&origin=' + origin;
                result.thumbnailUrl = 'https://img.youtube.com/vi/' + result.videoId + '/hqdefault.jpg';
                return result;
            }

            if (host === 'vimeo.com' || host === 'player.vimeo.com') {
                const parts = path.split('/').filter(Boolean);
                const id = host === 'player.vimeo.com' ? (parts[1] || parts[0] || '') : (parts[0] || '');
                if (/^\d+$/.test(id)) {
                    result.kind = 'vimeo';
                    result.videoId = id;
                    result.embedUrl = 'https://player.vimeo.com/video/' + id +
                        '?api=1&playsinline=1&controls=' + (options.controls ? '1' : '0');
                    return result;
                }
            }
        } catch (e) {
            // Fall through to file playback.
        }

        result.kind = 'file';
        result.streamUrl = normalizeUrl(raw);
        return result;
    }

    function postToFrame(iframe, payload) {
        if (!iframe || !iframe.contentWindow) return;
        iframe.contentWindow.postMessage(typeof payload === 'string' ? payload : JSON.stringify(payload), '*');
    }

    function youtubeCommand(iframe, func, args) {
        postToFrame(iframe, { event: 'command', func: func, args: args || [] });
    }

    function vimeoCommand(iframe, method, value) {
        const payload = { method: method };
        if (value !== undefined) payload.value = value;
        postToFrame(iframe, payload);
    }

    function ensureListening(iframe, kind) {
        if (!iframe || iframe.dataset.listening === 'true') return;
        iframe.dataset.listening = 'true';
        const start = function() {
            if (kind === 'youtube') {
                postToFrame(iframe, { event: 'listening', id: iframe.id });
            } else if (kind === 'vimeo') {
                vimeoCommand(iframe, 'addEventListener', 'play');
                vimeoCommand(iframe, 'addEventListener', 'pause');
                vimeoCommand(iframe, 'addEventListener', 'ended');
            }
        };
        iframe.addEventListener('load', start);
        start();
    }

    function findContainer(elementId) {
        return document.getElementById(elementId) ||
            document.getElementById('video-' + elementId) ||
            document.querySelector('[data-video-element-id="' + elementId + '"]');
    }

    function getPlayer(elementId) {
        if (players[elementId]) return players[elementId];
        const container = findContainer(elementId);
        const named = document.getElementById('video-' + elementId);
        const video = (named && named.tagName === 'VIDEO') ? named :
            (container && container.querySelector && container.querySelector('video'));
        if (video) {
            players[elementId] = { kind: 'file', elementId: elementId, media: video };
            return players[elementId];
        }
        const iframe = (named && named.tagName === 'IFRAME') ? named :
            (container && container.querySelector && container.querySelector('iframe[data-video-embed]'));
        if (iframe) {
            players[elementId] = {
                kind: iframe.dataset.videoEmbed || 'youtube',
                elementId: elementId,
                media: iframe
            };
            return players[elementId];
        }
        return null;
    }

    function render(container, element, options) {
        options = options || {};
        const src = sourceFromElement(element);
        const parsed = parse(src, { controls: !!options.controls });
        const elementId = element.id;
        container.dataset.videoElementId = elementId;

        if (parsed.kind === 'youtube' || parsed.kind === 'vimeo') {
            if (options.preview) {
                if (parsed.thumbnailUrl) {
                    const img = document.createElement('img');
                    img.src = parsed.thumbnailUrl;
                    img.alt = 'Video preview';
                    img.style.width = '100%';
                    img.style.height = '100%';
                    img.style.objectFit = 'cover';
                    container.appendChild(img);
                } else {
                    const label = document.createElement('div');
                    label.textContent = parsed.kind === 'youtube' ? 'YouTube video' : 'Vimeo video';
                    label.style.cssText = 'display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:#111;color:#fff;';
                    container.appendChild(label);
                }
                return parsed;
            }

            const iframe = document.createElement('iframe');
            iframe.id = 'video-' + elementId;
            iframe.dataset.videoEmbed = parsed.kind;
            iframe.src = parsed.embedUrl;
            iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';
            iframe.allowFullscreen = true;
            iframe.setAttribute('playsinline', 'true');
            iframe.style.cssText = 'width:100%;height:100%;border:0;background:#000;';
            container.appendChild(iframe);
            ensureListening(iframe, parsed.kind);
            players[elementId] = { kind: parsed.kind, elementId: elementId, media: iframe };
            return parsed;
        }

        const video = document.createElement('video');
        video.id = 'video-' + elementId;
        video.src = parsed.streamUrl;
        video.controls = !!options.controls;
        video.preload = 'auto';
        video.playsInline = true;
        video.style.width = '100%';
        video.style.height = '100%';
        video.style.objectFit = 'contain';
        if (element.properties && element.properties.volume !== undefined) {
            video.volume = parseFloat(element.properties.volume);
        }
        container.appendChild(video);
        players[elementId] = { kind: 'file', elementId: elementId, media: video };
        try { video.load(); } catch (e) {}
        return parsed;
    }

    function play(elementId, options) {
        options = options || {};
        const player = getPlayer(elementId);
        if (!player) {
            return Promise.reject(new Error('Video player missing'));
        }
        if (player.kind === 'file') {
            const media = player.media;
            if (options.volume !== undefined) media.volume = options.volume;
            if (options.loop !== undefined) media.loop = options.loop;
            if (options.offset > 0) {
                try { media.currentTime = options.offset; } catch (e) {}
            }
            if (options.onEnded) {
                media.onended = function() { options.onEnded(elementId); };
            }
            return media.play();
        }

        ensureListening(player.media, player.kind);
        if (options.onEnded) {
            player.onEnded = options.onEnded;
        }
        if (player.kind === 'youtube') {
            if (options.volume !== undefined) {
                youtubeCommand(player.media, 'setVolume', [Math.round(options.volume * 100)]);
            }
            if (options.loop) {
                youtubeCommand(player.media, 'setLoop', [true]);
            }
            youtubeCommand(player.media, 'playVideo');
        } else if (player.kind === 'vimeo') {
            if (options.volume !== undefined) {
                vimeoCommand(player.media, 'setVolume', options.volume);
            }
            if (options.loop) {
                vimeoCommand(player.media, 'setLoop', true);
            }
            vimeoCommand(player.media, 'play');
        }
        return waitForPlaying(player, 1200).then(function() {
            if (player.playing) return;
            if (player.kind === 'youtube') {
                youtubeCommand(player.media, 'mute');
                youtubeCommand(player.media, 'playVideo');
            } else if (player.kind === 'vimeo') {
                vimeoCommand(player.media, 'setVolume', 0);
                vimeoCommand(player.media, 'play');
            }
            return waitForPlaying(player, 1500).then(function() {
                if (player.kind === 'youtube') {
                    youtubeCommand(player.media, 'unMute');
                    if (options.volume !== undefined) {
                        youtubeCommand(player.media, 'setVolume', [Math.round(options.volume * 100)]);
                    }
                } else if (player.kind === 'vimeo' && options.volume !== undefined) {
                    vimeoCommand(player.media, 'setVolume', options.volume);
                } else if (player.kind === 'vimeo') {
                    vimeoCommand(player.media, 'setVolume', 1);
                }
            });
        });
    }

    function waitForPlaying(player, timeoutMs) {
        return new Promise(function(resolve) {
            if (player.playing) {
                resolve();
                return;
            }
            const started = Date.now();
            const timer = setInterval(function() {
                if (player.playing || Date.now() - started >= timeoutMs) {
                    clearInterval(timer);
                    resolve();
                }
            }, 50);
        });
    }

    function pause(elementId) {
        const player = getPlayer(elementId);
        if (!player) return;
        if (player.kind === 'file') {
            player.media.pause();
        } else if (player.kind === 'youtube') {
            youtubeCommand(player.media, 'pauseVideo');
        } else if (player.kind === 'vimeo') {
            vimeoCommand(player.media, 'pause');
        }
        player.playing = false;
    }

    function preload(elementId) {
        const player = getPlayer(elementId);
        if (!player) return;
        if (player.kind === 'file') {
            player.media.preload = 'auto';
            if (player.media.readyState === 0) {
                try { player.media.load(); } catch (e) {}
            }
        } else {
            ensureListening(player.media, player.kind);
        }
    }

    function onEnded(elementId, callback) {
        const player = getPlayer(elementId);
        if (!player || typeof callback !== 'function') return;
        player.onEnded = callback;
    }

    function stopAll() {
        Object.keys(players).forEach(function(elementId) {
            pause(elementId);
        });
        document.querySelectorAll('iframe[data-video-embed]').forEach(function(iframe) {
            const kind = iframe.dataset.videoEmbed;
            if (kind === 'youtube') youtubeCommand(iframe, 'pauseVideo');
            if (kind === 'vimeo') vimeoCommand(iframe, 'pause');
        });
    }

    function isPlaying(elementId) {
        const player = getPlayer(elementId);
        if (!player) return false;
        if (player.kind === 'file') return !player.media.paused;
        return !!player.playing;
    }

    window.addEventListener('message', function(event) {
        let data = event.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (e) { return; }
        }
        if (!data || typeof data !== 'object') return;

        Object.keys(players).forEach(function(elementId) {
            const player = players[elementId];
            if (!player || !player.media || player.media.contentWindow !== event.source) return;
            if (player.kind === 'youtube' && data.event === 'onStateChange') {
                if (data.info === 1) player.playing = true;
                if (data.info === 2) player.playing = false;
                if (data.info === 0) {
                    player.playing = false;
                    if (typeof player.onEnded === 'function') player.onEnded(elementId);
                }
            }
            if (player.kind === 'vimeo') {
                if (data.event === 'play') player.playing = true;
                if (data.event === 'pause') player.playing = false;
                if (data.event === 'ended') {
                    player.playing = false;
                    if (typeof player.onEnded === 'function') player.onEnded(elementId);
                }
            }
        });
    });

    window.VideoLinks = {
        parse: parse,
        sourceFromElement: sourceFromElement,
        render: render,
        getPlayer: getPlayer,
        play: play,
        pause: pause,
        preload: preload,
        onEnded: onEnded,
        stopAll: stopAll,
        isPlaying: isPlaying
    };
})(window);
