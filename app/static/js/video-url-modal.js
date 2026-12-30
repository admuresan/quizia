// Add Video from URL modal: preview embed/file, optional save name, save/cancel.
(function() {
    'use strict';

    let onSaved = null;
    let previewToken = 0;
    let previewTimer = null;
    let previewReady = false;

    function getEls() {
        return {
            modal: document.getElementById('video-url-modal'),
            closeBtn: document.getElementById('video-url-modal-close'),
            cancelBtn: document.getElementById('video-url-cancel-btn'),
            saveBtn: document.getElementById('video-url-save-btn'),
            urlInput: document.getElementById('video-url-input'),
            nameInput: document.getElementById('video-url-save-name'),
            status: document.getElementById('video-url-preview-status'),
            preview: document.getElementById('video-url-preview'),
            openBtn: document.getElementById('upload-video-url-btn')
        };
    }

    function setSaveEnabled(enabled) {
        const els = getEls();
        previewReady = !!enabled;
        if (els.saveBtn) {
            els.saveBtn.disabled = !previewReady || els.saveBtn.dataset.saving === 'true';
        }
    }

    function setStatus(message, isError) {
        const els = getEls();
        if (!els.status) return;
        els.status.textContent = message || '';
        els.status.style.display = message ? 'block' : 'none';
        els.status.classList.toggle('is-error', !!isError);
    }

    function clearPreviewMedia() {
        const els = getEls();
        if (!els.preview) return;
        els.preview.querySelectorAll('video, iframe, img').forEach(function(node) {
            node.remove();
        });
    }

    function resetPreview() {
        previewToken += 1;
        previewReady = false;
        if (previewTimer) {
            clearTimeout(previewTimer);
            previewTimer = null;
        }
        clearPreviewMedia();
        setStatus('Paste a URL to preview the video.', false);
        setSaveEnabled(false);
    }

    function closeModal() {
        const els = getEls();
        if (els.modal) els.modal.style.display = 'none';
        resetPreview();
        if (els.urlInput) els.urlInput.value = '';
        if (els.nameInput) els.nameInput.value = '';
        if (els.saveBtn) {
            els.saveBtn.dataset.saving = 'false';
            els.saveBtn.textContent = 'Save';
        }
    }

    function failPreview(token) {
        if (token !== previewToken) return;
        clearPreviewMedia();
        setStatus("This can't be loaded.", true);
        setSaveEnabled(false);
    }

    function succeedPreview(token, node) {
        if (token !== previewToken) return;
        const els = getEls();
        clearPreviewMedia();
        if (els.preview && node) {
            els.preview.appendChild(node);
        }
        setStatus('', false);
        setSaveEnabled(true);
    }

    function previewEmbed(token, parsed) {
        const els = getEls();
        if (parsed.kind === 'youtube' && parsed.thumbnailUrl) {
            const img = document.createElement('img');
            img.src = parsed.thumbnailUrl;
            img.alt = 'YouTube preview';
            img.style.cssText = 'max-width:100%;max-height:220px;object-fit:contain;background:#000;';
            img.onload = function() {
                if (!img.naturalWidth || img.naturalWidth < 200) {
                    failPreview(token);
                    return;
                }
                succeedPreview(token, img);
            };
            img.onerror = function() { failPreview(token); };
            if (els.preview) {
                clearPreviewMedia();
                els.preview.appendChild(img);
            }
            return;
        }

        const iframe = document.createElement('iframe');
        iframe.src = parsed.embedUrl;
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
        iframe.style.cssText = 'width:100%;height:220px;border:0;background:#000;';
        iframe.onload = function() { succeedPreview(token, iframe); };
        iframe.onerror = function() { failPreview(token); };
        setTimeout(function() {
            if (token === previewToken && !previewReady) {
                succeedPreview(token, iframe);
            }
        }, 1200);
        if (els.preview) {
            clearPreviewMedia();
            els.preview.appendChild(iframe);
        }
    }

    function previewFile(token, url) {
        const video = document.createElement('video');
        video.src = url;
        video.controls = true;
        video.preload = 'auto';
        video.muted = true;
        video.playsInline = true;
        video.style.cssText = 'max-width:100%;max-height:220px;';
        video.onloadedmetadata = function() {
            if (!video.videoWidth && !video.videoHeight) {
                failPreview(token);
                return;
            }
            succeedPreview(token, video);
        };
        video.onerror = function() { failPreview(token); };
        const els = getEls();
        if (els.preview) {
            clearPreviewMedia();
            els.preview.appendChild(video);
        }
        try { video.load(); } catch (e) {}
    }

    function previewUrl(url) {
        const token = ++previewToken;
        setSaveEnabled(false);
        if (!url) {
            clearPreviewMedia();
            setStatus('Paste a URL to preview the video.', false);
            return;
        }
        setStatus('Loading preview...', false);
        const parsed = window.VideoLinks ? window.VideoLinks.parse(url, { controls: true }) : { kind: 'file', streamUrl: url };
        if (parsed.kind === 'youtube' || parsed.kind === 'vimeo') {
            previewEmbed(token, parsed);
            return;
        }
        previewFile(token, parsed.streamUrl || url);
    }

    function schedulePreview() {
        const els = getEls();
        const url = els.urlInput ? els.urlInput.value.trim() : '';
        if (previewTimer) clearTimeout(previewTimer);
        previewTimer = setTimeout(function() { previewUrl(url); }, 250);
    }

    async function saveVideo() {
        const els = getEls();
        if (!previewReady || !els.urlInput) return;
        const url = els.urlInput.value.trim();
        const saveName = els.nameInput ? els.nameInput.value.trim() : '';
        if (!url) return;

        if (els.saveBtn) {
            els.saveBtn.dataset.saving = 'true';
            els.saveBtn.disabled = true;
            els.saveBtn.textContent = 'Saving...';
        }

        try {
            const response = await fetch((window.APP_BASE_PATH || '') + '/api/media/save-video-link', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: url, filename: saveName, public: false })
            });
            const data = await response.json();
            if (!response.ok) {
                alert(data.error || 'Could not save that video URL');
                return;
            }
            closeModal();
            if (typeof onSaved === 'function') onSaved(data);
        } catch (error) {
            alert('Could not save that video URL');
        } finally {
            if (els.saveBtn) {
                els.saveBtn.dataset.saving = 'false';
                els.saveBtn.textContent = 'Save';
                els.saveBtn.disabled = !previewReady;
            }
        }
    }

    function openModal() {
        const els = getEls();
        if (!els.modal) return;
        resetPreview();
        if (els.urlInput) els.urlInput.value = '';
        if (els.nameInput) els.nameInput.value = '';
        els.modal.style.display = 'flex';
        els.modal.style.zIndex = '10003';
        if (els.urlInput) els.urlInput.focus();
    }

    window.VideoUrlModal = {
        init: function(savedCallback) {
            onSaved = savedCallback || null;
            const els = getEls();
            if (!els.modal) return;
            if (els.openBtn) els.openBtn.addEventListener('click', openModal);
            if (els.closeBtn) els.closeBtn.addEventListener('click', closeModal);
            if (els.cancelBtn) els.cancelBtn.addEventListener('click', closeModal);
            if (els.saveBtn) els.saveBtn.addEventListener('click', saveVideo);
            els.modal.addEventListener('click', function(e) {
                if (e.target === els.modal) closeModal();
            });
            if (els.urlInput) {
                els.urlInput.addEventListener('input', schedulePreview);
                els.urlInput.addEventListener('paste', function() { setTimeout(schedulePreview, 0); });
                els.urlInput.addEventListener('keydown', function(e) {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        if (previewReady) saveVideo();
                    }
                });
            }
            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && els.modal.style.display === 'flex') closeModal();
            });
        },
        open: openModal,
        close: closeModal
    };
})();
