// Quiz editor - Main file that coordinates editor modules
let currentQuiz = {
    name: '',
    pages: [],
    background_color: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
    background_image: null,
    view_settings: {
        display: { zoom: 100 },
        participant: { zoom: 100 },
        control: { zoom: 100 }
    }
};
let currentPageIndex = 0;
let selectedElement = null;
let currentView = 'display'; // 'display', 'participant', or 'control'
if (typeof Editor === 'undefined') {
    window.Editor = {};
}

// Helper functions to get/set view-specific settings
// Canvas size comes from page.views[view].view_config.size (single source of truth)
// Zoom is stored in view_settings (editor UI state only)
function getViewSettings(view) {
    // Initialize view_settings for zoom (editor UI state only)
    if (!currentQuiz.view_settings) {
        currentQuiz.view_settings = {
            display: { zoom: 100 },
            participant: { zoom: 100 },
            control: { zoom: 100 }
        };
    }
    if (!currentQuiz.view_settings[view]) {
        currentQuiz.view_settings[view] = { zoom: 100 };
    }
    
    const readCanvasSize = () => {
        const page = currentQuiz.pages[currentPageIndex];
        let canvasWidth = 1920;
        let canvasHeight = 1080;
        if (page && page.views && page.views[view] && page.views[view].view_config && page.views[view].view_config.size) {
            canvasWidth = page.views[view].view_config.size.width || 1920;
            canvasHeight = page.views[view].view_config.size.height || 1080;
        }
        return { canvasWidth, canvasHeight };
    };

    // Live settings object: zoom and canvas size writes persist to the real store.
    // Callers such as zoom and canvas-resize mutate this object and expect those writes to stick.
    return {
        get canvas_width() {
            return readCanvasSize().canvasWidth;
        },
        set canvas_width(value) {
            setCanvasSize(view, value, this.canvas_height);
        },
        get canvas_height() {
            return readCanvasSize().canvasHeight;
        },
        set canvas_height(value) {
            setCanvasSize(view, this.canvas_width, value);
        },
        get zoom() {
            return currentQuiz.view_settings[view].zoom || 100;
        },
        set zoom(value) {
            const numeric = Number(value);
            currentQuiz.view_settings[view].zoom = Number.isFinite(numeric) ? numeric : 100;
        }
    };
}

function getCurrentViewSettings() {
    return getViewSettings(currentView);
}

// Helper to get/set canvas size for current page and view
function getCanvasSize(view) {
    const page = currentQuiz.pages[currentPageIndex];
    if (!page) return { width: 1920, height: 1080 };
    
    if (page.views && page.views[view] && page.views[view].view_config && page.views[view].view_config.size) {
        return {
            width: page.views[view].view_config.size.width || 1920,
            height: page.views[view].view_config.size.height || 1080
        };
    }
    return { width: 1920, height: 1080 };
}

function setCanvasSize(view, width, height) {
    const page = currentQuiz.pages[currentPageIndex];
    if (!page) return;
    
    // Ensure page is in new format
    if (Editor.QuizStructure && Editor.QuizStructure.ensurePageNewFormat) {
        Editor.QuizStructure.ensurePageNewFormat(page);
    }
    
    // Ensure views structure exists
    if (!page.views) {
        page.views = {
            display: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
            participant: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
            control: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} }
        };
    }
    
    if (!page.views[view]) {
        page.views[view] = {
            view_config: {
                background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } },
                size: { width: 1920, height: 1080 }
            },
            local_element_configs: {}
        };
    }
    
    if (!page.views[view].view_config) {
        page.views[view].view_config = {
            background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } },
            size: { width: 1920, height: 1080 }
        };
    }
    
    if (!page.views[view].view_config.size) {
        page.views[view].view_config.size = { width: 1920, height: 1080 };
    }
    
    // Set the canvas size in the page's view_config.size (single source of truth)
    page.views[view].view_config.size.width = parseInt(width) || 1920;
    page.views[view].view_config.size.height = parseInt(height) || 1080;
}

// Helper functions that bridge to modules
function debounce(func, wait) {
    return Editor.Utils.debounce(func, wait);
}

// Cookie helper functions
function setCookie(name, value, days = 365) {
    const expires = new Date();
    expires.setTime(expires.getTime() + (days * 24 * 60 * 60 * 1000));
    document.cookie = `${name}=${value};expires=${expires.toUTCString()};path=/`;
}

function getCookie(name) {
    const nameEQ = name + "=";
    const ca = document.cookie.split(';');
    for (let i = 0; i < ca.length; i++) {
        let c = ca[i];
        while (c.charAt(0) === ' ') c = c.substring(1, c.length);
        if (c.indexOf(nameEQ) === 0) return c.substring(nameEQ.length, c.length);
    }
    return null;
}

function deleteCookie(name) {
    document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 UTC;path=/;`;
}

// Helper function to get quiz ID (used globally)
function getQuizIdGlobal() {
    const urlParams = new URLSearchParams(window.location.search);
    const quizId = urlParams.get('quiz');
    return currentQuiz.id || quizId || urlParams.get('quiz');
}

// Helper function to save current page index to cookie (global scope)
function savePageIndexToCookie() {
    const currentQuizId = getQuizIdGlobal();
    if (currentQuizId && currentQuiz && currentQuiz.pages && currentPageIndex >= 0 && currentPageIndex < currentQuiz.pages.length) {
        setCookie(`editor_page_index_${currentQuizId}`, currentPageIndex.toString());
        return true;
    }
    return false;
}

function readDomLayout(elementId) {
    const dom = document.getElementById(elementId);
    if (!dom) return null;
    const width = parseFloat(dom.style.width);
    const height = parseFloat(dom.style.height);
    const x = parseFloat(dom.style.left);
    const y = parseFloat(dom.style.top);
    const transform = dom.style.transform || '';
    const rotateMatch = transform.match(/rotate\((-?\d+(?:\.\d+)?)deg\)/);
    return {
        x: Number.isFinite(x) ? x : null,
        y: Number.isFinite(y) ? y : null,
        width: Number.isFinite(width) && width > 0 ? width : null,
        height: Number.isFinite(height) && height > 0 ? height : null,
        rotation: rotateMatch ? (parseFloat(rotateMatch[1]) || 0) : null
    };
}

function writeLayoutToConfig(config, layout) {
    if (!config || !layout) return;
    if (layout.x !== null) config.x = layout.x;
    if (layout.y !== null) config.y = layout.y;
    if (layout.width !== null) config.width = layout.width;
    if (layout.height !== null) config.height = layout.height;
    if (layout.rotation !== null) config.rotation = layout.rotation;
}

function configForViewElement(page, viewName, element) {
    if (!page || !element) return null;
    if (!page.views) page.views = {};
    if (!page.views[viewName]) {
        page.views[viewName] = { view_config: {}, local_element_configs: {} };
    }
    const view = page.views[viewName];
    if (element.type === 'appearance_control') {
        if (!view.appearance_control_modal) view.appearance_control_modal = {};
        return view.appearance_control_modal;
    }
    if (!view.local_element_configs) view.local_element_configs = {};
    const ownerId = element.parent_id || element.id;
    if (!view.local_element_configs[ownerId]) {
        view.local_element_configs[ownerId] = { config: {} };
    }
    const localConfig = view.local_element_configs[ownerId];
    if (element.type === 'answer_input') {
        if (window.QuestionUtils && QuestionUtils.childLayoutConfig) {
            return QuestionUtils.childLayoutConfig(view, element, 'answer_input_config', true);
        }
        if (!localConfig.answer_input_config) localConfig.answer_input_config = {};
        return localConfig.answer_input_config;
    }
    if (element.type === 'answer_display') {
        if (window.QuestionUtils && QuestionUtils.childLayoutConfig) {
            return QuestionUtils.childLayoutConfig(view, element, 'answer_display_config', true);
        }
        if (!localConfig.answer_display_config) localConfig.answer_display_config = {};
        return localConfig.answer_display_config;
    }
    if (element.type === 'audio_control' || element.type === 'music_timer_control') {
        if (!localConfig.control_config) localConfig.control_config = {};
        return localConfig.control_config;
    }
    if (!localConfig.config) localConfig.config = {};
    return localConfig.config;
}

function applyLayoutToElement(element, layout) {
    if (!element || !layout) return;
    if (layout.x !== null) element.x = layout.x;
    if (layout.y !== null) element.y = layout.y;
    if (layout.width !== null) element.width = layout.width;
    if (layout.height !== null) element.height = layout.height;
    if (layout.rotation !== null) element.rotation = layout.rotation;
}

// Copy the live canvas and any in-progress property edits into the quiz JSON.
// Redraws and saves must read this flushed state, never a stale panel or canvas.
function flushLiveEditorState(pageIndex, viewName) {
    if (!currentQuiz || !currentQuiz.pages) return;
    const renderer = Editor.CanvasRenderer || {};
    const flushPageIndex = pageIndex !== undefined && pageIndex !== null
        ? pageIndex
        : (renderer._renderedPageIndex !== undefined && renderer._renderedPageIndex !== null
            ? renderer._renderedPageIndex
            : currentPageIndex);
    const flushView = viewName || renderer._renderedView || currentView;
    const page = currentQuiz.pages[flushPageIndex];
    if (!page) return;

    if (Editor.PropertiesPanel && Editor.PropertiesPanel.persistLiveEdits) {
        Editor.PropertiesPanel.persistLiveEdits(flushPageIndex);
    }

    if (!Editor.QuizStructure || !Editor.QuizStructure.getViewElements) return;
    const viewElements = Editor.QuizStructure.getViewElements(page, flushView) || [];
    viewElements.forEach(element => {
        const layout = readDomLayout(element.id);
        if (!layout) return;
        const config = configForViewElement(page, flushView, element);
        writeLayoutToConfig(config, layout);
        if (selectedElement && selectedElement.id === element.id) {
            applyLayoutToElement(selectedElement, layout);
        }
    });
}

Editor.flushLiveEditorState = flushLiveEditorState;
Editor.autosaveQuiz = function() {
    return autosaveQuiz();
};

async function autosaveQuiz() {
    flushLiveEditorState();
    const name = document.getElementById('quiz-name').value.trim();
    await Editor.QuizStorage.autosaveQuiz(currentQuiz, name);
}

// Force save - recreates the save file from scratch
async function forceSaveQuiz() {
    flushLiveEditorState();
    const name = document.getElementById('quiz-name').value.trim();
    if (!name || !name.trim()) {
        alert('Please enter a quiz name before saving.');
        return;
    }
    
    // Ensure quiz is in new format and fully normalized
    if (Editor.QuizStructure && Editor.QuizStructure.ensureQuizNewFormat) {
        currentQuiz = Editor.QuizStructure.ensureQuizNewFormat(currentQuiz);
    }
    
    // Ensure all pages are normalized
    if (currentQuiz.pages && Array.isArray(currentQuiz.pages)) {
        currentQuiz.pages = currentQuiz.pages.map((page, index) => {
            if (Editor.QuizStructure && Editor.QuizStructure.ensurePageNewFormat) {
                return Editor.QuizStructure.ensurePageNewFormat(page, index);
            }
            return page;
        });
    }
    
    // Force save with recreation flag
    await Editor.QuizStorage.forceSaveQuiz(currentQuiz, name);
}

// Update element properties in quiz structure
function updateElementPropertiesInQuiz(element) {
    if (!element || !element.id) return;
    
    const page = currentQuiz.pages[currentPageIndex];
    if (!page || !page.elements || !page.elements[element.id]) return;
    
    // Ensure page is in new format
    if (Editor.QuizStructure && Editor.QuizStructure.ensurePageNewFormat) {
        Editor.QuizStructure.ensurePageNewFormat(page);
    }
    
    const elementData = page.elements[element.id];
    if (!elementData.properties) {
        elementData.properties = {};
    }
    
    // Update element_name directly on elementData (not in properties)
    if (element.hasOwnProperty('element_name')) {
        elementData.element_name = element.element_name;
    }
    
    // Update media_config directly on elementData (not in properties)
    if (element.hasOwnProperty('media_config')) {
        elementData.media_config = element.media_config;
    }
    
    // Update properties that are stored in elementData.properties
    // These are properties that are not position/size/rotation (which go in view configs)
    // Note: For richtext, formatting (font size, font family, colors, etc.) is stored in the HTML content itself
    const propertyKeys = [
        'fill_color', 'border_color', 'border_width', 'arrow_body_thickness', 'arrow_head_length',
        'content', 'background_color', 'text_align_vertical', 'text_align_horizontal', // alignment properties are container-level
        'media_type', 'media_url', 'file_name', 'src', 'filename'
    ];
    
    propertyKeys.forEach(key => {
        if (element.hasOwnProperty(key)) {
            elementData.properties[key] = element[key];
        }
    });
    if (element.properties && typeof element.properties === 'object') {
        ['media_type', 'media_url', 'file_name', 'src', 'filename', 'url'].forEach(key => {
            if (element[key] !== undefined) {
                element.properties[key] = element[key];
            } else if (element.properties[key] !== undefined) {
                elementData.properties[key] = element.properties[key];
            }
        });
    }
    if (element.hasOwnProperty('content')) {
        elementData.content = element.content;
    }
    
    // For counter elements, copy nested settings and any flattened copies.
    if (element.type === 'music_timer') {
        const timerKeys = ['shape', 'fill_color', 'border_color', 'border_width', 'media_type', 'media_url', 'file_name', 'src', 'filename', 'url', 'play_controls'];
        timerKeys.forEach(key => {
            if (element.properties && element.properties[key] !== undefined) {
                elementData.properties[key] = element.properties[key];
            } else if (element[key] !== undefined) {
                elementData.properties[key] = element[key];
            }
        });
        if (element.play_controls) {
            elementData.properties.play_controls = element.play_controls;
        }
    }

    if (element.type === 'counter') {
        const counterKeys = ['shape', 'text_color', 'text_size', 'background_color', 'border_color', 'value', 'count_up', 'increment', 'prefix', 'suffix'];
        counterKeys.forEach(key => {
            if (element.properties && element.properties[key] !== undefined) {
                elementData.properties[key] = element.properties[key];
            } else if (element[key] !== undefined) {
                elementData.properties[key] = element[key];
            }
        });
    }
    
    // Update question_config if element has it
    if (element.hasOwnProperty('question_config') && element.question_config) {
        if (!elementData.question_config) {
            elementData.question_config = {};
        }
        // Merge question_config properties (don't replace entire object to preserve other properties)
        Object.assign(elementData.question_config, element.question_config);
    }
    if (element.hasOwnProperty('questions')) {
        elementData.questions = element.questions;
    }
    if (element.hasOwnProperty('is_question')) {
        elementData.is_question = !!element.is_question;
    }
}

// Update element position/size in quiz structure
function updateElementConfigInQuiz(element) {
    if (!element || !element.id) return;
    
    const page = currentQuiz.pages[currentPageIndex];
    if (!page) return;

    // A selection left over from another page must not be written onto this page.
    if (Editor.QuizStructure && Editor.QuizStructure.elementBelongsToPage &&
        !Editor.QuizStructure.elementBelongsToPage(page, element)) {
        return;
    }
    
    // Ensure page is in new format
    if (Editor.QuizStructure && Editor.QuizStructure.ensurePageNewFormat) {
        Editor.QuizStructure.ensurePageNewFormat(page);
    }
    
    // Handle child elements (answer_input, answer_display, audio_control) - update parent's view config
    if (element.parent_id) {
        const parentId = element.parent_id;
        const parentElementData = page.elements[parentId];
        if (!parentElementData) return;
        
        // Ensure views structure exists
        if (!page.views) {
            page.views = {
                display: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                participant: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                control: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} }
            };
        }
        
        // Update parent element's view config with child element position
        if (element.type === 'answer_input' && element.view === 'participant') {
            const view = page.views.participant;
            if (!view.local_element_configs[parentId]) {
                view.local_element_configs[parentId] = { config: {} };
            }
            const answerInputConfig = (window.QuestionUtils && QuestionUtils.childLayoutConfig)
                ? QuestionUtils.childLayoutConfig(view, element, 'answer_input_config', true)
                : (view.local_element_configs[parentId].answer_input_config || (view.local_element_configs[parentId].answer_input_config = {}));
            
            // Get default dimensions based on question type
            const parentElement = page.elements && page.elements[parentId];
            const questionRecord = (window.QuestionUtils && QuestionUtils.findQuestionOnPage)
                ? QuestionUtils.findQuestionOnPage(page, element.question_id || parentId)
                : null;
            const questionType = (questionRecord && questionRecord.question && questionRecord.question.question_type) ||
                               (parentElement && parentElement.question_config && parentElement.question_config.question_type) || 
                               (parentElement && parentElement.answer_type) || 
                               (element.question_type || element.answer_type) || 'text';
            function getDefaultAnswerInputDimensions(answerType) {
                if (answerType === 'stopwatch') {
                    return { width: 370, height: 120 };
                }
                if (answerType === 'draw') {
                    return { width: 380, height: 280 };
                }
                // Default for other types
                return { width: 380, height: 175 };
            }
            const defaultDims = getDefaultAnswerInputDimensions(questionType);
            
            // Save coordinates as absolute pixel values from top-left corner of canvas (0,0 = top-left)
            // Use explicit values from element, only use defaults if value is undefined/null
            answerInputConfig.x = (element.x !== undefined && element.x !== null) ? element.x : 5;
            answerInputConfig.y = (element.y !== undefined && element.y !== null) ? element.y : 0;
            answerInputConfig.width = (element.width !== undefined && element.width !== null) ? element.width : defaultDims.width;
            answerInputConfig.height = (element.height !== undefined && element.height !== null) ? element.height : defaultDims.height;
            answerInputConfig.rotation = (element.rotation !== undefined && element.rotation !== null) ? element.rotation : 0;
        } else if (element.type === 'answer_display' && element.view === 'control') {
            const view = page.views.control;
            if (!view.local_element_configs[parentId]) {
                view.local_element_configs[parentId] = { config: {} };
            }
            const answerDisplayConfig = (window.QuestionUtils && QuestionUtils.childLayoutConfig)
                ? QuestionUtils.childLayoutConfig(view, element, 'answer_display_config', true)
                : (view.local_element_configs[parentId].answer_display_config || (view.local_element_configs[parentId].answer_display_config = {}));
            // Save coordinates as absolute pixel values from top-left corner of canvas (0,0 = top-left)
            // Use explicit values from element, only use defaults if value is undefined/null
            answerDisplayConfig.x = (element.x !== undefined && element.x !== null) ? element.x : 0;
            answerDisplayConfig.y = (element.y !== undefined && element.y !== null) ? element.y : 0;
            answerDisplayConfig.width = (element.width !== undefined && element.width !== null && element.width > 0) ? element.width : 600;
            answerDisplayConfig.height = (element.height !== undefined && element.height !== null && element.height > 0) ? element.height : 300;
            answerDisplayConfig.rotation = (element.rotation !== undefined && element.rotation !== null) ? element.rotation : 0;
        } else if ((element.type === 'audio_control' || element.type === 'music_timer_control') && element.view === 'control') {
            const view = page.views.control;
            if (!view.local_element_configs[parentId]) {
                view.local_element_configs[parentId] = { config: {} };
            }
            if (!view.local_element_configs[parentId].control_config) {
                view.local_element_configs[parentId].control_config = {};
            }
            // Save coordinates as absolute pixel values from top-left corner of canvas (0,0 = top-left)
            view.local_element_configs[parentId].control_config.x = (element.x !== undefined && element.x !== null) ? element.x : 0;
            view.local_element_configs[parentId].control_config.y = (element.y !== undefined && element.y !== null) ? element.y : 0;
            view.local_element_configs[parentId].control_config.width = (element.width !== undefined && element.width !== null) ? element.width : 400;
            view.local_element_configs[parentId].control_config.height = (element.height !== undefined && element.height !== null) ? element.height : 80;
            view.local_element_configs[parentId].control_config.rotation = (element.rotation !== undefined && element.rotation !== null) ? element.rotation : 0;
        }
        return; // Child elements don't have their own entries
    }
    
    // Handle main elements (not child elements)
    // Get the element's view (default to current view if not specified)
    const elementView = element.view || currentView;
    
    // Ensure views structure exists
    if (!page.views) {
        page.views = {
            display: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
            participant: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
            control: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} }
        };
    }
    
    const view = page.views[elementView];
    if (!view) {
        page.views[elementView] = {
            view_config: {
                background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } },
                size: { width: 1920, height: 1080 }
            },
            local_element_configs: {}
        };
    }
    
    if (!view.local_element_configs) {
        view.local_element_configs = {};
    }
    
    // Update the element's config in the view
    if (!view.local_element_configs[element.id]) {
        view.local_element_configs[element.id] = {};
    }
    
    const localConfig = view.local_element_configs[element.id];
    
    // For display view, use simple config
    if (elementView === 'display') {
        if (!localConfig.config) {
            localConfig.config = {};
        }
        localConfig.config.x = element.x !== undefined && element.x !== null ? element.x : 0;
        localConfig.config.y = element.y !== undefined && element.y !== null ? element.y : 0;
        localConfig.config.width = element.width !== undefined && element.width !== null ? element.width : 100;
        localConfig.config.height = element.height !== undefined && element.height !== null ? element.height : 100;
        localConfig.config.rotation = element.rotation !== undefined && element.rotation !== null ? element.rotation : 0;
    } else if (elementView === 'participant') {
        if (!localConfig.config) {
            localConfig.config = {};
        }
        localConfig.config.x = element.x !== undefined && element.x !== null ? element.x : 0;
        localConfig.config.y = element.y !== undefined && element.y !== null ? element.y : 0;
        localConfig.config.width = element.width !== undefined && element.width !== null ? element.width : 100;
        localConfig.config.height = element.height !== undefined && element.height !== null ? element.height : 100;
        localConfig.config.rotation = element.rotation !== undefined && element.rotation !== null ? element.rotation : 0;
    } else if (elementView === 'control') {
        // For control view, handle appearance_control as special case (appearance_control_modal)
        if (element.type === 'appearance_control') {
            // Save to appearance_control_modal (special key, not in local_element_configs)
            if (!view.appearance_control_modal) {
                view.appearance_control_modal = {};
            }
            view.appearance_control_modal.x = element.x !== undefined && element.x !== null ? element.x : 50;
            view.appearance_control_modal.y = element.y !== undefined && element.y !== null ? element.y : 100;
            view.appearance_control_modal.width = element.width !== undefined && element.width !== null ? element.width : 400;
            view.appearance_control_modal.height = element.height !== undefined && element.height !== null ? element.height : 300;
            view.appearance_control_modal.rotation = element.rotation !== undefined && element.rotation !== null ? element.rotation : 0;
        } else {
            if (!localConfig.config) {
                localConfig.config = {};
            }
            localConfig.config.x = element.x !== undefined && element.x !== null ? element.x : 0;
            localConfig.config.y = element.y !== undefined && element.y !== null ? element.y : 0;
            localConfig.config.width = element.width !== undefined && element.width !== null ? element.width : 600;
            localConfig.config.height = element.height !== undefined && element.height !== null ? element.height : 300;
            localConfig.config.rotation = element.rotation !== undefined && element.rotation !== null ? element.rotation : 0;
        }
    }
}

async function loadQuiz(quizId) {
    const quiz = await Editor.QuizStorage.loadQuiz(quizId);
    if (quiz) {
        currentQuiz = quiz;
        // Always ensure the ID matches the quizId parameter
        currentQuiz.id = quizId;
        
        // Ensure all pages are in new format
        if (Editor.QuizStructure && Editor.QuizStructure.ensurePageNewFormat) {
            currentQuiz.pages = currentQuiz.pages.map(page => 
                Editor.QuizStructure.ensurePageNewFormat(page)
            );
        }
        
        // Initialize view_settings for zoom only (if not exists)
        if (!currentQuiz.view_settings) {
            currentQuiz.view_settings = {
                display: { zoom: 100 },
                participant: { zoom: 100 },
                control: { zoom: 100 }
            };
        }
        document.getElementById('quiz-name').value = currentQuiz.name;
        
        // Restore saved page index for this quiz from cookie
        const savedPageIndex = getCookie(`editor_page_index_${quizId}`);
        if (savedPageIndex !== null) {
            const pageIndex = parseInt(savedPageIndex, 10);
            if (!isNaN(pageIndex) && pageIndex >= 0 && pageIndex < currentQuiz.pages.length) {
                currentPageIndex = pageIndex;
            } else {
                currentPageIndex = 0;
            }
        } else {
            currentPageIndex = 0;
        }
        
        // Restore saved view for this quiz from cookie
        const savedView = getCookie(`editor_active_view_${quizId}`);
        if (savedView && (savedView === 'display' || savedView === 'participant' || savedView === 'control')) {
            currentView = savedView;
        }
        
        // Don't render here - let the initialization code handle it after quiz is fully loaded
        // This ensures the page index is properly restored before rendering
        return Promise.resolve();
    }
    return Promise.resolve();
}

function updateCanvasSize(skipZoom) {
    const settings = getCurrentViewSettings();
    const displayableArea = document.getElementById('displayable-area');
    const displayableAreaWrapper = document.getElementById('displayable-area-wrapper');
    
    if (displayableArea && displayableAreaWrapper && settings.canvas_width && settings.canvas_height) {
        // Set wrapper to exact dimensions (defines the displayable area size)
        displayableAreaWrapper.style.width = `${settings.canvas_width}px`;
        displayableAreaWrapper.style.height = `${settings.canvas_height}px`;
        
        // Set displayable area to match wrapper exactly - use same dimensions
        // so resize handles align properly with the edges
        displayableArea.style.width = `${settings.canvas_width}px`;
        displayableArea.style.height = `${settings.canvas_height}px`;
        displayableArea.style.minWidth = `${settings.canvas_width}px`;
        displayableArea.style.minHeight = `${settings.canvas_height}px`;
        displayableArea.style.maxWidth = `${settings.canvas_width}px`;
        displayableArea.style.maxHeight = `${settings.canvas_height}px`;
        displayableArea.style.display = 'block';
        displayableArea.style.position = 'relative';
        displayableArea.style.boxSizing = 'border-box';
        // Background is set via CSS, no need to set inline styles
    }
    // Apply zoom after setting size (unless skipZoom is true, e.g., when called from renderCanvas)
    if (!skipZoom) {
        Editor.ZoomControls.applyZoom(settings.zoom);
    }
}

// Zoom functions now in Editor.ZoomControls module
function applyZoom(zoomPercent) {
    Editor.ZoomControls.applyZoom(zoomPercent);
}

function zoomIn() {
    Editor.ZoomControls.zoomIn();
}

function zoomOut() {
    Editor.ZoomControls.zoomOut();
}

function zoomFit() {
    Editor.ZoomControls.zoomFit();
}

function zoomReset() {
    Editor.ZoomControls.zoomReset();
}

function renderSidebarZoomControls() {
    Editor.ZoomControls.renderSidebarZoomControls(currentView);
}

// Canvas size functions now in Editor.CanvasSizeControls module
function updateScreenSizeControls() {
    // Safety check: ensure module is loaded and initialized
    if (!Editor || !Editor.CanvasSizeControls || typeof Editor.CanvasSizeControls.updateScreenSizeControls !== 'function') {
        console.warn('CanvasSizeControls module not ready, skipping updateScreenSizeControls');
        return;
    }
    
    // Chrome-specific: Use requestAnimationFrame to ensure DOM is fully ready
    // This helps with Chrome's faster execution timing
    if (typeof requestAnimationFrame !== 'undefined') {
        requestAnimationFrame(() => {
            try {
                Editor.CanvasSizeControls.updateScreenSizeControls(currentView);
            } catch (error) {
                console.error('Error in updateScreenSizeControls:', error);
                // Fallback: try again after a short delay
                setTimeout(() => {
                    try {
                        Editor.CanvasSizeControls.updateScreenSizeControls(currentView);
                    } catch (retryError) {
                        console.error('Error in updateScreenSizeControls (retry):', retryError);
                    }
                }, 100);
            }
        });
    } else {
        // Fallback for browsers without requestAnimationFrame
        try {
            Editor.CanvasSizeControls.updateScreenSizeControls(currentView);
        } catch (error) {
            console.error('Error in updateScreenSizeControls:', error);
        }
    }
}

function applyCanvasSize(width, height) {
    // Safety check: ensure module is loaded and initialized
    if (!Editor || !Editor.CanvasSizeControls || typeof Editor.CanvasSizeControls.applyCanvasSize !== 'function') {
        console.warn('CanvasSizeControls module not ready, skipping applyCanvasSize');
        return;
    }
    try {
        Editor.CanvasSizeControls.applyCanvasSize(width, height);
    } catch (error) {
        console.error('Error in applyCanvasSize:', error);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // Ensure Editor namespace exists
    if (typeof Editor === 'undefined') {
        window.Editor = {};
    }
    
    const ELEMENT_CLIPBOARD_MARKER = 'quizia-copied-element';

    function canvasPastePosition() {
        const displayableArea = document.getElementById('displayable-area');
        const rect = displayableArea.getBoundingClientRect();
        const canvasCenter = Editor.Utils.getCanvasCoordinates(rect.left + rect.width / 2, rect.top + rect.height / 2);
        if (selectedElement) {
            return {
                x: (selectedElement.x || 0) + 10,
                y: (selectedElement.y || 0) + 10
            };
        }
        return { x: canvasCenter.x, y: canvasCenter.y };
    }

    function clipboardImageFile(clipboardData) {
        if (!clipboardData) return null;
        if (clipboardData.files && clipboardData.files.length) {
            for (let i = 0; i < clipboardData.files.length; i++) {
                const file = clipboardData.files[i];
                if (file && String(file.type || '').startsWith('image/')) return file;
            }
        }
        const items = clipboardData.items || [];
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item && String(item.type || '').indexOf('image') !== -1) {
                return item.getAsFile();
            }
        }
        return null;
    }

    function textToRichHtml(text) {
        const escaped = String(text || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        return escaped.split(/\r?\n/).map(function(line) {
            return '<p>' + (line || '<br>') + '</p>';
        }).join('');
    }

    function addImageElementToCanvas(filename, pasteX, pasteY) {
        const src = '/api/media/serve/' + filename;
        const placeImage = function(width, height, x, y) {
            const element = {
                id: 'element-' + Date.now(),
                type: 'image',
                media_type: 'image',
                view: 'display',
                x: x,
                y: y,
                width: width,
                height: height,
                visible: true,
                is_question: false,
                answer_type: 'text',
                src: src,
                media_url: src,
                filename: filename,
                file_name: filename
            };
            if (Editor.QuizStructure && Editor.QuizStructure.setPageElement) {
                const currentPage = currentQuiz.pages[currentPageIndex];
                const updatedPage = Editor.QuizStructure.setPageElement(currentPage, element);
                if (currentQuiz && currentQuiz.pages && currentQuiz.pages[currentPageIndex] === currentPage) {
                    currentQuiz.pages[currentPageIndex] = updatedPage;
                }
            }
            renderCanvas();
            selectElement(element);
            autosaveQuiz();
        };

        const img = new Image();
        img.onload = function() {
            placeImage(img.naturalWidth || 200, img.naturalHeight || 150, pasteX - (img.naturalWidth || 200) / 2, pasteY - (img.naturalHeight || 150) / 2);
        };
        img.onerror = function() {
            placeImage(200, 150, pasteX - 100, pasteY - 75);
        };
        img.src = src;
    }

    function pasteCopiedElement() {
        const position = canvasPastePosition();
        if (Editor.CopyPaste && Editor.CopyPaste.pasteElement) {
            Editor.CopyPaste.pasteElement(
                position.x, position.y,
                () => currentQuiz,
                () => currentPageIndex,
                () => currentView,
                renderCanvas,
                selectElement,
                autosaveQuiz
            );
        }
    }

    function pasteTextAsRichText(text) {
        const currentPage = currentQuiz.pages[currentPageIndex];
        const isStatusOrResultPage = currentPage &&
            (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
        if (isStatusOrResultPage) return;

        const position = canvasPastePosition();
        const element = {
            id: 'element-' + Date.now(),
            type: 'richtext',
            view: 'display',
            x: position.x,
            y: position.y,
            width: 300,
            height: 150,
            visible: true,
            is_question: false,
            answer_type: 'text',
            rotation: 0,
            content: textToRichHtml(text),
            font_size: 16,
            text_color: '#000000',
            background_color: 'transparent'
        };

        if (Editor.QuizStructure && Editor.QuizStructure.setPageElement) {
            const updatedPage = Editor.QuizStructure.setPageElement(currentPage, element);
            if (currentQuiz && currentQuiz.pages && currentQuiz.pages[currentPageIndex] === currentPage) {
                currentQuiz.pages[currentPageIndex] = updatedPage;
            }
        }

        renderCanvas();
        selectElement(element);
        autosaveQuiz();
    }

    function isEditingTextField(event) {
        const nodes = [document.activeElement, event && event.target];
        for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];
            if (!node) continue;
            if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT') {
                return true;
            }
            if (node.isContentEditable) {
                return true;
            }
            if (node.closest && node.closest('.richtext-editor, [contenteditable="true"]')) {
                return true;
            }
        }
        return false;
    }

    function editorPasteAllowed(event) {
        if (window.ImagePasteModal && window.ImagePasteModal.isOpen && window.ImagePasteModal.isOpen()) {
            return false;
        }
        // While the rich text editor or another field has focus, paste belongs there.
        if (isEditingTextField(event)) {
            return false;
        }
        return true;
    }

    // Handle paste events at document level so Ctrl+V works even when the canvas is not focused
    document.addEventListener('paste', (e) => {
        const displayableArea = document.getElementById('displayable-area');
        if (!displayableArea) return;

        const currentPage = currentQuiz.pages[currentPageIndex];
        const isStatusOrResultPage = currentPage &&
            (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
        if (isStatusOrResultPage) return;
        if (currentView !== 'display') return;
        if (!editorPasteAllowed(e)) return;

        const imageFile = clipboardImageFile(e.clipboardData);
        const clipboardText = e.clipboardData ? (e.clipboardData.getData('text/plain') || '') : '';
        const copiedElementMarker = clipboardText === ELEMENT_CLIPBOARD_MARKER;
        const hasCopiedElement = Editor.CopyPaste && Editor.CopyPaste.hasCopiedElement();

        if (imageFile) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            const position = canvasPastePosition();
            if (window.ImagePasteModal && window.ImagePasteModal.open) {
                window.ImagePasteModal.open(imageFile, function(data) {
                    if (data && data.filename) {
                        addImageElementToCanvas(data.filename, position.x, position.y);
                    }
                });
            }
            return;
        }

        if (clipboardText && !copiedElementMarker) {
            if (hasEditableTextSelection()) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            pasteTextAsRichText(clipboardText);
            return;
        }

        if (hasCopiedElement || copiedElementMarker) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            pasteCopiedElement();
        }
    });
    
    // Initialize context menu
    if (Editor.ContextMenu && Editor.ContextMenu.init) {
        Editor.ContextMenu.init();
    }
    
    // Create global function for showing context menu (used by element renderer)
    window.showElementContextMenu = function(event, element) {
        if (Editor.ContextMenu && Editor.ContextMenu.show) {
            Editor.ContextMenu.show(
                event,
                element,
                () => currentQuiz,
                () => currentPageIndex,
                () => currentView,
                renderCanvas,
                autosaveQuiz
            );
        }
    };
    
    // Initialize interaction handlers
    if (Editor.InteractionHandlers && Editor.InteractionHandlers.init) {
        Editor.InteractionHandlers.init(
            autosaveQuiz, 
            updateElementDisplay, 
            updateElementConfigInQuiz, 
            getCurrentViewSettings,
            () => selectedElement,  // getSelectedElement callback
            renderProperties  // renderProperties callback
        );
    }
    
    // Initialize element renderer
    if (Editor.ElementRenderer && Editor.ElementRenderer.init) {
        Editor.ElementRenderer.init(
            selectElement,
            () => currentQuiz,
            () => currentPageIndex,
            getCurrentViewSettings
        );
    }
    
    // Initialize zoom controls
    if (Editor.ZoomControls && Editor.ZoomControls.init) {
        Editor.ZoomControls.init(
            getCurrentViewSettings,
            updateCanvasSize,
            autosaveQuiz
        );
    }
    
    // Initialize canvas size controls
    if (Editor.CanvasSizeControls && Editor.CanvasSizeControls.init) {
        Editor.CanvasSizeControls.init(
            getCurrentViewSettings,
            updateCanvasSize,
            autosaveQuiz,
            () => currentQuiz,
            () => currentPageIndex,
            () => currentView
        );
    }
    
    // Initialize undo-redo manager
    if (Editor.UndoRedo && Editor.UndoRedo.init) {
        Editor.UndoRedo.init(
            () => currentQuiz,
            () => currentPageIndex,
            () => currentView,
            renderCanvas,
            autosaveQuiz,
            () => selectedElement,
            selectElement
        );
    }
    
    // Initialize element selection
    if (Editor.ElementSelection && Editor.ElementSelection.init) {
        Editor.ElementSelection.init(
            () => selectedElement,
            (element) => { selectedElement = element; },
            renderProperties,
            renderCanvas,
            autosaveQuiz
        );
    }
    
    // Initialize canvas renderer
    if (Editor.CanvasRenderer && Editor.CanvasRenderer.init) {
        Editor.CanvasRenderer.init(
            () => currentQuiz,
            () => currentPageIndex,
            () => currentView,
            updateCanvasSize,
            selectElement,
            autosaveQuiz,
            renderProperties
        );
    }
    
    // Initialize properties panel
    if (Editor.PropertiesPanel && Editor.PropertiesPanel.init) {
        Editor.PropertiesPanel.init(
            () => selectedElement,
            () => currentQuiz,
            () => currentPageIndex,
            () => currentView,
            updateElementDisplay,
            autosaveQuiz,
            renderPages,
            renderCanvas,
            getCurrentViewSettings,
            applyCanvasSize,
            debounce,
            deleteSelectedElement,
            updateElementPropertiesInQuiz,
            updateElementConfigInQuiz
        );
    }
    
    // Load quiz if editing (using ID from URL parameter)
    const urlParams = new URLSearchParams(window.location.search);
    const quizId = urlParams.get('quiz');
    
    // Helper function to get quiz ID (used in callbacks)
    const getQuizId = () => {
        return currentQuiz.id || quizId || urlParams.get('quiz');
    };
    
    // Initialize view restoration (will be applied after quiz loads if needed)
    const canvasTabs = document.querySelectorAll('.canvas-tab');
    
    // Function to restore view UI
    const restoreViewUI = () => {
        // Restore saved view on page load (after quiz is loaded)
        // This will be set from loadQuiz if a quiz is loaded, otherwise use global saved view
        const currentQuizId = getQuizId();
        let savedView = null;
        if (currentQuizId) {
            // Use quiz-specific saved view from cookie
            savedView = getCookie(`editor_active_view_${currentQuizId}`);
        }
        // Fallback to global saved view from cookie if no quiz-specific one exists
        if (!savedView) {
            savedView = getCookie('editor_active_view');
        }
        
        if (savedView && (savedView === 'display' || savedView === 'participant' || savedView === 'control')) {
            const savedViewTab = document.querySelector(`[data-view="${savedView}"]`);
            if (savedViewTab) {
                // Remove active from all tabs
                canvasTabs.forEach(t => t.classList.remove('active'));
                // Set active on saved view tab
                savedViewTab.classList.add('active');
                currentView = savedView;
                // Update canvas size and zoom for the restored view
                updateCanvasSize();
                // Delay updateScreenSizeControls to ensure properties panel has rendered
                // Chrome executes faster and may need this delay
                setTimeout(() => {
                    updateScreenSizeControls();
                }, 50);
                renderSidebarZoomControls();
                renderCanvas();
            }
        }
    };
    
    // Function to complete initialization after quiz is loaded (or if no quiz)
    const completeInitialization = () => {
        // Initialize
        if (currentQuiz.pages.length === 0) {
            const newIndex = Editor.PageManager.addPage('display', currentQuiz, currentPageIndex, {
                onPageAdded: (index) => {
                    currentPageIndex = index;
                    savePageIndexToCookie();
                    renderPages();
                    renderCanvas();
                    autosaveQuiz();
                }
            });
            currentPageIndex = newIndex;
        }
        // Ensure view settings exist for all views
        getViewSettings('display');
        getViewSettings('participant');
        getViewSettings('control');
        updateCanvasSize();
        // Delay updateScreenSizeControls to ensure properties panel has rendered
        // Chrome executes faster and may need this delay
        setTimeout(() => {
            updateScreenSizeControls();
        }, 50);
        renderSidebarZoomControls();
        renderPages();
        renderCanvas();
        // Auto-fit and center on initial load
        setTimeout(() => {
            if (Editor.ZoomControls && Editor.ZoomControls.zoomFit) {
                Editor.ZoomControls.zoomFit();
            }
        }, 100);
    };
    
    if (quizId) {
        // Load quiz and restore state after it loads
        loadQuiz(quizId).then(() => {
            // Clear undo history when loading a new quiz
            if (Editor.UndoRedo && Editor.UndoRedo.clearHistory) {
                Editor.UndoRedo.clearHistory();
            }
            // Restore saved page index for this quiz from cookie
            const savedPageIndex = getCookie(`editor_page_index_${quizId}`);
            
            // Note: loadQuiz already restored the page index, but we'll verify it here
            // The page index should already be set correctly from loadQuiz
            if (savedPageIndex !== null) {
                const pageIndex = parseInt(savedPageIndex, 10);
                if (!isNaN(pageIndex) && pageIndex >= 0 && pageIndex < currentQuiz.pages.length) {
                    // Only update if it's different (loadQuiz should have already set it)
                    if (currentPageIndex !== pageIndex) {
                        currentPageIndex = pageIndex;
                    }
                } else {
                    // If saved index is invalid, default to 0
                    currentPageIndex = 0;
                }
            } else {
                // If no saved index, default to 0
                currentPageIndex = 0;
            }
            
            // Now complete initialization with the correct page index
            completeInitialization();
            restoreViewUI();
        });
    } else {
        // No quiz to load, just complete initialization and restore view
        completeInitialization();
        restoreViewUI();
    }
    
    // Setup resize handles for displayable area
    setupDisplayableAreaResize();
    
    // Sidebar tabs toggle
    const sidebarTabs = document.querySelectorAll('.sidebar-tab');
    sidebarTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const tabName = tab.dataset.tab;
            
            // Remove active class from all tabs and content
            document.querySelectorAll('.sidebar-tab').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.sidebar-tab-content').forEach(c => c.classList.remove('active'));
            
            // Add active class to clicked tab and corresponding content
            tab.classList.add('active');
            const content = document.getElementById(`sidebar-tab-${tabName}`);
            if (content) {
                content.classList.add('active');
            }
        });
    });
    
    // Shapes dropdown menu toggle
    const shapesHeader = document.getElementById('shapes-header');
    const shapesMenu = document.getElementById('shapes-menu');
    const shapesCategory = shapesHeader ? shapesHeader.closest('.shapes-category') : null;
    
    if (shapesHeader && shapesMenu) {
        shapesHeader.addEventListener('click', (e) => {
            e.stopPropagation();
            const isExpanded = shapesMenu.style.display !== 'none';
            if (isExpanded) {
                shapesMenu.style.display = 'none';
                if (shapesCategory) shapesCategory.classList.remove('expanded');
            } else {
                shapesMenu.style.display = 'flex';
                if (shapesCategory) shapesCategory.classList.add('expanded');
            }
        });
    }
    
    // Special dropdown menu toggle
    const specialHeader = document.getElementById('special-header');
    const specialMenu = document.getElementById('special-menu');
    const specialCategory = specialHeader ? specialHeader.closest('.shapes-category') : null;
    
    if (specialHeader && specialMenu) {
        specialHeader.addEventListener('click', (e) => {
            e.stopPropagation();
            const isExpanded = specialMenu.style.display !== 'none';
            if (isExpanded) {
                specialMenu.style.display = 'none';
                if (specialCategory) specialCategory.classList.remove('expanded');
            } else {
                specialMenu.style.display = 'flex';
                if (specialCategory) specialCategory.classList.add('expanded');
            }
        });
    }
    
    // Element drag handlers
    document.querySelectorAll('.element-item').forEach(item => {
        item.setAttribute('draggable', 'true');
        item.addEventListener('dragstart', (e) => {
            // Check if element items are disabled
            const currentPage = currentQuiz.pages[currentPageIndex];
            const isStatusOrResultPage = currentPage && 
                (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
            
            if (isStatusOrResultPage) {
                e.preventDefault();
                return false;
            }
            
            e.dataTransfer.setData('element-type', item.dataset.type);
        });
        
        // Also allow clicking to add element at center of displayable area
        item.addEventListener('click', () => {
            // Check if element items are disabled
            const currentPage = currentQuiz.pages[currentPageIndex];
            const isStatusOrResultPage = currentPage && 
                (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
            
            if (isStatusOrResultPage) {
                return; // Don't add elements on status/result pages
            }
            
            const displayableArea = document.getElementById('displayable-area');
            const rect = displayableArea.getBoundingClientRect();
            const canvasCenter = Editor.Utils.getCanvasCoordinates(rect.left + rect.width / 2, rect.top + rect.height / 2);
            const x = canvasCenter.x - 100; // Center minus half element width
            const y = canvasCenter.y - 50;  // Center minus half element height
            addElement(item.dataset.type, x, y);
        });
    });

    // Shape item drag and click handlers
    document.querySelectorAll('.shape-item').forEach(item => {
        item.setAttribute('draggable', 'true');
        item.addEventListener('dragstart', (e) => {
            // Check if element items are disabled
            const currentPage = currentQuiz.pages[currentPageIndex];
            const isStatusOrResultPage = currentPage && 
                (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
            
            if (isStatusOrResultPage) {
                e.preventDefault();
                return false;
            }
            
            e.dataTransfer.setData('element-type', item.dataset.type);
        });
        
        // Also allow clicking to add element at center of displayable area
        item.addEventListener('click', () => {
            // Check if element items are disabled
            const currentPage = currentQuiz.pages[currentPageIndex];
            const isStatusOrResultPage = currentPage && 
                (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
            
            if (isStatusOrResultPage) {
                return; // Don't add elements on status/result pages
            }
            
            const displayableArea = document.getElementById('displayable-area');
            const rect = displayableArea.getBoundingClientRect();
            const canvasCenter = Editor.Utils.getCanvasCoordinates(rect.left + rect.width / 2, rect.top + rect.height / 2);
            const x = canvasCenter.x - 100; // Center minus half element width
            const y = canvasCenter.y - 50;  // Center minus half element height
            addElement(item.dataset.type, x, y);
        });
    });

    const displayableArea = document.getElementById('displayable-area');
    if (!displayableArea) {
        console.error('displayable-area element not found in DOM');
    } else {
        displayableArea.addEventListener('dragover', (e) => {
            // Check if we're on a status/result page
            const currentPage = currentQuiz.pages[currentPageIndex];
            const isStatusOrResultPage = currentPage && 
                (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
            
            if (!isStatusOrResultPage) {
                e.preventDefault();
            }
        });

        displayableArea.addEventListener('drop', (e) => {
            // Check if we're on a status/result page
            const currentPage = currentQuiz.pages[currentPageIndex];
            const isStatusOrResultPage = currentPage && 
                (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
            
            if (isStatusOrResultPage) {
                e.preventDefault();
                return;
            }
            
            e.preventDefault();
            const elementType = e.dataTransfer.getData('element-type');
            if (!elementType) return; // No element type means drag was cancelled
            
            const dropCoords = Editor.Utils.getCanvasCoordinates(e.clientX, e.clientY);
            addElement(elementType, dropCoords.x, dropCoords.y);
        });
        
        // Remember whether the press started on an element. Selecting another text box
        // can rebuild that element's contents before the click finishes, which would
        // otherwise look like a click on the background.
        let pointerDownOnElement = false;
        displayableArea.addEventListener('mousedown', (e) => {
            const target = e.target;
            pointerDownOnElement = !!(target.closest && (
                target.closest('.canvas-element') ||
                target.closest('.question-container') ||
                target.closest('[id^="element-nav-"]')
            ));
        });

        // Deselect element when clicking on empty space (non-selectable area)
        displayableArea.addEventListener('click', (e) => {
        // Check if the click target is a selectable element or inside one
        const target = e.target;
        const clickedElement = (target.closest && (
                               target.closest('.canvas-element') || 
                               target.closest('.question-container') ||
                               target.closest('[id^="element-nav-"]')
                               )) || pointerDownOnElement;
        
        // Don't deselect if clicking on interactive elements (inputs, buttons, selects, etc.)
        const isInteractiveElement = target.tagName === 'INPUT' || 
                                     target.tagName === 'BUTTON' || 
                                     target.tagName === 'SELECT' || 
                                     target.tagName === 'TEXTAREA' ||
                                     target.tagName === 'LABEL' ||
                                     target.closest('input') ||
                                     target.closest('button') ||
                                     target.closest('select') ||
                                     target.closest('textarea') ||
                                     target.closest('label');
        
        // Don't deselect if clicking on resize/rotate handles
        const isHandle = target.classList.contains('resize-handle') || 
                        target.classList.contains('rotate-handle');
        
        // Only deselect if clicking on empty space (not on an element and not on interactive controls)
        if (!clickedElement && !isInteractiveElement && !isHandle && selectedElement) {
            deselectElement();
        }
        pointerDownOnElement = false;
        });
        
        // Handle right-click on empty canvas space for paste
        displayableArea.addEventListener('contextmenu', (e) => {
        // Check if clicking on an element
        const target = e.target;
        const clickedElement = target.closest('.canvas-element') || 
                               target.closest('.question-container') ||
                               target.closest('[id^="element-nav-"]');
        
        // Don't handle if clicking on interactive elements
        const isInteractiveElement = target.tagName === 'INPUT' || 
                                     target.tagName === 'BUTTON' || 
                                     target.tagName === 'SELECT' || 
                                     target.tagName === 'TEXTAREA' ||
                                     target.tagName === 'LABEL' ||
                                     target.closest('input') ||
                                     target.closest('button') ||
                                     target.closest('select') ||
                                     target.closest('textarea') ||
                                     target.closest('label');
        
        // Only show paste menu if clicking on empty space and we have a copied element
        if (!clickedElement && !isInteractiveElement && Editor.CopyPaste && Editor.CopyPaste.hasCopiedElement()) {
            e.preventDefault();
            e.stopPropagation();
            
            // Calculate canvas coordinates
            const pasteCoords = Editor.Utils.getCanvasCoordinates(e.clientX, e.clientY);
            const x = pasteCoords.x;
            const y = pasteCoords.y;
            
            // Show paste context menu
            if (Editor.ContextMenu && Editor.ContextMenu.showPasteMenu) {
                Editor.ContextMenu.showPasteMenu(e, x, y, () => currentQuiz, () => currentPageIndex, () => currentView, renderCanvas, selectElement, autosaveQuiz);
            }
        }
        });
    }
    
    function hasEditableTextSelection() {
        const active = document.activeElement;
        if (!active) return false;
        if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') {
            return active.selectionStart !== active.selectionEnd;
        }
        if (active.isContentEditable) {
            const selection = window.getSelection();
            return !!(selection && !selection.isCollapsed && active.contains(selection.anchorNode));
        }
        const selection = window.getSelection();
        return !!(selection && !selection.isCollapsed && String(selection).trim());
    }

    // Copy the selected canvas element unless the user is copying selected text
    document.addEventListener('copy', (e) => {
        if (!selectedElement || !Editor.CopyPaste || !Editor.CopyPaste.copyElement) return;
        if (hasEditableTextSelection()) return;
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && active.id === 'quiz-name') {
            return;
        }

        const success = Editor.CopyPaste.copyElement(selectedElement, () => currentQuiz, () => currentPageIndex);
        if (!success) {
            console.warn('[Editor] Failed to copy element:', selectedElement);
            return;
        }
        e.preventDefault();
        if (e.clipboardData) {
            e.clipboardData.setData('text/plain', ELEMENT_CLIPBOARD_MARKER);
        }
    });
    
    // Page management
    const pageCallbacks = {
        getCurrentQuiz: () => currentQuiz,
        getCurrentPageIndex: () => currentPageIndex,
        onPageAdded: (index) => {
            releaseSelectionBeforePageChange();
            currentPageIndex = index;
            savePageIndexToCookie();
            renderPages();
            renderCanvas();
            autosaveQuiz();
        },
        onPageSelected: (index) => {
            releaseSelectionBeforePageChange();
            currentPageIndex = index;
            savePageIndexToCookie();
            renderPages();
            renderCanvas();
            // Update element items state based on page type
            updateElementItemsState();
            // Auto-fit and center when navigating to a page
            setTimeout(() => {
                if (Editor.ZoomControls && Editor.ZoomControls.zoomFit) {
                    Editor.ZoomControls.zoomFit();
                }
            }, 100);
        },
        onMovePage: (fromIndex, toIndex) => {
            // Always reorder the pages array based on the move
            const [movedPage] = currentQuiz.pages.splice(fromIndex, 1);
            currentQuiz.pages.splice(toIndex, 0, movedPage);
            
            // Update current page index if needed
            if (currentPageIndex === fromIndex) {
                currentPageIndex = toIndex;
            } else if (fromIndex < currentPageIndex && toIndex >= currentPageIndex) {
                currentPageIndex = currentPageIndex - 1;
            } else if (fromIndex > currentPageIndex && toIndex <= currentPageIndex) {
                currentPageIndex = currentPageIndex + 1;
            }
            
            // Update page_order for all pages to match their current positions
            currentQuiz.pages.forEach((page, index) => {
                page.page_order = index + 1;
            });
            
            // Save page index to cookie
            savePageIndexToCookie();
            
            renderPages();
            renderCanvas();
            autosaveQuiz();
        },
        onPageRenamed: () => {
            autosaveQuiz();
        },
        onDeletePage: (index) => {
            releaseSelectionBeforePageChange();
            currentQuiz.pages.splice(index, 1);
            if (currentPageIndex >= index) {
                if (currentPageIndex > 0) {
                    currentPageIndex--;
                } else {
                    currentPageIndex = 0;
                }
            }
            if (currentPageIndex >= currentQuiz.pages.length) {
                currentPageIndex = currentQuiz.pages.length - 1;
            }
            
            // Update page_order for all remaining pages to match their new positions
            currentQuiz.pages.forEach((page, idx) => {
                page.page_order = idx + 1;
            });
            
            // Save page index to cookie
            savePageIndexToCookie();
            
            renderPages();
            renderCanvas();
            autosaveQuiz();
        }
    };

    document.getElementById('add-page-btn').addEventListener('click', () => {
        const newIndex = Editor.PageManager.addPage('display', currentQuiz, currentPageIndex, pageCallbacks);
        currentPageIndex = newIndex;
        savePageIndexToCookie();
        renderPages();
        renderCanvas();
    });

    document.getElementById('add-status-page-btn').addEventListener('click', () => {
        const newIndex = Editor.PageManager.addPage('status', currentQuiz, currentPageIndex, pageCallbacks);
        currentPageIndex = newIndex;
        savePageIndexToCookie();
        renderPages();
        renderCanvas();
    });

    document.getElementById('add-results-page-btn').addEventListener('click', () => {
        const newIndex = Editor.PageManager.addPage('results', currentQuiz, currentPageIndex, pageCallbacks);
        currentPageIndex = newIndex;
        savePageIndexToCookie();
        renderPages();
        renderCanvas();
    });

    if (Editor.CopyPageModal && Editor.CopyPageModal.init) {
        Editor.CopyPageModal.init({
            getCurrentQuiz: () => currentQuiz,
            getCurrentPageIndex: () => currentPageIndex,
            onCopied: (newIndex) => {
                releaseSelectionBeforePageChange();
                currentPageIndex = newIndex;
                selectedElement = null;
                savePageIndexToCookie();
                renderPages();
                renderCanvas();
                updateElementItemsState();
                autosaveQuiz();
            }
        });
    }

    // Autosave on quiz name change
    document.getElementById('quiz-name').addEventListener('input', debounce(() => {
        autosaveQuiz();
    }, 1000));

    // Back button
    document.getElementById('save-btn').addEventListener('click', async () => {
        await forceSaveQuiz();
    });

    if (typeof BroadcastChannel !== 'undefined') {
        const previewChannel = new BroadcastChannel('quizia-preview');
        previewChannel.addEventListener('message', async (event) => {
            if (!event.data || event.data.type !== 'save-for-preview') return;
            await forceSaveQuiz();
            previewChannel.postMessage({ type: 'preview-saved', quizId: getQuizIdGlobal() });
        });
    }

    const previewBtn = document.getElementById('preview-btn');
    if (previewBtn) {
        previewBtn.addEventListener('click', async () => {
            const previewWindow = window.open('about:blank', '_blank');
            try {
                await forceSaveQuiz();
                const quizId = getQuizIdGlobal();
                if (!quizId) {
                    if (previewWindow) previewWindow.close();
                    alert('Save the quiz before previewing.');
                    return;
                }
                const response = await fetch((window.APP_BASE_PATH || '') + '/api/quiz/preview', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        quiz_id: quizId,
                        page_index: currentPageIndex
                    })
                });
                const data = await response.json();
                if (!response.ok) {
                    if (previewWindow) previewWindow.close();
                    alert(data.error || 'Could not start preview');
                    return;
                }
                const previewUrl = (window.APP_BASE_PATH || '') + '/quizmaster/preview/' + encodeURIComponent(data.room_code);
                if (previewWindow) {
                    previewWindow.location.href = previewUrl;
                } else {
                    window.open(previewUrl, '_blank');
                }
            } catch (error) {
                if (previewWindow) previewWindow.close();
                alert('Could not start preview');
            }
        });
    }

    const backBtn = document.getElementById('back-btn');
    if (backBtn) {
        backBtn.addEventListener('click', () => {
            window.location.href = (window.APP_BASE_PATH || '') + '/quizmaster';
        });
    } else {
        console.warn('Back button not found in DOM');
    }

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                const response = await fetch((window.APP_BASE_PATH || '') + '/api/auth/logout', {
                    method: 'POST'
                });
                
                if (response.ok) {
                    window.location.href = (window.APP_BASE_PATH || '') + '/quizmaster/login';
                } else {
                    alert('Error logging out. Please try again.');
                }
            } catch (error) {
                console.error('Error logging out:', error);
                alert('Error logging out. Please try again.');
            }
        });
    }

    // Quiz name already handled above for autosave

    // Media modal handlers
    Editor.MediaModal.init();
    
    // Properties panel resize
    Editor.Utils.initPropertiesResize();
    
    // Canvas view tabs (already defined above, but ensure we have the reference)
    // View restoration is now handled in restoreViewUI() function above
    
    // Auto-fit and center on initial load
    setTimeout(() => {
        if (Editor.ZoomControls && Editor.ZoomControls.zoomFit) {
            Editor.ZoomControls.zoomFit();
        }
    }, 200);
    
    canvasTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.canvas-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentView = tab.dataset.view;
            // Save active view to cookie (quiz-specific if available)
            const currentQuizId = getQuizId();
            if (currentQuizId) {
                setCookie(`editor_active_view_${currentQuizId}`, currentView);
            }
            // Also save to global cookie for backwards compatibility
            setCookie('editor_active_view', currentView);
            // Update canvas size and zoom for the new view
            updateCanvasSize();
            // Delay for Chrome compatibility - ensure properties panel has rendered
            setTimeout(() => {
                updateScreenSizeControls();
            }, 50);
            renderSidebarZoomControls();
            renderCanvas();
            // Update element items state based on page type
            updateElementItemsState();
            // Auto-fit and center when switching views
            setTimeout(() => {
                if (Editor.ZoomControls && Editor.ZoomControls.zoomFit) {
                    Editor.ZoomControls.zoomFit();
                }
            }, 100);
            // Re-render properties if no element is selected (to update view indicators)
            if (!selectedElement) {
                renderProperties();
            }
        });
    });
    
    // Update element items state on initial load
    updateElementItemsState();
    
    // Keyboard shortcuts - Delete key to delete selected element, Ctrl+Z for undo
    document.addEventListener('keydown', (e) => {
        // Only handle if no input/textarea is focused (to avoid deleting text while editing)
        const activeElement = document.activeElement;
        const isInputFocused = activeElement && (
            activeElement.tagName === 'INPUT' || 
            activeElement.tagName === 'TEXTAREA' || 
            activeElement.isContentEditable
        );
        
        // Ctrl+S or Cmd+S saves the quiz, including while typing in an editor field
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
            e.preventDefault();
            forceSaveQuiz();
            return;
        }

        // Ctrl+Z or Cmd+Z for undo
        if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
            if (!isInputFocused && Editor.UndoRedo && Editor.UndoRedo.undo) {
                e.preventDefault();
                Editor.UndoRedo.undo();
            }
            return;
        }
        
        // Ctrl+Shift+Z or Cmd+Shift+Z for redo
        if ((e.ctrlKey || e.metaKey) && e.key === 'z' && e.shiftKey) {
            if (!isInputFocused && Editor.UndoRedo && Editor.UndoRedo.redo) {
                e.preventDefault();
                Editor.UndoRedo.redo();
            }
            return;
        }
        
        // Backspace must not delete canvas elements. Losing focus while typing
        // in a box would otherwise erase the selected element by accident.
        if (!isInputFocused && selectedElement && e.key === 'Delete') {
            e.preventDefault();
            deleteSelectedElement();
        }
    });
    
    // Screen size controls (only if they exist in sidebar - they're now in properties pane)
    const presetDesktop = document.getElementById('preset-desktop');
    if (presetDesktop) {
        presetDesktop.addEventListener('click', () => {
            applyCanvasSize(1920, 1080);
        });
    }
    
    const presetMobilePortrait = document.getElementById('preset-mobile-portrait');
    if (presetMobilePortrait) {
        presetMobilePortrait.addEventListener('click', () => {
            applyCanvasSize(390, 844);
        });
    }
    
    const presetMobileLandscape = document.getElementById('preset-mobile-landscape');
    if (presetMobileLandscape) {
        presetMobileLandscape.addEventListener('click', () => {
            applyCanvasSize(844, 390);
        });
    }
    
    const presetCustom = document.getElementById('preset-custom');
    if (presetCustom) {
        presetCustom.addEventListener('click', () => {
            const settings = getCurrentViewSettings();
            document.querySelectorAll('.preset-btn').forEach(btn => btn.classList.remove('active'));
            presetCustom.classList.add('active');
            const customInputs = document.getElementById('custom-size-inputs');
            if (customInputs) {
                customInputs.style.display = 'block';
                const widthInput = document.getElementById('canvas-width');
                const heightInput = document.getElementById('canvas-height');
                if (widthInput) widthInput.value = settings.canvas_width || 1920;
                if (heightInput) heightInput.value = settings.canvas_height || 1080;
            }
        });
    }
    
    const applyCustomSize = document.getElementById('apply-custom-size');
    if (applyCustomSize) {
        applyCustomSize.addEventListener('click', () => {
            const widthInput = document.getElementById('canvas-width');
            const heightInput = document.getElementById('canvas-height');
            if (widthInput && heightInput) {
                applyCanvasSize(widthInput.value, heightInput.value);
            }
        });
    }
    
    // Allow Enter key to apply custom size (sidebar inputs)
    const canvasWidth = document.getElementById('canvas-width');
    if (canvasWidth) {
        canvasWidth.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                const applyBtn = document.getElementById('apply-custom-size');
                if (applyBtn) applyBtn.click();
            }
        });
    }
    
    const canvasHeight = document.getElementById('canvas-height');
    if (canvasHeight) {
        canvasHeight.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                const applyBtn = document.getElementById('apply-custom-size');
                if (applyBtn) applyBtn.click();
            }
        });
    }
    
    // Initialize canvas size
    updateCanvasSize();
    // Delay for Chrome compatibility - ensure properties panel has rendered
    setTimeout(() => {
        updateScreenSizeControls();
    }, 50);
    
    // Zoom controls (only if they exist in sidebar - they're now in properties pane)
    const zoomInBtn = document.getElementById('zoom-in');
    if (zoomInBtn) zoomInBtn.addEventListener('click', zoomIn);
    
    const zoomOutBtn = document.getElementById('zoom-out');
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', zoomOut);
    
    const zoomFitBtn = document.getElementById('zoom-fit');
    if (zoomFitBtn) zoomFitBtn.addEventListener('click', zoomFit);
    
    const zoomResetBtn = document.getElementById('zoom-reset');
    if (zoomResetBtn) zoomResetBtn.addEventListener('click', zoomReset);
    
    const zoomSlider = document.getElementById('zoom-slider');
    if (zoomSlider) {
        zoomSlider.addEventListener('input', (e) => {
            applyZoom(parseInt(e.target.value));
        });
    }
    
    // Mouse wheel zoom with Ctrl/Cmd key (on scroll area, not tabs)
    const scrollArea = document.querySelector('.canvas-scroll-area');
    scrollArea.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const delta = e.deltaY > 0 ? -5 : 5;
            const settings = getCurrentViewSettings();
            applyZoom(settings.zoom + delta);
        }
    }, { passive: false });
});

function renderPages() {
    const pageCallbacks = {
        getCurrentQuiz: () => currentQuiz,
        getCurrentPageIndex: () => currentPageIndex,
        onPageSelected: (index) => {
            releaseSelectionBeforePageChange();
            currentPageIndex = index;
            savePageIndexToCookie();
            renderPages();
            renderCanvas();
            // Update element items state based on page type
            updateElementItemsState();
            // Auto-fit and center when navigating to a page
            setTimeout(() => {
                if (Editor.ZoomControls && Editor.ZoomControls.zoomFit) {
                    Editor.ZoomControls.zoomFit();
                }
            }, 100);
        },
        onMovePage: (fromIndex, toIndex) => {
            // Always reorder the pages array based on the move
            const [movedPage] = currentQuiz.pages.splice(fromIndex, 1);
            currentQuiz.pages.splice(toIndex, 0, movedPage);
            
            // Update current page index if needed
            if (currentPageIndex === fromIndex) {
                currentPageIndex = toIndex;
            } else if (fromIndex < currentPageIndex && toIndex >= currentPageIndex) {
                currentPageIndex = currentPageIndex - 1;
            } else if (fromIndex > currentPageIndex && toIndex <= currentPageIndex) {
                currentPageIndex = currentPageIndex + 1;
            }
            
            // Update page_order for all pages to match their current positions
            currentQuiz.pages.forEach((page, index) => {
                page.page_order = index + 1;
            });
            
            // Save page index to cookie
            savePageIndexToCookie();
            
            renderPages();
            renderCanvas();
            autosaveQuiz();
        },
        onPageRenamed: () => {
            autosaveQuiz();
        },
        onDeletePage: (index) => {
            releaseSelectionBeforePageChange();
            currentQuiz.pages.splice(index, 1);
            if (currentPageIndex >= index) {
                if (currentPageIndex > 0) {
                    currentPageIndex--;
                } else {
                    currentPageIndex = 0;
                }
            }
            if (currentPageIndex >= currentQuiz.pages.length) {
                currentPageIndex = currentQuiz.pages.length - 1;
            }
            
            // Update page_order for all remaining pages to match their new positions
            currentQuiz.pages.forEach((page, idx) => {
                page.page_order = idx + 1;
            });
            
            // Save page index to cookie
            savePageIndexToCookie();
            
            renderPages();
            renderCanvas();
            autosaveQuiz();
        }
    };
    
    Editor.PageManager.renderPages(currentQuiz, currentPageIndex, pageCallbacks);
}

// Function to update element items state based on current page type
function updateElementItemsState() {
    if (!currentQuiz || !currentQuiz.pages || currentQuiz.pages.length === 0) {
        return; // No pages yet, skip
    }
    
    const currentPage = currentQuiz.pages[currentPageIndex];
    const isStatusOrResultPage = currentPage && 
        (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
    
    document.querySelectorAll('.element-item').forEach(item => {
        if (isStatusOrResultPage) {
            // Disable element items on status/result pages
            item.setAttribute('draggable', 'false');
            item.classList.add('disabled');
            item.style.opacity = '0.5';
            item.style.cursor = 'not-allowed';
            item.style.pointerEvents = 'none';
        } else {
            // Enable element items on regular quiz pages
            item.setAttribute('draggable', 'true');
            item.classList.remove('disabled');
            item.style.opacity = '1';
            item.style.cursor = 'move';
            item.style.pointerEvents = 'auto';
        }
    });
    
    // Also update shape items
    document.querySelectorAll('.shape-item').forEach(item => {
        if (isStatusOrResultPage) {
            // Disable shape items on status/result pages
            item.setAttribute('draggable', 'false');
            item.classList.add('disabled');
            item.style.opacity = '0.5';
            item.style.cursor = 'not-allowed';
            item.style.pointerEvents = 'none';
        } else {
            // Enable shape items on regular quiz pages
            item.setAttribute('draggable', 'true');
            item.classList.remove('disabled');
            item.style.opacity = '1';
            item.style.cursor = 'move';
            item.style.pointerEvents = 'auto';
        }
    });
}

// Canvas rendering now in Editor.CanvasRenderer module
function renderCanvas(options) {
    const renderer = Editor.CanvasRenderer;
    if (renderer && renderer._renderedPageIndex !== undefined && renderer._renderedPageIndex !== null) {
        flushLiveEditorState(renderer._renderedPageIndex, renderer._renderedView);
    }
    Editor.CanvasRenderer.renderCanvas(options);
    if (Editor.CanvasRenderer) {
        Editor.CanvasRenderer._renderedPageIndex = currentPageIndex;
        Editor.CanvasRenderer._renderedView = currentView;
    }
    // Update element items state based on current page type
    updateElementItemsState();
}

// Duplicate renderPages function removed - using Editor.PageManager.renderPages instead

// Placeholder functions now in Editor.CanvasRenderer module

// Placeholder functions now in Editor.CanvasRenderer module
function renderStatusPagePlaceholder(canvas) {
    Editor.CanvasRenderer.renderStatusPagePlaceholder(canvas);
}

function renderResultsPagePlaceholder(displayableArea) {
    Editor.CanvasRenderer.renderResultsPagePlaceholder(displayableArea);
}

// renderElementOnCanvas is now in Editor.ElementRenderer module
// makeDraggable is now in Editor.InteractionHandlers module

// Helper functions that delegate to modules
function createMediaControlElement(parentElement) {
    return Editor.ElementCreator.createMediaControlElement(parentElement);
}

function createQuestionChildElements(parentElement) {
    return Editor.ElementCreator.createQuestionChildElements(parentElement);
}

function addElement(type, x, y) {
    // Prevent adding elements on status/result pages
    const currentPage = currentQuiz.pages[currentPageIndex];
    const isStatusOrResultPage = currentPage && 
        (currentPage.page_type === 'status_page' || currentPage.page_type === 'result_page');
    
    if (isStatusOrResultPage) {
        console.warn('Cannot add elements to status or result pages');
        return;
    }
    
    const elementCallbacks = {
        getCurrentQuiz: () => currentQuiz,
        getCurrentPageIndex: () => currentPageIndex,
        getCurrentView: () => currentView,
        openMediaModal: (callback) => {
            Editor.MediaModal.open(callback);
        },
        onElementAdded: (element) => {
            renderCanvas();
            selectElement(element);
            autosaveQuiz();
        }
    };
    
    const element = Editor.ElementCreator.createElement(type, x, y, elementCallbacks);
    if (element) {
        renderCanvas();
        selectElement(element);
        autosaveQuiz();
    }
}

// Canvas clicks keep the element object from the last canvas render. After a paste
// or a new text box, typing updates a different object and the quiz. Selecting the
// stale canvas object would rebuild the editor from the old text.
function liveElementForSelection(element) {
    if (!element || !element.id || !currentQuiz || !currentQuiz.pages) {
        return element;
    }
    const page = currentQuiz.pages[currentPageIndex];
    if (!page || !Editor.QuizStructure || !Editor.QuizStructure.getViewElements) {
        return element;
    }
    const views = [currentView, 'display', 'participant', 'control'];
    const seen = {};
    for (let i = 0; i < views.length; i++) {
        const viewName = views[i];
        if (!viewName || seen[viewName]) continue;
        seen[viewName] = true;
        const elements = Editor.QuizStructure.getViewElements(page, viewName) || [];
        const found = elements.find(el => el.id === element.id);
        if (found) return found;
    }
    return element;
}

// Element selection functions now in Editor.ElementSelection module
function selectElement(element) {
    const previousId = selectedElement && selectedElement.id;
    element = liveElementForSelection(element);
    selectedElement = element;
    Editor.ElementSelection.selectElement(element);
    document.dispatchEvent(new CustomEvent('quizia-editor-select', { detail: { element: element } }));
    if (element && element.type === 'richtext' && previousId !== element.id) {
        const editor = document.querySelector('.richtext-editor');
        if (editor && editor.dataset.elementId === element.id) {
            editor.focus();
        }
    }
}

function deselectElement() {
    selectedElement = null;
    Editor.ElementSelection.deselectElement();
    document.dispatchEvent(new CustomEvent('quizia-editor-deselect'));
}

// Save any in-progress property edits on the current page, then clear selection
// before the editor switches pages. Otherwise the properties panel can write the
// previously selected element onto the page that is being opened.
function releaseSelectionBeforePageChange() {
    if (Editor.PropertiesPanel && Editor.PropertiesPanel.render) {
        Editor.PropertiesPanel.render();
    }
    if (selectedElement) {
        deselectElement();
    }
}

function deleteSelectedElement() {
    // Capture state before deletion for undo
    if (selectedElement && Editor.UndoRedo && Editor.UndoRedo.captureFullElementState) {
        const beforeState = Editor.UndoRedo.captureFullElementState(selectedElement.id);
        if (beforeState) {
            Editor.UndoRedo.saveState('delete', selectedElement.id, beforeState, null);
        }
    }
    
    Editor.ElementSelection.deleteSelectedElement(
        () => currentQuiz,
        () => currentPageIndex,
        (index) => { currentPageIndex = index; }
    );
}

// Properties panel now in Editor.PropertiesPanel module
function renderProperties() {
    Editor.PropertiesPanel.render();
}

// Properties rendering functions now in Editor.PropertiesPanel module
function renderGeneralProperties(container) {
    Editor.PropertiesPanel.renderGeneralProperties(container, selectedElement);
}

function renderVisibilityProperties(container) {
    Editor.PropertiesPanel.renderVisibilityProperties(container, selectedElement);
}

function renderPageProperties(container) {
    Editor.PropertiesPanel.renderPageProperties(container);
}

function renderPageVisibilityProperties(container) {
    Editor.PropertiesPanel.renderPageVisibilityProperties(container);
}

// Drag helper now in Editor.PropertiesPanel module

// Drag helper now in Editor.PropertiesPanel module

// Drag helper now in Editor.PropertiesPanel module
function getDragAfterElement(container, y) {
    return Editor.PropertiesPanel.getDragAfterElement(container, y);
}

// Property input helpers now in Editor.PropertiesPanel module
function addPropertyInput(container, label, value, onChange) {
    Editor.PropertiesPanel.addPropertyInput(container, label, value, onChange);
}

function addPropertyTextarea(container, label, value, onChange) {
    Editor.PropertiesPanel.addPropertyTextarea(container, label, value, onChange);
}

function updateElementDisplay(element) {
    const targetElement = element || selectedElement;
    if (!targetElement) return;
    
    const el = document.getElementById(targetElement.id);
    if (!el) return;
    
    // Simple: Just apply the position and size directly
    el.style.left = `${targetElement.x}px`;
    el.style.top = `${targetElement.y}px`;
    el.style.width = `${targetElement.width}px`;
    
    // Set height (line elements use border_width)
    if (targetElement.type === 'line') {
        el.style.height = `${targetElement.border_width || 2}px`;
    } else {
        el.style.height = `${targetElement.height}px`;
    }
    
    // For answer_input elements in participant view, the participant view renderer creates
    // a question-container inside the wrapper. We need to update that container's dimensions too.
    if (targetElement.type === 'answer_input' && targetElement.view === 'participant' && targetElement.parent_id) {
        const questionContainer = document.getElementById(`question-${targetElement.parent_id}`);
        if (questionContainer) {
            questionContainer.style.width = `${targetElement.width}px`;
            questionContainer.style.minWidth = `${targetElement.width}px`;
            questionContainer.style.maxWidth = `${targetElement.width}px`;
            questionContainer.style.height = `${targetElement.height}px`;
            questionContainer.style.minHeight = `${targetElement.height}px`;
            questionContainer.style.maxHeight = `${targetElement.height}px`;
        }
    }
    
    // For answer_display and other elements that use min/max width/height, update those too
    if (targetElement.type === 'answer_display' || targetElement.type === 'answer_input' || targetElement.type === 'audio_control' || targetElement.type === 'music_timer_control') {
        el.style.minWidth = `${targetElement.width}px`;
        el.style.maxWidth = `${targetElement.width}px`;
        el.style.minHeight = `${targetElement.height}px`;
        el.style.maxHeight = `${targetElement.height}px`;
    }
        
        // Apply rotation
        if (targetElement.rotation) {
            if (targetElement.type === 'line') {
                el.style.transformOrigin = '0 0';
                el.style.transform = `rotate(${targetElement.rotation}deg)`;
            } else {
                el.style.transform = `rotate(${targetElement.rotation}deg)`;
                el.style.transformOrigin = 'center center';
            }
        } else {
            el.style.transform = '';
        }
        
        // Update SVG viewBox and colors for triangle, arrow, and plus if they exist
        if (targetElement.type === 'triangle' || targetElement.type === 'arrow' || targetElement.type === 'plus') {
            const svg = el.querySelector('svg');
            if (svg) {
                svg.setAttribute('viewBox', `0 0 ${targetElement.width} ${targetElement.height}`);
                
                // For plus shape, recalculate the path data based on new dimensions
                if (targetElement.type === 'plus') {
                    const plusThickness = Math.min(targetElement.width, targetElement.height) * 0.2;
                    const centerX = targetElement.width / 2;
                    const centerY = targetElement.height / 2;
                    const halfThickness = plusThickness / 2;
                    
                    const pathData = `
                        M ${centerX - halfThickness} 0
                        L ${centerX + halfThickness} 0
                        L ${centerX + halfThickness} ${centerY - halfThickness}
                        L ${targetElement.width} ${centerY - halfThickness}
                        L ${targetElement.width} ${centerY + halfThickness}
                        L ${centerX + halfThickness} ${centerY + halfThickness}
                        L ${centerX + halfThickness} ${targetElement.height}
                        L ${centerX - halfThickness} ${targetElement.height}
                        L ${centerX - halfThickness} ${centerY + halfThickness}
                        L 0 ${centerY + halfThickness}
                        L 0 ${centerY - halfThickness}
                        L ${centerX - halfThickness} ${centerY - halfThickness}
                        Z
                    `.replace(/\s+/g, ' ').trim();
                    
                    const path = svg.querySelector('path');
                    if (path) {
                        path.setAttribute('d', pathData);
                    }
                }
                
                // Update fill and stroke colors for SVG paths
                const paths = svg.querySelectorAll('path, polygon, rect');
                paths.forEach(path => {
                    if (targetElement.fill_color) {
                        path.setAttribute('fill', targetElement.fill_color);
                    }
                    if (targetElement.border_color) {
                        path.setAttribute('stroke', targetElement.border_color);
                    }
                    if (targetElement.border_width !== undefined) {
                        path.setAttribute('stroke-width', targetElement.border_width);
                    }
                });
            }
        }
        
        // Update colors for rectangle and circle (CSS-based)
        if (targetElement.type === 'rectangle' || targetElement.type === 'circle') {
            if (targetElement.fill_color) {
                el.style.backgroundColor = targetElement.fill_color;
            }
            if (targetElement.border_color && targetElement.border_width !== undefined) {
                el.style.border = `${targetElement.border_width}px solid ${targetElement.border_color}`;
            }
        }

        // Lines draw their colour as the element background.
        if (targetElement.type === 'line') {
            el.style.backgroundColor = targetElement.fill_color || targetElement.border_color || '#999';
        }
        
        // Update richtext content in place so typing does not rebuild the canvas or the editor
        if (targetElement.type === 'richtext') {
            const handles = Array.from(el.children).filter(child =>
                child.classList.contains('resize-handle') || child.classList.contains('rotate-handle')
            );
            const html = targetElement.content || '<p>Enter your text here</p>';
            handles.forEach(handle => handle.remove());
            el.innerHTML = html;
            handles.forEach(handle => el.appendChild(handle));
            if (targetElement.background_color) {
                el.style.backgroundColor = targetElement.background_color;
            }
            if (targetElement.text_align_vertical) {
                const vAlign = targetElement.text_align_vertical;
                if (vAlign === 'middle') {
                    el.style.justifyContent = 'center';
                } else if (vAlign === 'bottom') {
                    el.style.justifyContent = 'flex-end';
                } else {
                    el.style.justifyContent = 'flex-start';
                }
            }
            // Horizontal alignment
            if (targetElement.text_align_horizontal) {
                const hAlign = targetElement.text_align_horizontal;
                if (hAlign === 'center') {
                    el.style.alignItems = 'center';
                } else if (hAlign === 'right') {
                    el.style.alignItems = 'flex-end';
                } else {
                    el.style.alignItems = 'flex-start';
                }
            }
        }
        
        // Update text element alignment
        if (targetElement.type === 'text') {
            if (targetElement.text_align_vertical) {
                const vAlign = targetElement.text_align_vertical;
                if (vAlign === 'top') {
                    el.style.alignItems = 'flex-start';
                } else if (vAlign === 'bottom') {
                    el.style.alignItems = 'flex-end';
                } else {
                    el.style.alignItems = 'center'; // middle or default
                }
            }
            if (targetElement.text_align_horizontal || targetElement.text_align) {
                const hAlign = targetElement.text_align_horizontal || targetElement.text_align;
                if (hAlign === 'left') {
                    el.style.justifyContent = 'flex-start';
                } else if (hAlign === 'right') {
                    el.style.justifyContent = 'flex-end';
                } else {
                    el.style.justifyContent = 'center'; // center or default
                }
            }
        }
    }

// Setup resize functionality for displayable area
function setupDisplayableAreaResize() {
    const wrapper = document.getElementById('displayable-area-wrapper');
    if (!wrapper) return;
    
    let isResizing = false;
    let resizeDirection = null;
    let startX = 0;
    let startY = 0;
    let startWidth = 0;
    let startHeight = 0;
    
    const handles = wrapper.querySelectorAll('.resize-handle');
    handles.forEach(handle => {
        handle.addEventListener('mousedown', (e) => {
            // Don't start canvas resize if an element is being manipulated
            if (Editor.InteractionHandlers) {
                // Check if any element manipulation is active by trying to cancel it
                // If cancelActiveManipulation exists, we'll check if manipulation is active
                // For now, just make sure we're not interfering with element handles
                const target = e.target;
                // If the target is inside an element (not the canvas wrapper), don't resize canvas
                if (target.closest('.canvas-element')) {
                    return;
                }
            }
            
            e.preventDefault();
            e.stopPropagation();
            isResizing = true;
            resizeDirection = handle.dataset.direction;
            startX = e.clientX;
            startY = e.clientY;
            const settings = getCurrentViewSettings();
            startWidth = settings.canvas_width;
            startHeight = settings.canvas_height;
            
            document.addEventListener('mousemove', handleResize);
            document.addEventListener('mouseup', stopResize);
        });
    });
    
    function handleResize(e) {
        if (!isResizing) return;
        
        const scale = Editor.Utils.getCanvasScale();
        
        // Account for the canvas's actual rendered scale when calculating delta
        const deltaX = (e.clientX - startX) / (scale.x || 1);
        const deltaY = (e.clientY - startY) / (scale.y || 1);
        
        let newWidth = startWidth;
        let newHeight = startHeight;
        
        // Calculate new dimensions based on resize direction
        if (resizeDirection.includes('e')) {
            newWidth = Math.max(100, startWidth + deltaX);
        }
        if (resizeDirection.includes('w')) {
            newWidth = Math.max(100, startWidth - deltaX);
        }
        if (resizeDirection.includes('s')) {
            newHeight = Math.max(100, startHeight + deltaY);
        }
        if (resizeDirection.includes('n')) {
            newHeight = Math.max(100, startHeight - deltaY);
        }
        
        // Update settings
        settings.canvas_width = newWidth;
        settings.canvas_height = newHeight;
        
        // Update canvas size
        updateCanvasSize();
        // Delay for Chrome compatibility
        setTimeout(() => {
            updateScreenSizeControls();
        }, 50);
        autosaveQuiz();
    }
    
    function stopResize() {
        isResizing = false;
        resizeDirection = null;
        document.removeEventListener('mousemove', handleResize);
        document.removeEventListener('mouseup', stopResize);
    }
}

// loadQuiz is now handled by Editor.QuizStorage module
// Function removed - using Editor.QuizStorage.loadQuiz instead

// debounce and autosaveQuiz are now handled by modules
// Functions removed - using Editor.Utils.debounce and Editor.QuizStorage.autosaveQuiz instead

// addResizeHandles and addRotateHandle are now in Editor.InteractionHandlers module

// Media modal and properties resize are now handled by modules
// Functions removed - using Editor.MediaModal and Editor.Utils instead

