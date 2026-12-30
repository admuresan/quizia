// Shared "Add Image from URL" modal with preview, optional save name, and save/cancel.

(function() {
    'use strict';

    let onSaved = null;
    let previewToken = 0;
    let previewTimer = null;
    let previewReady = false;

    function getEls() {
        return {
            modal: document.getElementById('image-url-modal'),
            closeBtn: document.getElementById('image-url-modal-close'),
            cancelBtn: document.getElementById('image-url-cancel-btn'),
            saveBtn: document.getElementById('image-url-save-btn'),
            urlInput: document.getElementById('image-url-input'),
            nameInput: document.getElementById('image-url-save-name'),
            status: document.getElementById('image-url-preview-status'),
            img: document.getElementById('image-url-preview-img'),
            openBtn: document.getElementById('upload-image-url-btn')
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

    function resetPreview() {
        const els = getEls();
        previewToken += 1;
        previewReady = false;
        if (previewTimer) {
            clearTimeout(previewTimer);
            previewTimer = null;
        }
        if (els.img) {
            els.img.onload = null;
            els.img.onerror = null;
            els.img.removeAttribute('src');
            els.img.style.display = 'none';
        }
        setStatus('Paste a URL to preview the image.', false);
        setSaveEnabled(false);
    }

    function closeModal() {
        const els = getEls();
        if (els.modal) {
            els.modal.style.display = 'none';
        }
        resetPreview();
        if (els.urlInput) els.urlInput.value = '';
        if (els.nameInput) els.nameInput.value = '';
        if (els.saveBtn) {
            els.saveBtn.dataset.saving = 'false';
            els.saveBtn.textContent = 'Save';
        }
    }

    function previewUrl(url) {
        const els = getEls();
        const token = ++previewToken;
        setSaveEnabled(false);

        if (!url) {
            if (els.img) {
                els.img.style.display = 'none';
                els.img.removeAttribute('src');
            }
            setStatus('Paste a URL to preview the image.', false);
            return;
        }

        setStatus('Loading preview...', false);
        if (els.img) {
            els.img.style.display = 'none';
        }

        const probe = new Image();
        probe.onload = function() {
            if (token !== previewToken) return;
            if (!probe.naturalWidth || !probe.naturalHeight) {
                if (els.img) els.img.style.display = 'none';
                setStatus("This can't be loaded.", true);
                setSaveEnabled(false);
                return;
            }
            if (els.img) {
                els.img.src = url;
                els.img.style.display = 'block';
            }
            setStatus('', false);
            setSaveEnabled(true);
        };
        probe.onerror = function() {
            if (token !== previewToken) return;
            if (els.img) {
                els.img.style.display = 'none';
                els.img.removeAttribute('src');
            }
            setStatus("This can't be loaded.", true);
            setSaveEnabled(false);
        };
        probe.src = url;
    }

    function schedulePreview() {
        const els = getEls();
        const url = els.urlInput ? els.urlInput.value.trim() : '';
        if (previewTimer) {
            clearTimeout(previewTimer);
        }
        previewTimer = setTimeout(function() {
            previewUrl(url);
        }, 250);
    }

    async function saveImage() {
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
            const response = await fetch((window.APP_BASE_PATH || '') + '/api/media/upload-from-url', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    url: url,
                    filename: saveName,
                    public: false
                })
            });
            const data = await response.json();
            if (!response.ok) {
                alert(data.error || 'Could not add that image URL');
                return;
            }
            closeModal();
            if (typeof onSaved === 'function') {
                onSaved(data);
            }
        } catch (error) {
            alert('Could not add that image URL');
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
        if (els.urlInput) {
            els.urlInput.focus();
        }
    }

    window.ImageUrlModal = {
        init: function(savedCallback) {
            onSaved = savedCallback || null;
            const els = getEls();
            if (!els.modal || !els.openBtn) return;

            els.openBtn.addEventListener('click', openModal);
            if (els.closeBtn) els.closeBtn.addEventListener('click', closeModal);
            if (els.cancelBtn) els.cancelBtn.addEventListener('click', closeModal);
            if (els.saveBtn) els.saveBtn.addEventListener('click', saveImage);

            els.modal.addEventListener('click', function(e) {
                if (e.target === els.modal) {
                    closeModal();
                }
            });

            if (els.urlInput) {
                els.urlInput.addEventListener('input', schedulePreview);
                els.urlInput.addEventListener('paste', function() {
                    setTimeout(schedulePreview, 0);
                });
                els.urlInput.addEventListener('keydown', function(e) {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        if (previewReady) {
                            saveImage();
                        }
                    }
                });
            }

            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && els.modal.style.display === 'flex') {
                    closeModal();
                }
            });
        },
        open: openModal,
        close: closeModal
    };
})();
