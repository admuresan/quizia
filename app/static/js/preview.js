// Editor preview shell: live display, tabbed fake participants, and control.

(function() {
    'use strict';

    const DEFAULT_PARTICIPANTS = [
        { name: 'Alice', avatar: 'avatar_0' },
        { name: 'Bob', avatar: 'avatar_1' },
        { name: 'Cara', avatar: 'avatar_2' }
    ];

    const participants = [];
    let activeSlot = null;
    let nextIndex = 1;

    function basePath() {
        return window.APP_BASE_PATH || '';
    }

    function participantUrl(participant) {
        const params = new URLSearchParams({
            name: participant.name,
            avatar: participant.avatar,
            preview_slot: participant.slot
        });
        return basePath() + '/participant/' + encodeURIComponent(window.roomCode) + '?' + params.toString();
    }

    function renderTabs() {
        const list = document.getElementById('preview-participant-tab-list');
        if (!list) return;
        list.innerHTML = '';
        participants.forEach(function(participant) {
            const tab = document.createElement('button');
            tab.type = 'button';
            tab.className = 'preview-participant-tab' + (participant.slot === activeSlot ? ' active' : '');
            tab.textContent = (window.getAvatarEmoji ? window.getAvatarEmoji(participant.avatar) : '') + ' ' + participant.name;
            tab.addEventListener('click', function() {
                selectParticipant(participant.slot);
            });
            list.appendChild(tab);
        });
    }

    function selectParticipant(slot) {
        activeSlot = slot;
        document.querySelectorAll('.preview-participant-frame').forEach(function(frame) {
            frame.classList.toggle('active', frame.dataset.slot === slot);
        });
        renderTabs();
    }

    function addParticipant(name, avatar) {
        const slot = 'p' + nextIndex;
        nextIndex += 1;
        const participant = { slot: slot, name: name, avatar: avatar };
        participants.push(participant);

        const frames = document.getElementById('preview-participant-frames');
        const iframe = document.createElement('iframe');
        iframe.className = 'preview-participant-frame';
        iframe.dataset.slot = slot;
        iframe.title = name + ' participant preview';
        iframe.src = participantUrl(participant);
        frames.appendChild(iframe);

        if (!activeSlot) {
            selectParticipant(slot);
        } else {
            renderTabs();
        }
        return participant;
    }

    function nextAvatar() {
        const used = participants.map(function(item) { return item.avatar; });
        const codes = Object.keys(window.avatarMap || {});
        for (let i = 0; i < codes.length; i++) {
            if (used.indexOf(codes[i]) < 0) return codes[i];
        }
        return 'avatar_' + (participants.length % 20);
    }

    function addExtraParticipant() {
        const number = participants.length + 1;
        addParticipant('Participant ' + number, nextAvatar());
        selectParticipant(participants[participants.length - 1].slot);
    }

    const LAYOUT_KEY = 'quizia.previewLayout';
    const MIN_DISPLAY = 240;
    const MIN_SIDEBAR = 240;
    const MIN_PANE = 120;

    function loadLayout() {
        try {
            const raw = window.localStorage.getItem(LAYOUT_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (e) {
            return {};
        }
    }

    function saveLayout(layout) {
        try {
            window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
        } catch (e) {}
    }

    function isMobilePreview() {
        return window.matchMedia('(max-width: 900px)').matches;
    }

    function setPreviewTab(tabName) {
        const tab = tabName || 'display';
        document.body.classList.remove('preview-mobile-display', 'preview-mobile-participant', 'preview-mobile-control');
        document.body.classList.add('preview-mobile-' + tab);
        document.querySelectorAll('.preview-mobile-tab').forEach(function(button) {
            button.classList.toggle('active', button.dataset.previewTab === tab);
        });
    }

    function applyLayout(layout) {
        if (isMobilePreview()) {
            const sidebar = document.getElementById('preview-sidebar');
            const participantsPane = document.getElementById('preview-participants-pane');
            const controlPane = document.getElementById('preview-control-pane');
            if (sidebar) sidebar.style.width = '';
            if (participantsPane) participantsPane.style.flex = '';
            if (controlPane) controlPane.style.flex = '';
            return;
        }
        const sidebar = document.getElementById('preview-sidebar');
        const participantsPane = document.getElementById('preview-participants-pane');
        const controlPane = document.getElementById('preview-control-pane');
        if (!sidebar || !participantsPane || !controlPane) return;

        const shellWidth = document.getElementById('preview-shell').clientWidth;
        const maxSidebar = Math.max(MIN_SIDEBAR, shellWidth - MIN_DISPLAY - 8);
        let sidebarWidth = Number(layout.sidebarWidth);
        if (!sidebarWidth) {
            sidebarWidth = Math.round(shellWidth * 0.38);
        }
        sidebarWidth = Math.max(MIN_SIDEBAR, Math.min(maxSidebar, sidebarWidth));
        sidebar.style.width = sidebarWidth + 'px';

        const sidebarHeight = sidebar.clientHeight;
        const maxParticipants = Math.max(MIN_PANE, sidebarHeight - MIN_PANE - 8);
        let participantsHeight = Number(layout.participantsHeight);
        if (!participantsHeight) {
            participantsHeight = Math.round(sidebarHeight * 0.52);
        }
        participantsHeight = Math.max(MIN_PANE, Math.min(maxParticipants, participantsHeight));
        participantsPane.style.flex = '0 0 ' + participantsHeight + 'px';
        controlPane.style.flex = '1 1 auto';
    }

    function currentLayout() {
        const sidebar = document.getElementById('preview-sidebar');
        const participantsPane = document.getElementById('preview-participants-pane');
        return {
            sidebarWidth: sidebar ? sidebar.getBoundingClientRect().width : 0,
            participantsHeight: participantsPane ? participantsPane.getBoundingClientRect().height : 0
        };
    }

    function bindSplitters() {
        const vertical = document.getElementById('preview-splitter-vertical');
        const horizontal = document.getElementById('preview-splitter-horizontal');
        applyLayout(loadLayout());

        function startDrag(kind, event) {
            if (isMobilePreview()) return;
            event.preventDefault();
            const startX = event.clientX;
            const startY = event.clientY;
            const start = currentLayout();
            document.body.classList.add('preview-resizing', kind === 'vertical' ? 'preview-resizing-vertical' : 'preview-resizing-horizontal');
            if (kind === 'vertical' && vertical) vertical.classList.add('dragging');
            if (kind === 'horizontal' && horizontal) horizontal.classList.add('dragging');

            function onMove(moveEvent) {
                const layout = currentLayout();
                if (kind === 'vertical') {
                    layout.sidebarWidth = start.sidebarWidth - (moveEvent.clientX - startX);
                } else {
                    layout.participantsHeight = start.participantsHeight + (moveEvent.clientY - startY);
                }
                applyLayout(layout);
            }

            function onUp() {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                document.body.classList.remove('preview-resizing', 'preview-resizing-vertical', 'preview-resizing-horizontal');
                if (vertical) vertical.classList.remove('dragging');
                if (horizontal) horizontal.classList.remove('dragging');
                saveLayout(currentLayout());
            }

            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        }

        if (vertical) {
            vertical.addEventListener('mousedown', function(event) {
                startDrag('vertical', event);
            });
        }
        if (horizontal) {
            horizontal.addEventListener('mousedown', function(event) {
                startDrag('horizontal', event);
            });
        }
        window.addEventListener('resize', function() {
            applyLayout(isMobilePreview() ? {} : currentLayout());
        });
    }

    function reloadPreviewFrames() {
        const display = document.getElementById('preview-display-frame');
        const control = document.getElementById('preview-control-frame');
        if (display) display.src = display.src;
        if (control) control.src = control.src;
        document.querySelectorAll('.preview-participant-frame').forEach(function(frame) {
            frame.src = frame.src;
        });
    }

    function requestEditorSave() {
        return new Promise(function(resolve) {
            if (typeof BroadcastChannel === 'undefined') {
                resolve(false);
                return;
            }
            const channel = new BroadcastChannel('quizia-preview');
            let settled = false;
            const finish = function(saved) {
                if (settled) return;
                settled = true;
                channel.close();
                resolve(saved);
            };
            channel.onmessage = function(event) {
                if (event.data && event.data.type === 'preview-saved') {
                    finish(true);
                }
            };
            channel.postMessage({ type: 'save-for-preview' });
            setTimeout(function() { finish(false); }, 2500);
        });
    }

    async function refreshPreview() {
        const button = document.getElementById('preview-refresh-btn');
        if (button) {
            button.disabled = true;
            button.textContent = 'Refreshing...';
        }
        try {
            await requestEditorSave();
            const response = await fetch(basePath() + '/api/quiz/preview/refresh', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ room_code: window.roomCode })
            });
            const data = await response.json();
            if (!response.ok) {
                alert(data.error || 'Could not refresh preview');
                return;
            }
            reloadPreviewFrames();
        } catch (error) {
            alert('Could not refresh preview');
        } finally {
            if (button) {
                button.disabled = false;
                button.textContent = 'Refresh';
            }
        }
    }

    document.addEventListener('DOMContentLoaded', function() {
        DEFAULT_PARTICIPANTS.forEach(function(participant) {
            addParticipant(participant.name, participant.avatar);
        });
        const addBtn = document.getElementById('preview-add-participant-btn');
        if (addBtn) {
            addBtn.addEventListener('click', addExtraParticipant);
        }
        const refreshBtn = document.getElementById('preview-refresh-btn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', refreshPreview);
        }
        bindSplitters();
        setPreviewTab('display');
        document.querySelectorAll('.preview-mobile-tab').forEach(function(button) {
            button.addEventListener('click', function() {
                setPreviewTab(button.dataset.previewTab);
            });
        });
        window.addEventListener('resize', function() {
            if (!isMobilePreview()) {
                document.body.classList.remove('preview-mobile-display', 'preview-mobile-participant', 'preview-mobile-control');
            } else if (!document.body.classList.contains('preview-mobile-display') &&
                       !document.body.classList.contains('preview-mobile-participant') &&
                       !document.body.classList.contains('preview-mobile-control')) {
                setPreviewTab('display');
            }
        });
    });
})();
