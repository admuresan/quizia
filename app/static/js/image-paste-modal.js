// Shared "Paste Image" modal: paste from clipboard, preview, save name, save/cancel.

(function() {
    'use strict';

    let onSaved = null;
    let pastedFile = null;
    let previewUrl = null;

    function getEls() {
        return {
            modal: document.getElementById('image-paste-modal'),
            closeBtn: document.getElementById('image-paste-modal-close'),
            cancelBtn: document.getElementById('image-paste-cancel-btn'),
            saveBtn: document.getElementById('image-paste-save-btn'),
            nameInput: document.getElementById('image-paste-save-name'),
            status: document.getElementById('image-paste-preview-status'),
            img: document.getElementById('image-paste-preview-img'),
            pasteZone: document.getElementById('image-paste-preview'),
            openBtn: document.getElementById('paste-image-btn')
        };
    }

    function extensionForType(type) {
        const map = {
            'image/jpeg': 'jpg',
            'image/jpg': 'jpg',
            'image/png': 'png',
            'image/gif': 'gif',
            'image/webp': 'webp',
            'image/svg+xml': 'svg'
        };
        return map[String(type || '').toLowerCase()] || 'png';
    }

    function filenameWithExtension(saveName, file) {
        const ext = extensionForType(file && file.type);
        const raw = String(saveName || '').trim();
        if (!raw) return '';
        if (/\.(png|jpe?g|gif|webp|svg)$/i.test(raw)) {
            return raw;
        }
        return raw + '.' + ext;
    }

    function canSave() {
        const els = getEls();
        const name = els.nameInput ? els.nameInput.value.trim() : '';
        return !!(pastedFile && name);
    }

    function setSaveEnabled() {
        const els = getEls();
        if (!els.saveBtn) return;
        els.saveBtn.disabled = !canSave() || els.saveBtn.dataset.saving === 'true';
    }

    function setStatus(message, isError) {
        const els = getEls();
        if (!els.status) return;
        els.status.textContent = message || '';
        els.status.style.display = message ? 'block' : 'none';
        els.status.classList.toggle('is-error', !!isError);
    }

    function clearPreviewUrl() {
        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
            previewUrl = null;
        }
    }

    function resetModal() {
        const els = getEls();
        pastedFile = null;
        clearPreviewUrl();
        if (els.img) {
            els.img.removeAttribute('src');
            els.img.style.display = 'none';
        }
        if (els.nameInput) els.nameInput.value = '';
        setStatus('Paste an image from the clipboard.', false);
        if (els.saveBtn) {
            els.saveBtn.dataset.saving = 'false';
            els.saveBtn.textContent = 'Save';
        }
        setSaveEnabled();
    }

    function closeModal() {
        const els = getEls();
        if (els.modal) {
            els.modal.style.display = 'none';
        }
        pendingSavedCallback = null;
        resetModal();
    }

    function showPastedImage(file) {
        const els = getEls();
        if (!file || !String(file.type || '').startsWith('image/')) {
            setStatus("This can't be loaded.", true);
            pastedFile = null;
            setSaveEnabled();
            return;
        }

        pastedFile = file;
        clearPreviewUrl();
        previewUrl = URL.createObjectURL(file);
        const previewToken = previewUrl;

        const probe = new Image();
        probe.onload = function() {
            if (previewUrl !== previewToken) return;
            if (!probe.naturalWidth || !probe.naturalHeight) {
                pastedFile = null;
                if (els.img) els.img.style.display = 'none';
                setStatus("This can't be loaded.", true);
                setSaveEnabled();
                return;
            }
            if (els.img) {
                els.img.src = previewUrl;
                els.img.style.display = 'block';
            }
            setStatus('', false);
            setSaveEnabled();
            if (els.nameInput) els.nameInput.focus();
        };
        probe.onerror = function() {
            if (previewUrl !== previewToken) return;
            pastedFile = null;
            if (els.img) {
                els.img.style.display = 'none';
                els.img.removeAttribute('src');
            }
            setStatus("This can't be loaded.", true);
            setSaveEnabled();
        };
        probe.src = previewUrl;
    }

    function fileFromClipboard(clipboardData) {
        if (!clipboardData) return null;
        if (clipboardData.files && clipboardData.files.length) {
            for (let i = 0; i < clipboardData.files.length; i++) {
                const file = clipboardData.files[i];
                if (file && String(file.type || '').startsWith('image/')) {
                    return file;
                }
            }
        }
        const items = clipboardData.items || [];
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item && item.kind === 'file' && String(item.type || '').startsWith('image/')) {
                return item.getAsFile();
            }
        }
        return null;
    }

    function handlePaste(event) {
        const els = getEls();
        if (!els.modal || els.modal.style.display !== 'flex') return;
        const file = fileFromClipboard(event.clipboardData);
        if (!file) {
            setStatus('Clipboard does not contain an image.', true);
            return;
        }
        event.preventDefault();
        showPastedImage(file);
    }

    async function tryReadClipboard() {
        if (!navigator.clipboard || !navigator.clipboard.read) return;
        try {
            const items = await navigator.clipboard.read();
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                const type = (item.types || []).find(function(entry) {
                    return String(entry).startsWith('image/');
                });
                if (!type) continue;
                const blob = await item.getType(type);
                const file = new File([blob], 'pasted-image.' + extensionForType(type), { type: type });
                showPastedImage(file);
                return;
            }
        } catch (e) {
            // Permission may be denied; the user can still paste with Ctrl+V.
        }
    }

    async function saveImage() {
        const els = getEls();
        if (!canSave()) return;

        const saveName = els.nameInput ? els.nameInput.value.trim() : '';
        const filename = filenameWithExtension(saveName, pastedFile);
        if (!filename) return;

        if (els.saveBtn) {
            els.saveBtn.dataset.saving = 'true';
            els.saveBtn.disabled = true;
            els.saveBtn.textContent = 'Saving...';
        }

        try {
            const formData = new FormData();
            formData.append('file', pastedFile, filename);
            formData.append('public', 'false');
            const response = await fetch((window.APP_BASE_PATH || '') + '/api/media/upload', {
                method: 'POST',
                body: formData
            });
            const data = await response.json();
            if (!response.ok) {
                alert(data.error || 'Could not save the pasted image');
                return;
            }
            const savedCallback = pendingSavedCallback;
            pendingSavedCallback = null;
            closeModal();
            if (typeof savedCallback === 'function') {
                savedCallback(data);
            } else if (typeof onSaved === 'function') {
                onSaved(data);
            }
        } catch (error) {
            alert('Could not save the pasted image');
        } finally {
            if (els.saveBtn) {
                els.saveBtn.dataset.saving = 'false';
                els.saveBtn.textContent = 'Save';
                setSaveEnabled();
            }
        }
    }

    let pendingSavedCallback = null;

    function openModal(file, savedCallback) {
        const els = getEls();
        if (!els.modal) return;
        if (!(file instanceof Blob)) {
            file = null;
        }
        resetModal();
        pendingSavedCallback = typeof savedCallback === 'function' ? savedCallback : null;
        els.modal.style.display = 'flex';
        els.modal.style.zIndex = '10003';
        if (file) {
            showPastedImage(file);
        } else if (els.pasteZone) {
            els.pasteZone.focus();
            tryReadClipboard();
        }
    }

    window.ImagePasteModal = {
        init: function(savedCallback) {
            onSaved = savedCallback || null;
            const els = getEls();
            if (!els.modal || !els.openBtn) return;

            els.openBtn.addEventListener('click', openModal);
            if (els.closeBtn) els.closeBtn.addEventListener('click', closeModal);
            if (els.cancelBtn) els.cancelBtn.addEventListener('click', closeModal);
            if (els.saveBtn) els.saveBtn.addEventListener('click', saveImage);
            if (els.nameInput) {
                els.nameInput.addEventListener('input', setSaveEnabled);
                els.nameInput.addEventListener('keydown', function(e) {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        if (canSave()) saveImage();
                    }
                });
            }

            els.modal.addEventListener('click', function(e) {
                if (e.target === els.modal) {
                    closeModal();
                }
            });

            document.addEventListener('paste', handlePaste);
            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && els.modal.style.display === 'flex') {
                    closeModal();
                }
            });
        },
        open: openModal,
        isOpen: function() {
            const els = getEls();
            return !!(els.modal && els.modal.style.display === 'flex');
        },
        close: closeModal
    };
})();
