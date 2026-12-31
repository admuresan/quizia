// Helper functions for working with new quiz structure format
// Converts quiz data to/from the new standardized format

(function(Editor) {
    'use strict';

    /**
     * Convert entire quiz to new format before saving
     * New format structure:
     * - pages: array of page objects
     *   - page_type: "quiz_page", "status_page", "result_page"
     *   - page_order: number
     *   - name: string
     *   - elements: { elementId: { type, properties, appearance_config, is_question, question_config } }
     *   - views: { display/participant/control: { view_config: { background, size }, local_element_configs: {...} } }
     */
    function ensureQuizNewFormat(quiz) {
        if (!quiz) return quiz;
        
        // Ensure all pages are in new format
        if (quiz.pages && Array.isArray(quiz.pages)) {
            quiz.pages = quiz.pages.map((page, index) => {
                const converted = ensurePageNewFormat(page, index);
                // Remove appearance_order from page level (should only be in element appearance_config)
                if (converted.appearance_order) {
                    delete converted.appearance_order;
                }
                // Remove child elements (answer_input, answer_display, audio_control) from page.elements
                if (converted.elements && typeof converted.elements === 'object') {
                    Object.keys(converted.elements).forEach(elementId => {
                        const element = converted.elements[elementId];
                        if (element.type === 'answer_input' || element.type === 'answer_display' || element.type === 'audio_control') {
                            delete converted.elements[elementId];
                            // Also remove from view configs
                            ['display', 'participant', 'control'].forEach(viewName => {
                                if (converted.views && converted.views[viewName] && converted.views[viewName].local_element_configs) {
                                    delete converted.views[viewName].local_element_configs[elementId];
                                }
                            });
                        } else {
                            // CRITICAL: Remove x, y, width, height, rotation from main element definition
                            // These should ONLY be in view-specific configs, not in the main element definition
                            if ('x' in element) delete element.x;
                            if ('y' in element) delete element.y;
                            if ('width' in element) delete element.width;
                            if ('height' in element) delete element.height;
                            if ('rotation' in element) delete element.rotation;
                        }
                    });
                }
                return converted;
            });
        }
        
        return quiz;
    }

    /**
     * Ensure a page is in the new format (normalize if needed)
     */
    function ensurePageNewFormat(page, pageIndex) {
        if (!page) return null;
        
        // Ensure it's fully structured in new format
        // Note: normalizePageNewFormat doesn't need pageIndex, it only normalizes the structure
        return normalizePageNewFormat(page);
    }

    /**
     * Normalize a page that's already in new format to ensure it's complete
     */
    function normalizePageNewFormat(page) {
        // Ensure all required fields exist
        if (!page.page_type) {
            page.page_type = 'quiz_page';
        }
        if (page.page_order === undefined) {
            page.page_order = 1;
        }
        if (!page.elements) {
            page.elements = {};
        }
        if (!page.views) {
            page.views = {
                display: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                participant: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                control: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} }
            };
        }
        
        // Ensure each view has proper structure
        ['display', 'participant', 'control'].forEach(viewName => {
            if (!page.views[viewName]) {
                page.views[viewName] = {
                    view_config: {
                        background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } },
                        size: { width: 1920, height: 1080 }
                    },
                    local_element_configs: {}
                };
            } else {
                if (!page.views[viewName].view_config) {
                    page.views[viewName].view_config = {
                        background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } },
                        size: { width: 1920, height: 1080 }
                    };
                }
                if (!page.views[viewName].local_element_configs) {
                    page.views[viewName].local_element_configs = {};
                }
            }
        });
        
        return page;
    }


    /**
     * Get view data from a page (new format only)
     * New format: page.views[viewName] contains view_config and local_element_configs
     */
    function getPageView(page, viewName) {
        if (!page || !page.views || !page.views[viewName]) {
            return null;
        }
        
        return page.views[viewName];
    }

    /**
     * True when a selected editor element belongs to this page.
     * Child controls belong through their parent question.
     */
    function elementBelongsToPage(page, element) {
        if (!page || !element || !element.id) return false;
        if (element.type === 'appearance_control' || element.id === 'appearance-control-modal' || element.id === 'appearance_control_modal') {
            return true;
        }
        const elements = page.elements && typeof page.elements === 'object' ? page.elements : {};
        if (element.parent_id) {
            return !!elements[element.parent_id];
        }
        return !!elements[element.id];
    }

    /**
     * Get elements dictionary from a page (new format only)
     */
    function getPageElements(page) {
        if (!page || !page.elements || typeof page.elements !== 'object' || Array.isArray(page.elements)) {
            return {};
        }
        
        return page.elements;
    }

    /**
     * Get globals from a page (appearance_order from elements)
     * New format: appearance_order is derived from elements' appearance_config.appearance_order
     */
    function getPageGlobals(page) {
        if (!page || !page.elements || typeof page.elements !== 'object' || Array.isArray(page.elements)) {
            return { appearance_order: [] };
        }
        
        const appearanceOrder = [];
        
        Object.keys(page.elements).forEach(elementId => {
            const element = page.elements[elementId];
            if (element.appearance_config && element.appearance_config.appearance_order) {
                appearanceOrder.push({
                    id: elementId,
                    order: element.appearance_config.appearance_order
                });
            }
        });
        
        appearanceOrder.sort((a, b) => a.order - b.order);
        
        return {
            appearance_order: appearanceOrder.map(item => item.id)
        };
    }

    /**
     * Get all elements for a view (combines element properties with view-specific positioning)
     * New format: elements are in page.elements dict, view configs in page.views[viewName].local_element_configs
     * Child elements (answer_input, answer_display, audio_control) are generated from parent element data
     */
    function getViewElements(page, viewName) {
        const view = getPageView(page, viewName);
        const elementsDict = getPageElements(page);
        if (!view || !view.local_element_configs) {
            return [];
        }
        
        const result = [];
        
        Object.keys(view.local_element_configs).forEach(elementId => {
            // Skip appearance control modal (can appear with underscores or hyphens due to legacy data)
            if (elementId === 'appearance_control_modal' || elementId === 'appearance-control-modal') {
                return; // Skip special case - handled separately below
            }
            
            const elementData = elementsDict[elementId];
            if (!elementData) {
                console.warn('[QuizStructure] Element not found in elementsDict:', elementId, 'Available elements:', Object.keys(elementsDict));
                return;
            }
            
            // Skip child element types - they should not be separate entries
            // They are generated from parent element data below
            if (elementData.type === 'answer_input' || elementData.type === 'answer_display' || elementData.type === 'audio_control') {
                return;
            }
            
            const localConfig = view.local_element_configs[elementId];
            if (!localConfig) {
                console.warn('[QuizStructure] No localConfig found for element:', elementId);
                return;
            }
            
            const config = localConfig.config || localConfig.answer_config || {};
            
            // Extract properties from elementData.properties
            const properties = elementData.properties || {};
            
            // Extract appearance_config
            const appearanceConfig = elementData.appearance_config || {};
            const appearanceType = appearanceConfig.appearance_type || 'on_load';
            const timerTrigger = appearanceConfig.timer_trigger || 'load';
            const timerDelay = appearanceConfig.timer_delay || 0;
            
            // Extract question_config
            const questionConfig = elementData.question_config || {};
            
            // Determine appearance_mode based on appearance_type and timer_trigger
            let appearanceMode = 'on_load';
            if (appearanceType === 'control') {
                appearanceMode = 'control';
            } else if (appearanceType === 'timer') {
                // Map timer with previous_element trigger to local_delay mode
                if (timerTrigger === 'previous_element') {
                    appearanceMode = 'local_delay';
                } else {
                    // Timer with 'load' trigger maps to global_delay
                    appearanceMode = 'global_delay';
                }
            }
            
            // Determine initial visibility - but ONLY if appearance_visible is not already set
            // This preserves the current visibility state from room data (set by control page)
            let initialVisible = true;
            if ('appearance_visible' in elementData) {
                // Use existing visibility state from room data (set by control page)
                initialVisible = elementData.appearance_visible;
            } else {
                // Only calculate initial visibility if not already set (first time on page)
                if (appearanceMode === 'control') {
                    initialVisible = false;
                } else if (appearanceMode === 'local_delay' || appearanceMode === 'global_delay') {
                    initialVisible = false;
                }
            }
            
            const elementQuestions = (window.QuestionUtils && window.QuestionUtils.questionsForElement)
                ? window.QuestionUtils.questionsForElement(elementData, elementId)
                : (elementData.is_question ? [{ id: elementId, config: questionConfig, index: 0 }] : []);

            function questionChildLayout(configKey, questionId, fallback) {
                const isPrimary = !window.QuestionUtils || window.QuestionUtils.isPrimaryQuestion(elementId, questionId);
                if (isPrimary) {
                    return localConfig[configKey] || fallback || {};
                }
                const extra = localConfig.question_child_configs && localConfig.question_child_configs[questionId];
                return (extra && extra[configKey]) || fallback || {};
            }

            // For control view: Do NOT include main elements, only generate control-specific child elements
            if (viewName === 'control') {
                // Only generate child elements for control view, don't add main elements
                if (elementData.is_question) {
                    elementQuestions.forEach(function (questionItem, questionIndex) {
                        const itemConfig = questionItem.config || {};
                        const isPrimary = questionItem.id === elementId;
                        const fallbackDisplay = {
                            x: 0,
                            y: questionIndex * 320,
                            width: 600,
                            height: (itemConfig.question_type === 'draw') ? 420 : 300,
                            rotation: 0
                        };
                        const answerDisplayConfig = questionChildLayout('answer_display_config', questionItem.id, isPrimary ? null : fallbackDisplay);
                        if (isPrimary && !localConfig.answer_display_config) {
                            console.warn('[QuizStructure] No answer_display_config found for question element:', elementId, 'localConfig:', localConfig);
                        }
                        const x = answerDisplayConfig.x !== undefined && answerDisplayConfig.x !== null ? answerDisplayConfig.x : fallbackDisplay.x;
                        const y = answerDisplayConfig.y !== undefined && answerDisplayConfig.y !== null ? answerDisplayConfig.y : fallbackDisplay.y;
                        const width = answerDisplayConfig.width !== undefined && answerDisplayConfig.width !== null ? answerDisplayConfig.width : fallbackDisplay.width;
                        const height = answerDisplayConfig.height !== undefined && answerDisplayConfig.height !== null ? answerDisplayConfig.height : fallbackDisplay.height;
                        const rotation = answerDisplayConfig.rotation !== undefined && answerDisplayConfig.rotation !== null ? answerDisplayConfig.rotation : 0;
                        result.push({
                            id: (window.QuestionUtils && window.QuestionUtils.answerChildId)
                                ? window.QuestionUtils.answerChildId(elementId, questionItem.id, 'display')
                                : (isPrimary ? `${elementId}-answer-display` : `${questionItem.id}-answer-display`),
                            type: 'answer_display',
                            parent_id: elementId,
                            question_id: questionItem.id,
                            view: 'control',
                            ...properties,
                            ...(elementData.content ? { content: elementData.content } : {}),
                            x: x,
                            y: y,
                            width: width,
                            height: height,
                            rotation: rotation,
                            layer_order: elementData.layer_order || 1,
                            question_type: itemConfig.question_type || 'text',
                            answer_type: itemConfig.question_type || 'text',
                            options: itemConfig.options || [],
                            question_config: {
                                question_type: itemConfig.question_type || 'text',
                                question_title: itemConfig.question_title || '',
                                options: itemConfig.options || [],
                                timer_start_method: itemConfig.timer_start_method || 'user',
                                timer_play_control_id: itemConfig.timer_play_control_id || '',
                                anonymous_answers: !!itemConfig.anonymous_answers,
                                options_from_question_id: itemConfig.options_from_question_id || '',
                                show_on_main_image: !!itemConfig.show_on_main_image,
                                draw_background: itemConfig.draw_background || '',
                                draw_background_image: itemConfig.draw_background_image || ''
                            }
                        });
                    });
                }
                // Music Timer play controls live in the Element Visibility panel,
                // in the same order as the visibility list. No separate control element.
                // Audio/video elements are controlled via play/pause button in visibility panel
                // No separate control element needed
                // Skip all other main elements for control view (including appearance_control - handled separately)
                return;
            }
            
            // For display view: include all main elements
            // For participant view: exclude question elements (only include their answer_input children)
            // Build merged element object
            const mergedElement = {
                id: elementId,
                type: elementData.type,
                view: viewName,
                is_question: elementData.is_question || false,
                // Add element_name if it exists
                element_name: elementData.element_name || null,
                // Merge properties into element
                ...properties,
                // Keep the saved property bag too. Counter rendering and the
                // properties pane read element.properties, not only the flattened fields.
                properties: { ...properties },
                // Top-level content is the saved rich text; properties.content can lag behind
                ...(elementData.content ? { content: elementData.content } : {}),
                // Add positioning from local config (absolute pixel values from top-left of canvas)
                x: config.x !== undefined && config.x !== null ? config.x : 0,
                y: config.y !== undefined && config.y !== null ? config.y : 0,
                width: config.width !== undefined && config.width !== null ? config.width : 100,
                height: config.height !== undefined && config.height !== null ? config.height : 100,
                rotation: config.rotation !== undefined && config.rotation !== null ? config.rotation : 0,
                // Add appearance properties (appearance_order stored in element)
                appearance_type: appearanceType,
                appearance_mode: appearanceMode,
                appearance_order: appearanceConfig.appearance_order || 1,
                // Use timer_delay for timer elements, otherwise use config.delay
                appearance_delay: appearanceType === 'timer' ? timerDelay : (appearanceConfig.config?.delay || 0),
                appearance_visible: initialVisible,
                // Keep timer settings on the merged element so later saves do not drop them
                ...(appearanceConfig.timer_trigger !== undefined ? { timer_trigger: appearanceConfig.timer_trigger } : {}),
                ...(appearanceConfig.timer_delay !== undefined ? { timer_delay: appearanceConfig.timer_delay } : {}),
                // Add layer_order for overlay/layering (separate from appearance_order)
                layer_order: elementData.layer_order || 1,
                media_config: elementData.media_config || undefined,
                loop: elementData.loop,
                // Add question properties if it's a question
                question_title: questionConfig.question_title || '',
                question_correct_answer: questionConfig.question_correct_answer || '',
                question_type: questionConfig.question_type || 'text',
                answer_type: questionConfig.question_type || 'text', // Keep for runtime compatibility
                options: questionConfig.options || [],
                // Add question_config for properties panel compatibility
                question_config: {
                    question_type: questionConfig.question_type || 'text',
                    question_title: questionConfig.question_title || '',
                    question_correct_answer: questionConfig.question_correct_answer || '',
                    options: questionConfig.options || [],
                    timer_start_method: questionConfig.timer_start_method || 'user',
                    timer_play_control_id: questionConfig.timer_play_control_id || '',
                    anonymous_answers: !!questionConfig.anonymous_answers,
                    options_from_question_id: questionConfig.options_from_question_id || '',
                    show_on_main_image: !!questionConfig.show_on_main_image,
                    draw_background: questionConfig.draw_background || '',
                    draw_background_image: questionConfig.draw_background_image || ''
                },
                questions: elementQuestions.map(function (item) {
                    return Object.assign({ id: item.id }, item.config || {});
                })
            };
            
            // For participant view, skip question elements (they shouldn't be rendered as main elements)
            // Only their answer_input children should be included
            if (viewName === 'participant' && elementData.is_question) {
                // Skip adding the main question element - only generate answer_input child
            } else {
                // For display view or non-question elements in participant view, include the main element
                result.push(mergedElement);
            }
            
            // Generate child elements from parent element data (not separate entries)
            if (viewName === 'participant' && elementData.is_question) {
                elementQuestions.forEach(function (questionItem, questionIndex) {
                    const itemConfig = questionItem.config || {};
                    const isPrimary = questionItem.id === elementId;
                    const questionType = itemConfig.question_type || 'text';
                    const defaultDims = (window.QuestionUtils && window.QuestionUtils.defaultAnswerInputDimensions)
                        ? window.QuestionUtils.defaultAnswerInputDimensions(questionType)
                        : { width: 380, height: questionType === 'draw' ? 280 : (questionType === 'stopwatch' ? 120 : 175) };
                    const fallbackInput = {
                        x: 5,
                        y: questionIndex * (defaultDims.height + 20),
                        width: defaultDims.width,
                        height: defaultDims.height,
                        rotation: 0
                    };
                    const answerInputConfig = questionChildLayout('answer_input_config', questionItem.id, isPrimary ? (localConfig.answer_input_config || {}) : fallbackInput);
                    const width = (answerInputConfig.width !== undefined && answerInputConfig.width !== null)
                        ? answerInputConfig.width
                        : defaultDims.width;
                    const height = (answerInputConfig.height !== undefined && answerInputConfig.height !== null)
                        ? answerInputConfig.height
                        : defaultDims.height;
                    const x = (answerInputConfig.x !== undefined && answerInputConfig.x !== null)
                        ? answerInputConfig.x
                        : (isPrimary ? 0 : fallbackInput.x);
                    const y = (answerInputConfig.y !== undefined && answerInputConfig.y !== null)
                        ? answerInputConfig.y
                        : (isPrimary ? 0 : fallbackInput.y);
                    const rotation = (answerInputConfig.rotation !== undefined && answerInputConfig.rotation !== null)
                        ? answerInputConfig.rotation
                        : 0;
                    result.push({
                        id: (window.QuestionUtils && window.QuestionUtils.answerChildId)
                            ? window.QuestionUtils.answerChildId(elementId, questionItem.id, 'input')
                            : (isPrimary ? `${elementId}-answer-input` : `${questionItem.id}-answer-input`),
                        type: 'answer_input',
                        parent_id: elementId,
                        question_id: questionItem.id,
                        view: 'participant',
                        ...properties,
                        x: x,
                        y: y,
                        width: width,
                        height: height,
                        rotation: rotation,
                        layer_order: elementData.layer_order || 1,
                        question_type: questionType,
                        answer_type: questionType,
                        options: itemConfig.options || [],
                        question_config: {
                            question_type: questionType,
                            question_title: itemConfig.question_title || '',
                            options: itemConfig.options || [],
                            timer_start_method: itemConfig.timer_start_method || 'user',
                            timer_play_control_id: itemConfig.timer_play_control_id || '',
                            anonymous_answers: !!itemConfig.anonymous_answers,
                            options_from_question_id: itemConfig.options_from_question_id || '',
                            show_on_main_image: !!itemConfig.show_on_main_image,
                            draw_background: itemConfig.draw_background || '',
                            draw_background_image: itemConfig.draw_background_image || ''
                        }
                    });
                });
            }
        });
        
        // Handle appearance_control_modal for control view (special case - not in elements dict)
        // Coordinates are absolute pixel values from top-left of canvas
        if (viewName === 'control' && view.appearance_control_modal) {
            const modalConfig = view.appearance_control_modal;
            const appearanceControlElement = {
                id: 'appearance-control-modal',
                type: 'appearance_control',
                view: 'control',
                is_question: false,
                x: modalConfig.x !== undefined && modalConfig.x !== null ? modalConfig.x : 50,
                y: modalConfig.y !== undefined && modalConfig.y !== null ? modalConfig.y : 100,
                width: modalConfig.width !== undefined && modalConfig.width !== null ? modalConfig.width : 400,
                height: modalConfig.height !== undefined && modalConfig.height !== null ? modalConfig.height : 300,
                rotation: modalConfig.rotation !== undefined && modalConfig.rotation !== null ? modalConfig.rotation : 0,
                layer_order: 1000 // High layer_order so appearance control appears on top
            };
            result.push(appearanceControlElement);
        }
        
        // Sort elements by layer_order to maintain correct overlay/layering
        // Elements with lower layer_order render first (behind), higher values render last (on top)
        result.sort((a, b) => {
            const orderA = a.layer_order || 1;
            const orderB = b.layer_order || 1;
            return orderA - orderB;
        });
        
        return result;
    }

    /**
     * Set background for a view
     */
    function setViewBackground(page, viewName, background_color, background_image, imageOptions) {
        page = ensurePageNewFormat(page, 0); // Ensure format, pageIndex not critical here
        
        if (!page.views) {
            page.views = {
                display: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                participant: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                control: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} }
            };
        }
        
        if (!page.views[viewName]) {
            page.views[viewName] = {
                view_config: {
                    background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } },
                    size: { width: 1920, height: 1080 }
                },
                local_element_configs: {}
            };
        }
        
        if (background_image) {
            const existing = (page.views[viewName].view_config.background &&
                page.views[viewName].view_config.background.type === 'image' &&
                page.views[viewName].view_config.background.config) || {};
            const options = imageOptions || {};
            const size = (window.BackgroundUtils && window.BackgroundUtils.normalizeImageSize)
                ? window.BackgroundUtils.normalizeImageSize(options.size || existing.size || 'fill')
                : (options.size || existing.size || 'fill');
            const position = (window.BackgroundUtils && window.BackgroundUtils.normalizeImagePosition)
                ? window.BackgroundUtils.normalizeImagePosition(options.position || existing.position || 'center')
                : (options.position || existing.position || 'center');
            page.views[viewName].view_config.background = {
                type: 'image',
                config: {
                    image_url: background_image,
                    size: size,
                    position: position,
                    fill_color: options.fill_color || existing.fill_color || '#000000'
                }
            };
        } else if (background_color) {
            page.views[viewName].view_config.background = {
                type: 'color',
                config: { color: background_color }
            };
        }
        
        return page;
    }

    /**
     * Add or update an element in a page
     */
    function setPageElement(page, element) {
        page = ensurePageNewFormat(page);
        
        const elementId = element.id;
        if (!elementId) return page;

        function layoutOrFallback(value, fallback) {
            return value !== undefined && value !== null ? value : fallback;
        }

        // Appearance control is stored on the control view, not in page.elements.
        if (element.type === 'appearance_control' || elementId === 'appearance-control-modal' || elementId === 'appearance_control_modal') {
            if (!page.views) page.views = {};
            if (!page.views.control) {
                page.views.control = { view_config: {}, local_element_configs: {} };
            }
            const existingModal = page.views.control.appearance_control_modal || {};
            page.views.control.appearance_control_modal = {
                x: layoutOrFallback(element.x, layoutOrFallback(existingModal.x, 50)),
                y: layoutOrFallback(element.y, layoutOrFallback(existingModal.y, 100)),
                width: layoutOrFallback(element.width, layoutOrFallback(existingModal.width, 400)),
                height: layoutOrFallback(element.height, layoutOrFallback(existingModal.height, 300)),
                rotation: layoutOrFallback(element.rotation, layoutOrFallback(existingModal.rotation, 0))
            };
            return page;
        }

        // Child elements are not separate entries. Write their layout onto the parent
        // before anything can create a page.elements record for them.
        if (element.type === 'answer_input' || element.type === 'answer_display' || element.type === 'audio_control' || element.type === 'music_timer_control') {
            const parentId = element.parent_id;
            if (!parentId) return page;
            if (!page.views) page.views = {};
            const childViewName = element.type === 'answer_input' ? 'participant' : 'control';
            if (!page.views[childViewName]) {
                page.views[childViewName] = { view_config: {}, local_element_configs: {} };
            }
            const childView = page.views[childViewName];
            if (!childView.local_element_configs) childView.local_element_configs = {};
            if (!childView.local_element_configs[parentId]) {
                childView.local_element_configs[parentId] = { config: {} };
            }
            const configKey = element.type === 'answer_input'
                ? 'answer_input_config'
                : (element.type === 'answer_display' ? 'answer_display_config' : 'control_config');
            let existingChild = {};
            let targetConfig = null;
            if ((element.type === 'answer_input' || element.type === 'answer_display') && window.QuestionUtils) {
                targetConfig = window.QuestionUtils.childLayoutConfig(childView, element, configKey, true);
                existingChild = targetConfig || {};
            } else {
                const parentLocal = childView.local_element_configs[parentId];
                existingChild = parentLocal[configKey] || {};
                targetConfig = existingChild;
            }
            const nextChild = {
                x: layoutOrFallback(element.x, layoutOrFallback(existingChild.x, 0)),
                y: layoutOrFallback(element.y, layoutOrFallback(existingChild.y, 0)),
                width: layoutOrFallback(element.width, existingChild.width),
                height: layoutOrFallback(element.height, existingChild.height),
                rotation: layoutOrFallback(element.rotation, layoutOrFallback(existingChild.rotation, 0))
            };
            if (targetConfig) {
                Object.keys(nextChild).forEach(function (key) { targetConfig[key] = nextChild[key]; });
            }
            return page;
        }

        const existingElement = page.elements && page.elements[elementId];
        const existingAppearance = (existingElement && existingElement.appearance_config) || {};
        
        // Determine which view this element belongs to
        const elementView = element.view || 'display';
        
        // Extract properties from element (everything except positioning and view-specific config)
        const properties = {};
        const configKeys = ['x', 'y', 'width', 'height', 'rotation', 'view', 'id', 'type', 'is_question', 'visible', 'element_name', 'properties', 'media_config', 'loop'];
        const appearanceKeys = ['appearance_mode', 'appearance_type', 'appearance_order', 'appearance_delay', 'appearance_visible', 'appearance_name', 'timer_trigger', 'timer_delay'];
        const questionKeys = ['question_config', 'questions', 'question_title', 'question_type', 'question_correct_answer', 'answer_type', 'options'];
        
        // Nested properties are the saved bag. Copy them first so a newly created
        // counter keeps its settings, then let the live top-level fields win.
        // Question saves rewrite the element from the selected view object, and
        // that object can still carry an older nested media file.
        if (element.properties && typeof element.properties === 'object') {
            Object.keys(element.properties).forEach(key => {
                if (element.properties[key] !== undefined) {
                    properties[key] = element.properties[key];
                }
            });
        }

        // Copy all properties except positioning and special keys
        Object.keys(element).forEach(key => {
            if (!configKeys.includes(key) && !appearanceKeys.includes(key) && !questionKeys.includes(key)) {
                properties[key] = element[key];
            }
        });
        
        // Normalize media element properties (ensure media_url and file_name are set)
        if (['image', 'video', 'audio', 'media'].includes(element.type)) {
            // Use media_url if src is provided but media_url is not
            if (element.src && !properties.media_url) {
                properties.media_url = element.src;
            }
            // Also keep src for backwards compatibility
            if (element.src && !properties.src) {
                properties.src = element.src;
            }
            // Use file_name if filename is provided but file_name is not
            if (element.filename && !properties.file_name) {
                properties.file_name = element.filename;
            }
            // Also keep filename for backwards compatibility
            if (element.filename && !properties.filename) {
                properties.filename = element.filename;
            }
            // Ensure media_type is set
            if (!properties.media_type) {
                properties.media_type = element.media_type || element.type;
            }
        }
        
        // Calculate appearance_order if not provided (for new elements)
        let appearanceOrder = element.appearance_order;
        if (!appearanceOrder && existingAppearance.appearance_order) {
            appearanceOrder = existingAppearance.appearance_order;
        }
        if (!appearanceOrder) {
            // Find the maximum appearance_order among existing elements and add 1
            let maxOrder = 0;
            if (page.elements && typeof page.elements === 'object') {
                Object.values(page.elements).forEach(existing => {
                    if (existing.appearance_config && existing.appearance_config.appearance_order) {
                        maxOrder = Math.max(maxOrder, existing.appearance_config.appearance_order);
                    }
                });
            }
            appearanceOrder = maxOrder + 1;
        }

        function resolvedAppearanceType() {
            const raw = element.appearance_type || element.appearance_mode;
            if (raw === 'timer' || raw === 'local_delay' || raw === 'global_delay') return 'timer';
            if (raw === 'control' || raw === 'on_load') return raw;
            return existingAppearance.appearance_type || 'on_load';
        }
        
        // Calculate layer_order if not provided (for new elements)
        // Preserve existing layer_order if element already exists
        let layerOrder = element.layer_order;
        if (!layerOrder && page.elements && page.elements[elementId] && page.elements[elementId].layer_order) {
            // Preserve existing layer_order when updating
            layerOrder = page.elements[elementId].layer_order;
        } else if (!layerOrder) {
            // Find the maximum layer_order among existing elements and add 1
            let maxLayerOrder = 0;
            if (page.elements && typeof page.elements === 'object') {
                Object.values(page.elements).forEach(existingElement => {
                    if (existingElement.layer_order) {
                        maxLayerOrder = Math.max(maxLayerOrder, existingElement.layer_order);
                    }
                });
            }
            layerOrder = maxLayerOrder + 1;
        }
        
        // Build element data structure for page.elements dictionary.
        // Start from the existing appearance config so a later text/position save
        // cannot drop timer trigger, delay, or other visibility settings.
        const elementData = {
            type: element.type || 'richtext',
            properties: properties,
            appearance_config: {
                ...existingAppearance,
                appearance_type: resolvedAppearanceType(),
                appearance_order: appearanceOrder,
                config: { ...(existingAppearance.config || {}) }
            },
            layer_order: layerOrder, // Separate from appearance_order - controls visual layering
            is_question: element.is_question || false,
            question_config: {}
        };
        
        // Save element_name directly on elementData if it exists
        if (element.element_name !== undefined) {
            elementData.element_name = element.element_name;
        }

        // Keep rich text on the element itself as well as in properties so a redraw
        // cannot revive an older top-level copy.
        if (element.content !== undefined && element.content !== null) {
            elementData.content = element.content;
            properties.content = element.content;
        } else if (existingElement && existingElement.content) {
            elementData.content = existingElement.content;
            if (!properties.content) {
                properties.content = existingElement.content;
            }
        }

        if (element.media_config) {
            elementData.media_config = element.media_config;
        } else if (existingElement && existingElement.media_config) {
            elementData.media_config = existingElement.media_config;
        }
        if (element.loop !== undefined) {
            elementData.loop = element.loop;
        } else if (existingElement && existingElement.loop !== undefined) {
            elementData.loop = existingElement.loop;
        }
        
        // Handle appearance config
        if (element.appearance_delay !== undefined) {
            elementData.appearance_config.config.delay = element.appearance_delay;
        }
        if (element.appearance_name) {
            elementData.appearance_config.config.name = element.appearance_name;
        }
        // Handle timer-specific properties
        if (element.timer_trigger !== undefined) {
            elementData.appearance_config.timer_trigger = element.timer_trigger;
        }
        if (element.timer_delay !== undefined) {
            elementData.appearance_config.timer_delay = element.timer_delay;
        }
        
        // Handle question config
        if (elementData.is_question || element.is_question) {
            let questionType = (element.question_config && element.question_config.question_type) || 
                                element.question_type || 
                                element.answer_type || 
                                'text';
            // Normalize multiple_choice to radio (they're the same thing)
            if (questionType === 'multiple_choice') {
                questionType = 'radio';
            }
            elementData.question_config = {
                question_type: questionType,
                question_title: (element.question_title !== undefined && element.question_title !== null)
                    ? element.question_title
                    : ((element.question_config && element.question_config.question_title !== undefined && element.question_config.question_title !== null)
                        ? element.question_config.question_title
                        : ''),
                question_correct_answer: (element.question_correct_answer !== undefined && element.question_correct_answer !== null)
                    ? element.question_correct_answer
                    : ((element.question_config && element.question_config.question_correct_answer !== undefined && element.question_config.question_correct_answer !== null)
                        ? element.question_config.question_correct_answer
                        : '')
            };
            
            if (questionType === 'radio' || questionType === 'checkbox') {
                const topOptions = Array.isArray(element.options) ? element.options : null;
                const configOptions = (element.question_config && Array.isArray(element.question_config.options))
                    ? element.question_config.options
                    : null;
                elementData.question_config.options = (topOptions && topOptions.length)
                    ? topOptions
                    : (configOptions || topOptions || []);
            }
            
            // Save timer_start_method for stopwatch questions
            if (questionType === 'stopwatch') {
                elementData.question_config.timer_start_method = element.timer_start_method || (element.question_config && element.question_config.timer_start_method) || 'user';
                elementData.question_config.timer_play_control_id = element.timer_play_control_id || (element.question_config && element.question_config.timer_play_control_id) || '';
            }

            if (questionType === 'text') {
                elementData.question_config.anonymous_answers = !!(
                    (element.question_config && element.question_config.anonymous_answers) ||
                    element.anonymous_answers
                );
            }

            if (questionType === 'image_click' || questionType === 'image') {
                const incomingConfig = element.question_config || {};
                const existingConfig = (existingElement && existingElement.question_config) || {};
                if (Object.prototype.hasOwnProperty.call(incomingConfig, 'show_on_main_image') || element.show_on_main_image !== undefined) {
                    elementData.question_config.show_on_main_image = !!(incomingConfig.show_on_main_image || element.show_on_main_image);
                } else {
                    elementData.question_config.show_on_main_image = !!existingConfig.show_on_main_image;
                }
            }

            if (questionType === 'draw') {
                const incomingConfig = element.question_config || {};
                const existingConfig = (existingElement && existingElement.question_config) || {};
                if (Object.prototype.hasOwnProperty.call(incomingConfig, 'draw_background') || element.draw_background !== undefined) {
                    elementData.question_config.draw_background = incomingConfig.draw_background || element.draw_background || '';
                } else {
                    elementData.question_config.draw_background = existingConfig.draw_background || '';
                }
                if (Object.prototype.hasOwnProperty.call(incomingConfig, 'draw_background_image') || element.draw_background_image !== undefined) {
                    elementData.question_config.draw_background_image = incomingConfig.draw_background_image || element.draw_background_image || '';
                } else {
                    elementData.question_config.draw_background_image = existingConfig.draw_background_image || '';
                }
            }

            if (questionType === 'radio' || questionType === 'checkbox') {
                const sourceId = (element.question_config && element.question_config.options_from_question_id) ||
                    element.options_from_question_id ||
                    '';
                if (sourceId) {
                    elementData.question_config.options_from_question_id = sourceId;
                }
            }

            const incomingQuestions = (Array.isArray(element.questions) && element.questions.length)
                ? element.questions
                : (existingElement && Array.isArray(existingElement.questions) && existingElement.questions.length
                    ? existingElement.questions
                    : null);
            if (incomingQuestions && incomingQuestions.length) {
                elementData.questions = incomingQuestions.map(function (item, index) {
                    const next = Object.assign({}, item || {});
                    if (!next.id) next.id = index === 0 ? elementId : (elementId + '-q-' + index);
                    return next;
                });
                const first = elementData.questions[0] || {};
                elementData.question_config = Object.assign({}, elementData.question_config, {
                    question_type: first.question_type || elementData.question_config.question_type || 'text',
                    question_title: first.question_title !== undefined ? first.question_title : (elementData.question_config.question_title || ''),
                    question_correct_answer: first.question_correct_answer !== undefined ? first.question_correct_answer : (elementData.question_config.question_correct_answer || '')
                });
                if (first.options) elementData.question_config.options = first.options;
                if (first.timer_start_method) elementData.question_config.timer_start_method = first.timer_start_method;
                if (first.timer_play_control_id) elementData.question_config.timer_play_control_id = first.timer_play_control_id;
                else delete elementData.question_config.timer_play_control_id;
                if (first.anonymous_answers !== undefined) elementData.question_config.anonymous_answers = !!first.anonymous_answers;
                if (first.options_from_question_id) elementData.question_config.options_from_question_id = first.options_from_question_id;
                if (first.show_on_main_image !== undefined) elementData.question_config.show_on_main_image = !!first.show_on_main_image;
                if (first.draw_background !== undefined) elementData.question_config.draw_background = first.draw_background;
                if (first.draw_background_image !== undefined) elementData.question_config.draw_background_image = first.draw_background_image;
            } else {
                elementData.questions = [Object.assign({ id: elementId }, elementData.question_config)];
            }
        }
        
        // Add/update element in page.elements dictionary
        if (!page.elements) {
            page.elements = {};
        }
        
        // CRITICAL: Remove x, y, width, height, rotation from elementData before saving
        // These should ONLY be in view-specific configs, not in the main element definition
        // Use explicit deletion to ensure they're completely removed
        const elementDataWithoutCoords = { ...elementData };
        delete elementDataWithoutCoords.x;
        delete elementDataWithoutCoords.y;
        delete elementDataWithoutCoords.width;
        delete elementDataWithoutCoords.height;
        delete elementDataWithoutCoords.rotation;
        
        // Also remove these properties from any existing element data to ensure they're not persisted
        if (page.elements[elementId]) {
            const existingElement = page.elements[elementId];
            delete existingElement.x;
            delete existingElement.y;
            delete existingElement.width;
            delete existingElement.height;
            delete existingElement.rotation;
        }
        
        page.elements[elementId] = elementDataWithoutCoords;
        
        // Add/update element config in the appropriate view's local_element_configs
        if (!page.views) {
            page.views = {
                display: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                participant: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} },
                control: { view_config: { background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } }, size: { width: 1920, height: 1080 } }, local_element_configs: {} }
            };
        }
        
        let view = page.views[elementView];
        if (!view) {
            page.views[elementView] = {
                view_config: {
                    background: { type: 'gradient', config: { colour1: '#667eea', colour2: '#764ba2', angle: 135 } },
                    size: { width: 1920, height: 1080 }
                },
                local_element_configs: {}
            };
            view = page.views[elementView]; // Reassign after creating
        }
        
        if (!view.local_element_configs) {
            view.local_element_configs = {};
        }
        
        function layoutValue(value, fallback) {
            return value !== undefined && value !== null ? value : fallback;
        }

        function mergedLocalConfig(existingLocal, defaults) {
            const existingConfig = (existingLocal && existingLocal.config) || {};
            const nextLocal = Object.assign({}, existingLocal || {});
            nextLocal.config = {
                x: layoutValue(element.x, layoutValue(existingConfig.x, defaults.x)),
                y: layoutValue(element.y, layoutValue(existingConfig.y, defaults.y)),
                width: layoutValue(element.width, layoutValue(existingConfig.width, defaults.width)),
                height: layoutValue(element.height, layoutValue(existingConfig.height, defaults.height)),
                rotation: layoutValue(element.rotation, layoutValue(existingConfig.rotation, defaults.rotation))
            };
            return nextLocal;
        }

        // For display view, use simple config (only position/size)
        if (elementView === 'display') {
            // Ensure we're adding to the display view's local_element_configs
            if (!view.local_element_configs) {
                view.local_element_configs = {};
            }
            view.local_element_configs[elementId] = mergedLocalConfig(
                view.local_element_configs[elementId],
                { x: 0, y: 0, width: 200, height: 100, rotation: 0 }
            );
        } else if (elementView === 'participant') {
            const nextLocal = mergedLocalConfig(
                view.local_element_configs[elementId],
                { x: 0, y: 0, width: 200, height: 100, rotation: 0 }
            );
            if (element.answer_input_config) {
                nextLocal.answer_input_config = element.answer_input_config;
            }
            view.local_element_configs[elementId] = nextLocal;
        } else if (elementView === 'control') {
            const nextLocal = mergedLocalConfig(
                view.local_element_configs[elementId],
                { x: 0, y: 0, width: 600, height: 300, rotation: 0 }
            );
            if (element.answer_display_config) {
                nextLocal.answer_display_config = element.answer_display_config;
            }
            if ((element.type === 'audio' || element.type === 'video') && element.control_config) {
                nextLocal.control_config = element.control_config;
            }
            view.local_element_configs[elementId] = nextLocal;
        }
        
        return page;
    }

    /**
     * Remove an element from a page
     */
    function removePageElement(page, elementId) {
        page = ensurePageNewFormat(page);
        
        // Remove from elements dict
        if (page.elements) {
            delete page.elements[elementId];
        }
        
        // Remove from all views
        ['display', 'participant', 'control'].forEach(viewName => {
            if (page.views && page.views[viewName] && page.views[viewName].local_element_configs) {
                delete page.views[viewName].local_element_configs[elementId];
            }
        });
        
        return page;
    }

    // Export functions
    Editor.QuizStructure = {
        ensurePageNewFormat: ensurePageNewFormat,
        getPageView: getPageView,
        getPageElements: getPageElements,
        elementBelongsToPage: elementBelongsToPage,
        getPageGlobals: getPageGlobals,
        getViewElements: getViewElements,
        setViewBackground: setViewBackground,
        setPageElement: setPageElement,
        removePageElement: removePageElement,
        ensureQuizNewFormat: ensureQuizNewFormat
    };

    if (typeof window.Editor === 'undefined') {
        window.Editor = {};
    }
    window.Editor.QuizStructure = Editor.QuizStructure;

})(typeof Editor !== 'undefined' ? Editor : {});
