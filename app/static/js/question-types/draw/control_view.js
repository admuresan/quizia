/**
 * Draw question type - Control view
 * Tabs per participant drawing, exclusive global grid vs one drawing,
 * correct picture shown in addition to the current display.
 */

var QuestionTypes = QuestionTypes || {};
QuestionTypes.Draw = QuestionTypes.Draw || {};

QuestionTypes.Draw.ControlView = (function() {
    const Common = QuestionTypes.Common;
    window.drawControlTabs = window.drawControlTabs || {};

    function normalizeUrl(url) {
        if (!url) return '';
        if (typeof url !== 'string') {
            url = url.url || url.media_url || (url.filename ? '/api/media/serve/' + url.filename : '');
        }
        if (!url) return '';
        if (window.UrlUtils && window.UrlUtils.normalizeMediaUrl) {
            return window.UrlUtils.normalizeMediaUrl(url);
        }
        if (window.appUrl && url.charAt(0) === '/') {
            return window.appUrl(url);
        }
        return url;
    }

    function resolveCorrectSrc(correctAnswer) {
        return normalizeUrl(correctAnswer);
    }

    function ensureVisibility(questionId, participants) {
        if (!window.answerVisibility) window.answerVisibility = {};
        if (!window.answerVisibility[questionId]) {
            window.answerVisibility[questionId] = {
                visibleParticipants: new Set(),
                controlAnswerVisible: false,
                showAllDrawings: false
            };
        }
        const vis = window.answerVisibility[questionId];
        if (!(vis.visibleParticipants instanceof Set)) {
            vis.visibleParticipants = new Set(vis.visibleParticipants || []);
        }
        if (vis.showAllDrawings === undefined) vis.showAllDrawings = false;
        if (vis.controlAnswerVisible === undefined) vis.controlAnswerVisible = false;
        return vis;
    }

    function currentAnswerVisibility(questionId) {
        const vis = ensureVisibility(questionId, {});
        return {
            visibleParticipantIds: Array.from(vis.visibleParticipants || []),
            controlAnswerVisible: !!vis.controlAnswerVisible,
            showAllDrawings: !!vis.showAllDrawings
        };
    }

    function overlayShouldStayVisible(questionId) {
        const vis = ensureVisibility(questionId, {});
        return !!(vis.showAllDrawings || (vis.visibleParticipants && vis.visibleParticipants.size) || vis.controlAnswerVisible);
    }

    function emitOverlay(questionId, options, visible) {
        if (!window.socket) return;
        const answerVisibility = currentAnswerVisibility(questionId);
        if (window.noteAnswerOverlayToggle) {
            window.noteAnswerOverlayToggle(questionId, visible, answerVisibility);
        }
        window.socket.emit('quizmaster_toggle_answer_display', {
            room_code: window.roomCode,
            question_id: questionId,
            visible: visible,
            answers: options.answers || {},
            participants: options.participants || {},
            questionTitle: options.questionTitle || 'Question',
            answerType: 'draw',
            imageSrc: options.imageSrc || '',
            answerVisibility: answerVisibility,
            correctAnswer: options.correctAnswer
        });
    }

    function render(container, options) {
        const questionId = options.questionId;
        const questionTitle = options.questionTitle || 'Question';
        const answers = options.answers || {};
        const participants = options.participants || {};
        const onMarkAnswer = options.onMarkAnswer || null;
        const imageSrc = options.imageSrc || '';
        const question = options.question || null;
        const correctAnswer = question ? (
            (question.question_config && question.question_config.question_correct_answer !== undefined)
                ? question.question_config.question_correct_answer
                : (question.question_correct_answer !== undefined ? question.question_correct_answer :
                   (question.correct_answer !== undefined ? question.correct_answer : null))
        ) : (options.correctAnswer || null);
        const correctSrc = resolveCorrectSrc(correctAnswer);
        const vis = ensureVisibility(questionId, participants);
        const overlay = window.answerOverlay || {};
        if (overlay.visible && overlay.question_id === questionId && overlay.answerVisibility) {
            if (Array.isArray(overlay.answerVisibility.visibleParticipantIds)) {
                vis.visibleParticipants = new Set(overlay.answerVisibility.visibleParticipantIds);
            }
            if (overlay.answerVisibility.showAllDrawings !== undefined) {
                vis.showAllDrawings = !!overlay.answerVisibility.showAllDrawings;
            }
            if (overlay.answerVisibility.controlAnswerVisible !== undefined) {
                vis.controlAnswerVisible = !!overlay.answerVisibility.controlAnswerVisible;
            }
        }

        container.style.backgroundColor = 'white';
        container.style.border = '2px solid #2196F3';
        container.style.borderRadius = '8px';
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
        container.style.position = 'relative';
        container.style.width = '100%';
        container.style.height = '100%';
        container.style.overflow = 'hidden';
        container.style.boxSizing = 'border-box';

        const titleHeader = document.createElement('div');
        titleHeader.style.cssText = 'font-weight: bold; font-size: 1.1rem; color: #2196F3; padding: 0.75rem 1rem; border-bottom: 2px solid #2196F3; display: flex; justify-content: space-between; align-items: center; position: sticky; top: 0; background: white; z-index: 10; flex-shrink: 0; gap: 0.5rem;';

        const titleText = document.createElement('div');
        titleText.textContent = questionTitle;
        titleHeader.appendChild(titleText);

        const toggleContainer = document.createElement('div');
        toggleContainer.style.cssText = 'display: flex; align-items: center; gap: 0.5rem;';

        const toggleLabel = document.createElement('label');
        toggleLabel.textContent = 'Show on Display';
        toggleLabel.style.cssText = 'font-size: 0.85rem; color: #666; cursor: pointer;';

        const toggleSwitch = document.createElement('input');
        toggleSwitch.type = 'checkbox';
        toggleSwitch.className = 'answer-display-toggle';
        toggleSwitch.dataset.questionId = questionId;
        toggleSwitch.dataset.drawGlobal = 'true';
        const overlayVisible = !!(window.isAnswerOverlayVisible && window.isAnswerOverlayVisible(questionId));
        toggleSwitch.checked = overlayVisible && !!vis.showAllDrawings;
        toggleLabel.htmlFor = toggleSwitch.id = 'toggle-' + questionId;
        toggleContainer.appendChild(toggleLabel);
        toggleContainer.appendChild(toggleSwitch);
        titleHeader.appendChild(toggleContainer);
        container.appendChild(titleHeader);

        const body = document.createElement('div');
        body.style.cssText = 'flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden;';

        const tabBar = document.createElement('div');
        tabBar.style.cssText = 'display: flex; gap: 0.25rem; padding: 0.5rem; overflow-x: auto; flex-shrink: 0; border-bottom: 1px solid #eee;';

        const tabContent = document.createElement('div');
        tabContent.style.cssText = 'flex: 1; min-height: 0; overflow: auto; padding: 0.75rem; display: flex; flex-direction: column; gap: 0.5rem;';

        const participantIds = Object.keys(participants || {});
        let selectedId = window.drawControlTabs[questionId];
        if (!selectedId || participantIds.indexOf(selectedId) === -1) {
            selectedId = participantIds[0] || null;
        }
        window.drawControlTabs[questionId] = selectedId;

        function refreshTabs() {
            tabBar.innerHTML = '';
            participantIds.forEach(function (participantId) {
                const participant = participants[participantId] || {};
                const tab = document.createElement('button');
                tab.type = 'button';
                tab.textContent = participant.name || 'Participant';
                const selected = participantId === selectedId;
                tab.style.cssText = 'padding: 0.35rem 0.7rem; border: 1px solid #2196F3; border-radius: 4px; cursor: pointer; white-space: nowrap; background:' + (selected ? '#2196F3' : 'white') + '; color:' + (selected ? 'white' : '#2196F3') + ';';
                tab.onclick = function () {
                    selectedId = participantId;
                    window.drawControlTabs[questionId] = selectedId;
                    renderSelectedTab();
                    refreshTabs();
                };
                tabBar.appendChild(tab);
            });
        }

        function renderSelectedTab() {
            tabContent.innerHTML = '';
            if (!selectedId) {
                const empty = document.createElement('div');
                empty.textContent = 'No participants yet';
                empty.style.cssText = 'color: #666; font-style: italic;';
                tabContent.appendChild(empty);
                return;
            }

            const participant = participants[selectedId] || {};
            const answerData = answers[selectedId];
            const drawingSrc = answerData && answerData.answer ? String(answerData.answer) : '';

            const header = document.createElement('div');
            header.style.cssText = 'display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;';

            const name = document.createElement('div');
            name.textContent = participant.name || 'Participant';
            name.style.cssText = 'font-weight: 600;';
            header.appendChild(name);

            if (answerData && answerData.submission_time !== undefined && Common && Common.formatSubmissionTime) {
                const time = document.createElement('div');
                time.textContent = Common.formatSubmissionTime(answerData.submission_time);
                time.style.cssText = 'color: #666; font-size: 0.85rem;';
                header.appendChild(time);
            }

            const showBtn = document.createElement('button');
            showBtn.type = 'button';
            const showingThis = overlayVisibleNow() && vis.visibleParticipants.has(selectedId) && !vis.showAllDrawings;
            showBtn.textContent = showingThis ? 'Showing on Display' : 'Show on Display';
            showBtn.style.cssText = 'padding: 0.35rem 0.7rem; border: none; border-radius: 4px; cursor: pointer; color: white; background:' + (showingThis ? '#4CAF50' : '#2196F3') + ';';
            showBtn.disabled = !drawingSrc;
            if (!drawingSrc) showBtn.style.opacity = '0.5';
            showBtn.onclick = function () {
                if (!drawingSrc) return;
                const currentlyShowing = overlayVisibleNow() && vis.visibleParticipants.has(selectedId) && !vis.showAllDrawings;
                if (currentlyShowing) {
                    vis.visibleParticipants.clear();
                    vis.showAllDrawings = false;
                    emitOverlay(questionId, Object.assign({}, options, { correctAnswer: correctAnswer }), overlayShouldStayVisible(questionId));
                } else {
                    vis.showAllDrawings = false;
                    vis.visibleParticipants = new Set([selectedId]);
                    emitOverlay(questionId, Object.assign({}, options, { correctAnswer: correctAnswer }), true);
                }
                toggleSwitch.checked = false;
                renderSelectedTab();
            };
            header.appendChild(showBtn);

            const correctCheck = document.createElement('input');
            correctCheck.type = 'checkbox';
            correctCheck.className = 'correct-checkbox';
            correctCheck.dataset.participantId = selectedId;
            correctCheck.dataset.questionId = questionId;
            correctCheck.checked = !!(answerData && answerData.correct);
            correctCheck.disabled = !answerData;
            correctCheck.style.cssText = 'position: absolute; opacity: 0; pointer-events: none; width: 0; height: 0;';

            const correctToggle = document.createElement('div');
            correctToggle.textContent = '✓';
            correctToggle.title = 'Toggle correct answer';
            correctToggle.style.cssText = 'font-size: 1.1rem; cursor: pointer; color: ' + (correctCheck.checked ? '#4CAF50' : '#999') + '; opacity: ' + (correctCheck.checked ? '1' : '0.4') + ';';
            if (!answerData) correctToggle.style.cursor = 'not-allowed';
            correctToggle.onclick = function () {
                if (!answerData) return;
                correctCheck.checked = !correctCheck.checked;
                correctToggle.style.color = correctCheck.checked ? '#4CAF50' : '#999';
                correctToggle.style.opacity = correctCheck.checked ? '1' : '0.4';
                if (onMarkAnswer) {
                    onMarkAnswer(selectedId, questionId, correctCheck.checked, parseInt(bonusInput.value, 10) || 0);
                }
            };
            header.appendChild(correctCheck);
            header.appendChild(correctToggle);

            const bonusContainer = document.createElement('div');
            bonusContainer.style.cssText = 'display: flex; align-items: center; gap: 0.15rem;';
            const bonusLabel = document.createElement('div');
            bonusLabel.textContent = '+';
            bonusLabel.style.cssText = 'font-weight: bold; color: #666;';
            bonusContainer.appendChild(bonusLabel);
            const bonusInput = document.createElement('input');
            bonusInput.type = 'number';
            bonusInput.className = 'bonus-points-input';
            bonusInput.dataset.participantId = selectedId;
            bonusInput.dataset.questionId = questionId;
            bonusInput.min = '0';
            bonusInput.value = (answerData && answerData.bonus_points) || 0;
            bonusInput.disabled = !answerData;
            bonusInput.style.cssText = 'width: 48px; padding: 0.1rem 0.2rem; border: 1px solid #ddd; border-radius: 3px;';
            const syncBonus = function (debounce) {
                if (!answerData || !onMarkAnswer) return;
                onMarkAnswer(selectedId, questionId, correctCheck.checked, parseInt(bonusInput.value, 10) || 0, { debounce: !!debounce });
            };
            bonusInput.addEventListener('input', function () { syncBonus(true); });
            bonusInput.addEventListener('change', function () { syncBonus(false); });
            bonusInput.addEventListener('blur', function () { syncBonus(false); });
            bonusContainer.appendChild(bonusInput);
            header.appendChild(bonusContainer);
            tabContent.appendChild(header);

            if (drawingSrc) {
                const img = document.createElement('img');
                img.src = drawingSrc;
                img.alt = (participant.name || 'Participant') + ' drawing';
                img.style.cssText = 'max-width: 100%; max-height: 100%; object-fit: contain; border: 1px solid #ddd; border-radius: 4px; background: white;';
                tabContent.appendChild(img);
            } else {
                const waiting = document.createElement('div');
                waiting.textContent = 'Waiting for drawing...';
                waiting.style.cssText = 'color: #999; font-style: italic;';
                tabContent.appendChild(waiting);
            }
        }

        function overlayVisibleNow() {
            return !!(window.isAnswerOverlayVisible && window.isAnswerOverlayVisible(questionId));
        }

        toggleSwitch.addEventListener('change', function () {
            if (toggleSwitch.checked) {
                vis.showAllDrawings = true;
                vis.visibleParticipants = new Set();
                emitOverlay(questionId, Object.assign({}, options, { correctAnswer: correctAnswer }), true);
            } else {
                vis.showAllDrawings = false;
                emitOverlay(questionId, Object.assign({}, options, { correctAnswer: correctAnswer }), overlayShouldStayVisible(questionId));
            }
            renderSelectedTab();
        });

        refreshTabs();
        body.appendChild(tabBar);
        body.appendChild(tabContent);

        if (correctSrc) {
            const correctRow = document.createElement('div');
            correctRow.style.cssText = 'display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.75rem; border-top: 1px solid #c8e6c9; background: #e8f5e9; flex-shrink: 0;';
            const correctLabel = document.createElement('div');
            correctLabel.textContent = 'Correct';
            correctLabel.style.cssText = 'font-weight: 600; color: #008000;';
            correctRow.appendChild(correctLabel);

            const thumb = document.createElement('img');
            thumb.src = correctSrc;
            thumb.alt = 'Correct answer';
            thumb.style.cssText = 'height: 36px; width: 36px; object-fit: contain; border: 1px solid #00FF00; background: white;';
            correctRow.appendChild(thumb);

            const showCorrect = document.createElement('button');
            showCorrect.type = 'button';
            showCorrect.textContent = vis.controlAnswerVisible ? 'Hide correct answer' : 'Show correct answer';
            showCorrect.style.cssText = 'margin-left: auto; padding: 0.35rem 0.7rem; border: none; border-radius: 4px; cursor: pointer; color: white; background:' + (vis.controlAnswerVisible ? '#4CAF50' : '#2196F3') + ';';
            showCorrect.onclick = function () {
                vis.controlAnswerVisible = !vis.controlAnswerVisible;
                emitOverlay(questionId, Object.assign({}, options, { correctAnswer: correctAnswer }), overlayShouldStayVisible(questionId));
                showCorrect.textContent = vis.controlAnswerVisible ? 'Hide correct answer' : 'Show correct answer';
                showCorrect.style.background = vis.controlAnswerVisible ? '#4CAF50' : '#2196F3';
            };
            correctRow.appendChild(showCorrect);
            body.appendChild(correctRow);
        }

        container.appendChild(body);
        renderSelectedTab();
    }

    return { render: render };
})();
