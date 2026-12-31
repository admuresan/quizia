// Quizmaster control page - matches editor control view exactly with live answers
const socket = io({ path: (window.APP_BASE_PATH || '') + '/socket.io', transports: ['polling', 'websocket'], upgrade: true, reconnection: true });
window.socket = socket; // Make socket available globally for question type views
// roomCode is set in template as window.roomCode
let currentPageIndex = 0;
let quiz = null;
let answers = {}; // { question_id: { participant_id: { answer, submission_time, correct, bonus_points } } }
let participants = {}; // { participant_id: { name, avatar } }
let scores = {};
let lastVersion = -1;
// Answer visibility state: { question_id: { participant_ids: [participant_id], control_answer: boolean } }
// Store on window so it's accessible from control view renderers
window.answerVisibility = {}; // { question_id: { visibleParticipants: Set, controlAnswerVisible: boolean } }
window.answerOverlay = {};

function isAnswerOverlayVisible(questionId) {
    const overlay = window.answerOverlay || {};
    return !!(overlay.visible && overlay.question_id === questionId);
}
window.isAnswerOverlayVisible = isAnswerOverlayVisible;

function pageQuestionItems(page) {
    if (window.QuestionUtils && QuestionUtils.pageQuestions) {
        return QuestionUtils.pageQuestions(page);
    }
    const items = [];
    Object.keys((page && page.elements) || {}).forEach(function (elementId) {
        const element = page.elements[elementId];
        if (element && element.is_question) {
            items.push({
                id: elementId,
                elementId: elementId,
                element: element,
                config: element.question_config || {}
            });
        }
    });
    return items;
}

function questionRecordForId(page, questionId) {
    if (window.QuestionUtils && QuestionUtils.findQuestionOnPage) {
        return QuestionUtils.findQuestionOnPage(page, questionId);
    }
    const element = page && page.elements && page.elements[questionId];
    if (element && element.is_question) {
        return { element: element, elementId: questionId, question: element.question_config || {}, questionId: questionId };
    }
    return null;
}

function syncAnswerDisplayToggles() {
    document.querySelectorAll('.answer-display-toggle').forEach(function (toggle) {
        const questionId = toggle.dataset.questionId;
        if (toggle.dataset.drawGlobal === 'true') {
            const visibility = window.answerVisibility && window.answerVisibility[questionId];
            toggle.checked = isAnswerOverlayVisible(questionId) && !!(visibility && visibility.showAllDrawings);
            return;
        }
        toggle.checked = isAnswerOverlayVisible(questionId);
    });
}

function applyAnswerOverlay(overlay) {
    const nextOverlay = overlay && overlay.visible ? overlay : {};
    window.answerOverlay = nextOverlay;
    if (nextOverlay.visible && nextOverlay.question_id) {
        const questionId = nextOverlay.question_id;
        const storedVisibility = nextOverlay.answerVisibility || {};
        if (!window.answerVisibility[questionId]) {
            window.answerVisibility[questionId] = {
                visibleParticipants: new Set(),
                controlAnswerVisible: false
            };
        }
        if (Array.isArray(storedVisibility.visibleParticipantIds)) {
            window.answerVisibility[questionId].visibleParticipants = new Set(storedVisibility.visibleParticipantIds);
        }
        if (storedVisibility.controlAnswerVisible !== undefined) {
            window.answerVisibility[questionId].controlAnswerVisible = !!storedVisibility.controlAnswerVisible;
        }
        if (storedVisibility.showOnMainImage !== undefined) {
            window.answerVisibility[questionId].showOnMainImage = !!storedVisibility.showOnMainImage;
        }
        if (storedVisibility.showAllDrawings !== undefined) {
            window.answerVisibility[questionId].showAllDrawings = !!storedVisibility.showAllDrawings;
        }
    }
    syncAnswerDisplayToggles();
}

function applyAnswerOverlayFromData(data) {
    if (data && Object.prototype.hasOwnProperty.call(data, 'answer_overlay')) {
        applyAnswerOverlay(data.answer_overlay);
        return true;
    }
    return false;
}

window.noteAnswerOverlayToggle = function (questionId, visible, visibility) {
    if (visible) {
        window.answerOverlay = {
            visible: true,
            question_id: questionId,
            answerVisibility: visibility || {}
        };
    } else if (isAnswerOverlayVisible(questionId)) {
        window.answerOverlay = {};
    }
    syncAnswerDisplayToggles();
};

document.addEventListener('DOMContentLoaded', () => {
    if (!window.roomCode) {
        console.error('Room code not found');
        return;
    }
    
    // Ensure rerender button is visible from the start
    const rerenderBtn = document.getElementById('rerender-btn');
    if (rerenderBtn) {
        rerenderBtn.style.cssText = 'position: absolute; top: 20px; left: 50%; transform: translateX(-50%); z-index: 10000; padding: 1rem 2rem; font-size: 1.1rem; font-weight: bold; color: white; background: #2196F3; border: 2px solid #1976D2; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 8px rgba(0,0,0,0.3); display: block; visibility: visible;';
    }
    
    // Handle WebSocket errors and fallback to polling
    socket.on('connect_error', (error) => {
        console.warn('[Control] Connection error:', error);
        // If WebSocket fails, force polling only
        if (socket.io.opts.transports.includes('websocket')) {
            console.log('[Control] Falling back to polling transport');
            socket.io.opts.transports = ['polling'];
            socket.disconnect();
            socket.connect();
        }
    });

    socket.on('connect', () => {
        console.log('[Control] Socket connected via', socket.io.engine.transport.name);
        socket.emit('quizmaster_join_control', { room_code: window.roomCode });
    });

    socket.on('disconnect', (reason) => {
        console.warn('[Control] Socket disconnected:', reason);
    });

    socket.on('joined_control', (data) => {
        if (data.quiz) {
            quiz = data.quiz;
        }
        // Always use server's current_page to stay in sync
        if (data.current_page !== undefined) {
            currentPageIndex = data.current_page;
        }
        // Update participants from initial join if provided
        if (data.participants) {
            participants = data.participants;
        }
        // Load all submitted answers from server
        if (data.answers) {
            answers = data.answers;
            confirmPendingMarksFromServer(data.answers);
            applyPendingMarksToAnswers();
        }
        if (data.scores) {
            scores = data.scores;
        }
        if (data.version !== undefined) {
            lastVersion = data.version;
        }
        applyAnswerOverlayFromData(data);
        window.mediaReadyState = data.media_ready || {};
        window.mediaLoadPercent = data.media_percent || {};
        updateNavigationButtons();
        updateControlScores();
        loadPage();
    });

    socket.on('quiz_state', (data) => {
        if (data.quiz) {
            quiz = data.quiz;
        }
        // Always use server's current_page to stay in sync
        if (data.current_page !== undefined) {
            currentPageIndex = data.current_page;
        }
        // Update answers if provided
        if (data.answers) {
            answers = data.answers;
            confirmPendingMarksFromServer(data.answers);
            applyPendingMarksToAnswers();
        }
        if (data.scores) {
            scores = data.scores;
        }
        if (data.version !== undefined) {
            lastVersion = data.version;
        }
        applyAnswerOverlayFromData(data);
        window.mediaReadyState = {};
        window.mediaLoadPercent = {};
        loadPage();
        updateNavigationButtons();
        updateControlScores();
    });

    socket.on('page_changed', (data) => {
        // Always use server's page_index to stay in sync
        if (data.page_index !== undefined) {
            currentPageIndex = data.page_index;
        }
        if (data.quiz) {
            quiz = data.quiz;
        }
        applyAnswerOverlayFromData(data);
        window.mediaReadyState = {};
        window.mediaLoadPercent = {};
        loadPage();
        updateNavigationButtons();
    });
    
    socket.on('participant_joined', (data) => {
        // Add/update single participant
        if (data.participant_id) {
            participants[data.participant_id] = {
                name: data.name,
                avatar: data.avatar
            };
            // Add new participant to visibility sets for all questions (default: visible)
            if (!window.answerVisibility) {
                window.answerVisibility = {};
            }
            // Add to all existing question visibility sets
            Object.keys(window.answerVisibility).forEach(questionId => {
                if (!window.answerVisibility[questionId].visibleParticipants) {
                    window.answerVisibility[questionId].visibleParticipants = new Set();
                }
                window.answerVisibility[questionId].visibleParticipants.add(data.participant_id);
            });
            // Update answer displays for all questions to show new participant
            // Don't call loadPage() as it re-renders everything including appearance control,
            // which would reset visibility toggles. Instead, update only answer displays.
            if (quiz && quiz.pages && quiz.pages[currentPageIndex]) {
                const page = quiz.pages[currentPageIndex];
                const elementsDict = page.elements || {};
                // Find all question elements and update their answer displays
                if (page.views && page.views.display && page.views.display.local_element_configs) {
                    const displayLocalConfigs = page.views.display.local_element_configs || {};
                    Object.keys(displayLocalConfigs).forEach(elementId => {
                        const elementData = elementsDict[elementId];
                        if (elementData && elementData.is_question) {
                            pageQuestionItems(page).forEach(function (item) {
                                if (item.elementId === elementId) updateAnswerDisplay(item.id);
                            });
                        }
                    });
                }
            }
        }
    });
    
    socket.on('participant_list_update', (data) => {
        if (data.participants) {
            // Replace entire participants object to ensure consistency with server
            const oldParticipantIds = new Set(Object.keys(participants));
            participants = data.participants;
            const newParticipantIds = new Set(Object.keys(participants));
            
            // Update visibility sets: add new participants, remove removed participants
            if (!window.answerVisibility) {
                window.answerVisibility = {};
            }
            Object.keys(window.answerVisibility).forEach(questionId => {
                const visibility = window.answerVisibility[questionId];
                if (!visibility.visibleParticipants) {
                    visibility.visibleParticipants = new Set();
                }
                // Add new participants (default: visible)
                newParticipantIds.forEach(pid => {
                    if (!oldParticipantIds.has(pid)) {
                        visibility.visibleParticipants.add(pid);
                    }
                });
                // Remove participants that left
                oldParticipantIds.forEach(pid => {
                    if (!newParticipantIds.has(pid)) {
                        visibility.visibleParticipants.delete(pid);
                    }
                });
            });
            
            // Update answer displays for all questions to show updated participant list
            // Don't call loadPage() as it re-renders everything including appearance control,
            // which would reset visibility toggles. Instead, update only answer displays.
            if (quiz && quiz.pages && quiz.pages[currentPageIndex]) {
                const page = quiz.pages[currentPageIndex];
                const elementsDict = page.elements || {};
                // Find all question elements and update their answer displays
                if (page.views && page.views.display && page.views.display.local_element_configs) {
                    const displayLocalConfigs = page.views.display.local_element_configs || {};
                    Object.keys(displayLocalConfigs).forEach(elementId => {
                        const elementData = elementsDict[elementId];
                        if (elementData && elementData.is_question) {
                            pageQuestionItems(page).forEach(function (item) {
                                if (item.elementId === elementId) updateAnswerDisplay(item.id);
                            });
                        }
                    });
                }
            }
        }
    });

    socket.on('answer_submitted', (data) => {
        console.log('[Control] Answer submitted event received:', data);
        // Store answer
        if (!answers[data.question_id]) {
            answers[data.question_id] = {};
        }
        answers[data.question_id][data.participant_id] = {
            answer: data.answer,
            submission_time: data.submission_time,
            timestamp: data.timestamp,
            correct: false,
            bonus_points: 0
        };
        
        // Update answer display if we're on the page with this question
        console.log('[Control] Updating answer display for question:', data.question_id);
        updateAnswerDisplay(data.question_id);
    });

    socket.on('score_updated', (data) => {
        applyScoreSnapshot(data);
    });

    function applyScoreSnapshot(data) {
        if (!data) return;
        if (data.version !== undefined && lastVersion >= 0 && data.version < lastVersion) {
            return;
        }
        if (data.answers) {
            answers = data.answers;
            confirmPendingMarksFromServer(data.answers);
            applyPendingMarksToAnswers();
        }
        if (data.scores) {
            scores = data.scores;
        }
        if (data.participants) {
            participants = data.participants;
        }
        if (data.version !== undefined) {
            lastVersion = data.version;
        }
        applyAnswerOverlayFromData(data);
        updateControlScores();
        if (data.question_id) {
            updateAnswerDisplay(data.question_id);
        } else if (data.answers && quiz && quiz.pages && quiz.pages[currentPageIndex]) {
            const page = quiz.pages[currentPageIndex];
            Object.keys(page.elements || {}).forEach(function (elementId) {
                if (page.elements[elementId] && page.elements[elementId].is_question) {
                    pageQuestionItems(page).forEach(function (item) {
                        if (item.elementId === elementId) updateAnswerDisplay(item.id);
                    });
                }
            });
        }
    }

    function pollRoomState() {
        const url = (window.APP_BASE_PATH || '') + '/api/rooms/' + encodeURIComponent(window.roomCode) + '/state';
        fetch(url, { cache: 'no-store', credentials: 'same-origin' })
            .then(function (res) {
                if (res.status === 404) {
                    alert('Quiz has ended or is no longer running.');
                    (window.top || window).location.href = (window.APP_BASE_PATH || '') + '/quizmaster';
                    return null;
                }
                return res.ok ? res.json() : null;
            })
            .then(function (data) {
                if (!data) return;
                if (data.version === lastVersion && lastVersion >= 0) return;
                if (data.version !== undefined) {
                    lastVersion = data.version;
                }
                applyAnswerOverlayFromData(data);
                applyScoreSnapshot(data);
                if (data.visibility) {
                    Object.keys(data.visibility).forEach(function (elementId) {
                        const visible = !!data.visibility[elementId];
                        if (quiz && quiz.pages && quiz.pages[currentPageIndex] && quiz.pages[currentPageIndex].elements) {
                            const elementData = quiz.pages[currentPageIndex].elements[elementId];
                            if (elementData) {
                                elementData.appearance_visible = visible;
                            }
                        }
                        updateElementToggle(elementId, visible);
                    });
                }
                if (data.media_ready && window.MediaLoadIndicator) {
                    window.MediaLoadIndicator.apply(data.media_ready, data.media_percent || {});
                }
                if (data.media_playing && window.MediaControlManager) {
                    Object.keys(data.media_playing).forEach(function (elementId) {
                        window.MediaControlManager.setMediaState(elementId, !!data.media_playing[elementId]);
                    });
                }
                if (data.current_page !== undefined && data.current_page !== currentPageIndex) {
                    socket.emit('quizmaster_join_control', { room_code: window.roomCode });
                }
            })
            .catch(function (err) {
                console.warn('[Control] State poll error:', err);
            });
    }
    setInterval(pollRoomState, 2500);
    
    socket.on('quiz_ended', (data) => {
        alert('Quiz has ended!');
    });
    
    socket.on('error', (data) => {
        console.error('Socket error:', data);
        if (data && data.message) {
            alert('Error: ' + data.message);
            // If access denied, redirect to quizmaster dashboard
            if (data.message.includes('Access denied') || data.message.includes('access denied')) {
                setTimeout(() => {
                    (window.top || window).location.href = (window.APP_BASE_PATH || '') + '/quizmaster';
                }, 2000);
            }
        }
    });
    
    // Helper function to update toggle state for an element
    function updateElementToggle(elementId, visible) {
        // Find the appearance control container by looking for an element with _toggleUpdateFunctions
        const canvas = document.getElementById('control-canvas');
        if (canvas) {
            // Find all elements that might be the appearance control container
            const allElements = canvas.querySelectorAll('.runtime-element');
            let appearanceControlContainer = null;
            
            for (let el of allElements) {
                if (el._toggleUpdateFunctions) {
                    appearanceControlContainer = el;
                    break;
                }
            }
            
            if (appearanceControlContainer && appearanceControlContainer._toggleUpdateFunctions) {
                const updateFunction = appearanceControlContainer._toggleUpdateFunctions[elementId];
                if (updateFunction) {
                    updateFunction(visible);
                }
            }
        }
    }
    
    // Listen for element appearance control events (when user toggles visibility)
    socket.on('element_appearance_control', (data) => {
        // Update toggle state when element visibility changes
        const elementId = data.element_id;
        const visible = data.visible;
        if (data.version !== undefined) {
            lastVersion = data.version;
        }
        if (quiz && quiz.pages && quiz.pages[currentPageIndex] && quiz.pages[currentPageIndex].elements) {
            const elementData = quiz.pages[currentPageIndex].elements[elementId];
            if (elementData) {
                elementData.appearance_visible = visible;
            }
        }
        updateElementToggle(elementId, visible);
    });
    
    socket.on('answer_display_toggle', (data) => {
        if (data && data.version !== undefined) {
            lastVersion = data.version;
        }
        if (data && data.answer_overlay !== undefined) {
            applyAnswerOverlay(data.answer_overlay);
        } else if (data) {
            applyAnswerOverlay(data.visible ? {
                visible: true,
                question_id: data.question_id,
                answerVisibility: data.answerVisibility || {}
            } : {});
        }
        if (quiz && quiz.pages && quiz.pages[currentPageIndex]) {
            const page = quiz.pages[currentPageIndex];
            Object.keys(page.elements || {}).forEach(function (elementId) {
                if (page.elements[elementId] && page.elements[elementId].is_question) {
                    pageQuestionItems(page).forEach(function (item) {
                        if (item.elementId === elementId) updateAnswerDisplay(item.id);
                    });
                }
            });
        }
    });

    socket.on('media_load_state', (data) => {
        if (!data || data.element_id == null) return;
        if (data.page_index !== undefined && data.page_index !== currentPageIndex) return;
        if (window.MediaLoadIndicator) {
            window.MediaLoadIndicator.setReady(data.element_id, !!data.ready, data.percent);
        }
    });

    socket.on('media_load_snapshot', (data) => {
        if (!data) return;
        if (data.page_index !== undefined && data.page_index !== currentPageIndex) return;
        if (window.MediaLoadIndicator) {
            window.MediaLoadIndicator.apply(data.media_ready || {}, data.media_percent || {});
        }
    });

    socket.on('element_media_control', (data) => {
        // Update media play/pause state when changed
        const elementId = data.element_id;
        const playing = data.playing;
        const timerButton = document.querySelector('.music-timer-play-btn[data-element-id="' + elementId + '"]');
        if (timerButton && window.MusicTimerControl) {
            if (!playing) window.MusicTimerControl.setPlaying(elementId, null, false);
            else window.MusicTimerControl.setPlaying(elementId, data.play_control_id || null, true);
            return;
        }
        if (window.MediaControlManager) {
            window.MediaControlManager.setMediaState(elementId, playing);
        }
    });
    
    // REMOVED: Listen for element_appearance_changed from display
    // Control is the source of truth - display should never update control
    // Control initializes visibility from room data on load, and only updates via user toggles

    // Navigation buttons
    let navigateLocked = false;
    function navigateQuiz(direction) {
        if (navigateLocked) return;
        navigateLocked = true;
        socket.emit('quizmaster_navigate', {
            room_code: window.roomCode,
            direction: direction
        });
        setTimeout(function () { navigateLocked = false; }, 400);
    }
    document.getElementById('prev-page-btn')?.addEventListener('click', () => {
        navigateQuiz('prev');
    });

    document.getElementById('next-page-btn')?.addEventListener('click', () => {
        navigateQuiz('next');
    });

    // Rerender button
    document.getElementById('rerender-btn')?.addEventListener('click', () => {
        if (confirm('Reload quiz from saved file? This will update the quiz based on any changes made to the quiz file.')) {
            socket.emit('quizmaster_rerender_quiz', { room_code: window.roomCode });
        }
    });

    // End quiz button
    document.getElementById('end-quiz-btn')?.addEventListener('click', () => {
        if (confirm('Are you sure you want to end the quiz?')) {
            socket.emit('quizmaster_end_quiz', { room_code: window.roomCode });
        }
    });
    
    // Media control buttons (event delegation for dynamically created buttons)
    document.addEventListener('click', (e) => {
        if (e.target.classList.contains('control-play-btn')) {
            const elementId = e.target.dataset.elementId;
            socket.emit('quizmaster_control_element', {
                room_code: window.roomCode,
                element_id: elementId,
                action: 'play'
            });
        } else if (e.target.classList.contains('control-pause-btn')) {
            const elementId = e.target.dataset.elementId;
            socket.emit('quizmaster_control_element', {
                room_code: window.roomCode,
                element_id: elementId,
                action: 'pause'
            });
        }
    });
});

function loadPage() {
    flushPendingMarkSaves();
    applyPendingMarksToAnswers();
    const bonusFocus = captureBonusFocus();
    const canvas = document.getElementById('control-canvas');
    
    if (!canvas || !quiz || !quiz.pages) {
        console.error('Missing required elements:', { canvas: !!canvas, quiz: !!quiz });
        return;
    }
    
    // Ensure currentPageIndex is valid
    if (currentPageIndex < 0 || currentPageIndex >= quiz.pages.length) {
        console.warn('Invalid page index, resetting to 0:', currentPageIndex);
        currentPageIndex = 0;
    }
    
    const page = quiz.pages[currentPageIndex];
    
    // Clear canvas but preserve navigation buttons
    const navButtons = Array.from(canvas.children).filter(
        child => child.id === 'prev-page-btn' || child.id === 'next-page-btn' || child.id === 'rerender-btn'
    );
    canvas.innerHTML = '';
    navButtons.forEach(btn => canvas.appendChild(btn));
    
    // Get canvas dimensions from page view_config.size (new format)
    let canvasWidth = 1920;
    let canvasHeight = 1080;
    if (page && page.views && page.views.control && page.views.control.view_config && page.views.control.view_config.size) {
        canvasWidth = page.views.control.view_config.size.width || 1920;
        canvasHeight = page.views.control.view_config.size.height || 1080;
    }
    
    console.log('[Control] Canvas dimensions from quiz file:', {
        canvasWidth: canvasWidth,
        canvasHeight: canvasHeight,
        source: 'views.control.view_config.size',
        viewConfig: page && page.views && page.views.control ? page.views.control.view_config : null
    });
    
    // Set up canvas with exact dimensions (matching editor setup)
    canvas.style.position = 'relative';
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${canvasHeight}px`;
    canvas.style.minWidth = `${canvasWidth}px`;
    canvas.style.maxWidth = `${canvasWidth}px`;
    canvas.style.minHeight = `${canvasHeight}px`;
    canvas.style.maxHeight = `${canvasHeight}px`;
    canvas.style.boxSizing = 'border-box';
    canvas.style.overflow = 'hidden';
    canvas.style.marginBottom = '2rem';
    
    // Position in top-left when screen is larger than view (runtime mode only)
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const canvasWrapper = document.getElementById('control-canvas-wrapper');
    if (canvasWrapper && viewportWidth >= canvasWidth && viewportHeight >= canvasHeight) {
        // Screen is larger - position in top-left
        canvasWrapper.style.justifyContent = 'flex-start';
        canvasWrapper.style.alignItems = 'flex-start';
        canvasWrapper.style.padding = '0';
        canvas.style.margin = '0';
    } else {
        // Screen is smaller or equal - use default behavior (centered)
        if (canvasWrapper) {
            canvasWrapper.style.justifyContent = 'center';
            canvasWrapper.style.alignItems = 'center';
            canvasWrapper.style.padding = '2rem';
        }
    }
    
    console.log('[Control] Canvas element computed styles after setup:', {
        width: canvas.style.width,
        height: canvas.style.height,
        position: canvas.style.position,
        actualWidth: canvas.offsetWidth,
        actualHeight: canvas.offsetHeight,
        boundingRect: canvas.getBoundingClientRect()
    });
    
    // Set background using shared utility function
    // Use current page for page-specific background, quiz for quiz-level background
    // NO hardcoded fallbacks - only use what's in the saved quiz
    if (window.BackgroundUtils && window.BackgroundUtils.applyBackground) {
        window.BackgroundUtils.applyBackground(canvas, page, quiz, 'control');
    } else {
        console.error('BackgroundUtils not available');
    }
    
    // Ensure navigation buttons are positioned correctly
    const prevBtn = document.getElementById('prev-page-btn');
    const nextBtn = document.getElementById('next-page-btn');
    const rerenderBtn = document.getElementById('rerender-btn');
    if (prevBtn) {
        prevBtn.style.position = 'absolute';
        prevBtn.style.top = '20px';
        prevBtn.style.left = '20px';
        prevBtn.style.zIndex = '10000';
        prevBtn.style.cssText += 'padding: 1rem 2rem; font-size: 1.1rem; font-weight: bold; color: white; background: #2196F3; border: 2px solid #1976D2; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 8px rgba(0,0,0,0.3);';
    }
    if (nextBtn) {
        nextBtn.style.position = 'absolute';
        nextBtn.style.top = '20px';
        nextBtn.style.right = '20px';
        nextBtn.style.zIndex = '10000';
        nextBtn.style.cssText += 'padding: 1rem 2rem; font-size: 1.1rem; font-weight: bold; color: white; background: #2196F3; border: 2px solid #1976D2; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 8px rgba(0,0,0,0.3);';
    }
    if (rerenderBtn) {
        rerenderBtn.style.cssText = 'position: absolute; top: 20px; left: 50%; transform: translateX(-50%); z-index: 10000; padding: 1rem 2rem; font-size: 1.1rem; font-weight: bold; color: white; background: #2196F3; border: 2px solid #1976D2; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 8px rgba(0,0,0,0.3); display: block; visibility: visible;';
    }
    
    // Handle special page types - but still show navigation buttons
    const pageType = page.page_type;
    if (pageType === 'status_page' || pageType === 'result_page') {
        // Clear canvas content but preserve navigation buttons
        const navButtons = Array.from(canvas.children).filter(
            child => child.id === 'prev-page-btn' || child.id === 'next-page-btn' || child.id === 'rerender-btn' || child.id === 'finalize-scores-btn'
        );
        canvas.innerHTML = '';
        // Re-add navigation buttons first
        navButtons.forEach(btn => canvas.appendChild(btn));
        
        // Add status message
        const statusMsg = document.createElement('div');
        statusMsg.style.cssText = 'display: flex; align-items: center; justify-content: center; height: 100%; color: white; font-size: 2rem; position: absolute; top: 0; left: 0; right: 0; bottom: 0; z-index: 1;';
        statusMsg.textContent = 'Status/Results page - view on display screen';
        canvas.appendChild(statusMsg);
        
        // Add Finalize Scores button for results page
        if (pageType === 'results' || pageType === 'result_page') {
            let finalizeBtn = document.getElementById('finalize-scores-btn');
            if (!finalizeBtn) {
                finalizeBtn = document.createElement('button');
                finalizeBtn.id = 'finalize-scores-btn';
                finalizeBtn.textContent = 'Finalize Scores';
                finalizeBtn.className = 'finalize-scores-button';
                finalizeBtn.style.cssText = 'position: absolute; bottom: 20px; left: 50%; transform: translateX(-50%); z-index: 10000; padding: 1rem 2rem; font-size: 1.2rem; font-weight: bold; color: white; background: #4CAF50; border: 2px solid #45a049; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 8px rgba(0,0,0,0.3);';
                finalizeBtn.addEventListener('click', () => {
                    socket.emit('quizmaster_finalize_scores', { room_code: window.roomCode });
                });
                canvas.appendChild(finalizeBtn);
            }
        } else {
            // Remove button if not on results page
            const existingBtn = document.getElementById('finalize-scores-btn');
            if (existingBtn) {
                existingBtn.remove();
            }
        }
        
        // Navigation buttons are preserved and visible, update their state
        updateNavigationButtons();
        return;
    }
    
    // Remove finalize button if not on results page
    const existingBtn = document.getElementById('finalize-scores-btn');
    if (existingBtn) {
        existingBtn.remove();
    }
    
    // Render control view elements - ONLY control-specific elements
    // Get elements from new structure
    let controlElements = [];
    let displayElements = [];
    let elementsDict = page.elements || {};
    
    // Use helper functions
    if (Editor && Editor.QuizStructure && Editor.QuizStructure.getViewElements) {
        controlElements = Editor.QuizStructure.getViewElements(page, 'control');
        displayElements = Editor.QuizStructure.getViewElements(page, 'display');
    } else {
        console.error('Editor.QuizStructure.getViewElements not available');
    }
    
    if (controlElements.length > 0 || displayElements.length > 0) {
        // Playable elements (audio/video/counter) control elements (for controlling media)
        const audioVideoElements = displayElements.filter(el => {
            if (window.ElementTypes && window.ElementTypes.isElementPlayable) {
                return window.ElementTypes.isElementPlayable(el);
            }
            // Fallback for when ElementTypes is not loaded
            return (el.type === 'audio' || el.type === 'video' || el.type === 'counter' || 
                   el.media_type === 'audio' || el.media_type === 'video');
        });
        
        audioVideoElements.forEach(mediaElement => {
            // Check if control element exists
            const existingControl = controlElements.find(el => 
                el.type === 'audio_control' && el.parent_id === mediaElement.id
            );
            
            if (existingControl) {
                RuntimeRenderer.ElementRenderer.renderElement(canvas, existingControl, {
                    mode: 'control',
                    page: page // Pass page so runtime renderer can look up parent element
                });
            }
        });
        
        // Answer display elements (for showing and marking answers)
        const questionItems = pageQuestionItems(page);
        
        questionItems.forEach(questionItem => {
            const questionId = questionItem.id;
            const parentId = questionItem.elementId;
            const questionViewElement = displayElements.find(el => el.id === parentId) || { id: parentId };
            const answerDisplay = controlElements.find(el => 
                el.type === 'answer_display' && (el.question_id || el.parent_id) === questionId
            );
            
            if (answerDisplay) {
                // Get the actual question element from page.elements (contains question_config)
                const parentElement = elementsDict[parentId];
                const questionElement = Object.assign({}, parentElement || {}, {
                    id: questionId,
                    question_config: questionItem.config || (parentElement && parentElement.question_config) || {}
                });
                
                // Get answers for this question
                const questionAnswers = answers[questionId] || {};
                
                // Get question_type from the actual question element's question_config (from page.elements)
                let answerType = 'text';
                if (questionElement && questionElement.question_config && questionElement.question_config.question_type) {
                    answerType = questionElement.question_config.question_type;
                }
                
                // Normalize 'image' to 'image_click' for consistency
                if (answerType === 'image') {
                    answerType = 'image_click';
                }
                
                // If still not found, try to get it from the associated answer_input element
                if (!answerType || answerType === 'text') {
                    if (page.views && page.views.participant && page.views.participant.local_element_configs) {
                        const participantLocalConfigs = page.views.participant.local_element_configs || {};
                        
                        Object.keys(participantLocalConfigs).forEach(elementId => {
                            const elementData = elementsDict[elementId];
                            if (elementData && elementData.type === 'answer_input') {
                                const questionConfig = elementData.question_config || {};
                                const parentId = questionConfig.parent_id || elementData.parent_id;
                                if (parentId === questionViewElement.id) {
                                    const foundType = questionConfig.question_type || 'text';
                                    // Normalize 'image' to 'image_click'
                                    answerType = (foundType === 'image') ? 'image_click' : foundType;
                                }
                            }
                        });
                    }
                }
                
                // Last fallback to answer_display element's question_type
                if (!answerType || answerType === 'text') {
                    if (answerDisplay) {
                        const foundType = (answerDisplay.question_config && answerDisplay.question_config.question_type) || 'text';
                        // Normalize 'image' to 'image_click'
                        answerType = (foundType === 'image') ? 'image_click' : foundType;
                    }
                }
                
                // Get image source if image_click question (image is stored in the question element's properties)
                let imageSrc = null;
                if ((answerType === 'image_click' || answerType === 'draw') && questionElement) {
                    const properties = questionElement.properties || {};
                    imageSrc = properties.media_url || 
                              (properties.file_name ? '/api/media/serve/' + properties.file_name : null) ||
                              (properties.filename ? '/api/media/serve/' + properties.filename : null) ||
                              questionViewElement.src || 
                              (questionViewElement.filename ? '/api/media/serve/' + questionViewElement.filename : null);
                }
        
                // Initialize answer visibility state for this question if not exists
                if (!window.answerVisibility[questionId]) {
                    const allParticipantIds = Object.keys(participants || {});
                    window.answerVisibility[questionId] = {
                        visibleParticipants: answerType === 'draw' ? new Set() : new Set(allParticipantIds),
                        controlAnswerVisible: false,
                        showOnMainImage: !!(questionElement && questionElement.question_config && questionElement.question_config.show_on_main_image),
                        showAllDrawings: false
                    };
                }
        
                // Extract question title from question_config first, then fallback to question_title
                const questionTitle = (questionElement && questionElement.question_config && questionElement.question_config.question_title) 
                    || (questionViewElement.question_config && questionViewElement.question_config.question_title)
                    || questionViewElement.question_title 
                    || 'Question';
                
                RuntimeRenderer.ElementRenderer.renderElement(canvas, answerDisplay, {
                    mode: 'control',
                    answers: questionAnswers,
                    participants: participants,
                    questionTitle: questionTitle,
                    imageSrc: imageSrc,
                    answerType: answerType, // Pass answerType to renderer
                    onMarkAnswer: saveAnswerMark,
                    question: questionElement || questionViewElement // Pass actual question element to access correct_answer
                });
            }
        });
        
        // Appearance control element (for controlling element appearance)
        // Always ensure it exists - create default if not found
        let appearanceControl = controlElements.find(el => el.type === 'appearance_control');
        
        if (!appearanceControl) {
            // Create a default appearance control element if one doesn't exist
            appearanceControl = {
                id: `element-${Date.now()}-appearance-control`,
                type: 'appearance_control',
                view: 'control',
                x: 50,
                y: 100,
                width: 400,
                height: 300
            };
        }
        
        // Always render the appearance control element
        RuntimeRenderer.ElementRenderer.renderElement(canvas, appearanceControl, {
            mode: 'control',
            quiz: quiz,
            page: page,
            socket: socket,
            roomCode: window.roomCode
        });
    }
    if (window.MediaLoadIndicator) {
        window.MediaLoadIndicator.apply(window.mediaReadyState || {}, window.mediaLoadPercent || {});
    }
    if (socket && window.roomCode) {
        socket.emit('quizmaster_request_media_load', { room_code: window.roomCode });
    }
    restoreBonusFocus(bonusFocus);
}

function updateAnswerDisplay(questionId) {
    // Find the answer display element for this question and re-render it
    if (!quiz || !quiz.pages || !quiz.pages[currentPageIndex]) {
        console.warn('[Control] Cannot update answer display: missing quiz or page');
        return;
    }
    flushPendingMarkSaves();
    applyPendingMarksToAnswers();
    const bonusFocus = captureBonusFocus();
    
    const page = quiz.pages[currentPageIndex];
    console.log('[Control] updateAnswerDisplay called for question:', questionId, 'on page:', currentPageIndex);
    
    // Get answer_display from new structure - use same approach as loadPage
    const canvas = document.getElementById('control-canvas');
    if (!canvas) {
        console.error('[Control] Canvas element not found');
        return;
    }
    
    const questionAnswers = answers[questionId] || {};
    const elementsDict = page.elements || {};
    
    // Use the same helper functions as loadPage
    let controlElements = [];
    let displayElements = [];
    
    if (Editor && Editor.QuizStructure && Editor.QuizStructure.getViewElements) {
        controlElements = Editor.QuizStructure.getViewElements(page, 'control');
        displayElements = Editor.QuizStructure.getViewElements(page, 'display');
    } else {
        console.error('[Control] Editor.QuizStructure.getViewElements not available');
        return;
    }
    
    // Find the question element in display elements (same as loadPage does)
    const questionRecord = questionRecordForId(page, questionId);
    const questionViewElement = questionRecord
        ? (displayElements.find(el => el.id === questionRecord.elementId) || { id: questionRecord.elementId })
        : displayElements.find(el => el.id === questionId && el.is_question);
    
    if (!questionViewElement) {
        console.log('[Control] Question', questionId, 'not found on current page', currentPageIndex, '- checking all pages...');
        // Check all pages to see which page has this question
        for (let i = 0; i < quiz.pages.length; i++) {
            const checkPage = quiz.pages[i];
            if (questionRecordForId(checkPage, questionId)) {
                console.log('[Control] Question', questionId, 'is on page', i, 'but current page is', currentPageIndex);
                console.log('[Control] Answer will be stored but display will update when you navigate to that page');
                return; // Don't update if question is on a different page
            }
        }
        console.warn('[Control] Cannot update answer display: question view element not found for question', questionId);
        return;
    }
    
    // Find answer display element (same logic as loadPage)
    const answerDisplay = controlElements.find(el => 
        el.type === 'answer_display' && (el.question_id || el.parent_id) === questionId
    );
    
    if (!answerDisplay) {
        console.warn('[Control] Cannot update answer display: answer display element not found for question', questionId);
        console.log('[Control] Available control elements:', controlElements.map(el => ({ id: el.id, type: el.type, parent_id: el.parent_id })));
        return;
    }
        
    console.log('[Control] Found answer display element:', answerDisplay.id, 'for question:', questionId);
    console.log('[Control] Current answers for this question:', questionAnswers);
    
    // Get the actual question element from page.elements (contains question_config) - same as loadPage
    const parentElement = elementsDict[questionRecord ? questionRecord.elementId : questionViewElement.id];
    const questionElement = Object.assign({}, parentElement || {}, {
        id: questionId,
        question_config: (questionRecord && questionRecord.question) || (parentElement && parentElement.question_config) || {}
    });
    
    // Remove existing answer display element if it exists (to avoid duplicates)
    const existingElement = document.getElementById(answerDisplay.id);
    if (existingElement) {
        console.log('[Control] Removing existing answer display element:', answerDisplay.id);
        existingElement.remove();
    } else {
        console.log('[Control] No existing element found to remove, will create new one');
    }
    
    // Get question_type from the actual question element's question_config (same as loadPage)
    let answerType = 'text';
    if (questionElement && questionElement.question_config && questionElement.question_config.question_type) {
        answerType = questionElement.question_config.question_type;
    }
    
    // Normalize 'image' to 'image_click' for consistency
    if (answerType === 'image') {
        answerType = 'image_click';
    }
    
    // If still not found, try to get it from the associated answer_input element (same as loadPage)
    if (!answerType || answerType === 'text') {
        if (page.views && page.views.participant && page.views.participant.local_element_configs) {
            const participantLocalConfigs = page.views.participant.local_element_configs || {};
            
            Object.keys(participantLocalConfigs).forEach(elementId => {
                const elementData = elementsDict[elementId];
                if (elementData && elementData.type === 'answer_input') {
                    const questionConfig = elementData.question_config || {};
                    const parentId = questionConfig.parent_id || elementData.parent_id;
                    if (parentId === questionViewElement.id) {
                        const foundType = questionConfig.question_type || 'text';
                        // Normalize 'image' to 'image_click'
                        answerType = (foundType === 'image') ? 'image_click' : foundType;
                    }
                }
            });
        }
    }
    
    // Last fallback to answer_display element's question_type (same as loadPage)
    if (!answerType || answerType === 'text') {
        if (answerDisplay) {
            const foundType = (answerDisplay.question_config && answerDisplay.question_config.question_type) || 'text';
            // Normalize 'image' to 'image_click'
            answerType = (foundType === 'image') ? 'image_click' : foundType;
        }
    }
    
    // Get image source if image_click question (same as loadPage)
    let imageSrc = null;
    if ((answerType === 'image_click' || answerType === 'draw') && questionElement) {
        const properties = questionElement.properties || {};
        imageSrc = properties.media_url || 
                  (properties.file_name ? '/api/media/serve/' + properties.file_name : null) ||
                  (properties.filename ? '/api/media/serve/' + properties.filename : null) ||
                  questionViewElement.src || 
                  (questionViewElement.filename ? '/api/media/serve/' + questionViewElement.filename : null);
    }
    
    // Initialize answer visibility state for this question if not exists (same as loadPage)
    if (!window.answerVisibility[questionId]) {
        const allParticipantIds = Object.keys(participants || {});
        window.answerVisibility[questionId] = {
            visibleParticipants: answerType === 'draw' ? new Set() : new Set(allParticipantIds),
            controlAnswerVisible: false,
            showOnMainImage: !!(questionElement && questionElement.question_config && questionElement.question_config.show_on_main_image),
            showAllDrawings: false
        };
    }
    
    // Extract question title from question_config first, then fallback to question_title (same as loadPage)
    const questionTitle = (questionElement && questionElement.question_config && questionElement.question_config.question_title) 
        || (questionViewElement.question_config && questionViewElement.question_config.question_title)
        || questionViewElement.question_title 
        || 'Question';
    
    console.log('[Control] Rendering answer display with:', {
        answerDisplayId: answerDisplay.id,
        answerType: answerType,
        questionTitle: questionTitle,
        answerCount: Object.keys(questionAnswers).length,
        participants: Object.keys(participants).length
    });
    
    try {
        RuntimeRenderer.ElementRenderer.renderElement(canvas, answerDisplay, {
            mode: 'control',
            answers: questionAnswers,
            participants: participants,
            questionTitle: questionTitle,
            imageSrc: imageSrc,
            answerType: answerType, // Pass answerType to renderer
            onMarkAnswer: saveAnswerMark,
            question: questionElement || questionViewElement // Pass actual question element to access correct_answer (same as loadPage)
        });
        console.log('[Control] Successfully rendered answer display');
    } catch (error) {
        console.error('[Control] Error rendering answer display:', error);
    }
    restoreBonusFocus(bonusFocus);
}

function updateNavigationButtons() {
    const prevBtn = document.getElementById('prev-page-btn');
    const nextBtn = document.getElementById('next-page-btn');
    
    if (!prevBtn || !nextBtn || !quiz || !quiz.pages) return;
    
    const totalPages = quiz.pages.length;
    
    prevBtn.disabled = currentPageIndex === 0;
    nextBtn.disabled = currentPageIndex >= totalPages - 1;
    
    // Update footer page indicator
    const pageIndicator = document.getElementById('page-indicator');
    if (pageIndicator) {
        const currentPage = quiz.pages[currentPageIndex];
        const pageName = currentPage && currentPage.name ? currentPage.name : `Page ${currentPageIndex + 1}`;
        pageIndicator.textContent = `Page ${currentPageIndex + 1} of ${totalPages} - ${pageName}`;
    }
}

function updateControlScores() {
    let el = document.getElementById('control-scores');
    if (!el) {
        const header = document.querySelector('.control-header');
        if (!header) return;
        el = document.createElement('div');
        el.id = 'control-scores';
        el.style.cssText = 'font-size: 0.95rem; color: #333; margin-left: 1rem;';
        header.appendChild(el);
    }
    const rows = Object.keys(participants || {}).map(function (pid) {
        const name = (participants[pid] && participants[pid].name) || pid;
        const score = scores[pid] || 0;
        return name + ': ' + score;
    }).sort();
    el.textContent = rows.length ? ('Scores — ' + rows.join(' · ')) : 'Scores — none yet';
}

const pendingMarks = {};

function markKey(participantId, questionId) {
    return questionId + ':' + participantId;
}

function applyPendingMarksToAnswers() {
    Object.keys(pendingMarks).forEach(function (key) {
        const pending = pendingMarks[key];
        if (!answers[pending.questionId] || !answers[pending.questionId][pending.participantId]) {
            return;
        }
        answers[pending.questionId][pending.participantId].correct = pending.correct;
        answers[pending.questionId][pending.participantId].bonus_points = pending.bonus_points;
        answers[pending.questionId][pending.participantId].marked = true;
    });
}

function confirmPendingMarksFromServer(serverAnswers) {
    if (!serverAnswers) return;
    Object.keys(pendingMarks).forEach(function (key) {
        const pending = pendingMarks[key];
        if (pending.timer) return;
        const saved = serverAnswers[pending.questionId] && serverAnswers[pending.questionId][pending.participantId];
        if (!saved) return;
        const savedBonus = Math.max(0, parseInt(saved.bonus_points, 10) || 0);
        if (!!saved.correct === pending.correct && savedBonus === pending.bonus_points) {
            delete pendingMarks[key];
        }
    });
}

function emitMark(pending) {
    if (!pending) return;
    socket.emit('quizmaster_mark_answer', {
        room_code: window.roomCode,
        participant_id: pending.participantId,
        question_id: pending.questionId,
        correct: pending.correct,
        bonus_points: pending.bonus_points
    });
}

function flushPendingMarkSaves() {
    Object.keys(pendingMarks).forEach(function (key) {
        const pending = pendingMarks[key];
        if (pending.timer) {
            clearTimeout(pending.timer);
            pending.timer = null;
            emitMark(pending);
        }
    });
}

function captureBonusFocus() {
    const active = document.activeElement;
    if (!active || !active.classList || !active.classList.contains('bonus-points-input')) {
        return null;
    }
    return {
        participantId: active.dataset.participantId,
        questionId: active.dataset.questionId,
        value: active.value,
        start: active.selectionStart,
        end: active.selectionEnd
    };
}

function restoreBonusFocus(state) {
    if (!state) return;
    const input = document.querySelector('.bonus-points-input[data-participant-id="' + state.participantId + '"][data-question-id="' + state.questionId + '"]');
    if (!input) return;
    input.value = state.value;
    input.focus();
    try {
        if (state.start !== null && state.start !== undefined) {
            input.setSelectionRange(state.start, state.end);
        }
    } catch (e) {}
}

function saveAnswerMark(participantId, questionId, correct, bonusPoints, options) {
    options = options || {};
    if (!answers[questionId] || !answers[questionId][participantId]) {
        return;
    }
    const bonus = Math.max(0, parseInt(bonusPoints, 10) || 0);
    const key = markKey(participantId, questionId);
    answers[questionId][participantId].correct = !!correct;
    answers[questionId][participantId].bonus_points = bonus;
    answers[questionId][participantId].marked = true;

    if (!pendingMarks[key]) {
        pendingMarks[key] = {
            participantId: participantId,
            questionId: questionId
        };
    }
    pendingMarks[key].correct = !!correct;
    pendingMarks[key].bonus_points = bonus;

    if (pendingMarks[key].timer) {
        clearTimeout(pendingMarks[key].timer);
        pendingMarks[key].timer = null;
    }
    if (options.debounce) {
        pendingMarks[key].timer = setTimeout(function () {
            pendingMarks[key].timer = null;
            emitMark(pendingMarks[key]);
        }, 250);
        return;
    }
    emitMark(pendingMarks[key]);
}