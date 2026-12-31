// Display page (for large screen) - matches editor display view exactly
// Prefer polling first for better Windows compatibility (threading mode has WebSocket issues)
const socket = io({ path: (window.APP_BASE_PATH || '') + '/socket.io', transports: ['polling', 'websocket'], upgrade: true, reconnection: true, forceNew: false });
window.socket = socket; // Make socket available globally
let currentPageIndex = 0; // Track current page index to stay in sync
let currentPage = null;
let quiz = null;
let participants = {};
let scores = {}; // Store scores from room file
let scaleContent = true; // Track if we should scale content to fit window
let lastVersion = -1;
let pendingOverlay = null;
let displayRenderId = 0;
let appearanceTimers = [];
let appearanceObservers = [];
let lastRenderedPage = -1;
let lastRenderedVersion = -1;
let lastRenderedElementKey = '';
let lastOverlayVisible = false;

function clearAppearanceWatchers() {
    appearanceTimers.forEach(function (timerId) {
        clearTimeout(timerId);
    });
    appearanceTimers = [];
    appearanceObservers.forEach(function (observer) {
        try { observer.disconnect(); } catch (e) {}
    });
    appearanceObservers = [];
}

function scheduleAppearance(callback, delay) {
    const renderId = displayRenderId;
    const timerId = setTimeout(function () {
        if (renderId !== displayRenderId) return;
        callback();
    }, delay);
    appearanceTimers.push(timerId);
    return timerId;
}

function watchAppearance(target, callback) {
    const renderId = displayRenderId;
    const observer = new MutationObserver(function (mutations) {
        if (renderId !== displayRenderId) return;
        callback(mutations);
    });
    observer.observe(target, { attributes: true, attributeFilter: ['style'] });
    appearanceObservers.push(observer);
    return observer;
}

function questionIdsForElement(element, elementId) {
    if (window.QuestionUtils && QuestionUtils.questionsForElement) {
        return QuestionUtils.questionsForElement(element, elementId || (element && element.id)).map(function (item) { return item.id; });
    }
    return (element && element.is_question) ? [elementId || element.id] : [];
}

function notifyQuestionsVisible(element, elementId) {
    questionIdsForElement(element, elementId).forEach(function (questionId) {
        notifyQuestionVisible(questionId);
        triggerStopwatchStart(questionId, 'on_appear');
    });
}

function revealQuestionIfNeeded(element) {
    if (element && element.is_question) {
        notifyQuestionsVisible(element, element.id);
    }
}

// Avatar utilities are now in avatar-utils.js (getAvatarEmoji function)

document.addEventListener('DOMContentLoaded', () => {
    // roomCode is declared in the template as const in global scope
    // Access it via window.roomCode to be explicit
    const currentRoomCode = window.roomCode;
    if (!currentRoomCode) {
        console.error('Room code not found');
        return;
    }
    
    // Enable audio playback by creating a user interaction context
    // This allows audio to play via socket events (autoplay policy workaround)
    let audioEnabled = false;
    const enableAudio = () => {
        if (!audioEnabled) {
            // Create a silent audio context to enable playback
            const silentAudio = document.createElement('audio');
            silentAudio.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
            silentAudio.volume = 0.01;
            silentAudio.play().then(() => {
                audioEnabled = true;
                if (window.MediaPlayer && window.MediaPlayer.unlock) {
                    window.MediaPlayer.unlock();
                }
                console.log('[Display] Audio playback enabled');
                silentAudio.pause();
                silentAudio.remove();
            }).catch(() => {
                // If silent audio fails, we'll need user interaction
                console.warn('[Display] Audio playback requires user interaction');
            });
        }
    };
    
    // Try to enable audio immediately on page load
    // This works in some browsers/situations where autoplay is allowed
    enableAudio();
    
    // Also enable audio on any user interaction with the display page (fallback)
    // This ensures audio works even if autoplay is blocked
    document.addEventListener('click', enableAudio, { once: true });
    document.addEventListener('touchstart', enableAudio, { once: true });
    document.addEventListener('keydown', enableAudio, { once: true });

    // Handle WebSocket errors and fallback to polling
    socket.on('connect_error', (error) => {
        console.warn('[Display] Connection error:', error);
        // If WebSocket fails, force polling only
        if (socket.io.opts.transports.includes('websocket')) {
            console.log('[Display] Falling back to polling transport');
            socket.io.opts.transports = ['polling'];
            socket.disconnect();
            socket.connect();
        }
    });

    socket.on('connect', () => {
        console.log('[Display] Socket connected via', socket.io.engine.transport.name);
        socket.emit('display_join', { room_code: currentRoomCode, snapshot: !!window.displaySnapshot });
    });

    socket.on('disconnect', (reason) => {
        console.warn('[Display] Socket disconnected:', reason);
    });

    // Unified handler for both display_state and page_changed
    function handlePageUpdate(data) {
        if (data.quiz) {
            quiz = data.quiz;
            // Expose quiz globally for MediaControlManager
            window.quiz = quiz;
        }
        // Always use server's page index to stay in sync
        if (data.current_page !== undefined) {
            currentPageIndex = data.current_page;
        } else if (data.page_index !== undefined) {
            currentPageIndex = data.page_index;
        }
        window.currentDisplayPageIndex = currentPageIndex;
        // Update participants and scores if provided
        if (data.participants) {
            participants = data.participants;
        }
        if (data.scores) {
            scores = data.scores;
        }
        if (data.version !== undefined) {
            lastVersion = data.version;
        }
        pendingOverlay = data.answer_overlay || null;
        lastOverlayVisible = !!(pendingOverlay && pendingOverlay.visible);
        const incomingElementKey = Object.keys((data.page && data.page.elements) || {}).sort().join('|');
        const alreadyRendered = document.getElementById('display-content')
            && document.getElementById('display-content').getAttribute('data-rendered') === 'true';
        const sameRender = data.page
            && currentPageIndex === lastRenderedPage
            && incomingElementKey === lastRenderedElementKey
            && alreadyRendered
            && !data.force_render;
        if (data.page && !sameRender) {
            renderPage(currentPageIndex, data.page);
            lastRenderedPage = currentPageIndex;
            lastRenderedElementKey = incomingElementKey;
            if (data.version !== undefined) {
                lastRenderedVersion = data.version;
            }
        } else if (data.version !== undefined) {
            lastRenderedVersion = data.version;
        }
        if (pendingOverlay && pendingOverlay.visible) {
            handleAnswerDisplayToggle(pendingOverlay);
        } else {
            handleAnswerDisplayToggle({ visible: false });
        }
    }

    socket.on('display_state', handlePageUpdate);
    socket.on('page_changed', handlePageUpdate);

    socket.on('element_control', (data) => {
        console.log('[Display] Received element_control event:', data);
        handleElementControl(data.element_id, data.action, data.play_control_id);
    });
    
    socket.on('element_appearance_control', (data) => {
        // Handle element appearance control (show/hide)
        const elementId = data.element_id;
        const visible = data.visible;
        if (data.version !== undefined) {
            lastVersion = data.version;
        }
        const element = document.getElementById(elementId);
        if (element) {
            element.style.display = visible ? 'block' : 'none';
            
            // Use the current page only. The same element id can exist on another page.
            if (visible && quiz && quiz.pages && quiz.pages[currentPageIndex]) {
                const elementProps = (quiz.pages[currentPageIndex].elements || {})[elementId];
                if (elementProps) {
                    if (elementProps.is_question) {
                        notifyQuestionsVisible(elementProps, elementId);
                    }
                    const mediaStartMethod = ((elementProps.media_config || {}).start_method) || 'control';
                    if (!window.displaySnapshot && mediaStartMethod === 'on_load'
                        && window.MediaControlManager && window.MediaControlManager.hasPlayControls(elementProps)) {
                        window.MediaControlManager.handleAutomaticPlayback(elementId, elementProps, Date.now());
                    }
                }
            }
        }
    });

    socket.on('quiz_ended', (data) => {
        renderFinalResults(data.final_rankings, currentPage, quiz);
    });

    socket.on('participant_joined', (data) => {
        participants[data.participant_id] = data;
        if (currentPage && currentPage.page_type === 'status_page') {
            updateStatusPage(scores);
        }
    });

    socket.on('score_updated', (data) => {
        if (data.scores) {
            scores = data.scores;
        }
        if (data.participants) {
            participants = data.participants;
        }
        if (data.version !== undefined) {
            lastVersion = data.version;
        }
        if (currentPage && currentPage.page_type === 'status_page') {
            updateStatusPage(scores);
        }
    });

    function pollRoomState() {
        const url = (window.APP_BASE_PATH || '') + '/api/rooms/' + encodeURIComponent(currentRoomCode) + '/state';
        fetch(url, { cache: 'no-store' })
            .then(function (res) {
                if (res.status === 404) {
                    showQuizNotRunning();
                    return null;
                }
                return res.ok ? res.json() : null;
            })
            .then(function (data) {
                if (!data) return;
                if (data.version === lastVersion && lastVersion >= 0) return;
                lastVersion = data.version;
                if (data.scores) scores = data.scores;
                if (data.participants) participants = data.participants;
                const overlayVisible = !!(data.answer_overlay && data.answer_overlay.visible);
                if (data.current_page !== undefined && data.current_page !== currentPageIndex) {
                    socket.emit('display_join', { room_code: currentRoomCode, snapshot: !!window.displaySnapshot });
                    return;
                }
                if (overlayVisible !== lastOverlayVisible || overlayVisible) {
                    socket.emit('display_join', { room_code: currentRoomCode, snapshot: !!window.displaySnapshot });
                    return;
                }
                if (data.visibility) {
                    Object.keys(data.visibility).forEach(function (elementId) {
                        const el = document.getElementById(elementId);
                        if (!el) return;
                        el.style.display = data.visibility[elementId] ? 'block' : 'none';
                    });
                }
                if (currentPage && currentPage.page_type === 'status_page') {
                    updateStatusPage(scores);
                }
            })
            .catch(function (err) {
                console.warn('[Display] State poll error:', err);
            });
    }
    setInterval(pollRoomState, 2500);

    socket.on('final_scores_finalized', (data) => {
        if (data.scores) {
            scores = data.scores;
        }
        if (data.final_rankings) {
            const content = document.getElementById('results-content');
            if (content) {
                populateFinalResults(content, data.final_rankings);
            } else if (currentPage && currentPage.page_type === 'result_page') {
                // If we're on results page but content doesn't exist yet, render it
                const container = document.getElementById('display-content');
                renderFinalResultsPage(container, currentPage, quiz);
                const newContent = document.getElementById('results-content');
                if (newContent) {
                    populateFinalResults(newContent, data.final_rankings);
                }
            }
        }
    });

    socket.on('error', (data) => {
        console.error('Socket error:', data);
        if (data && data.message) {
            // If it's a "not running" error, show the error page
            if (data.message.includes('not running') || data.message.includes('not found')) {
                showQuizNotRunning();
            } else {
                alert('Error: ' + data.message);
            }
        }
    });

    socket.on('quiz_not_running', (data) => {
        scaleContent = false; // Don't scale when quiz is not running
        showQuizNotRunning();
    });

    socket.on('answer_display_toggle', (data) => {
        handleAnswerDisplayToggle(data);
    });
});

// Helper function to notify server when a question becomes visible
function notifyQuestionVisible(elementId) {
    if (window.displaySnapshot) return;
    if (socket && window.roomCode && elementId) {
        socket.emit('question_visible', {
            room_code: window.roomCode,
            question_id: elementId
        });
    }
}

// Helper function to check and trigger stopwatch start for questions
function triggerStopwatchStart(elementId, triggerType, playControlId) {
    // triggerType: 'on_appear', 'on_play', 'on_end'
    if (window.displaySnapshot) return;
    if (!socket || !window.roomCode || !quiz || !quiz.pages) return;

    const emitIfMatch = function (questionId, config, element) {
        if (!config) return;
        if (config.question_type !== 'stopwatch' || (config.timer_start_method || 'user') !== triggerType) return;
        if (triggerType === 'on_play' && element && element.type === 'music_timer' && config.timer_play_control_id) {
            if (config.timer_play_control_id !== playControlId) return;
        }
        socket.emit('stopwatch_start_trigger', {
            room_code: window.roomCode,
            question_id: questionId,
            trigger_type: triggerType
        });
    };

    const questionsOnElement = function (page, parentId) {
        const element = page.elements && page.elements[parentId];
        if (!element) return null;
        if (window.QuestionUtils && QuestionUtils.questionsForElement) {
            return {
                element: element,
                questions: QuestionUtils.questionsForElement(element, parentId)
            };
        }
        if (element.is_question && element.question_config) {
            return {
                element: element,
                questions: [{ id: parentId, config: element.question_config }]
            };
        }
        return { element: element, questions: [] };
    };

    for (const page of quiz.pages) {
        const bundle = questionsOnElement(page, elementId);
        if (bundle) {
            bundle.questions.forEach(function (item) {
                emitIfMatch(item.id, item.config, bundle.element);
            });
            return;
        }
        if (window.QuestionUtils && QuestionUtils.findQuestionOnPage) {
            const record = QuestionUtils.findQuestionOnPage(page, elementId);
            if (record) {
                emitIfMatch(elementId, record.question, record.element);
                return;
            }
        }
    }
}
window.triggerStopwatchStart = triggerStopwatchStart;

// Function to calculate and apply scaling to fit content in viewport
function applyScalingToFit(container, canvasWidth, canvasHeight) {
    if (!scaleContent) {
        // Reset transform if scaling is disabled
        container.style.transform = 'none';
        container.style.transformOrigin = 'center center';
        return;
    }

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    
    // Calculate scale to fit both width and height
    const scaleX = viewportWidth / canvasWidth;
    const scaleY = viewportHeight / canvasHeight;
    const scale = Math.min(scaleX, scaleY);
    
    // Apply scaling
    container.style.transform = `scale(${scale})`;
    container.style.transformOrigin = 'center center';
}

// Handle window resize to recalculate scaling
let resizeTimeout;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
        if (currentPage && scaleContent) {
            const container = document.getElementById('display-content');
            const pageType = currentPage.page_type;
            
            // Scale all page types (regular, status, and result pages)
            let canvasWidth = 1920;
            let canvasHeight = 1080;
            if (currentPage && currentPage.views && currentPage.views.display && currentPage.views.display.view_config && currentPage.views.display.view_config.size) {
                canvasWidth = currentPage.views.display.view_config.size.width || 1920;
                canvasHeight = currentPage.views.display.view_config.size.height || 1080;
            }
            applyScalingToFit(container, canvasWidth, canvasHeight);
        }
    }, 100);
});

function renderPage(pageIndex, page) {
    const container = document.getElementById('display-content');
    if (window.MusicTimerPlayer && window.MusicTimerPlayer.clearHeldCounts && pageIndex !== lastRenderedPage) {
        window.MusicTimerPlayer.clearHeldCounts();
    }
    
    if (!page) {
        console.warn('No page provided to renderPage');
        container.innerHTML = '<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: white; font-size: 2rem;">Waiting for quiz to start...</div>';
        scaleContent = false;
        container.style.transform = 'none';
        return;
    }

    if (!quiz) {
        console.error('No quiz object available for rendering');
        container.innerHTML = '<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: red; font-size: 2rem;">Error: Quiz data not loaded</div>';
        scaleContent = false;
        container.style.transform = 'none';
        return;
    }

    currentPage = page;
    scaleContent = true; // Enable scaling when quiz is running
    displayRenderId += 1;
    clearAppearanceWatchers();
    if (window.MediaControlManager && window.MediaControlManager.cancelAutomaticPlayback) {
        window.MediaControlManager.cancelAutomaticPlayback();
    }
    if (window.MediaPlayer && window.MediaPlayer.stopAll) {
        window.MediaPlayer.stopAll();
    }
    if (window.CounterManager && window.CounterManager.stopAllCounters) {
        window.CounterManager.stopAllCounters();
    }
    container.removeAttribute('data-rendered');

    // Handle special page types
    const pageType = page.page_type;
    if (pageType === 'status_page') {
        renderStatusPage(container, page, quiz);
        // Apply scaling to fit viewport (same as regular pages)
        let canvasWidth = 1920;
        let canvasHeight = 1080;
        if (page && page.views && page.views.display && page.views.display.view_config && page.views.display.view_config.size) {
            canvasWidth = page.views.display.view_config.size.width || 1920;
            canvasHeight = page.views.display.view_config.size.height || 1080;
        }
        applyScalingToFit(container, canvasWidth, canvasHeight);
        container.setAttribute('data-rendered', 'true');
        return;
    }

    if (pageType === 'result_page') {
        renderFinalResultsPage(container, page, quiz);
        // Apply scaling to fit viewport (same as regular pages)
        let canvasWidth = 1920;
        let canvasHeight = 1080;
        if (page && page.views && page.views.display && page.views.display.view_config && page.views.display.view_config.size) {
            canvasWidth = page.views.display.view_config.size.width || 1920;
            canvasHeight = page.views.display.view_config.size.height || 1080;
        }
        applyScalingToFit(container, canvasWidth, canvasHeight);
        container.setAttribute('data-rendered', 'true');
        return;
    }

    // Render regular display page - match editor display view exactly
    container.innerHTML = '';
    
    // Get canvas dimensions from page view_config.size (new format)
    let canvasWidth = 1920;
    let canvasHeight = 1080;
    if (page && page.views && page.views.display && page.views.display.view_config && page.views.display.view_config.size) {
        canvasWidth = page.views.display.view_config.size.width || 1920;
        canvasHeight = page.views.display.view_config.size.height || 1080;
    }
    
    // Set container size to match canvas FIRST
    container.style.position = 'relative';
    container.style.width = `${canvasWidth}px`;
    container.style.height = `${canvasHeight}px`;
    container.style.minWidth = `${canvasWidth}px`;
    container.style.minHeight = `${canvasHeight}px`;
    container.style.maxWidth = 'none';
    container.style.maxHeight = 'none';
    container.style.overflow = 'hidden';
    container.style.margin = '0';
    container.style.display = 'block';
    
    // Set background using shared utility function
    // NO hardcoded fallbacks - only use what's in the saved quiz
    if (window.BackgroundUtils && window.BackgroundUtils.applyBackground) {
        window.BackgroundUtils.applyBackground(container, page, quiz, 'display');
    } else {
        console.error('BackgroundUtils not available');
    }
    
        // Render elements - only display view elements (matching editor)
        // Use helper function to get elements from new format
        let displayElements = [];
        if (Editor && Editor.QuizStructure && Editor.QuizStructure.getViewElements) {
            displayElements = Editor.QuizStructure.getViewElements(page, 'display');
        } else {
            console.error('Editor.QuizStructure.getViewElements not available');
        }
        
        // Filter out non-display elements
        displayElements = displayElements.filter(el => {
            const elType = el.type || el.media_type;
            return elType !== 'navigation_control' && 
                   elType !== 'audio_control' &&
                   elType !== 'music_timer_control' && 
                   elType !== 'answer_input' && 
                   elType !== 'answer_display';
        });
        
        if (displayElements.length > 0) {
        if (!RuntimeRenderer || !RuntimeRenderer.ElementRenderer || !RuntimeRenderer.ElementRenderer.renderElement) {
            console.error('RuntimeRenderer not available!', RuntimeRenderer);
            container.innerHTML = '<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: red; font-size: 2rem;">Error: Renderer not loaded</div>';
            return;
        }
        
        // Handle appearance modes and initial visibility
        const pageStartTime = Date.now();
        
        // Build orderedElements: use appearance_order from globals
        let orderedElements;
        let appearanceOrder = [];
        
        // Use helper function to get globals
        if (Editor && Editor.QuizStructure && Editor.QuizStructure.getPageGlobals) {
            const globals = Editor.QuizStructure.getPageGlobals(page);
            appearanceOrder = globals.appearance_order || [];
        } else {
            console.error('Editor.QuizStructure.getPageGlobals not available');
        }
        if (appearanceOrder && appearanceOrder.length > 0) {
            // Use appearance_order, but also include any elements not in the order
            const orderedIds = appearanceOrder;
            const ordered = orderedIds
                .map(id => displayElements.find(el => el.id === id))
                .filter(el => el);
            
            // Add any displayElements not in appearance_order
            const orderedIdsSet = new Set(orderedIds);
            const missing = displayElements.filter(el => !orderedIdsSet.has(el.id));
            orderedElements = [...ordered, ...missing];
        } else {
            // No appearance_order, use all displayElements in their natural order
            orderedElements = displayElements;
        }
        
        orderedElements.forEach((element, index) => {
            try {
                // Get full element data from page.elements to access media_config
                // CRITICAL: Preserve x, y, width, height from element (from display view config)
                // The element from getViewElements() already has the correct coordinates from display view config
                // We must NOT let top-level properties from page.elements override these view-specific coordinates
                let elementData = element;
                if (page.elements && page.elements[element.id]) {
                    const pageElement = page.elements[element.id];
                    
                    // CRITICAL: Get coordinates from display view config directly as fallback
                    // First try from element (from getViewElements), then from display view config, then default
                    let displayConfig = null;
                    if (page.views && page.views.display && page.views.display.local_element_configs && 
                        page.views.display.local_element_configs[element.id]) {
                        displayConfig = page.views.display.local_element_configs[element.id].config || {};
                    }
                    
                    // Extract and preserve coordinates - prioritize element (from getViewElements), then display config, then defaults
                    const preservedCoords = {
                        x: (element.x !== undefined && element.x !== null) ? element.x : 
                           (displayConfig && displayConfig.x !== undefined && displayConfig.x !== null) ? displayConfig.x : 0,
                        y: (element.y !== undefined && element.y !== null) ? element.y : 
                           (displayConfig && displayConfig.y !== undefined && displayConfig.y !== null) ? displayConfig.y : 0,
                        width: (element.width !== undefined && element.width !== null) ? element.width : 
                               (displayConfig && displayConfig.width !== undefined && displayConfig.width !== null) ? displayConfig.width : 100,
                        height: (element.height !== undefined && element.height !== null) ? element.height : 
                                (displayConfig && displayConfig.height !== undefined && displayConfig.height !== null) ? displayConfig.height : 100,
                        rotation: (element.rotation !== undefined && element.rotation !== null) ? element.rotation : 
                                  (displayConfig && displayConfig.rotation !== undefined && displayConfig.rotation !== null) ? displayConfig.rotation : 0
                    };
                    
                    // Remove coordinate properties from pageElement to prevent them from overriding
                    const { x, y, width, height, rotation, ...pageElementWithoutCoords } = pageElement;
                    
                    // Merge: element (has correct coords) -> pageElementWithoutCoords (has media_config, etc.) -> preservedCoords (ensures coords win)
                    elementData = { 
                        ...element, 
                        ...pageElementWithoutCoords, 
                        ...preservedCoords  // Final spread ensures coordinates from display view config are used
                    };
                    
                    // Debug log for coordinate preservation
                    if (element.id === 'element-1767202169147') {
                        console.log('[Display] Audio element coordinate preservation:', {
                            elementId: element.id,
                            fromGetViewElements: { x: element.x, y: element.y, width: element.width, height: element.height },
                            fromDisplayConfig: displayConfig ? { x: displayConfig.x, y: displayConfig.y, width: displayConfig.width, height: displayConfig.height } : 'not found',
                            fromPageElements: { x: pageElement.x, y: pageElement.y, width: pageElement.width, height: pageElement.height },
                            preserved: preservedCoords,
                            final: { x: elementData.x, y: elementData.y, width: elementData.width, height: elementData.height }
                        });
                    }
                }
                
                const el = RuntimeRenderer.ElementRenderer.renderElement(container, elementData, {
                    mode: 'display'
                });
                
                if (!el) {
                    console.error(`Failed to render element ${index}:`, element);
                    return;
                }
                
                // Handle automatic media playback if this is a media element
                const mediaHidden = element.visible === false || elementData.appearance_visible === false;
                const mediaStartMethod = ((elementData.media_config || {}).start_method) || 'control';
                if (!window.displaySnapshot && window.MediaControlManager && window.MediaControlManager.hasPlayControls(elementData)
                    && !(mediaHidden && mediaStartMethod === 'on_load')) {
                    // Handle automatic playback based on media_config
                    window.MediaControlManager.handleAutomaticPlayback(element.id, elementData, pageStartTime);
                }
                
                // Check if element has visible: false set explicitly
                if (element.visible === false) {
                    el.style.display = 'none';
                    return;
                }
                
                // Handle initial visibility based on live room state first, then appearance mode
                const appearanceMode = element.appearance_mode || elementData.appearance_mode || 'on_load';
                const liveVisible = (elementData.appearance_visible !== undefined)
                    ? elementData.appearance_visible
                    : element.appearance_visible;
                
                if (liveVisible === true) {
                    element.appearance_visible = true;
                    if (el) {
                        el.style.display = 'block';
                        if (element.is_question || elementData.is_question) {
                            notifyQuestionsVisible(elementData.is_question ? elementData : element, element.id);
                        }
                    }
                } else if (appearanceMode === 'control' || liveVisible === false && appearanceMode !== 'global_delay' && appearanceMode !== 'local_delay' && appearanceMode !== 'after_previous') {
                    if (el) {
                        el.style.display = 'none';
                        element.appearance_visible = false;
                    }
                } else if (appearanceMode === 'global_delay') {
                    // Global delay: show after X seconds
                    const delay = (element.appearance_delay || 0) * 1000;
                    if (el) {
                        el.style.display = 'none';
                    }
                    scheduleAppearance(() => {
                        if (el) {
                            el.style.display = 'block';
                            element.appearance_visible = true;
                            // Notify control page to update toggle
                            if (!window.displaySnapshot && socket && window.roomCode) {
                                socket.emit('element_appearance_changed', {
                                    room_code: window.roomCode,
                                    element_id: element.id,
                                    visible: true
                                });
                            }
                            revealQuestionIfNeeded(element);
                        }
                    }, delay);
                } else if (appearanceMode === 'after_previous' && index > 0) {
                    // After previous: show when previous element appears
                    if (el) {
                        el.style.display = 'none';
                    }
                    // This will be handled by watching the previous element
                } else if (appearanceMode === 'local_delay' && index > 0) {
                    // Local delay: show X seconds after previous element
                    if (el) {
                        el.style.display = 'none';
                    }
                    // This will be handled by watching the previous element
                } else {
                    // On load: show immediately
                    element.appearance_visible = true;
                    if (el) {
                        el.style.display = 'block';
                        // If this is a question, notify server
                        if (element.is_question) {
                            notifyQuestionsVisible(element, element.id);
                        }
                    }
                }
            } catch (error) {
                console.error(`Error rendering element ${index}:`, error, element);
            }
        });
        
        // Handle "after_previous" and "local_delay" modes by watching previous elements
        orderedElements.forEach((element, index) => {
            if (index === 0) return;
            
            const appearanceMode = element.appearance_mode || 'on_load';
            const el = document.getElementById(element.id);
            
            if (appearanceMode === 'after_previous') {
                // Watch previous element
                const prevElement = orderedElements[index - 1];
                const prevEl = document.getElementById(prevElement.id);
                if (prevEl && el) {
                    // Use MutationObserver to watch for display changes
                    watchAppearance(prevEl, () => {
                        if (prevEl.style.display === 'block' && el.style.display === 'none') {
                            el.style.display = 'block';
                            element.appearance_visible = true;
                            // Notify control page
                            if (!window.displaySnapshot && socket) {
                                socket.emit('element_appearance_changed', {
                                    room_code: window.roomCode,
                                    element_id: element.id,
                                    visible: true
                                });
                            }
                            revealQuestionIfNeeded(element);
                        }
                    });
                }
            } else if (appearanceMode === 'local_delay') {
                // Watch previous element and show after delay
                const prevElement = orderedElements[index - 1];
                const prevEl = document.getElementById(prevElement.id);
                const delay = (element.appearance_delay || 0) * 1000;
                
                if (prevEl && el) {
                    // Function to show element after delay
                    const showAfterDelay = () => {
                        if (el && el.style.display === 'none') {
                            scheduleAppearance(() => {
                                if (el) {
                                    el.style.display = 'block';
                                    element.appearance_visible = true;
                                    // Notify control page
                                    if (!window.displaySnapshot && socket && window.roomCode) {
                                        socket.emit('element_appearance_changed', {
                                            room_code: window.roomCode,
                                            element_id: element.id,
                                            visible: true
                                        });
                                    }
                                    revealQuestionIfNeeded(element);
                                }
                            }, delay);
                        }
                    };
                    
                    // Check initial state - if previous element is already visible, trigger immediately
                    if (prevEl.style.display === 'block' || prevEl.style.display === '') {
                        showAfterDelay();
                    }
                    
                    // Watch for changes to previous element's visibility
                    watchAppearance(prevEl, () => {
                        if (prevEl.style.display === 'block' && el.style.display === 'none') {
                            showAfterDelay();
                        }
                    });
                }
            }
        });
        
        // After rendering, check for any questions that are already visible (on_load mode)
        // and notify server for timing
        orderedElements.forEach((element) => {
            if (element.is_question) {
                const el = document.getElementById(element.id);
                if (el && el.style.display !== 'none' && element.appearance_visible) {
                    questionIdsForElement(element, element.id).forEach(function (questionId) {
                        notifyQuestionVisible(questionId);
                    });
                }
            }
        });
    } else {
        console.warn('Page has no elements array');
    }
    
    // Apply scaling to fit viewport
    applyScalingToFit(container, canvasWidth, canvasHeight);

    reportDisplayMediaReady(page);
    if (window.MusicTimerPlayer && window.MusicTimerPlayer.restoreHeldCounts) {
        window.MusicTimerPlayer.restoreHeldCounts();
    }
    container.setAttribute('data-rendered', 'true');
    
    // Room code display in bottom left (positioned relative to viewport, not scaled content)
    const roomCodeEl = document.getElementById('room-code-display');
    if (roomCodeEl) {
        roomCodeEl.textContent = window.roomCode || '';
        roomCodeEl.style.position = 'fixed'; // Use fixed positioning so it's not affected by scaling
        roomCodeEl.style.bottom = '20px';
        roomCodeEl.style.left = '20px';
        roomCodeEl.style.zIndex = '10000';
        roomCodeEl.style.padding = '0.5rem 1rem';
        roomCodeEl.style.background = 'rgba(0, 0, 0, 0.5)';
        roomCodeEl.style.color = 'white';
        roomCodeEl.style.borderRadius = '4px';
        roomCodeEl.style.fontSize = '1.2rem';
        roomCodeEl.style.fontWeight = 'bold';
    }
}

function findElementData(elementId) {
    if (!quiz || !quiz.pages) return null;
    for (let i = 0; i < quiz.pages.length; i++) {
        const page = quiz.pages[i];
        if (page.elements && page.elements[elementId]) {
            return Object.assign({ id: elementId }, page.elements[elementId]);
        }
    }
    return null;
}

function reportDisplayMediaReady(page) {
    const pageIndex = typeof currentPageIndex === 'number' ? currentPageIndex : 0;
    const finish = function () { resumePlayingMedia(page); };
    if (!page || !page.elements || !window.MediaPlayer || !window.MediaPlayer.whenPlayable) {
        if (window.MediaPlayer && window.MediaPlayer.preloadPage) {
            window.MediaPlayer.preloadPage(page).then(finish);
        } else {
            finish();
        }
        return;
    }
    const jobs = [];
    Object.keys(page.elements).forEach(function (elementId) {
        const elementData = Object.assign({ id: elementId }, page.elements[elementId]);
        if (!window.MediaPlayer.isTrackedMedia(elementData)) return;
        if (!window.displaySnapshot && socket && window.roomCode) {
            socket.emit('media_load_state', {
                room_code: window.roomCode,
                element_id: elementId,
                ready: false,
                page_index: pageIndex
            });
        }
        jobs.push(window.MediaPlayer.whenPlayable(elementId, elementData, function (percent) {
            if (currentPageIndex !== pageIndex) return;
            if (!window.displaySnapshot && socket && window.roomCode) {
                socket.emit('media_load_state', {
                    room_code: window.roomCode,
                    element_id: elementId,
                    ready: false,
                    percent: percent,
                    page_index: pageIndex
                });
            }
        }).then(function () {
            if (currentPageIndex !== pageIndex) return;
            if (!window.displaySnapshot && socket && window.roomCode) {
                socket.emit('media_load_state', {
                    room_code: window.roomCode,
                    element_id: elementId,
                    ready: true,
                    page_index: pageIndex
                });
            }
        }).catch(function (err) {
            console.warn('[Display] Media not ready:', elementId, err);
        }));
    });
    Promise.all(jobs).then(finish);
}

function notifyMediaEnded(elementId) {
    if (!window.displaySnapshot && socket && window.roomCode) {
        socket.emit('media_finished', {
            room_code: window.roomCode,
            element_id: elementId
        });
    }
    const qElement = findElementData(elementId);
    if (qElement && qElement.is_question) {
        triggerStopwatchStart(elementId, 'on_end');
    }
    if (window.MediaControlManager && window.MediaControlManager.notifyMediaFinished) {
        window.MediaControlManager.notifyMediaFinished(elementId);
    }
}

function onDisplayMediaStarted(elementId, playControlId) {
    if (!window.displaySnapshot && socket && window.roomCode) {
        socket.emit('media_started', {
            room_code: window.roomCode,
            element_id: elementId
        });
    }
    if (window.MediaControlManager && window.MediaControlManager.notifyMediaStarted) {
        window.MediaControlManager.notifyMediaStarted(elementId);
    }
    triggerStopwatchStart(elementId, 'on_play', playControlId);
}

function playDisplayMedia(elementId) {
    const elementData = findElementData(elementId) || { id: elementId };
    const volume = (elementData.properties && elementData.properties.volume !== undefined)
        ? parseFloat(elementData.properties.volume)
        : 1.0;
    const loop = elementData.loop === true;
    const startPlayback = function () {
        if (window.MediaPlayer && window.MediaPlayer.play) {
            return window.MediaPlayer.play(elementId, elementData, {
                volume: volume,
                loop: loop,
                onEnded: notifyMediaEnded,
                onStarted: function () {
                    onDisplayMediaStarted(elementId);
                }
            });
        }
        const media = document.getElementById('audio-' + elementId) ||
            document.getElementById('video-' + elementId) ||
            (document.getElementById(elementId) && (
                document.getElementById(elementId).querySelector('audio') ||
                document.getElementById(elementId).querySelector('video')
            ));
        if (!media) {
            return Promise.reject(new Error('MediaPlayer unavailable'));
        }
        return media.play().then(function () {
            onDisplayMediaStarted(elementId);
        });
    };
    startPlayback().catch(function (err) {
        console.error('[Display] Media play failed:', err);
    });
}

function resumePlayingMedia(page) {
    if (window.displaySnapshot) return;
    if (!page || !page.elements) return;
    Object.keys(page.elements).forEach(function (elementId) {
        const elementData = page.elements[elementId];
        if (elementData && elementData.media_playing && elementData.type !== 'music_timer') {
            playDisplayMedia(elementId);
        }
    });
}

function handleElementControl(elementId, action, playControlId) {
    // elementId from socket is the exact key from JSON (e.g., "element-1767163527725")
    // The runtime renderer uses element.id directly as the container ID (no prefix)
    console.log('[handleElementControl] Called with elementId:', elementId, 'action:', action);
    const element = document.getElementById(elementId);
    
    if (!element) {
        console.warn('[handleElementControl] Element container not found. elementId:', elementId);
        // Log all element IDs in display-content for debugging
        const container = document.getElementById('display-content');
        if (container) {
            const allElements = container.querySelectorAll('[id]');
            console.log('[handleElementControl] Available element containers:', Array.from(allElements).map(el => el.id));
            console.log('[handleElementControl] Looking for element with ID:', elementId);
        }
        return;
    }
    
    console.log('[handleElementControl] Found element container:', element, 'action:', action);
    
    // Use elementId directly for looking up element data in page.elements
    const baseId = elementId;

    switch (action) {
        case 'show':
            element.style.display = 'block';
            // If this is a question, notify server for timing
            if (quiz && quiz.pages) {
                quiz.pages.forEach(page => {
                    if (page.elements) {
                        // Get element from new format
                        const el = page.elements && page.elements[elementId] ? {
                            id: elementId,
                            ...page.elements[elementId]
                        } : null;
                        if (el && el.is_question) {
                            notifyQuestionVisible(elementId);
                            triggerStopwatchStart(elementId, 'on_appear');
                        }
                        const shown = page.elements[elementId];
                        const mediaStartMethod = ((shown && shown.media_config) || {}).start_method || 'control';
                        if (!window.displaySnapshot && shown && mediaStartMethod === 'on_load'
                            && window.MediaControlManager && window.MediaControlManager.hasPlayControls(shown)) {
                            window.MediaControlManager.handleAutomaticPlayback(elementId, shown, Date.now());
                        }
                    }
                });
            }
            break;
        case 'hide':
            element.style.display = 'none';
            break;
        case 'play':
            const timerData = findElementData(baseId);
            if (timerData && timerData.type === 'music_timer' && window.MusicTimerPlayer) {
                window.MusicTimerPlayer.play(baseId, timerData, playControlId, {
                    onStarted: function (_id, controlId) { onDisplayMediaStarted(baseId, controlId || playControlId); },
                    onEnded: function () { notifyMediaEnded(baseId); },
                    onStopped: function () { notifyMediaEnded(baseId); }
                }).catch(function (err) {
                    console.error('[Display] Music Timer play failed:', err);
                });
                break;
            }
            const counterText = element.querySelector(`#counter-text-${baseId}`);
            if (counterText && window.CounterManager) {
                const elementData = findElementData(baseId);
                if (elementData && elementData.properties) {
                    window.CounterManager.startCounter(baseId, elementData.properties, (id, value, displayText) => {
                        const textEl = document.querySelector(`#counter-text-${id}`);
                        if (textEl) {
                            textEl.textContent = displayText;
                        }
                    }, (id) => {
                        notifyMediaEnded(id);
                    });
                }
            } else {
                playDisplayMedia(baseId);
            }
            break;
        case 'pause':
            const pauseData = findElementData(baseId);
            if (pauseData && pauseData.type === 'music_timer' && window.MusicTimerPlayer) {
                window.MusicTimerPlayer.stop(baseId, false);
                notifyMediaEnded(baseId);
                break;
            }
            if (window.CounterManager && window.CounterManager.isCounterRunning && window.CounterManager.isCounterRunning(baseId)) {
                window.CounterManager.stopCounter(baseId);
            } else if (window.MediaPlayer && window.MediaPlayer.pause) {
                window.MediaPlayer.pause(baseId);
            } else {
                const audio2 = element.querySelector('audio') || document.getElementById(`audio-${baseId}`);
                const video2 = element.querySelector('video') || document.getElementById(`video-${baseId}`);
                if (audio2) audio2.pause();
                if (video2) video2.pause();
            }
            break;
    }
}

function renderStatusPage(container, page, quiz) {
    container.innerHTML = '';
    
    // Get canvas dimensions from page view_config.size (new format) - same as regular pages
    let canvasWidth = 1920;
    let canvasHeight = 1080;
    if (page && page.views && page.views.display && page.views.display.view_config && page.views.display.view_config.size) {
        canvasWidth = page.views.display.view_config.size.width || 1920;
        canvasHeight = page.views.display.view_config.size.height || 1080;
    }
    
    // Set container size to match canvas FIRST (like regular pages)
    container.style.position = 'relative';
    container.style.width = `${canvasWidth}px`;
    container.style.height = `${canvasHeight}px`;
    container.style.minWidth = `${canvasWidth}px`;
    container.style.minHeight = `${canvasHeight}px`;
    container.style.maxWidth = 'none';
    container.style.maxHeight = 'none';
    container.style.overflow = 'hidden';
    container.style.margin = '0';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.alignItems = 'center';
    container.style.justifyContent = 'flex-start';
    container.style.color = 'white';
    container.style.padding = '2rem';
    
    // Set background using shared utility function
    // NO hardcoded fallbacks - only use what's in the saved quiz
    if (window.BackgroundUtils && window.BackgroundUtils.applyBackground) {
        window.BackgroundUtils.applyBackground(container, page, quiz, 'display');
    } else {
        console.error('BackgroundUtils not available');
    }
    
    const title = document.createElement('h1');
    title.textContent = 'Current Rankings';
    title.style.cssText = 'font-size: 3rem; margin-bottom: 2rem; text-align: center;';
    container.appendChild(title);
    
    const content = document.createElement('div');
    content.id = 'rankings-content';
    content.style.cssText = 'width: 100%; max-width: 1200px;';
    container.appendChild(content);
    
    // Populate status page with current scores
    updateStatusPage(scores);
}

function updateStatusPage(currentScores) {
    const content = document.getElementById('rankings-content');
    if (!content) return;

    // Use provided scores or fall back to stored scores
    const scoresToUse = currentScores || scores;

    // Get participants with scores - if scores aren't available yet, show all participants with 0
    const allParticipantIds = Object.keys(participants || {});
    const rankings = allParticipantIds.map(id => ({
        id,
        name: participants[id]?.name || 'Unknown',
        avatar: participants[id]?.avatar,
        score: scoresToUse[id] || 0
    })).sort((a, b) => b.score - a.score);

    // Top 3 podium
    const top3 = rankings.slice(0, 3);
    const rest = rankings.slice(3);

    const podium = document.createElement('div');
    podium.style.cssText = 'display: flex; align-items: flex-end; justify-content: center; gap: 2rem; margin: 2rem 0;';
    
    top3.forEach((p, i) => {
        const place = document.createElement('div');
        place.style.cssText = 'text-align: center;';
        place.style.order = i === 0 ? '2' : i === 1 ? '1' : '3';
        
        const avatar = document.createElement('div');
        avatar.textContent = getAvatarEmoji(p.avatar) || '👤';
        avatar.style.cssText = 'width: 100px; height: 100px; border-radius: 50%; border: 4px solid gold; margin: 0 auto 1rem; display: flex; align-items: center; justify-content: center; font-size: 3rem; background: rgba(255,255,255,0.2);';
        place.appendChild(avatar);
        
        const name = document.createElement('div');
        name.textContent = p.name;
        name.style.cssText = 'font-size: 1.5rem; font-weight: bold; margin-bottom: 0.5rem;';
        place.appendChild(name);
        
        const score = document.createElement('div');
        score.textContent = `${p.score} points`;
        score.style.cssText = 'font-size: 1.2rem;';
        place.appendChild(score);
        
        podium.appendChild(place);
    });
    
    content.innerHTML = '';
    content.appendChild(podium);

    if (rest.length > 0) {
        const rankingsList = document.createElement('div');
        rankingsList.style.cssText = 'width: 100%; max-width: 800px; margin: 2rem auto 0;';
        
        rest.forEach((p, i) => {
            const item = document.createElement('div');
            item.style.cssText = 'display: flex; align-items: center; padding: 1rem; background: rgba(255,255,255,0.1); margin: 0.5rem 0; border-radius: 8px;';
            
            const avatar = document.createElement('div');
            avatar.textContent = getAvatarEmoji(p.avatar) || '👤';
            avatar.style.cssText = 'width: 50px; height: 50px; border-radius: 50%; margin-right: 1rem; display: flex; align-items: center; justify-content: center; font-size: 1.5rem; background: rgba(255,255,255,0.2);';
            item.appendChild(avatar);
            
            const info = document.createElement('div');
            info.style.cssText = 'flex: 1;';
            
            const name = document.createElement('div');
            name.textContent = p.name;
            name.style.cssText = 'font-size: 1.2rem; font-weight: bold;';
            info.appendChild(name);
            
            const score = document.createElement('div');
            score.textContent = `${p.score} points - Rank ${i + 4}`;
            score.style.cssText = 'font-size: 1rem; opacity: 0.8;';
            info.appendChild(score);
            
            item.appendChild(info);
            rankingsList.appendChild(item);
        });
        
        content.appendChild(rankingsList);
    }
}

function renderFinalResultsPage(container, page, quiz) {
    container.innerHTML = '';
    
    // Get canvas dimensions from page view_config.size (new format) - same as regular pages
    let canvasWidth = 1920;
    let canvasHeight = 1080;
    if (page && page.views && page.views.display && page.views.display.view_config && page.views.display.view_config.size) {
        canvasWidth = page.views.display.view_config.size.width || 1920;
        canvasHeight = page.views.display.view_config.size.height || 1080;
    }
    
    // Set container size to match canvas FIRST (like regular pages)
    container.style.position = 'relative';
    container.style.width = `${canvasWidth}px`;
    container.style.height = `${canvasHeight}px`;
    container.style.minWidth = `${canvasWidth}px`;
    container.style.minHeight = `${canvasHeight}px`;
    container.style.maxWidth = 'none';
    container.style.maxHeight = 'none';
    container.style.overflow = 'hidden';
    container.style.margin = '0';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.alignItems = 'center';
    container.style.justifyContent = 'flex-start';
    container.style.color = 'white';
    container.style.padding = '2rem';
    
    // Set background using shared utility function
    // NO hardcoded fallbacks - only use what's in the saved quiz
    if (window.BackgroundUtils && window.BackgroundUtils.applyBackground) {
        window.BackgroundUtils.applyBackground(container, page, quiz, 'display');
    } else {
        console.error('BackgroundUtils not available');
    }
    
    const title = document.createElement('h1');
    title.innerHTML = '🎉 Quiz Complete! 🎉';
    title.style.cssText = 'font-size: 3rem; margin-bottom: 2rem; text-align: center;';
    container.appendChild(title);
    
    const content = document.createElement('div');
    content.id = 'results-content';
    content.style.cssText = 'width: 100%; max-width: 1200px;';
    container.appendChild(content);
}

function showQuizNotRunning() {
    const container = document.getElementById('display-content');
    if (!container) return;
    
    container.innerHTML = '';
    container.style.cssText = 'width: 100%; height: 100vh; display: flex; align-items: center; justify-content: center; background: transparent;';
    container.style.transform = 'none'; // Reset transform when quiz is not running
    
    const errorDiv = document.createElement('div');
    errorDiv.style.cssText = 'background: white; border-radius: 16px; padding: 3rem; max-width: 600px; width: 90%; text-align: center; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.2);';
    
    const icon = document.createElement('div');
    icon.textContent = '🔍';
    icon.style.cssText = 'font-size: 5rem; margin-bottom: 1.5rem;';
    errorDiv.appendChild(icon);
    
    const title = document.createElement('h1');
    title.textContent = 'Quiz Not Found';
    title.style.cssText = 'font-size: 2rem; font-weight: bold; color: #333; margin-bottom: 1rem;';
    errorDiv.appendChild(title);
    
    const message = document.createElement('p');
    message.textContent = 'No quiz is currently running with this code. The quiz may have ended, or the code may be incorrect.';
    message.style.cssText = 'font-size: 1.2rem; color: #666; margin-bottom: 1rem; line-height: 1.6;';
    errorDiv.appendChild(message);
    
    const roomCodeEl = document.createElement('div');
    roomCodeEl.textContent = window.roomCode || 'Unknown';
    roomCodeEl.style.cssText = 'font-size: 1.5rem; font-weight: bold; color: #667eea; margin: 1rem 0; padding: 0.5rem; background: #f5f5f5; border-radius: 8px; font-family: "Courier New", monospace;';
    errorDiv.appendChild(roomCodeEl);
    
    const backButton = document.createElement('a');
    backButton.href = (window.APP_BASE_PATH || '') + '/';
    backButton.textContent = 'Go to Home';
    backButton.style.cssText = 'display: inline-block; padding: 1rem 2rem; background: #667eea; color: white; text-decoration: none; border-radius: 8px; font-size: 1.1rem; font-weight: 500; margin-top: 1rem;';
    errorDiv.appendChild(backButton);
    
    container.appendChild(errorDiv);
}

function renderFinalResults(rankings, page, quiz) {
    const container = document.getElementById('display-content');
    const content = document.getElementById('results-content');
    
    if (!content) {
        renderFinalResultsPage(container, page, quiz);
        const newContent = document.getElementById('results-content');
        if (newContent) {
            populateFinalResults(newContent, rankings);
        }
    } else {
        populateFinalResults(content, rankings);
    }
}

function populateFinalResults(content, rankings) {
    content.innerHTML = '';
    
    if (rankings.length === 0) return;
    
    // Main container with flex layout: champion/podium on left, rankings list on right
    const mainContainer = document.createElement('div');
    mainContainer.style.cssText = 'display: flex; gap: 3rem; align-items: flex-start; width: 100%; max-width: 1400px; margin: 0 auto;';
    
    // Left side: Winner section and Top 3 podium
    const leftSection = document.createElement('div');
    leftSection.style.cssText = 'flex: 1; min-width: 0;';
    
    // Winner section (takes most space)
    const winner = rankings[0];
    const winnerSection = document.createElement('div');
    winnerSection.style.cssText = 'text-align: center; margin-bottom: 2rem;';
    
    const winnerEmoji = document.createElement('div');
    winnerEmoji.textContent = '🏆';
    winnerEmoji.style.cssText = 'font-size: 8rem; margin-bottom: 1rem;';
    winnerSection.appendChild(winnerEmoji);
    
    const winnerAvatar = document.createElement('div');
    winnerAvatar.textContent = getAvatarEmoji(winner.avatar) || '👤';
    winnerAvatar.style.cssText = 'width: 150px; height: 150px; border-radius: 50%; border: 6px solid gold; margin: 0 auto 1rem; display: flex; align-items: center; justify-content: center; font-size: 5rem; background: rgba(255,255,255,0.2);';
    winnerSection.appendChild(winnerAvatar);
    
    const winnerName = document.createElement('div');
    winnerName.textContent = winner.name || 'Winner';
    winnerName.style.cssText = 'font-size: 2.5rem; font-weight: bold; margin-bottom: 0.5rem;';
    winnerSection.appendChild(winnerName);
    
    const winnerTitle = document.createElement('div');
    winnerTitle.innerHTML = '🏆 CHAMPION 🏆';
    winnerTitle.style.cssText = 'font-size: 1.8rem;';
    winnerSection.appendChild(winnerTitle);
    
    leftSection.appendChild(winnerSection);
    
    // Top 3 podium
    const podium = document.createElement('div');
    podium.style.cssText = 'display: flex; align-items: flex-end; justify-content: center; gap: 2rem;';
    
    rankings.slice(0, 3).forEach((p, i) => {
        const place = document.createElement('div');
        place.style.cssText = 'text-align: center;';
        place.style.order = i === 0 ? '2' : i === 1 ? '1' : '3';
        
        const avatar = document.createElement('div');
        avatar.textContent = getAvatarEmoji(p.avatar) || '👤';
        avatar.style.cssText = 'width: 100px; height: 100px; border-radius: 50%; border: 4px solid gold; margin: 0 auto 1rem; display: flex; align-items: center; justify-content: center; font-size: 3rem; background: rgba(255,255,255,0.2);';
        place.appendChild(avatar);
        
        const name = document.createElement('div');
        name.textContent = p.name;
        name.style.cssText = 'font-size: 1.5rem; font-weight: bold; margin-bottom: 0.5rem;';
        place.appendChild(name);
        
        const score = document.createElement('div');
        score.textContent = `${p.score} points`;
        score.style.cssText = 'font-size: 1.2rem;';
        place.appendChild(score);
        
        podium.appendChild(place);
    });
    
    leftSection.appendChild(podium);
    mainContainer.appendChild(leftSection);
    
    // Right side: Rest of rankings
    if (rankings.length > 3) {
        const rightSection = document.createElement('div');
        rightSection.style.cssText = 'flex: 1; min-width: 400px; max-height: 80vh; overflow-y: auto;';
        
        const rankingsTitle = document.createElement('h3');
        rankingsTitle.textContent = 'All Rankings';
        rankingsTitle.style.cssText = 'font-size: 1.8rem; font-weight: bold; margin-bottom: 1rem; text-align: center;';
        rightSection.appendChild(rankingsTitle);
        
        const rankingsList = document.createElement('div');
        rankingsList.style.cssText = 'width: 100%;';
        
        rankings.slice(3).forEach((p) => {
            const item = document.createElement('div');
            item.style.cssText = 'display: flex; align-items: center; padding: 1rem; background: rgba(255,255,255,0.1); margin: 0.5rem 0; border-radius: 8px;';
            
            const avatar = document.createElement('div');
            avatar.textContent = getAvatarEmoji(p.avatar) || '👤';
            avatar.style.cssText = 'width: 50px; height: 50px; border-radius: 50%; margin-right: 1rem; display: flex; align-items: center; justify-content: center; font-size: 1.5rem; background: rgba(255,255,255,0.2); flex-shrink: 0;';
            item.appendChild(avatar);
            
            const info = document.createElement('div');
            info.style.cssText = 'flex: 1; min-width: 0;';
            
            const name = document.createElement('div');
            name.textContent = p.name;
            name.style.cssText = 'font-size: 1.2rem; font-weight: bold; margin-bottom: 0.25rem;';
            info.appendChild(name);
            
            const score = document.createElement('div');
            score.textContent = `${p.score} points - Rank ${p.rank}`;
            score.style.cssText = 'font-size: 1rem; opacity: 0.8;';
            info.appendChild(score);
            
            item.appendChild(info);
            rankingsList.appendChild(item);
        });
        
        rightSection.appendChild(rankingsList);
        mainContainer.appendChild(rightSection);
    }
    
    content.appendChild(mainContainer);
}

function wantsShowOnMainImage(data) {
    if (!data) return false;
    if (data.showOnMainImage) return true;
    if (data.answerVisibility && data.answerVisibility.showOnMainImage) return true;
    if (data.answer_overlay && data.answer_overlay.answerVisibility && data.answer_overlay.answerVisibility.showOnMainImage) return true;
    return false;
}

function clearMainImageClickMarks() {
    document.querySelectorAll('.main-image-click-mark').forEach(function (mark) {
        mark.remove();
    });
    document.querySelectorAll('[data-main-image-click-host]').forEach(function (host) {
        if (host.dataset.mainImageOverflow !== undefined) {
            host.style.overflow = host.dataset.mainImageOverflow;
            delete host.dataset.mainImageOverflow;
        }
        host.removeAttribute('data-main-image-click-host');
        host.removeAttribute('data-main-image-click-ready');
    });
}

function renderMainImageClickMarks(data) {
    const questionId = data.question_id;
    const host = questionId ? document.getElementById(questionId) : null;
    const img = host ? host.querySelector('img') : null;
    if (!host || !img) {
        return false;
    }

    const Common = window.QuestionTypes ? QuestionTypes.Common : null;
    const answers = data.answers || {};
    const participants = data.participants || {};
    const answerVisibility = data.answerVisibility || {};
    const visibleParticipantIds = answerVisibility.visibleParticipantIds || [];
    const controlAnswerVisible = !!answerVisibility.controlAnswerVisible;
    const correctAnswer = data.correctAnswer;

    host.dataset.mainImageClickHost = 'true';
    if (host.dataset.mainImageOverflow === undefined) {
        host.dataset.mainImageOverflow = host.style.overflow || '';
    }
    host.style.overflow = 'visible';
    if (!host.style.position) {
        host.style.position = 'absolute';
    }

    const drawMarks = function () {
        host.querySelectorAll('.main-image-click-mark').forEach(function (mark) {
            mark.remove();
        });

        const rect = img.getBoundingClientRect();
        const radiusPx = Math.min(rect.width, rect.height) * 0.1;
        const visibleParticipantIdsSet = new Set(visibleParticipantIds || []);
        const allParticipantIds = Object.keys(participants || {});
        const participantIndexMap = {};
        allParticipantIds.forEach(function (pid, idx) {
            participantIndexMap[pid] = idx;
        });

        Object.entries(answers || {}).forEach(function (entry) {
            const participantId = entry[0];
            const answerData = entry[1];
            if (!visibleParticipantIdsSet.has(participantId)) return;
            if (!answerData || !answerData.answer || typeof answerData.answer !== 'object') return;
            if (answerData.answer.x === undefined || answerData.answer.y === undefined) return;

            const colorIndex = participantIndexMap[participantId] !== undefined ? participantIndexMap[participantId] : 0;
            const color = Common ? Common.getParticipantColor(colorIndex) : '#FF0000';
            const mark = document.createElement('div');
            mark.className = 'main-image-click-mark';
            mark.style.cssText = 'position: absolute; width: ' + (radiusPx * 2) + 'px; height: ' + (radiusPx * 2) + 'px; border-radius: 50%; border: 3px solid ' + color + '; background: ' + (Common ? Common.hexToRgba(color, 0.2) : 'rgba(255,0,0,0.2)') + '; left: ' + answerData.answer.x + '%; top: ' + answerData.answer.y + '%; transform: translate(-50%, -50%); pointer-events: none; box-shadow: 0 0 8px ' + color + '80; z-index: 5;';
            mark.title = (participants[participantId] && participants[participantId].name ? participants[participantId].name : 'Participant');
            host.appendChild(mark);
        });

        if (controlAnswerVisible && correctAnswer && typeof correctAnswer === 'object' &&
            correctAnswer.x !== undefined && correctAnswer.y !== undefined) {
            const controlMark = document.createElement('div');
            controlMark.className = 'main-image-click-mark control-answer-highlight';
            controlMark.style.cssText = 'position: absolute; width: ' + (radiusPx * 2) + 'px; height: ' + (radiusPx * 2) + 'px; border-radius: 50%; border: 4px solid #2196F3; background: rgba(33, 150, 243, 0.3); left: ' + correctAnswer.x + '%; top: ' + correctAnswer.y + '%; transform: translate(-50%, -50%); pointer-events: none; box-shadow: 0 0 12px #2196F3; z-index: 10;';
            controlMark.title = 'Correct Answer';
            host.appendChild(controlMark);
        }

        host.setAttribute('data-main-image-click-ready', 'true');
    };

    if (img.complete && img.naturalWidth) {
        drawMarks();
    } else {
        img.addEventListener('load', drawMarks, { once: true });
    }
    return true;
}

function handleAnswerDisplayToggle(data) {
    const visible = data.visible;
    const questionId = data.question_id;
    
    // Remove existing overlay if any
    let overlay = document.getElementById('answer-display-overlay');
    if (overlay) {
        overlay.remove();
    }
    clearMainImageClickMarks();
    
    if (!visible) {
        return; // Just hide if toggle is off
    }

    const answerType = data.answerType || 'text';
    if (answerType === 'image_click' && wantsShowOnMainImage(data) && renderMainImageClickMarks(data)) {
        return;
    }
    
    // Create overlay
    overlay = document.createElement('div');
    overlay.id = 'answer-display-overlay';
    overlay.style.cssText = 'position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0, 0, 0, 0.7); z-index: 100000; display: flex; align-items: center; justify-content: center;';
    
    // Create content container (75% of screen)
    const contentContainer = document.createElement('div');
    contentContainer.style.cssText = 'width: 75vw; height: 75vh; background: white; border-radius: 16px; padding: 2rem; overflow-y: auto; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3); position: relative;';
    
    // Close button
    const closeBtn = document.createElement('button');
    closeBtn.textContent = '×';
    closeBtn.style.cssText = 'position: absolute; top: 1rem; right: 1rem; width: 40px; height: 40px; border: none; background: #f0f0f0; border-radius: 50%; font-size: 2rem; cursor: pointer; line-height: 1; color: #666;';
    closeBtn.onclick = () => {
        overlay.remove();
    };
    contentContainer.appendChild(closeBtn);
    
    // Render answers based on answer type
    const questionTitle = data.questionTitle || 'Question';
    const answers = data.answers || {};
    const participants = data.participants || {};
    
    // Title
    const title = document.createElement('h2');
    title.textContent = questionTitle;
    title.style.cssText = 'font-size: 2rem; color: #2196F3; margin-bottom: 1.5rem; padding-right: 3rem;';
    contentContainer.appendChild(title);
    
    // Get visibility state and correct answer
    const answerVisibility = data.answerVisibility || {};
    const visibleParticipantIds = answerVisibility.visibleParticipantIds || [];
    const controlAnswerVisible = answerVisibility.controlAnswerVisible || false;
    const correctAnswer = data.correctAnswer;
    
    // Render answers based on type
    if (answerType === 'image_click') {
        renderImageClickAnswersDisplay(contentContainer, answers, participants, data.imageSrc, visibleParticipantIds, controlAnswerVisible, correctAnswer);
    } else if (answerType === 'draw') {
        renderDrawAnswersDisplay(contentContainer, answers, participants, visibleParticipantIds, controlAnswerVisible, correctAnswer, answerVisibility);
    } else {
        renderTextAnswersDisplay(contentContainer, answers, participants, answerType, visibleParticipantIds, controlAnswerVisible, correctAnswer, !!data.anonymous);
    }
    
    overlay.appendChild(contentContainer);
    overlay.setAttribute('data-overlay-ready', 'true');
    document.body.appendChild(overlay);
}

function renderTextAnswersDisplay(container, answers, participants, answerType, visibleParticipantIds, controlAnswerVisible, correctAnswer, anonymous) {
    const answersList = document.createElement('div');
    answersList.style.cssText = 'display: flex; flex-direction: column; gap: 1rem;';
    
    const allParticipantIds = Object.keys(participants || {});
    // Filter to only show visible participant answers
    const visibleParticipantIdsSet = new Set(visibleParticipantIds || []);
    const submittedAnswers = allParticipantIds.filter(pid => 
        answers[pid] && 
        answers[pid].answer !== undefined && 
        visibleParticipantIdsSet.has(pid)
    );
    
    const hasAnswers = submittedAnswers.length > 0 || (controlAnswerVisible && correctAnswer !== null && correctAnswer !== undefined && correctAnswer !== '');
    
    if (!hasAnswers) {
        const noAnswers = document.createElement('div');
        noAnswers.style.cssText = 'color: #666; font-style: italic; padding: 2rem; text-align: center; font-size: 1.2rem;';
        noAnswers.textContent = 'No answers to display';
        answersList.appendChild(noAnswers);
    } else {
        submittedAnswers.forEach((participantId, index) => {
            const answerData = answers[participantId];
            const participant = participants[participantId] || {};
            
            const answerRow = document.createElement('div');
            answerRow.style.cssText = 'display: flex; align-items: flex-start; gap: 1rem; padding: 1.5rem; background: #f5f5f5; border-radius: 8px; border-left: 4px solid #2196F3;';
            
            if (anonymous) {
                const number = document.createElement('div');
                number.textContent = String(index + 1);
                number.style.cssText = 'font-size: 1.4rem; font-weight: bold; width: 48px; height: 48px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: white; border-radius: 50%; color: #2196F3;';
                answerRow.appendChild(number);
            } else {
                // Avatar
                const avatar = document.createElement('div');
                avatar.textContent = window.getAvatarEmoji ? window.getAvatarEmoji(participant.avatar) : '👤';
                avatar.style.cssText = 'font-size: 2rem; width: 60px; height: 60px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: white; border-radius: 50%;';
                answerRow.appendChild(avatar);
            }
            
            // Name and answer
            const info = document.createElement('div');
            info.style.cssText = 'flex: 1;';
            
            if (!anonymous) {
                const name = document.createElement('div');
                name.textContent = participant.name || 'Unknown';
                name.style.cssText = 'font-weight: bold; font-size: 1.3rem; color: #333; margin-bottom: 0.5rem;';
                info.appendChild(name);
            }
            
            const answerText = document.createElement('div');
            answerText.style.cssText = anonymous
                ? 'font-size: 1.4rem; color: #333; line-height: 1.6;'
                : 'font-size: 1.1rem; color: #666; line-height: 1.6;';
            if (answerData && answerData.answer !== undefined) {
                answerText.textContent = String(answerData.answer || '');
            } else {
                answerText.textContent = 'No answer';
                answerText.style.color = '#999';
            }
            info.appendChild(answerText);
            
            answerRow.appendChild(info);
            answersList.appendChild(answerRow);
        });
        
        // Add control answer if visible
        if (controlAnswerVisible && correctAnswer !== null && correctAnswer !== undefined && correctAnswer !== '') {
            const controlAnswerRow = document.createElement('div');
            controlAnswerRow.style.cssText = 'display: flex; align-items: flex-start; gap: 1rem; padding: 1.5rem; background: #f0f7ff; border-radius: 8px; border-left: 4px solid #2196F3;';
            
            // Control answer indicator
            const controlIndicator = document.createElement('div');
            controlIndicator.textContent = '✓';
            controlIndicator.style.cssText = 'font-size: 2rem; width: 60px; height: 60px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: #2196F3; border-radius: 50%; color: white; font-weight: bold;';
            controlAnswerRow.appendChild(controlIndicator);
            
            // Label and answer
            const info = document.createElement('div');
            info.style.cssText = 'flex: 1;';
            
            const name = document.createElement('div');
            name.textContent = 'Correct Answer';
            name.style.cssText = 'font-weight: bold; font-size: 1.3rem; color: #333; margin-bottom: 0.5rem;';
            info.appendChild(name);
            
            const answerText = document.createElement('div');
            answerText.style.cssText = 'font-size: 1.1rem; color: #666; line-height: 1.6;';
            answerText.textContent = String(correctAnswer || '');
            info.appendChild(answerText);
            
            controlAnswerRow.appendChild(info);
            answersList.appendChild(controlAnswerRow);
        }
    }
    
    container.appendChild(answersList);
}

function resolveDrawPictureSrc(value) {
    if (!value) return '';
    if (typeof value === 'object') {
        value = value.url || value.media_url || (value.filename ? '/api/media/serve/' + value.filename : '');
    }
    value = String(value || '');
    if (!value) return '';
    if (window.UrlUtils && window.UrlUtils.normalizeMediaUrl) {
        return window.UrlUtils.normalizeMediaUrl(value);
    }
    if (window.appUrl && value.charAt(0) === '/') {
        return window.appUrl(value);
    }
    return value;
}

function makeDrawPictureCard(src, label, borderColor) {
    const card = document.createElement('div');
    card.style.cssText = 'display: flex; flex-direction: column; align-items: center; gap: 0.5rem; min-width: 0;';
    if (label) {
        const caption = document.createElement('div');
        caption.textContent = label;
        caption.style.cssText = 'font-size: 1.1rem; font-weight: 600; color: #333;';
        card.appendChild(caption);
    }
    const img = document.createElement('img');
    img.src = src;
    img.alt = label || 'Drawing';
    img.style.cssText = 'max-width: 100%; max-height: 100%; object-fit: contain; border: 3px solid ' + (borderColor || '#2196F3') + '; border-radius: 8px; background: white;';
    card.appendChild(img);
    return card;
}

function renderDrawAnswersDisplay(container, answers, participants, visibleParticipantIds, controlAnswerVisible, correctAnswer, answerVisibility) {
    const showAllDrawings = !!(answerVisibility && answerVisibility.showAllDrawings);
    const correctSrc = controlAnswerVisible ? resolveDrawPictureSrc(correctAnswer) : '';
    const submitted = Object.keys(participants || {}).filter(function (pid) {
        return answers[pid] && answers[pid].answer;
    });

    const stage = document.createElement('div');
    stage.style.cssText = 'display: flex; flex-direction: column; gap: 1rem; height: calc(100% - 4.5rem); min-height: 0;';

    if (showAllDrawings) {
        const grid = document.createElement('div');
        grid.style.cssText = 'display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; overflow: auto; flex: 1; min-height: 0;';
        submitted.forEach(function (participantId) {
            const participant = participants[participantId] || {};
            grid.appendChild(makeDrawPictureCard(String(answers[participantId].answer), participant.name || 'Participant', '#2196F3'));
        });
        if (correctSrc) {
            grid.appendChild(makeDrawPictureCard(correctSrc, 'Correct', '#00AA00'));
        }
        if (!submitted.length && !correctSrc) {
            const empty = document.createElement('div');
            empty.textContent = 'No drawings to display';
            empty.style.cssText = 'color: #666; font-style: italic; padding: 2rem; text-align: center;';
            grid.appendChild(empty);
        }
        stage.appendChild(grid);
    } else {
        const visibleId = (visibleParticipantIds || []).find(function (pid) {
            return answers[pid] && answers[pid].answer;
        });
        const drawingSrc = visibleId ? String(answers[visibleId].answer) : '';
        const drawingLabel = visibleId && participants[visibleId] ? (participants[visibleId].name || 'Participant') : '';

        if (drawingSrc && correctSrc) {
            const row = document.createElement('div');
            row.style.cssText = 'display: flex; gap: 1.5rem; align-items: stretch; justify-content: center; flex: 1; min-height: 0;';
            const left = makeDrawPictureCard(drawingSrc, drawingLabel, '#2196F3');
            const right = makeDrawPictureCard(correctSrc, 'Correct', '#00AA00');
            left.style.flex = '1';
            right.style.flex = '1';
            row.appendChild(left);
            row.appendChild(right);
            stage.appendChild(row);
        } else if (drawingSrc) {
            const single = makeDrawPictureCard(drawingSrc, drawingLabel, '#2196F3');
            single.style.flex = '1';
            single.style.minHeight = '0';
            stage.appendChild(single);
        } else if (correctSrc) {
            const single = makeDrawPictureCard(correctSrc, 'Correct', '#00AA00');
            single.style.flex = '1';
            stage.appendChild(single);
        } else {
            const empty = document.createElement('div');
            empty.textContent = 'No drawings to display';
            empty.style.cssText = 'color: #666; font-style: italic; padding: 2rem; text-align: center;';
            stage.appendChild(empty);
        }
    }

    container.appendChild(stage);
}

function renderImageClickAnswersDisplay(container, answers, participants, imageSrc, visibleParticipantIds, controlAnswerVisible, correctAnswer) {
    const Common = QuestionTypes ? QuestionTypes.Common : null;
    
    // Image container
    const imageContainer = document.createElement('div');
    imageContainer.style.cssText = 'position: relative; margin-bottom: 2rem; border: 2px solid #ddd; border-radius: 8px; overflow: auto; background: #f0f0f0; min-height: 300px; max-height: 400px; display: flex; justify-content: center; align-items: flex-start; padding: 1rem;';
    
    if (imageSrc) {
        const imageWrapper = document.createElement('div');
        imageWrapper.style.cssText = 'position: relative; display: inline-block; max-width: 100%;';
        
        const img = document.createElement('img');
        let normalizedSrc = imageSrc.startsWith('/') || imageSrc.startsWith('http') ? imageSrc : '/api/media/serve/' + imageSrc;
        // Normalize URL to prevent mixed content errors (HTTP -> HTTPS or absolute -> relative)
        img.src = (window.UrlUtils && window.UrlUtils.normalizeMediaUrl) ? 
            window.UrlUtils.normalizeMediaUrl(normalizedSrc) : normalizedSrc;
        img.style.cssText = 'width: 100%; height: auto; display: block; max-width: 800px; object-fit: contain;';
        
        // Function to update highlights
        const updateHighlights = () => {
            const existingHighlights = imageWrapper.querySelectorAll('.click-highlight');
            existingHighlights.forEach(h => h.remove());
            
            const rect = img.getBoundingClientRect();
            const imgWidth = rect.width;
            const imgHeight = rect.height;
            const minDim = Math.min(imgWidth, imgHeight);
            const radiusPx = minDim * 0.1;
            
            const visibleParticipantIdsSet = new Set(visibleParticipantIds || []);
            const allParticipantIds = Object.keys(participants || {});
            const participantIndexMap = {};
            allParticipantIds.forEach((pid, idx) => {
                participantIndexMap[pid] = idx;
            });
            
            // Show highlights only for visible participant answers
            Object.entries(answers || {}).forEach(([participantId, answerData]) => {
                if (visibleParticipantIdsSet.has(participantId) &&
                    answerData && answerData.answer && typeof answerData.answer === 'object' && 
                    answerData.answer.x !== undefined && answerData.answer.y !== undefined) {
                    const highlight = document.createElement('div');
                    highlight.className = 'click-highlight';
                    const colorIndex = participantIndexMap[participantId] !== undefined ? participantIndexMap[participantId] : 0;
                    const color = Common ? Common.getParticipantColor(colorIndex) : '#FF0000';
                    
                    const leftPercent = answerData.answer.x;
                    const topPercent = answerData.answer.y;
                    
                    highlight.style.cssText = `position: absolute; width: ${radiusPx * 2}px; height: ${radiusPx * 2}px; border-radius: 50%; border: 3px solid ${color}; background: ${Common ? Common.hexToRgba(color, 0.2) : 'rgba(255,0,0,0.2)'}; left: ${leftPercent}%; top: ${topPercent}%; transform: translate(-50%, -50%); pointer-events: none; box-shadow: 0 0 8px ${color}80;`;
                    highlight.title = `${participants[participantId]?.name || 'Participant'}: (${leftPercent.toFixed(1)}%, ${topPercent.toFixed(1)}%)`;
                    imageWrapper.appendChild(highlight);
                }
            });
            
            // Show control answer highlight if visible
            if (controlAnswerVisible && correctAnswer && typeof correctAnswer === 'object' && 
                correctAnswer.x !== undefined && correctAnswer.y !== undefined) {
                const controlHighlight = document.createElement('div');
                controlHighlight.className = 'click-highlight control-answer-highlight';
                const color = '#2196F3'; // Blue for control answer
                
                const leftPercent = correctAnswer.x;
                const topPercent = correctAnswer.y;
                
                controlHighlight.style.cssText = `position: absolute; width: ${radiusPx * 2}px; height: ${radiusPx * 2}px; border-radius: 50%; border: 4px solid ${color}; background: rgba(33, 150, 243, 0.3); left: ${leftPercent}%; top: ${topPercent}%; transform: translate(-50%, -50%); pointer-events: none; box-shadow: 0 0 12px ${color}; z-index: 10;`;
                controlHighlight.title = `Correct Answer: (${leftPercent.toFixed(1)}%, ${topPercent.toFixed(1)}%)`;
                imageWrapper.appendChild(controlHighlight);
            }
        };
        
        img.onload = updateHighlights;
        if (img.complete) {
            img.onload();
        }
        
        imageWrapper.appendChild(img);
        imageContainer.appendChild(imageWrapper);
    } else {
        const placeholder = document.createElement('div');
        placeholder.style.cssText = 'width: 100%; height: 300px; background: #f0f0f0; display: flex; align-items: center; justify-content: center; color: #999; font-size: 1.2rem;';
        placeholder.textContent = 'Image not available';
        imageContainer.appendChild(placeholder);
    }
    
    container.appendChild(imageContainer);
    
    // Answers list below image
    const answersList = document.createElement('div');
    answersList.style.cssText = 'display: flex; flex-direction: column; gap: 1rem;';
    
    const visibleParticipantIdsSet = new Set(visibleParticipantIds || []);
    const allParticipantIds = Object.keys(participants || {});
    // Filter to only show visible participant answers
    const submittedAnswers = allParticipantIds.filter(pid => 
        answers[pid] && 
        answers[pid].answer !== undefined && 
        visibleParticipantIdsSet.has(pid)
    );
    
    const hasAnswers = submittedAnswers.length > 0 || (controlAnswerVisible && correctAnswer !== null && correctAnswer !== undefined && correctAnswer !== '');
    
    if (!hasAnswers) {
        const noAnswers = document.createElement('div');
        noAnswers.style.cssText = 'color: #666; font-style: italic; padding: 2rem; text-align: center; font-size: 1.2rem;';
        noAnswers.textContent = 'No answers to display';
        answersList.appendChild(noAnswers);
    } else {
        const participantIndexMap = {};
        allParticipantIds.forEach((pid, idx) => {
            participantIndexMap[pid] = idx;
        });
        
        submittedAnswers.forEach(participantId => {
            const answerData = answers[participantId];
            const participant = participants[participantId] || {};
            const colorIndex = participantIndexMap[participantId] !== undefined ? participantIndexMap[participantId] : 0;
            const color = Common ? Common.getParticipantColor(colorIndex) : '#FF0000';
            
            const answerRow = document.createElement('div');
            answerRow.style.cssText = 'display: flex; align-items: center; gap: 1rem; padding: 1rem; background: #f5f5f5; border-radius: 8px; border-left: 4px solid ' + color + ';';
            
            // Color dot
            const colorDot = document.createElement('div');
            colorDot.style.cssText = `width: 30px; height: 30px; border-radius: 50%; background: ${color}; border: 2px solid ${color}; flex-shrink: 0;`;
            answerRow.appendChild(colorDot);
            
            // Name
            const name = document.createElement('div');
            name.textContent = participant.name || 'Unknown';
            name.style.cssText = 'font-weight: 500; font-size: 1.1rem; flex: 1;';
            answerRow.appendChild(name);
            
            answersList.appendChild(answerRow);
        });
        
        // Add control answer row if visible
        if (controlAnswerVisible && correctAnswer !== null && correctAnswer !== undefined && correctAnswer !== '') {
            const controlAnswerRow = document.createElement('div');
            controlAnswerRow.style.cssText = 'display: flex; align-items: center; gap: 1rem; padding: 1rem; background: #f0f7ff; border-radius: 8px; border-left: 4px solid #2196F3;';
            
            // Control answer indicator dot
            const controlDot = document.createElement('div');
            controlDot.style.cssText = 'width: 30px; height: 30px; border-radius: 50%; background: #2196F3; border: 2px solid #2196F3; flex-shrink: 0;';
            controlAnswerRow.appendChild(controlDot);
            
            // Name
            const name = document.createElement('div');
            name.textContent = 'Correct Answer';
            name.style.cssText = 'font-weight: 500; font-size: 1.1rem; flex: 1;';
            controlAnswerRow.appendChild(name);
            
            // Answer display (coordinates)
            if (typeof correctAnswer === 'object' && correctAnswer.x !== undefined && correctAnswer.y !== undefined) {
                const answerText = document.createElement('div');
                answerText.textContent = `(${correctAnswer.x.toFixed(1)}%, ${correctAnswer.y.toFixed(1)}%)`;
                answerText.style.cssText = 'font-size: 1rem; color: #666;';
                controlAnswerRow.appendChild(answerText);
            }
            
            answersList.appendChild(controlAnswerRow);
        }
    }
    
    container.appendChild(answersList);
}