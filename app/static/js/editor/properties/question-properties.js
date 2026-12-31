// Question tab: one or more question configs on a display element.
(function () {
    'use strict';

    if (typeof Editor === 'undefined') window.Editor = {};
    if (!Editor.PropertiesPanel) Editor.PropertiesPanel = {};

    function normalizeMediaUrlSafe(url) {
        if (!url || typeof url !== 'string') return url || '';
        if (url.startsWith('/')) return url;
        if (window.Editor && Editor.Utils && Editor.Utils.normalizeMediaUrl) {
            return Editor.Utils.normalizeMediaUrl(url);
        }
        if (window.UrlUtils && window.UrlUtils.normalizeMediaUrl) {
            return window.UrlUtils.normalizeMediaUrl(url);
        }
        return url;
    }

    function fieldStyle() {
        return 'width:100%;padding:0.5rem;border:1px solid #ddd;border-radius:4px;box-sizing:border-box;';
    }

    function currentPage(self) {
        const quiz = self.getCurrentQuiz && self.getCurrentQuiz();
        const index = self.getCurrentPageIndex ? self.getCurrentPageIndex() : 0;
        return quiz && quiz.pages ? quiz.pages[index] : null;
    }

    function saveElement(self, element) {
        if (window.QuestionUtils) QuestionUtils.syncPrimary(element);
        const page = currentPage(self);
        const quiz = self.getCurrentQuiz && self.getCurrentQuiz();
        const index = self.getCurrentPageIndex ? self.getCurrentPageIndex() : 0;
        if (page && Editor.QuizStructure && Editor.QuizStructure.setPageElement) {
            const next = Editor.QuizStructure.setPageElement(page, element);
            if (quiz && quiz.pages && quiz.pages[index] !== next) {
                quiz.pages[index] = next;
            }
        } else if (self.updateElementPropertiesInQuiz) {
            self.updateElementPropertiesInQuiz(element);
        }
        if (self.autosaveQuiz) self.autosaveQuiz();
    }

    function ensureChildLayouts(self, element, question) {
        const page = currentPage(self);
        if (!page || !question || !window.QuestionUtils) return;
        if (!page.views) page.views = {};
        ['participant', 'control'].forEach(function (viewName) {
            if (!page.views[viewName]) {
                page.views[viewName] = { view_config: {}, local_element_configs: {} };
            }
            if (!page.views[viewName].local_element_configs) {
                page.views[viewName].local_element_configs = {};
            }
            if (!page.views[viewName].local_element_configs[element.id]) {
                page.views[viewName].local_element_configs[element.id] = { config: {} };
            }
        });

        const isPrimary = QuestionUtils.isPrimaryQuestion(element.id, question.id);
        const participantView = page.views.participant;
        const controlView = page.views.control;
        const dims = QuestionUtils.defaultAnswerInputDimensions(question.question_type || 'text');
        const displayHeight = (question.question_type === 'draw') ? 420 : 300;

        if (isPrimary) {
            const participantLocal = participantView.local_element_configs[element.id];
            const controlLocal = controlView.local_element_configs[element.id];
            if (!participantLocal.answer_input_config) {
                participantLocal.answer_input_config = { x: 5, y: 0, width: dims.width, height: dims.height, rotation: 0 };
            }
            if (!controlLocal.answer_display_config) {
                controlLocal.answer_display_config = { x: 0, y: 0, width: 600, height: displayHeight, rotation: 0 };
            }
            return;
        }

        const primaryInput = participantView.local_element_configs[element.id].answer_input_config || { x: 5, y: 0, width: dims.width, height: dims.height };
        const primaryDisplay = controlView.local_element_configs[element.id].answer_display_config || { x: 0, y: 0, width: 600, height: 300 };
        const extraCount = (element.questions || []).findIndex(function (item) { return item.id === question.id; });
        const offset = Math.max(1, extraCount);

        const inputChild = { parent_id: element.id, question_id: question.id, type: 'answer_input' };
        const displayChild = { parent_id: element.id, question_id: question.id, type: 'answer_display' };
        const inputLayout = QuestionUtils.childLayoutConfig(participantView, inputChild, 'answer_input_config', true);
        const displayLayout = QuestionUtils.childLayoutConfig(controlView, displayChild, 'answer_display_config', true);
        if (inputLayout && inputLayout.x === undefined) {
            inputLayout.x = primaryInput.x || 5;
            inputLayout.y = (primaryInput.y || 0) + ((primaryInput.height || dims.height) + 20) * offset;
            inputLayout.width = dims.width;
            inputLayout.height = dims.height;
            inputLayout.rotation = 0;
        }
        if (displayLayout && displayLayout.x === undefined) {
            displayLayout.x = primaryDisplay.x || 0;
            displayLayout.y = (primaryDisplay.y || 0) + ((primaryDisplay.height || 300) + 20) * offset;
            displayLayout.width = 600;
            displayLayout.height = displayHeight;
            displayLayout.rotation = 0;
        }
    }

    function listSourceQuestions(self, selectedElement, currentQuestionId) {
        const quiz = self.getCurrentQuiz && self.getCurrentQuiz();
        const items = [];
        (quiz && quiz.pages ? quiz.pages : []).forEach(function (page, pageIndex) {
            if (!window.QuestionUtils) return;
            QuestionUtils.pageQuestions(page).forEach(function (item) {
                if (item.id === currentQuestionId) return;
                if ((item.config.question_type || 'text') !== 'text') return;
                items.push({
                    id: item.id,
                    label: (page.name || ('Page ' + (pageIndex + 1))) + ': ' + (item.config.question_title || item.element.element_name || 'Text question')
                });
            });
        });
        return items;
    }

    function renderCorrectAnswer(self, container, selectedElement, question, questionIndex) {
        const group = document.createElement('div');
        group.className = 'property-group';
        const label = document.createElement('label');
        label.textContent = 'Correct Answer';
        group.appendChild(label);

        const inputContainer = document.createElement('div');
        inputContainer.className = 'correct-answer-input-container';
        inputContainer.style.marginTop = '0.5rem';

        const currentType = question.question_type || 'text';
        const currentCorrectAnswer = question.question_correct_answer !== undefined ? question.question_correct_answer : '';

        const saveAnswer = function (value) {
            question.question_correct_answer = value;
            selectedElement.questions[questionIndex] = question;
            saveElement(self, selectedElement);
        };

        if (currentType === 'text' || currentType === 'stopwatch') {
            const textInput = document.createElement('input');
            textInput.type = 'text';
            textInput.dataset.elementId = selectedElement.id;
            textInput.dataset.questionId = question.id;
            textInput.value = currentCorrectAnswer || '';
            textInput.style.cssText = fieldStyle();
            textInput.dataset.interacting = 'false';
            textInput.addEventListener('focus', function () { textInput.dataset.interacting = 'true'; });
            textInput.addEventListener('blur', function () {
                saveAnswer(textInput.value);
                textInput.dataset.interacting = 'false';
            });
            textInput.addEventListener('input', function () { saveAnswer(textInput.value); });
            inputContainer.appendChild(textInput);
        } else if (currentType === 'radio') {
            const select = document.createElement('select');
            select.style.cssText = fieldStyle();
            select.dataset.elementId = selectedElement.id;
            select.dataset.questionId = question.id;
            select.dataset.correctAnswer = 'true';
            const emptyOption = document.createElement('option');
            emptyOption.value = '';
            emptyOption.textContent = '-- Select --';
            select.appendChild(emptyOption);
            (question.options || []).forEach(function (option) {
                const optionEl = document.createElement('option');
                optionEl.value = option;
                optionEl.textContent = option;
                if (currentCorrectAnswer === option) optionEl.selected = true;
                select.appendChild(optionEl);
            });
            select.addEventListener('change', function () { saveAnswer(select.value); });
            inputContainer.appendChild(select);
        } else if (currentType === 'checkbox') {
            const selectedAnswers = Array.isArray(currentCorrectAnswer) ? currentCorrectAnswer : (currentCorrectAnswer ? [currentCorrectAnswer] : []);
            (question.options || []).forEach(function (option) {
                const row = document.createElement('label');
                row.style.cssText = 'display:flex;align-items:center;gap:0.5rem;padding:0.25rem 0;cursor:pointer;';
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.value = option;
                checkbox.checked = selectedAnswers.includes(option);
                checkbox.dataset.elementId = selectedElement.id;
                checkbox.dataset.questionId = question.id;
                checkbox.dataset.correctAnswer = 'true';
                checkbox.onchange = function () {
                    const next = Array.from(inputContainer.querySelectorAll('input[type="checkbox"]:checked')).map(function (cb) { return cb.value; });
                    saveAnswer(next);
                };
                row.appendChild(checkbox);
                row.appendChild(document.createTextNode(option));
                inputContainer.appendChild(row);
            });
        } else if (currentType === 'draw') {
            const drawCorrect = document.createElement('div');
            drawCorrect.style.cssText = 'border:2px solid #ddd;border-radius:4px;padding:0.5rem;background:#f9f9f9;';
            let currentSrc = '';
            if (typeof currentCorrectAnswer === 'string') currentSrc = currentCorrectAnswer;
            else if (currentCorrectAnswer && typeof currentCorrectAnswer === 'object') {
                currentSrc = currentCorrectAnswer.url || currentCorrectAnswer.media_url ||
                    (currentCorrectAnswer.filename ? '/api/media/serve/' + currentCorrectAnswer.filename : '');
            }
            const preview = document.createElement('img');
            preview.alt = 'Correct answer picture';
            preview.style.cssText = 'max-width:100%;max-height:140px;object-fit:contain;display:' + (currentSrc ? 'block' : 'none') + ';margin-bottom:0.5rem;border:1px solid #ccc;border-radius:4px;background:white;';
            if (currentSrc) preview.src = normalizeMediaUrlSafe(currentSrc);
            drawCorrect.appendChild(preview);
            const hint = document.createElement('div');
            hint.style.cssText = 'font-size:0.9rem;color:#666;margin-bottom:0.5rem;';
            hint.textContent = currentSrc ? 'Correct answer picture' : 'Upload or choose the correct answer picture';
            drawCorrect.appendChild(hint);
            const chooseBtn = document.createElement('button');
            chooseBtn.type = 'button';
            chooseBtn.textContent = currentSrc ? 'Change picture' : 'Choose picture';
            chooseBtn.style.cssText = 'padding:0.4rem 0.8rem;cursor:pointer;';
            chooseBtn.onclick = function () {
                const openModal = (window.Editor && Editor.MediaModal && Editor.MediaModal.open)
                    ? Editor.MediaModal.open.bind(Editor.MediaModal)
                    : (window.MediaModal && window.MediaModal.open ? window.MediaModal.open.bind(window.MediaModal) : null);
                if (!openModal) return;
                openModal(function (selectedMedia) {
                    if (!selectedMedia || selectedMedia.media_type !== 'image') return;
                    const value = selectedMedia.url || (selectedMedia.filename ? '/api/media/serve/' + selectedMedia.filename : '');
                    if (!value) return;
                    saveAnswer(value);
                    preview.src = normalizeMediaUrlSafe(value);
                    preview.style.display = 'block';
                    hint.textContent = 'Correct answer picture';
                    chooseBtn.textContent = 'Change picture';
                }, 'images');
            };
            drawCorrect.appendChild(chooseBtn);
            inputContainer.appendChild(drawCorrect);
        } else if (currentType === 'image_click') {
            const imageContainer = document.createElement('div');
            imageContainer.style.cssText = 'border:2px solid #ddd;border-radius:4px;padding:0.5rem;background:#f9f9f9;';
            let imageSrc = null;
            if (selectedElement.type === 'image' || selectedElement.media_type === 'image') {
                imageSrc = selectedElement.media_url || selectedElement.src ||
                    (selectedElement.file_name ? '/api/media/serve/' + selectedElement.file_name : '') ||
                    (selectedElement.filename ? '/api/media/serve/' + selectedElement.filename : '');
            }
            if (imageSrc) {
                const img = document.createElement('img');
                img.src = normalizeMediaUrlSafe(imageSrc);
                img.style.cssText = 'max-width:100%;height:auto;cursor:crosshair;border:1px solid #ccc;border-radius:4px;';
                img.alt = 'Click to set correct answer';
                let currentCoords = null;
                if (currentCorrectAnswer && typeof currentCorrectAnswer === 'object') currentCoords = currentCorrectAnswer;
                else if (typeof currentCorrectAnswer === 'string') {
                    try { currentCoords = JSON.parse(currentCorrectAnswer); } catch (e) { currentCoords = null; }
                }
                const indicator = document.createElement('div');
                indicator.style.cssText = 'position:absolute;width:20px;height:20px;border:3px solid #4CAF50;border-radius:50%;background:rgba(76,175,80,0.3);pointer-events:none;transform:translate(-50%,-50%);display:none;';
                const wrapper = document.createElement('div');
                wrapper.style.cssText = 'position:relative;display:inline-block;width:100%;';
                wrapper.appendChild(img);
                wrapper.appendChild(indicator);
                const updateIndicator = function (coords) {
                    if (coords && coords.x !== undefined && coords.y !== undefined) {
                        indicator.style.left = coords.x + '%';
                        indicator.style.top = coords.y + '%';
                        indicator.style.display = 'block';
                    } else {
                        indicator.style.display = 'none';
                    }
                };
                if (currentCoords) {
                    img.onload = function () { updateIndicator(currentCoords); };
                    if (img.complete) img.onload();
                }
                const coordsDisplay = document.createElement('div');
                coordsDisplay.style.cssText = 'margin-top:0.5rem;font-size:0.9rem;color:#666;';
                coordsDisplay.textContent = currentCoords
                    ? 'Coordinates: (' + currentCoords.x.toFixed(1) + '%, ' + currentCoords.y.toFixed(1) + '%)'
                    : 'Click on the image to set correct answer coordinates';
                img.onclick = function (e) {
                    const rect = img.getBoundingClientRect();
                    const coords = {
                        x: ((e.clientX - rect.left) / rect.width) * 100,
                        y: ((e.clientY - rect.top) / rect.height) * 100
                    };
                    saveAnswer(coords);
                    updateIndicator(coords);
                    coordsDisplay.textContent = 'Coordinates: (' + coords.x.toFixed(1) + '%, ' + coords.y.toFixed(1) + '%)';
                };
                imageContainer.appendChild(wrapper);
                imageContainer.appendChild(coordsDisplay);
            } else {
                const noImageMsg = document.createElement('div');
                noImageMsg.style.cssText = 'padding:1rem;text-align:center;color:#999;font-style:italic;';
                noImageMsg.textContent = 'This question element must be an image to set coordinates';
                imageContainer.appendChild(noImageMsg);
            }
            inputContainer.appendChild(imageContainer);
        }

        group.appendChild(inputContainer);
        container.appendChild(group);
    }

    function renderQuestionCard(self, container, selectedElement, question, questionIndex, questionCount) {
        const card = document.createElement('div');
        card.className = 'question-config-card';
        card.dataset.questionId = question.id;
        card.style.cssText = 'border:1px solid #ddd;border-radius:6px;padding:0.75rem;margin-bottom:0.75rem;background:#fafafa;';

        const header = document.createElement('div');
        header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:0.6rem;';
        const heading = document.createElement('div');
        heading.style.fontWeight = '600';
        heading.textContent = 'Question ' + (questionIndex + 1);
        header.appendChild(heading);
        if (questionCount > 1 && questionIndex > 0) {
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.textContent = 'Remove';
            removeBtn.style.cssText = 'padding:0.2rem 0.5rem;cursor:pointer;';
            removeBtn.onclick = function () {
                const page = currentPage(self);
                QuestionUtils.removeQuestion(selectedElement, question.id);
                if (page && page.views) {
                    ['participant', 'control'].forEach(function (viewName) {
                        const local = page.views[viewName] && page.views[viewName].local_element_configs &&
                            page.views[viewName].local_element_configs[selectedElement.id];
                        if (local && local.question_child_configs) {
                            delete local.question_child_configs[question.id];
                        }
                    });
                }
                saveElement(self, selectedElement);
                if (self.renderCanvas) self.renderCanvas();
                self.render();
            };
            header.appendChild(removeBtn);
        }
        card.appendChild(header);

        const titleGroup = document.createElement('div');
        titleGroup.className = 'property-group';
        const titleLabel = document.createElement('label');
        titleLabel.textContent = 'Question Title';
        const titleInput = document.createElement('input');
        titleInput.type = 'text';
        titleInput.dataset.elementId = selectedElement.id;
        titleInput.dataset.questionId = question.id;
        titleInput.dataset.questionTitle = 'true';
        titleInput.value = question.question_title || '';
        titleInput.style.cssText = fieldStyle();
        titleInput.dataset.interacting = 'false';
        const saveTitle = function () {
            question.question_title = titleInput.value;
            selectedElement.questions[questionIndex] = question;
            saveElement(self, selectedElement);
        };
        titleInput.addEventListener('focus', function () { titleInput.dataset.interacting = 'true'; });
        titleInput.addEventListener('blur', function () {
            titleInput.dataset.interacting = 'false';
            saveTitle();
            if (self.renderCanvas) self.renderCanvas();
        });
        titleInput.addEventListener('input', function () {
            saveTitle();
            if (self.debounce && self.renderCanvas) {
                self.debounce(function () { self.renderCanvas({ skipProperties: true }); }, 300)();
            }
        });
        titleGroup.appendChild(titleLabel);
        titleGroup.appendChild(titleInput);
        card.appendChild(titleGroup);

        const typeGroup = document.createElement('div');
        typeGroup.className = 'property-group';
        const typeLabel = document.createElement('label');
        typeLabel.textContent = 'Answer Type';
        const typeSelect = document.createElement('select');
        typeSelect.style.cssText = fieldStyle();
        [
            { value: 'text', label: 'Text Box' },
            { value: 'radio', label: 'Multiple Choice' },
            { value: 'checkbox', label: 'Checkbox' },
            { value: 'image_click', label: 'Image Click' },
            { value: 'draw', label: 'Draw' },
            { value: 'stopwatch', label: 'Stopwatch' }
        ].forEach(function (option) {
            const optionEl = document.createElement('option');
            optionEl.value = option.value;
            optionEl.textContent = option.label;
            let currentType = question.question_type || 'text';
            if (currentType === 'multiple_choice') currentType = 'radio';
            if (currentType === option.value) optionEl.selected = true;
            typeSelect.appendChild(optionEl);
        });
        typeSelect.onchange = function () {
            const newType = typeSelect.value;
            question.question_type = newType;
            if (newType === 'draw' && !question.draw_background) {
                const isImageQuestion = selectedElement.type === 'image' || selectedElement.media_type === 'image';
                const imageSrc = isImageQuestion
                    ? (selectedElement.media_url || selectedElement.src ||
                        (selectedElement.file_name ? '/api/media/serve/' + selectedElement.file_name : '') ||
                        (selectedElement.filename ? '/api/media/serve/' + selectedElement.filename : ''))
                    : '';
                question.draw_background = imageSrc ? 'picture' : 'blank';
                question.draw_background_image = imageSrc || '';
            }
            if (newType === 'radio' || newType === 'checkbox') {
                if (!question.options || !question.options.length) {
                    question.options = ['Option 1', 'Option 2', 'Option 3'];
                }
                delete question.anonymous_answers;
            } else {
                delete question.options;
                delete question.options_from_question_id;
            }
            if (newType !== 'text') delete question.anonymous_answers;
            if (newType !== 'stopwatch') {
                delete question.timer_start_method;
                delete question.timer_play_control_id;
            }
            selectedElement.questions[questionIndex] = question;
            ensureChildLayouts(self, selectedElement, question);
            saveElement(self, selectedElement);
            if (self.renderCanvas) self.renderCanvas();
            self.render();
        };
        typeGroup.appendChild(typeLabel);
        typeGroup.appendChild(typeSelect);
        card.appendChild(typeGroup);

        const selectedType = question.question_type || 'text';

        if (selectedType === 'text') {
            const anonymousGroup = document.createElement('div');
            anonymousGroup.className = 'property-group';
            const anonymousLabel = document.createElement('label');
            anonymousLabel.style.cssText = 'display:flex;align-items:center;gap:0.4rem;cursor:pointer;';
            const anonymousCheckbox = document.createElement('input');
            anonymousCheckbox.type = 'checkbox';
            anonymousCheckbox.checked = !!question.anonymous_answers;
            anonymousCheckbox.onchange = function () {
                question.anonymous_answers = anonymousCheckbox.checked;
                selectedElement.questions[questionIndex] = question;
                saveElement(self, selectedElement);
            };
            anonymousLabel.appendChild(anonymousCheckbox);
            anonymousLabel.appendChild(document.createTextNode('Show answers anonymously on display'));
            anonymousGroup.appendChild(anonymousLabel);
            card.appendChild(anonymousGroup);
        }

        if (selectedType === 'image_click' || selectedType === 'image') {
            const mainImageGroup = document.createElement('div');
            mainImageGroup.className = 'property-group';
            const mainImageLabel = document.createElement('label');
            mainImageLabel.style.cssText = 'display:flex;align-items:center;gap:0.4rem;cursor:pointer;';
            const mainImageCheckbox = document.createElement('input');
            mainImageCheckbox.type = 'checkbox';
            mainImageCheckbox.checked = !!question.show_on_main_image;
            mainImageCheckbox.onchange = function () {
                question.show_on_main_image = mainImageCheckbox.checked;
                selectedElement.questions[questionIndex] = question;
                saveElement(self, selectedElement);
            };
            mainImageLabel.appendChild(mainImageCheckbox);
            mainImageLabel.appendChild(document.createTextNode('Show on main image'));
            mainImageGroup.appendChild(mainImageLabel);
            card.appendChild(mainImageGroup);
        }

        if (selectedType === 'radio' || selectedType === 'checkbox') {
            const sourceGroup = document.createElement('div');
            sourceGroup.className = 'property-group';
            const sourceLabel = document.createElement('label');
            sourceLabel.textContent = 'Use answers from';
            const sourceSelect = document.createElement('select');
            sourceSelect.style.cssText = fieldStyle();
            const noneOption = document.createElement('option');
            noneOption.value = '';
            noneOption.textContent = 'Typed options';
            sourceSelect.appendChild(noneOption);
            listSourceQuestions(self, selectedElement, question.id).forEach(function (item) {
                const option = document.createElement('option');
                option.value = item.id;
                option.textContent = item.label;
                if (question.options_from_question_id === item.id) option.selected = true;
                sourceSelect.appendChild(option);
            });
            sourceSelect.onchange = function () {
                if (sourceSelect.value) question.options_from_question_id = sourceSelect.value;
                else delete question.options_from_question_id;
                selectedElement.questions[questionIndex] = question;
                saveElement(self, selectedElement);
                self.render();
            };
            sourceGroup.appendChild(sourceLabel);
            sourceGroup.appendChild(sourceSelect);
            card.appendChild(sourceGroup);
        }

        renderCorrectAnswer(self, card, selectedElement, question, questionIndex);

        if (selectedType === 'stopwatch') {
            const timerGroup = document.createElement('div');
            timerGroup.className = 'property-group';
            const timerLabel = document.createElement('label');
            timerLabel.textContent = 'Timer Start Method';
            const timerSelect = document.createElement('select');
            timerSelect.style.cssText = fieldStyle();
            const isPlayable = (window.ElementTypes && window.ElementTypes.isElementPlayable)
                ? window.ElementTypes.isElementPlayable(selectedElement)
                : (selectedElement.type === 'audio' || selectedElement.type === 'video' || selectedElement.type === 'counter' ||
                    selectedElement.media_type === 'audio' || selectedElement.media_type === 'video');
            const options = [
                { value: 'user', label: 'User' },
                { value: 'on_appear', label: 'On Appear' }
            ];
            if (isPlayable) {
                options.push({ value: 'on_play', label: 'On Play' }, { value: 'on_end', label: 'On End' });
            }
            options.forEach(function (option) {
                const optionEl = document.createElement('option');
                optionEl.value = option.value;
                optionEl.textContent = option.label;
                if ((question.timer_start_method || 'user') === option.value) optionEl.selected = true;
                timerSelect.appendChild(optionEl);
            });
            timerSelect.onchange = function () {
                question.timer_start_method = timerSelect.value;
                if (question.timer_start_method === 'on_play' && selectedElement.type === 'music_timer') {
                    const controls = window.MusicTimer ? window.MusicTimer.playControls(selectedElement) : [];
                    const stillPresent = controls.some(function (control) { return control.id === question.timer_play_control_id; });
                    if (!stillPresent) question.timer_play_control_id = controls[0] ? controls[0].id : '';
                }
                selectedElement.questions[questionIndex] = question;
                saveElement(self, selectedElement);
                self.render();
            };
            timerGroup.appendChild(timerLabel);
            timerGroup.appendChild(timerSelect);
            card.appendChild(timerGroup);

            if ((question.timer_start_method || 'user') === 'on_play' && selectedElement.type === 'music_timer') {
                const playGroup = document.createElement('div');
                playGroup.className = 'property-group';
                const playLabel = document.createElement('label');
                playLabel.textContent = 'Play Control';
                const playSelect = document.createElement('select');
                playSelect.style.cssText = fieldStyle();
                const controls = window.MusicTimer ? window.MusicTimer.playControls(selectedElement) : [];
                if (!controls.length) {
                    const emptyOption = document.createElement('option');
                    emptyOption.value = '';
                    emptyOption.textContent = 'No play controls yet';
                    playSelect.appendChild(emptyOption);
                    playSelect.disabled = true;
                } else {
                    const selectedId = controls.some(function (control) { return control.id === question.timer_play_control_id; })
                        ? question.timer_play_control_id
                        : controls[0].id;
                    controls.forEach(function (control, index) {
                        const optionEl = document.createElement('option');
                        optionEl.value = control.id;
                        optionEl.textContent = window.MusicTimer.controlLabel(control, index);
                        if (control.id === selectedId) optionEl.selected = true;
                        playSelect.appendChild(optionEl);
                    });
                    if (question.timer_play_control_id !== selectedId) {
                        question.timer_play_control_id = selectedId;
                        selectedElement.questions[questionIndex] = question;
                        saveElement(self, selectedElement);
                    }
                }
                playSelect.onchange = function () {
                    question.timer_play_control_id = playSelect.value;
                    selectedElement.questions[questionIndex] = question;
                    saveElement(self, selectedElement);
                };
                playGroup.appendChild(playLabel);
                playGroup.appendChild(playSelect);
                card.appendChild(playGroup);
            }
        }

        if (selectedType === 'radio' || selectedType === 'checkbox') {
            const optionsDiv = document.createElement('div');
            optionsDiv.className = 'property-group';
            if (question.options_from_question_id) {
                optionsDiv.innerHTML = '<label>Options</label><div style="color:#666;font-size:0.9rem;">Options are filled from the collected answers during the quiz.</div>';
            } else {
                optionsDiv.innerHTML = '<label>Options (one per line)</label>';
                const textarea = document.createElement('textarea');
                textarea.value = (question.options || []).join('\n');
                textarea.rows = 5;
                textarea.style.cssText = fieldStyle();
                textarea.onchange = function () {
                    question.options = textarea.value.split('\n').filter(function (item) { return item.trim(); });
                    selectedElement.questions[questionIndex] = question;
                    saveElement(self, selectedElement);
                    if (self.renderCanvas) self.renderCanvas();
                    self.render();
                };
                optionsDiv.appendChild(textarea);
            }
            card.appendChild(optionsDiv);
        }

        const plusBtn = document.createElement('button');
        plusBtn.type = 'button';
        plusBtn.className = 'question-add-btn';
        plusBtn.textContent = '+';
        plusBtn.title = 'Add another question';
        plusBtn.style.cssText = 'display:block;width:100%;margin-top:0.5rem;padding:0.45rem;cursor:pointer;font-size:1.2rem;font-weight:bold;';
        plusBtn.onclick = function () {
            const added = QuestionUtils.addQuestion(selectedElement);
            ensureChildLayouts(self, selectedElement, added);
            saveElement(self, selectedElement);
            if (self.renderCanvas) self.renderCanvas();
            self.render();
        };
        card.appendChild(plusBtn);
        container.appendChild(card);
    }

    Editor.PropertiesPanel.renderQuestionProperties = function (container, selectedElement) {
        const self = this;
        if (self.questionElementForSelection) {
            selectedElement = self.questionElementForSelection(selectedElement) || selectedElement;
        }
        if (!selectedElement || !selectedElement.is_question) {
            const empty = document.createElement('div');
            empty.style.cssText = 'padding:1rem;color:#666;';
            empty.textContent = 'Mark this element as a question on the General tab to configure questions.';
            container.appendChild(empty);
            return;
        }
        if (!window.QuestionUtils) {
            container.textContent = 'Question helpers failed to load.';
            return;
        }
        QuestionUtils.ensureQuestions(selectedElement);
        selectedElement.questions.forEach(function (question) {
            ensureChildLayouts(self, selectedElement, question);
        });
        selectedElement.questions.forEach(function (question, index) {
            renderQuestionCard(self, container, selectedElement, question, index, selectedElement.questions.length);
        });
    };
})();
