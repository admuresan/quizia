// Copy a page from another quiz into the current editor quiz.
// Copies display, participant, and control views, then remaps element IDs
// and internal references so the page belongs to the destination quiz.

(function(Editor) {
    'use strict';

    const SPECIAL_IDS = new Set(['appearance-control-modal', 'appearance_control_modal']);
    const VIEW_NAMES = ['display', 'participant', 'control'];

    let callbacks = {};
    let quizList = [];
    let currentUsername = '';
    let selectedQuizId = null;
    let selectedQuiz = null;
    let selectedPageIndex = -1;
    let previewView = 'display';
    let loadToken = 0;

    function basePath() {
        return window.APP_BASE_PATH || '';
    }

    function deepClone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function collectPageElementIds(page) {
        const ids = new Set();
        if (!page) return ids;

        const elements = page.elements && typeof page.elements === 'object' && !Array.isArray(page.elements)
            ? page.elements
            : {};
        Object.keys(elements).forEach((id) => {
            if (id && !SPECIAL_IDS.has(id)) ids.add(id);
            const props = elements[id] && elements[id].properties;
            if (props && typeof props.id === 'string' && props.id && !SPECIAL_IDS.has(props.id)) {
                ids.add(props.id);
            }
            const questions = elements[id] && elements[id].questions;
            if (Array.isArray(questions)) {
                questions.forEach((question) => {
                    if (question && typeof question.id === 'string' && question.id && !SPECIAL_IDS.has(question.id)) {
                        ids.add(question.id);
                    }
                    const sourceId = question && question.options_from_question_id;
                    if (typeof sourceId === 'string' && sourceId && !SPECIAL_IDS.has(sourceId)) {
                        ids.add(sourceId);
                    }
                });
            }
            const sourceId = elements[id] && elements[id].question_config && elements[id].question_config.options_from_question_id;
            if (typeof sourceId === 'string' && sourceId && !SPECIAL_IDS.has(sourceId)) {
                ids.add(sourceId);
            }
        });

        VIEW_NAMES.forEach((viewName) => {
            const view = page.views && page.views[viewName];
            const configs = view && view.local_element_configs;
            if (!configs || typeof configs !== 'object') return;
            Object.keys(configs).forEach((id) => {
                if (id && !SPECIAL_IDS.has(id)) ids.add(id);
            });
        });

        return ids;
    }

    function collectQuizElementIds(quiz) {
        const ids = new Set();
        if (!quiz || !Array.isArray(quiz.pages)) return ids;
        quiz.pages.forEach((page) => {
            collectPageElementIds(page).forEach((id) => ids.add(id));
        });
        return ids;
    }

    function idPrefix(oldId) {
        if (typeof oldId !== 'string') return 'element';
        if (oldId.indexOf('status-podium-') === 0) return 'status-podium';
        if (oldId.indexOf('status-table-') === 0) return 'status-table';
        if (oldId.indexOf('results-winner-') === 0) return 'results-winner';
        if (oldId.indexOf('results-rankings-') === 0) return 'results-rankings';
        return 'element';
    }

    function generateUniqueId(oldId, usedIds) {
        const prefix = idPrefix(oldId);
        let attempt = 0;
        let candidate;
        do {
            attempt += 1;
            candidate = prefix + '-' + Date.now() + '-' + attempt + '-' + Math.floor(Math.random() * 1000);
        } while (usedIds.has(candidate));
        usedIds.add(candidate);
        return candidate;
    }

    function remapValue(value, idMap) {
        if (typeof value === 'string') {
            return Object.prototype.hasOwnProperty.call(idMap, value) ? idMap[value] : value;
        }
        if (Array.isArray(value)) {
            return value.map((item) => remapValue(item, idMap));
        }
        if (value && typeof value === 'object') {
            const remapped = {};
            Object.keys(value).forEach((key) => {
                const newKey = Object.prototype.hasOwnProperty.call(idMap, key) ? idMap[key] : key;
                remapped[newKey] = remapValue(value[key], idMap);
            });
            return remapped;
        }
        return value;
    }

    function clonePageForDestination(sourcePage, destinationQuiz) {
        if (!sourcePage) {
            throw new Error('No page selected');
        }

        let page = deepClone(sourcePage);
        if (Editor.QuizStructure && Editor.QuizStructure.ensurePageNewFormat) {
            page = Editor.QuizStructure.ensurePageNewFormat(page);
        }

        const usedIds = collectQuizElementIds(destinationQuiz);
        const sourceIds = collectPageElementIds(page);
        const idMap = {};
        sourceIds.forEach((oldId) => {
            idMap[oldId] = generateUniqueId(oldId, usedIds);
        });

        page = remapValue(page, idMap);

        if (page.elements && typeof page.elements === 'object') {
            Object.keys(page.elements).forEach((elementId) => {
                const element = page.elements[elementId];
                if (element && element.properties && typeof element.properties === 'object') {
                    element.properties.id = elementId;
                }
            });
        }

        if (!page.page_type) {
            page.page_type = 'quiz_page';
        }

        return page;
    }

    function insertCopiedPage(destinationQuiz, currentPageIndex, copiedPage) {
        if (!destinationQuiz.pages) {
            destinationQuiz.pages = [];
        }
        const insertIndex = (currentPageIndex >= 0 && currentPageIndex < destinationQuiz.pages.length)
            ? currentPageIndex + 1
            : destinationQuiz.pages.length;
        destinationQuiz.pages.splice(insertIndex, 0, copiedPage);
        destinationQuiz.pages.forEach((page, index) => {
            page.page_order = index + 1;
        });
        return insertIndex;
    }

    function getModal() {
        return document.getElementById('copy-page-modal');
    }

    function setStatus(message) {
        const status = document.getElementById('copy-page-status');
        if (status) status.textContent = message || '';
    }

    function pageTypeLabel(page) {
        if (!page) return 'Page';
        if (page.page_type === 'status_page') return 'Status';
        if (page.page_type === 'result_page') return 'Results';
        return 'Quiz';
    }

    function renderQuizList() {
        const list = document.getElementById('copy-page-quiz-list');
        const search = document.getElementById('copy-page-quiz-search');
        if (!list) return;

        const query = ((search && search.value) || '').trim().toLowerCase();
        list.innerHTML = '';

        const filtered = quizList.filter((quiz) => {
            if (!query) return true;
            const name = (quiz.name || '').toLowerCase();
            const creator = (quiz.creator || '').toLowerCase();
            return name.indexOf(query) !== -1 || creator.indexOf(query) !== -1;
        });

        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'copy-page-empty';
            empty.textContent = quizList.length === 0 ? 'No quizzes available.' : 'No quizzes match that search.';
            list.appendChild(empty);
            return;
        }

        filtered.forEach((quiz) => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'copy-page-quiz-item' + (quiz.id === selectedQuizId ? ' active' : '');
            item.dataset.quizId = quiz.id;

            const title = document.createElement('div');
            title.className = 'copy-page-quiz-name';
            title.textContent = quiz.name || 'Untitled Quiz';

            const meta = document.createElement('div');
            meta.className = 'copy-page-quiz-meta';
            const ownership = quiz.creator === currentUsername ? 'Yours' : (quiz.public ? 'Public' : 'Shared');
            meta.textContent = ownership + ' · ' + (quiz.pages_count || 0) + ' pages';

            item.appendChild(title);
            item.appendChild(meta);
            item.addEventListener('click', () => selectQuiz(quiz.id));
            list.appendChild(item);
        });
    }

    function renderPageList() {
        const list = document.getElementById('copy-page-page-list');
        if (!list) return;
        list.innerHTML = '';

        if (!selectedQuiz || !Array.isArray(selectedQuiz.pages) || selectedQuiz.pages.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'copy-page-empty';
            empty.textContent = selectedQuiz ? 'This quiz has no pages.' : 'Select a quiz to see its pages.';
            list.appendChild(empty);
            return;
        }

        selectedQuiz.pages.forEach((page, index) => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'copy-page-page-item' + (index === selectedPageIndex ? ' active' : '');
            item.dataset.pageIndex = String(index);

            const title = document.createElement('div');
            title.className = 'copy-page-page-name';
            title.textContent = page.name || ('Page ' + (index + 1));

            const meta = document.createElement('div');
            meta.className = 'copy-page-page-meta';
            meta.textContent = pageTypeLabel(page);

            item.appendChild(title);
            item.appendChild(meta);
            item.addEventListener('click', () => selectPage(index));
            list.appendChild(item);
        });
    }

    function updateCopyButton() {
        const copyBtn = document.getElementById('copy-page-confirm-btn');
        if (copyBtn) {
            copyBtn.disabled = !(selectedQuiz && selectedPageIndex >= 0 && selectedQuiz.pages[selectedPageIndex]);
        }
    }

    function getViewSize(page, viewName) {
        const view = page && page.views && page.views[viewName];
        const size = view && view.view_config && view.view_config.size;
        return {
            width: (size && size.width) || (viewName === 'participant' ? 390 : viewName === 'control' ? 844 : 1920),
            height: (size && size.height) || (viewName === 'participant' ? 844 : viewName === 'control' ? 390 : 1080)
        };
    }

    function renderStatusOrResultPlaceholder(canvas, page) {
        const placeholder = document.createElement('div');
        placeholder.className = 'copy-page-special-preview';
        const title = document.createElement('h2');
        title.textContent = page.page_type === 'result_page' ? 'Final Results' : 'Current Rankings';
        placeholder.appendChild(title);
        const note = document.createElement('p');
        note.textContent = page.page_type === 'result_page'
            ? 'This results page will show scores from the quiz it is copied into.'
            : 'This status page will show rankings from the quiz it is copied into.';
        placeholder.appendChild(note);
        canvas.appendChild(placeholder);
    }

    function renderPreview() {
        const stage = document.getElementById('copy-page-preview-stage');
        const empty = document.getElementById('copy-page-preview-empty');
        if (!stage) return;

        stage.innerHTML = '';
        const page = selectedQuiz && selectedPageIndex >= 0 ? selectedQuiz.pages[selectedPageIndex] : null;
        if (!page) {
            if (empty) empty.style.display = 'flex';
            return;
        }
        if (empty) empty.style.display = 'none';

        const size = getViewSize(page, previewView);
        const canvas = document.createElement('div');
        canvas.className = 'copy-page-preview-canvas';
        canvas.style.width = size.width + 'px';
        canvas.style.height = size.height + 'px';

        if (window.BackgroundUtils && window.BackgroundUtils.applyBackground) {
            window.BackgroundUtils.applyBackground(canvas, page, selectedQuiz, previewView);
        }

        const isSpecial = page.page_type === 'status_page' || page.page_type === 'result_page';
        if (isSpecial && previewView === 'display') {
            renderStatusOrResultPlaceholder(canvas, page);
        } else if (Editor.QuizStructure && Editor.QuizStructure.getViewElements &&
                   window.RuntimeRenderer && RuntimeRenderer.ElementRenderer) {
            const elements = Editor.QuizStructure.getViewElements(page, previewView) || [];
            elements.forEach((element) => {
                const previewElement = Object.assign({}, element, {
                    id: 'copy-preview-' + element.id,
                    appearance_visible: true
                });
                const parentId = element.parent_id;
                const question = parentId && page.elements ? page.elements[parentId] : null;
                RuntimeRenderer.ElementRenderer.renderElement(canvas, previewElement, {
                    mode: previewView,
                    question: question,
                    questionTitle: question && question.question_config ? question.question_config.question_title : ''
                });
            });
        }

        const stageWidth = stage.clientWidth || 640;
        const stageHeight = stage.clientHeight || 360;
        const scale = Math.min(stageWidth / size.width, stageHeight / size.height, 1);
        const wrapper = document.createElement('div');
        wrapper.className = 'copy-page-preview-scale';
        wrapper.style.width = Math.round(size.width * scale) + 'px';
        wrapper.style.height = Math.round(size.height * scale) + 'px';
        canvas.style.transform = 'scale(' + scale + ')';
        canvas.style.transformOrigin = 'top left';
        wrapper.appendChild(canvas);
        stage.appendChild(wrapper);
    }

    function setPreviewView(viewName) {
        previewView = viewName;
        document.querySelectorAll('#copy-page-modal .copy-page-view-tab').forEach((tab) => {
            tab.classList.toggle('active', tab.dataset.view === viewName);
        });
        renderPreview();
    }

    async function selectQuiz(quizId) {
        selectedQuizId = quizId;
        selectedQuiz = null;
        selectedPageIndex = -1;
        renderQuizList();
        renderPageList();
        renderPreview();
        updateCopyButton();
        setStatus('Loading quiz...');

        const token = ++loadToken;
        try {
            const response = await fetch(basePath() + '/api/quiz/load/' + encodeURIComponent(quizId));
            const data = await response.json();
            if (token !== loadToken) return;
            if (!response.ok || !data.quiz) {
                setStatus(data.error || 'Could not load that quiz.');
                return;
            }

            const quiz = data.quiz;
            if (Editor.QuizStructure && Editor.QuizStructure.ensureQuizNewFormat) {
                selectedQuiz = Editor.QuizStructure.ensureQuizNewFormat(quiz);
            } else {
                selectedQuiz = quiz;
            }
            if (selectedQuiz.pages && selectedQuiz.pages.length > 0) {
                selectedPageIndex = 0;
            }
            renderPageList();
            renderPreview();
            updateCopyButton();
            setStatus('');
        } catch (error) {
            if (token !== loadToken) return;
            console.error('[CopyPageModal] Failed to load quiz', error);
            setStatus('Could not load that quiz.');
        }
    }

    function selectPage(index) {
        selectedPageIndex = index;
        renderPageList();
        renderPreview();
        updateCopyButton();
    }

    async function loadQuizList() {
        setStatus('Loading quizzes...');
        try {
            const [listResponse, authResponse] = await Promise.all([
                fetch(basePath() + '/api/quiz/list'),
                fetch(basePath() + '/api/auth/check')
            ]);
            const listData = await listResponse.json();
            const authData = await authResponse.json();
            currentUsername = authData.username || '';
            quizList = Array.isArray(listData.quizes) ? listData.quizes.slice() : [];
            quizList.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
            renderQuizList();
            setStatus(quizList.length ? '' : 'No quizzes available.');
        } catch (error) {
            console.error('[CopyPageModal] Failed to list quizzes', error);
            setStatus('Could not load quizzes.');
        }
    }

    function openModal() {
        const modal = getModal();
        if (!modal) return;
        selectedQuizId = null;
        selectedQuiz = null;
        selectedPageIndex = -1;
        previewView = 'display';
        const search = document.getElementById('copy-page-quiz-search');
        if (search) search.value = '';
        setPreviewView('display');
        renderPageList();
        renderPreview();
        updateCopyButton();
        modal.style.display = 'flex';
        loadQuizList();
    }

    function closeModal() {
        const modal = getModal();
        if (modal) modal.style.display = 'none';
        loadToken += 1;
    }

    function confirmCopy() {
        if (!selectedQuiz || selectedPageIndex < 0) return;
        const sourcePage = selectedQuiz.pages[selectedPageIndex];
        if (!sourcePage) return;

        const destinationQuiz = callbacks.getCurrentQuiz ? callbacks.getCurrentQuiz() : null;
        if (!destinationQuiz) return;

        const currentPageIndex = callbacks.getCurrentPageIndex ? callbacks.getCurrentPageIndex() : 0;
        const copiedPage = clonePageForDestination(sourcePage, destinationQuiz);
        const newIndex = insertCopiedPage(destinationQuiz, currentPageIndex, copiedPage);
        closeModal();
        if (callbacks.onCopied) {
            callbacks.onCopied(newIndex);
        }
    }

    function bindModalEvents() {
        const modal = getModal();
        if (!modal || modal.dataset.bound === 'true') return;
        modal.dataset.bound = 'true';

        const closeBtn = document.getElementById('copy-page-modal-close');
        const cancelBtn = document.getElementById('copy-page-cancel-btn');
        const copyBtn = document.getElementById('copy-page-confirm-btn');
        const search = document.getElementById('copy-page-quiz-search');

        if (closeBtn) closeBtn.addEventListener('click', closeModal);
        if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
        if (copyBtn) copyBtn.addEventListener('click', confirmCopy);
        if (search) search.addEventListener('input', renderQuizList);

        modal.addEventListener('click', (event) => {
            if (event.target === modal) closeModal();
        });

        document.querySelectorAll('#copy-page-modal .copy-page-view-tab').forEach((tab) => {
            tab.addEventListener('click', () => setPreviewView(tab.dataset.view));
        });

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && modal.style.display === 'flex') {
                closeModal();
            }
        });

        window.addEventListener('resize', () => {
            if (modal.style.display === 'flex') renderPreview();
        });
    }

    Editor.CopyPageModal = {
        init: function(options) {
            callbacks = options || {};
            bindModalEvents();
            const openBtn = document.getElementById('copy-page-from-quiz-btn');
            if (openBtn) {
                openBtn.addEventListener('click', openModal);
            }
        },
        clonePageForDestination: clonePageForDestination,
        insertCopiedPage: insertCopiedPage
    };

    if (typeof window.Editor === 'undefined') {
        window.Editor = {};
    }
    window.Editor.CopyPageModal = Editor.CopyPageModal;
})(typeof Editor !== 'undefined' ? Editor : (window.Editor = window.Editor || {}));
