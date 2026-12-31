// Shared helpers for elements that can hold one or more question configs.
(function (root) {
    'use strict';

    var QUESTION_CONFIG_KEYS = [
        'question_type',
        'question_title',
        'question_correct_answer',
        'options',
        'timer_start_method',
        'timer_play_control_id',
        'anonymous_answers',
        'options_from_question_id',
        'show_on_main_image',
        'draw_background',
        'draw_background_image'
    ];

    function cloneConfig(config) {
        var next = {};
        if (!config || typeof config !== 'object') return next;
        QUESTION_CONFIG_KEYS.forEach(function (key) {
            if (config[key] !== undefined) next[key] = config[key];
        });
        return next;
    }

    function defaultQuestionConfig() {
        return {
            question_type: 'text',
            question_title: '',
            question_correct_answer: ''
        };
    }

    function questionsForElement(element, elementId) {
        if (!element || !element.is_question) return [];
        var stored = element.questions;
        var id = elementId || element.id;
        if (!id && Array.isArray(stored) && stored[0] && stored[0].id) {
            id = stored[0].id;
        }
        if (!id) return [];

        var result = [];
        if (Array.isArray(stored) && stored.length) {
            stored.forEach(function (item, index) {
                if (!item || typeof item !== 'object') return;
                var questionId = item.id || (index === 0 ? id : '');
                if (!questionId) return;
                var config = cloneConfig(item);
                if (index === 0 && !config.question_type) {
                    config = cloneConfig(element.question_config);
                }
                if (!config.question_type) {
                    config.question_type = (index === 0 && element.question_config && element.question_config.question_type) || 'text';
                }
                result.push({ id: questionId, config: config, index: index });
            });
            if (result.length) return result;
        }

        var fallback = cloneConfig(element.question_config);
        if (!fallback.question_type) fallback.question_type = element.question_type || element.answer_type || 'text';
        if (element.question_title && !fallback.question_title) fallback.question_title = element.question_title;
        if (element.question_correct_answer !== undefined && fallback.question_correct_answer === undefined) {
            fallback.question_correct_answer = element.question_correct_answer;
        }
        if (Array.isArray(element.options) && !fallback.options) fallback.options = element.options;
        return [{ id: id, config: fallback, index: 0 }];
    }

    function ensureQuestions(element, elementId) {
        if (!element) return [];
        var id = elementId || element.id || '';
        if (!id && Array.isArray(element.questions) && element.questions[0] && element.questions[0].id) {
            id = element.questions[0].id;
        }
        if (!id) return [];
        var existing = questionsForElement(Object.assign({}, element, { is_question: true, id: id }), id);
        if (!existing.length && Array.isArray(element.questions) && element.questions.length) {
            existing = element.questions.filter(function (item) { return item && typeof item === 'object'; }).map(function (item, index) {
                return { id: item.id || (index === 0 ? id : ''), config: cloneConfig(item), index: index };
            }).filter(function (item) { return !!item.id; });
        }
        if (!existing.length) {
            existing = [{ id: id, config: defaultQuestionConfig(), index: 0 }];
        }
        element.questions = existing.map(function (item, index) {
            var next = Object.assign({ id: item.id || (index === 0 ? id : (id + '-q-' + Date.now() + '-' + index)) }, item.config);
            return next;
        });
        syncPrimary(element);
        return questionsForElement(element, id);
    }

    function syncPrimary(element) {
        if (!element || !Array.isArray(element.questions) || !element.questions.length) return;
        var first = element.questions[0];
        if (!first.id) first.id = element.id;
        var config = cloneConfig(first);
        element.question_config = config;
        element.question_title = config.question_title || '';
        element.question_correct_answer = config.question_correct_answer;
        element.question_type = config.question_type || 'text';
        element.answer_type = config.question_type || 'text';
        if (Array.isArray(config.options)) {
            element.options = config.options;
        }
    }

    function addQuestion(element) {
        ensureQuestions(element);
        var next = Object.assign({ id: element.id + '-q-' + Date.now() + '-' + Math.floor(Math.random() * 1000) }, defaultQuestionConfig());
        element.questions.push(next);
        syncPrimary(element);
        return next;
    }

    function removeQuestion(element, questionId) {
        ensureQuestions(element);
        if (!element.questions || element.questions.length <= 1) return false;
        var before = element.questions.length;
        element.questions = element.questions.filter(function (item) { return item.id !== questionId; });
        syncPrimary(element);
        return element.questions.length !== before;
    }

    function findQuestionOnPage(page, questionId) {
        if (!page || !questionId) return null;
        var elements = page.elements || {};
        var ids = Object.keys(elements);
        for (var i = 0; i < ids.length; i++) {
            var elementId = ids[i];
            var element = elements[elementId];
            var questions = questionsForElement(element, elementId);
            for (var q = 0; q < questions.length; q++) {
                if (questions[q].id === questionId) {
                    return {
                        element: element,
                        elementId: elementId,
                        question: questions[q].config,
                        questionId: questionId,
                        index: questions[q].index
                    };
                }
            }
        }
        return null;
    }

    function pageQuestions(page) {
        var list = [];
        var elements = (page && page.elements) || {};
        Object.keys(elements).forEach(function (elementId) {
            questionsForElement(elements[elementId], elementId).forEach(function (item) {
                list.push({
                    id: item.id,
                    elementId: elementId,
                    element: elements[elementId],
                    config: item.config,
                    index: item.index
                });
            });
        });
        return list;
    }

    function isPrimaryQuestion(parentId, questionId) {
        return !questionId || questionId === parentId;
    }

    function answerChildId(parentId, questionId, kind) {
        var suffix = kind === 'display' ? '-answer-display' : '-answer-input';
        if (isPrimaryQuestion(parentId, questionId)) return parentId + suffix;
        return questionId + suffix;
    }

    function defaultAnswerInputDimensions(answerType) {
        if (answerType === 'stopwatch') return { width: 370, height: 120 };
        if (answerType === 'draw') return { width: 380, height: 280 };
        return { width: 380, height: 175 };
    }

    function childLayoutConfig(view, childElement, configKey, create) {
        if (!view || !childElement || !childElement.parent_id) return null;
        if (!view.local_element_configs) {
            if (!create) return null;
            view.local_element_configs = {};
        }
        var parentId = childElement.parent_id;
        if (!view.local_element_configs[parentId]) {
            if (!create) return null;
            view.local_element_configs[parentId] = { config: {} };
        }
        var parentLocal = view.local_element_configs[parentId];
        var questionId = childElement.question_id || parentId;
        var bucket = parentLocal;
        if (!isPrimaryQuestion(parentId, questionId)) {
            if (!parentLocal.question_child_configs) {
                if (!create) return null;
                parentLocal.question_child_configs = {};
            }
            if (!parentLocal.question_child_configs[questionId]) {
                if (!create) return null;
                parentLocal.question_child_configs[questionId] = {};
            }
            bucket = parentLocal.question_child_configs[questionId];
        }
        if (!bucket[configKey]) {
            if (!create) return bucket[configKey] || null;
            bucket[configKey] = {};
        }
        return bucket[configKey];
    }

    function readChildLayout(page, viewName, childElement, configKey) {
        var view = page && page.views && page.views[viewName];
        return childLayoutConfig(view, childElement, configKey, false);
    }

    function collectQuestionIds(page) {
        var ids = [];
        pageQuestions(page).forEach(function (item) { ids.push(item.id); });
        return ids;
    }

    var api = {
        QUESTION_CONFIG_KEYS: QUESTION_CONFIG_KEYS,
        defaultQuestionConfig: defaultQuestionConfig,
        questionsForElement: questionsForElement,
        ensureQuestions: ensureQuestions,
        syncPrimary: syncPrimary,
        addQuestion: addQuestion,
        removeQuestion: removeQuestion,
        findQuestionOnPage: findQuestionOnPage,
        pageQuestions: pageQuestions,
        isPrimaryQuestion: isPrimaryQuestion,
        answerChildId: answerChildId,
        defaultAnswerInputDimensions: defaultAnswerInputDimensions,
        childLayoutConfig: childLayoutConfig,
        readChildLayout: readChildLayout,
        collectQuestionIds: collectQuestionIds,
        cloneConfig: cloneConfig
    };

    root.QuestionUtils = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : this);
