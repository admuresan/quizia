// Properties panel module for editor
(function() {
    'use strict';
    
    if (typeof Editor === 'undefined') {
        window.Editor = {};
    }
    
    function isTypableField(el) {
        if (!el) return false;
        if (el.isContentEditable) return true;
        const tag = el.tagName;
        if (tag === 'TEXTAREA') return true;
        if (tag !== 'INPUT') return false;
        const type = String(el.type || 'text').toLowerCase();
        return ['text', 'number', 'search', 'url', 'email', 'tel', 'password', ''].indexOf(type) >= 0;
    }

    function typableFields(panel) {
        return Array.from(panel.querySelectorAll('input, textarea, [contenteditable="true"]')).filter(isTypableField);
    }

    function fieldKey(el) {
        const label = el.previousElementSibling && el.previousElementSibling.tagName === 'LABEL'
            ? String(el.previousElementSibling.textContent || '').trim()
            : '';
        return [
            el.tagName,
            el.type || '',
            el.id || '',
            el.name || '',
            el.dataset.elementId || '',
            el.dataset.questionId || '',
            el.dataset.questionTitle || '',
            el.dataset.property || '',
            el.placeholder || '',
            label
        ].join('|');
    }

    function fieldIdentity(panel, el) {
        const key = fieldKey(el);
        const matches = typableFields(panel).filter(function (item) { return fieldKey(item) === key; });
        return key + '::' + Math.max(0, matches.indexOf(el));
    }

    function findFieldByIdentity(panel, identity) {
        if (!identity) return null;
        const splitAt = identity.lastIndexOf('::');
        const key = splitAt >= 0 ? identity.slice(0, splitAt) : identity;
        const index = splitAt >= 0 ? parseInt(identity.slice(splitAt + 2), 10) || 0 : 0;
        const matches = typableFields(panel).filter(function (item) { return fieldKey(item) === key; });
        return matches[index] || null;
    }

    function focusedTypableField(panel) {
        const active = document.activeElement;
        if (active && panel.contains(active) && isTypableField(active)) return active;
        return panel.querySelector('input[data-interacting="true"], textarea[data-interacting="true"], [contenteditable="true"][data-interacting="true"]');
    }

    function captureFieldFocus(panel) {
        const field = focusedTypableField(panel);
        if (!field) return null;
        const captured = {
            identity: fieldIdentity(panel, field),
            value: field.isContentEditable ? field.innerHTML : field.value
        };
        if (!field.isContentEditable && typeof field.selectionStart === 'number') {
            captured.start = field.selectionStart;
            captured.end = field.selectionEnd;
        }
        return captured;
    }

    function restoreFieldFocus(panel, captured) {
        if (!captured) return;
        const field = findFieldByIdentity(panel, captured.identity);
        if (!field) return;
        if (!field.isContentEditable && captured.value != null && field.value !== captured.value) {
            field.value = captured.value;
        }
        field.focus();
        if (!field.isContentEditable && typeof captured.start === 'number' && field.setSelectionRange) {
            try { field.setSelectionRange(captured.start, captured.end); } catch (e) {}
        }
        field.dataset.interacting = 'true';
    }

    Editor.PropertiesPanel = {
        activeTab: 'general', // Track active tab
        _renderedSelectedId: null,
        _renderedTab: null,
        
        init: function(getSelectedElement, getCurrentQuiz, getCurrentPageIndex, getCurrentView, updateElementDisplay, autosaveQuiz, renderPages, renderCanvas, getCurrentViewSettings, applyCanvasSize, debounce, deleteSelectedElement, updateElementPropertiesInQuiz, updateElementConfigInQuiz) {
            this.getSelectedElement = getSelectedElement;
            this.getCurrentQuiz = getCurrentQuiz;
            this.getCurrentPageIndex = getCurrentPageIndex;
            this.getCurrentView = getCurrentView;
            this.updateElementDisplay = updateElementDisplay;
            this.autosaveQuiz = autosaveQuiz;
            this.renderPages = renderPages;
            this.renderCanvas = renderCanvas;
            this.getCurrentViewSettings = getCurrentViewSettings;
            this.applyCanvasSize = applyCanvasSize;
            this.debounce = debounce;
            this.deleteSelectedElement = deleteSelectedElement;
            this.updateElementPropertiesInQuiz = updateElementPropertiesInQuiz;
            this.updateElementConfigInQuiz = updateElementConfigInQuiz;
            this.bindPropertiesWheelScroll();
        },

        propertiesScroller: function() {
            return document.querySelector('.properties-content') || document.querySelector('.editor-properties');
        },

        bindPropertiesWheelScroll: function() {
            const pane = document.querySelector('.editor-properties');
            if (!pane || pane.dataset.wheelScrollBound === 'true') return;
            pane.dataset.wheelScrollBound = 'true';
            pane.addEventListener('wheel', function(event) {
                const target = event.target;
                if (!target || !pane.contains(target)) return;
                const tag = target.tagName;
                const type = String(target.type || '').toLowerCase();
                const eatsWheel = tag === 'SELECT' || tag === 'TEXTAREA' ||
                    (tag === 'INPUT' && (type === 'number' || type === 'range' || type === 'text' || type === ''));
                if (!eatsWheel) return;
                const scroller = Editor.PropertiesPanel.propertiesScroller();
                if (!scroller) return;
                const maxScroll = scroller.scrollHeight - scroller.clientHeight;
                if (maxScroll <= 0) return;
                event.preventDefault();
                let delta = event.deltaY;
                if (event.deltaMode === 1) delta *= 16;
                if (event.deltaMode === 2) delta *= scroller.clientHeight;
                scroller.scrollTop = Math.max(0, Math.min(maxScroll, scroller.scrollTop + delta));
            }, { passive: false });
        },
        
        questionElementForSelection: function(selectedElement) {
            if (!selectedElement) return null;
            if (selectedElement.is_question && selectedElement.type !== 'answer_input' && selectedElement.type !== 'answer_display') {
                return selectedElement;
            }
            const parentId = selectedElement.parent_id;
            if (!parentId || (selectedElement.type !== 'answer_input' && selectedElement.type !== 'answer_display')) {
                return selectedElement.is_question ? selectedElement : null;
            }
            const currentQuiz = this.getCurrentQuiz ? this.getCurrentQuiz() : null;
            const currentPageIndex = this.getCurrentPageIndex ? this.getCurrentPageIndex() : 0;
            const page = currentQuiz && currentQuiz.pages && currentQuiz.pages[currentPageIndex];
            const stored = page && page.elements && page.elements[parentId];
            if (!stored || !stored.is_question) return null;
            const live = Object.assign({}, stored, { id: parentId, is_question: true });
            if (window.QuestionUtils) {
                QuestionUtils.ensureQuestions(live, parentId);
                stored.questions = live.questions;
                stored.question_config = live.question_config;
            }
            return live;
        },

        persistLiveEdits: function(pageIndex) {
            const panel = document.getElementById('properties-panel');
            if (!panel) return;

            const selectedElement = this.getSelectedElement ? this.getSelectedElement() : null;
            const currentQuiz = this.getCurrentQuiz ? this.getCurrentQuiz() : null;
            const currentPageIndex = pageIndex !== undefined && pageIndex !== null
                ? pageIndex
                : (this.getCurrentPageIndex ? this.getCurrentPageIndex() : 0);
            const page = currentQuiz && currentQuiz.pages && currentQuiz.pages[currentPageIndex];
            if (!page) return;

            // Panel inputs belong to the page that was last drawn. After a page
            // change they must not be written onto the new page, even if that
            // page happens to reuse an element id.
            const renderedPageIndex = Editor.CanvasRenderer ? Editor.CanvasRenderer._renderedPageIndex : null;
            const panelStillOnThisPage = renderedPageIndex === undefined || renderedPageIndex === null
                || renderedPageIndex === currentPageIndex;

            const activeEditor = panel.querySelector('.richtext-editor, [contenteditable="true"]');
            if (panelStillOnThisPage && activeEditor && activeEditor.classList.contains('richtext-editor') && activeEditor.dataset.elementId) {
                const editorElementId = activeEditor.dataset.elementId;
                const editorBelongsHere = Editor.QuizStructure && Editor.QuizStructure.elementBelongsToPage
                    ? Editor.QuizStructure.elementBelongsToPage(page, { id: editorElementId })
                    : !!(page.elements && page.elements[editorElementId]);
                if (editorBelongsHere && page.elements[editorElementId]) {
                    if (!page.elements[editorElementId].properties) {
                        page.elements[editorElementId].properties = {};
                    }
                    page.elements[editorElementId].properties.content = activeEditor.innerHTML;
                    page.elements[editorElementId].content = activeEditor.innerHTML;
                    if (selectedElement && selectedElement.id === editorElementId) {
                        selectedElement.content = activeEditor.innerHTML;
                    }
                }
            }

            const syncSelectedLayoutFromCanvas = () => {
                if (!selectedElement || !selectedElement.id) return;
                const dom = document.getElementById(selectedElement.id);
                if (!dom) return;
                const width = parseFloat(dom.style.width);
                const height = parseFloat(dom.style.height);
                const x = parseFloat(dom.style.left);
                const y = parseFloat(dom.style.top);
                if (Number.isFinite(x)) selectedElement.x = x;
                if (Number.isFinite(y)) selectedElement.y = y;
                if (Number.isFinite(width) && width > 0) selectedElement.width = width;
                if (Number.isFinite(height) && height > 0) selectedElement.height = height;
            };

            const persistQuestionField = (elementId, questionId, field, value) => {
                if (!panelStillOnThisPage || !elementId) return;
                const stored = page.elements && page.elements[elementId];
                const selectedIsTarget = !!(selectedElement && selectedElement.id === elementId);
                const target = selectedIsTarget ? selectedElement : stored;
                if (!target) return;
                if (window.QuestionUtils) {
                    // Stored page elements are keyed by id and do not carry an id field.
                    // Pass the dictionary key so extra questions are not rebuilt as one blank question.
                    QuestionUtils.ensureQuestions(target, elementId);
                    const match = (target.questions || []).find(item => item.id === (questionId || elementId)) || target.questions[0];
                    if (match) match[field] = value;
                    QuestionUtils.syncPrimary(target);
                    if (stored && stored !== target) {
                        stored.questions = target.questions;
                        stored.question_config = target.question_config;
                    }
                } else {
                    if (!target.question_config) target.question_config = {};
                    target.question_config[field] = value;
                    if (field === 'question_title') target.question_title = value;
                    if (field === 'question_correct_answer') target.question_correct_answer = value;
                }
                if (selectedIsTarget) {
                    syncSelectedLayoutFromCanvas();
                }
                if (Editor.QuizStructure && Editor.QuizStructure.setPageElement && page.elements && page.elements[elementId]) {
                    const toSave = Object.assign({}, target, {
                        id: elementId,
                        questions: target.questions,
                        question_config: target.question_config,
                        is_question: target.is_question !== undefined ? target.is_question : !!(stored && stored.is_question)
                    });
                    currentQuiz.pages[currentPageIndex] = Editor.QuizStructure.setPageElement(page, toSave);
                }
            };

            panel.querySelectorAll('input[data-question-title="true"]').forEach(questionTitleInput => {
                persistQuestionField(
                    questionTitleInput.dataset.elementId,
                    questionTitleInput.dataset.questionId,
                    'question_title',
                    questionTitleInput.value
                );
            });

            panel.querySelectorAll('.correct-answer-input-container input[type="text"]').forEach(correctAnswerInput => {
                persistQuestionField(
                    correctAnswerInput.dataset.elementId,
                    correctAnswerInput.dataset.questionId,
                    'question_correct_answer',
                    correctAnswerInput.value
                );
            });

            panel.querySelectorAll('.correct-answer-input-container select[data-correct-answer="true"]').forEach(correctAnswerSelect => {
                persistQuestionField(
                    correctAnswerSelect.dataset.elementId,
                    correctAnswerSelect.dataset.questionId,
                    'question_correct_answer',
                    correctAnswerSelect.value
                );
            });

            const correctAnswerChecks = panel.querySelectorAll('.correct-answer-input-container input[type="checkbox"][data-correct-answer="true"]');
            if (correctAnswerChecks.length) {
                const grouped = {};
                correctAnswerChecks.forEach(checkbox => {
                    const key = (checkbox.dataset.elementId || '') + '::' + (checkbox.dataset.questionId || checkbox.dataset.elementId || '');
                    if (!grouped[key]) grouped[key] = { elementId: checkbox.dataset.elementId, questionId: checkbox.dataset.questionId, values: [] };
                    if (checkbox.checked) grouped[key].values.push(checkbox.value);
                });
                Object.keys(grouped).forEach(key => {
                    persistQuestionField(grouped[key].elementId, grouped[key].questionId, 'question_correct_answer', grouped[key].values);
                });
            }
        },

        render: function() {
            const panel = document.getElementById('properties-panel');
            if (!panel) return;
            
            const selectedElement = this.getSelectedElement ? this.getSelectedElement() : null;
            const selectedId = selectedElement && selectedElement.id ? selectedElement.id : null;
            const sameSelection = this._renderedSelectedId === selectedId;
            const sameTab = this._renderedTab === this.activeTab;
            const activeEditor = panel.querySelector('.richtext-editor, [contenteditable="true"]');
            const editingSameElement = !!(activeEditor && selectedElement && activeEditor.dataset.elementId === selectedElement.id);
            const focusedField = focusedTypableField(panel);

            // Don't re-render if font size dropdown is currently open/interacting
            const activeSelect = panel.querySelector('select[data-interacting="true"]');
            if (sameSelection && sameTab && activeSelect) {
                this.persistLiveEdits();
                return;
            }

            // Keep focus in any typable settings box while it is updating live.
            // Switching tabs or selecting another element still rebuilds the panel.
            if (sameSelection && sameTab && focusedField) {
                this.persistLiveEdits();
                return;
            }
            
            // Keep the current rich text editor only while the same element is still selected.
            // Clicking another element must rebuild the panel so focus can move.
            if (editingSameElement && sameTab && (activeEditor.dataset.interacting === 'true' || document.activeElement === activeEditor)) {
                this.persistLiveEdits();
                return;
            }
            if (activeEditor && document.activeElement === activeEditor) {
                activeEditor.dataset.interacting = 'false';
                activeEditor.blur();
            }

            const capturedFocus = (sameSelection && sameTab) ? captureFieldFocus(panel) : null;

            this.persistLiveEdits();
            if (Editor.flushLiveEditorState) {
                Editor.flushLiveEditorState();
            }
            if (selectedElement && Editor.QuizStructure && Editor.QuizStructure.getViewElements) {
                const currentQuiz = this.getCurrentQuiz ? this.getCurrentQuiz() : null;
                const currentPageIndex = this.getCurrentPageIndex ? this.getCurrentPageIndex() : 0;
                const currentView = this.getCurrentView ? this.getCurrentView() : 'display';
                const page = currentQuiz && currentQuiz.pages && currentQuiz.pages[currentPageIndex];
                const liveElements = page ? (Editor.QuizStructure.getViewElements(page, currentView) || []) : [];
                const liveElement = liveElements.find(el => el.id === selectedElement.id);
                if (liveElement) {
                    selectedElement.x = liveElement.x;
                    selectedElement.y = liveElement.y;
                    selectedElement.width = liveElement.width;
                    selectedElement.height = liveElement.height;
                    selectedElement.rotation = liveElement.rotation;
                    if (liveElement.content !== undefined) {
                        selectedElement.content = liveElement.content;
                    }
                }
            }
            
            // Save scroll position before clearing panel
            const scrollableContainer = panel.querySelector('.properties-content') || panel;
            let savedScrollTop = 0;
            if (scrollableContainer && scrollableContainer.scrollTop !== undefined) {
                savedScrollTop = scrollableContainer.scrollTop;
                // Save to cookie
                if (typeof setCookie === 'function') {
                    const quizId = typeof getQuizIdGlobal === 'function' ? getQuizIdGlobal() : '';
                    const cookieName = `properties_panel_scroll_${quizId}_${this.getCurrentPageIndex ? this.getCurrentPageIndex() : 0}`;
                    setCookie(cookieName, savedScrollTop.toString(), 365);
                }
            }
            
            panel.innerHTML = '';

            // Create tabs container
            const tabsContainer = document.createElement('div');
            tabsContainer.className = 'properties-tabs';
            tabsContainer.style.cssText = 'display: flex; border-bottom: 2px solid #ddd; margin-bottom: 1rem;';
            
            const generalTab = document.createElement('button');
            generalTab.textContent = 'General';
            generalTab.className = 'properties-tab';
            generalTab.dataset.tab = 'general';
            generalTab.style.cssText = 'flex: 1; padding: 0.75rem; border: none; background: ' + (this.activeTab === 'general' ? '#2196F3' : '#f5f5f5') + '; color: ' + (this.activeTab === 'general' ? 'white' : '#333') + '; cursor: pointer; font-weight: ' + (this.activeTab === 'general' ? 'bold' : 'normal') + ';';
            generalTab.onclick = () => {
                this.activeTab = 'general';
                this.render();
            };
            
            const visibilityTab = document.createElement('button');
            visibilityTab.textContent = 'Visibility';
            visibilityTab.className = 'properties-tab';
            visibilityTab.dataset.tab = 'visibility';
            visibilityTab.style.cssText = 'flex: 1; padding: 0.75rem; border: none; background: ' + (this.activeTab === 'visibility' ? '#2196F3' : '#f5f5f5') + '; color: ' + (this.activeTab === 'visibility' ? 'white' : '#333') + '; cursor: pointer; font-weight: ' + (this.activeTab === 'visibility' ? 'bold' : 'normal') + ';';
            visibilityTab.onclick = () => {
                this.activeTab = 'visibility';
                this.render();
            };
            
            const mediaTab = document.createElement('button');
            mediaTab.textContent = 'Media';
            mediaTab.className = 'properties-tab';
            mediaTab.dataset.tab = 'media';
            mediaTab.style.cssText = 'flex: 1; padding: 0.75rem; border: none; background: ' + (this.activeTab === 'media' ? '#2196F3' : '#f5f5f5') + '; color: ' + (this.activeTab === 'media' ? 'white' : '#333') + '; cursor: pointer; font-weight: ' + (this.activeTab === 'media' ? 'bold' : 'normal') + ';';
            mediaTab.onclick = () => {
                this.activeTab = 'media';
                this.render();
            };
            
            tabsContainer.appendChild(generalTab);
            tabsContainer.appendChild(visibilityTab);
            tabsContainer.appendChild(mediaTab);

            const questionElement = this.questionElementForSelection(selectedElement);
            const showQuestionTab = !!(questionElement && questionElement.is_question);
            if (showQuestionTab) {
                const questionTab = document.createElement('button');
                questionTab.textContent = 'Question';
                questionTab.className = 'properties-tab';
                questionTab.dataset.tab = 'question';
                questionTab.style.cssText = 'flex: 1; padding: 0.75rem; border: none; background: ' + (this.activeTab === 'question' ? '#2196F3' : '#f5f5f5') + '; color: ' + (this.activeTab === 'question' ? 'white' : '#333') + '; cursor: pointer; font-weight: ' + (this.activeTab === 'question' ? 'bold' : 'normal') + ';';
                questionTab.onclick = () => {
                    this.activeTab = 'question';
                    this.render();
                };
                tabsContainer.appendChild(questionTab);
            } else if (this.activeTab === 'question') {
                this.activeTab = 'general';
            }
            panel.appendChild(tabsContainer);
            
            // Create content container
            const contentContainer = document.createElement('div');
            contentContainer.className = 'properties-content';
            contentContainer.style.cssText = 'overflow-y: auto;';
            
            // Render appropriate content based on active tab
            if (this.activeTab === 'general') {
                if (selectedElement) {
                    if (Editor.PropertiesPanel.renderGeneralProperties) {
                        Editor.PropertiesPanel.renderGeneralProperties.call(this, contentContainer, selectedElement);
                    }
                } else {
                    if (Editor.PropertiesPanel.renderPageProperties) {
                        Editor.PropertiesPanel.renderPageProperties.call(this, contentContainer);
                    }
                }
            } else if (this.activeTab === 'visibility') {
                // Always show visibility order, regardless of element selection
                if (Editor.PropertiesPanel.renderPageVisibilityProperties) {
                    Editor.PropertiesPanel.renderPageVisibilityProperties.call(this, contentContainer);
                }
            } else if (this.activeTab === 'media') {
                // Always show media controls, regardless of element selection
                if (Editor.PropertiesPanel.renderPageMediaProperties) {
                    Editor.PropertiesPanel.renderPageMediaProperties.call(this, contentContainer);
                }
            } else if (this.activeTab === 'question') {
                if (questionElement && Editor.PropertiesPanel.renderQuestionProperties) {
                    Editor.PropertiesPanel.renderQuestionProperties.call(this, contentContainer, questionElement);
                } else {
                    const empty = document.createElement('div');
                    empty.style.cssText = 'padding: 1rem; color: #666;';
                    empty.textContent = 'Select a question element to edit its questions.';
                    contentContainer.appendChild(empty);
                }
            }
            
            panel.appendChild(contentContainer);
            this._renderedSelectedId = selectedId;
            this._renderedTab = this.activeTab;
            restoreFieldFocus(panel, capturedFocus);
            
            // Restore scroll position after rendering. The live panel position wins
            // over the cookie so an edit redraw does not jump away from the field.
            if (savedScrollTop > 0 || typeof getCookie === 'function') {
                const restoreScroll = function () {
                    const newScrollableContainer = panel.querySelector('.properties-content') || panel;
                    if (!newScrollableContainer) return;
                    let scrollToRestore = savedScrollTop;
                    if (savedScrollTop <= 0 && typeof getCookie === 'function') {
                        const quizId = typeof getQuizIdGlobal === 'function' ? getQuizIdGlobal() : '';
                        const cookieName = `properties_panel_scroll_${quizId}_${this.getCurrentPageIndex ? this.getCurrentPageIndex() : 0}`;
                        const savedScroll = getCookie(cookieName);
                        if (savedScroll !== null && savedScroll !== undefined) {
                            const scrollValue = parseInt(savedScroll, 10);
                            if (!isNaN(scrollValue) && scrollValue >= 0) {
                                scrollToRestore = scrollValue;
                            }
                        }
                    }
                    newScrollableContainer.scrollTop = scrollToRestore;
                }.bind(this);
                restoreScroll();
                // Use requestAnimationFrame to ensure DOM is fully rendered
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        const newScrollableContainer = panel.querySelector('.properties-content') || panel;
                        if (newScrollableContainer) {
                            restoreScroll();
                            
                            // Add scroll event listener to continuously save scroll position
                            if (typeof setCookie === 'function') {
                                let scrollSaveTimeout = null;
                                const self = this;
                                newScrollableContainer.addEventListener('scroll', () => {
                                    // Debounce scroll saves
                                    if (scrollSaveTimeout) {
                                        clearTimeout(scrollSaveTimeout);
                                    }
                                    scrollSaveTimeout = setTimeout(() => {
                                        const quizId = typeof getQuizIdGlobal === 'function' ? getQuizIdGlobal() : '';
                                        const cookieName = `properties_panel_scroll_${quizId}_${self.getCurrentPageIndex ? self.getCurrentPageIndex() : 0}`;
                                        setCookie(cookieName, newScrollableContainer.scrollTop.toString(), 365);
                                        scrollSaveTimeout = null;
                                    }, 200);
                                });
                            }
                        }
                    });
                });
            }
        },
        
        getDragAfterElement: function(container, y) {
            const draggableElements = [...container.querySelectorAll('.draggable-item:not(.dragging)')];
            
            return draggableElements.reduce((closest, child) => {
                const box = child.getBoundingClientRect();
                const offset = y - box.top - box.height / 2;
                
                if (offset < 0 && offset > closest.offset) {
                    return { offset: offset, element: child };
                } else {
                    return closest;
                }
            }, { offset: Number.NEGATIVE_INFINITY }).element;
        },
        
        addPropertyInput: function(container, label, value, onChange) {
            const group = document.createElement('div');
            group.className = 'property-group';
            
            const labelEl = document.createElement('label');
            labelEl.textContent = label;
            labelEl.style.cssText = 'display: block; margin-bottom: 0.5rem; font-size: 0.9rem; font-weight: 500;';
            
            const input = document.createElement('input');
            input.type = 'text';
            input.value = value || '';
            input.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px;';
            input.onchange = onChange;
            
            group.appendChild(labelEl);
            group.appendChild(input);
            container.appendChild(group);
        },
        
        addPropertyTextarea: function(container, label, value, onChange) {
            const group = document.createElement('div');
            group.className = 'property-group';
            
            const labelEl = document.createElement('label');
            labelEl.textContent = label;
            labelEl.style.cssText = 'display: block; margin-bottom: 0.5rem; font-size: 0.9rem; font-weight: 500;';
            
            const textarea = document.createElement('textarea');
            textarea.value = value || '';
            textarea.style.cssText = 'width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 4px; min-height: 100px; resize: vertical;';
            textarea.onchange = onChange;
            
            group.appendChild(labelEl);
            group.appendChild(textarea);
            container.appendChild(group);
        }
    };
})();
