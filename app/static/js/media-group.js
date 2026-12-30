// Shared media grouping for the quizmaster library and editor media picker.
(function(window) {
    'use strict';

    const STORAGE_KEY = 'quizia.mediaGroupBy';
    const COLLAPSE_KEY = 'quizia.mediaGroupCollapsed';
    const MODES = ['quiz', 'alpha', 'date'];
    const MONTHS = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];

    function normalizeMode(mode) {
        return MODES.indexOf(mode) >= 0 ? mode : 'alpha';
    }

    function getMode() {
        try {
            return normalizeMode(window.localStorage.getItem(STORAGE_KEY));
        } catch (e) {
            return 'alpha';
        }
    }

    function setMode(mode) {
        const next = normalizeMode(mode);
        try {
            window.localStorage.setItem(STORAGE_KEY, next);
        } catch (e) {}
        return next;
    }

    function displayName(file) {
        return String((file && (file.original_name || file.filename)) || '');
    }

    function compareNames(a, b) {
        return displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base' });
    }

    function parseDate(file) {
        const raw = file && file.created_at;
        if (!raw) return null;
        const date = new Date(raw);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function letterKey(file) {
        const name = displayName(file).trim();
        const first = name.charAt(0).toUpperCase();
        return /[A-Z]/.test(first) ? first : '#';
    }

    function monthKey(file) {
        const date = parseDate(file);
        if (!date) {
            return { key: 'unknown', label: 'Unknown date', sort: 0 };
        }
        const year = date.getFullYear();
        const month = date.getMonth();
        return {
            key: year + '-' + String(month + 1).padStart(2, '0'),
            label: MONTHS[month] + ' ' + year,
            sort: year * 12 + month
        };
    }

    function quizRefs(file) {
        return Array.isArray(file && file.referenced_quizzes) ? file.referenced_quizzes : [];
    }

    function groupFiles(files, mode) {
        const items = Array.isArray(files) ? files.slice() : [];
        const groupMode = normalizeMode(mode);
        const groups = [];

        if (groupMode === 'alpha') {
            const buckets = {};
            items.sort(compareNames).forEach(function(file) {
                const key = letterKey(file);
                if (!buckets[key]) buckets[key] = [];
                buckets[key].push(file);
            });
            Object.keys(buckets).sort(function(a, b) {
                if (a === '#') return 1;
                if (b === '#') return -1;
                return a.localeCompare(b);
            }).forEach(function(key) {
                groups.push({ key: key, label: key, files: buckets[key] });
            });
            return groups;
        }

        if (groupMode === 'date') {
            const buckets = {};
            items.forEach(function(file) {
                const info = monthKey(file);
                if (!buckets[info.key]) {
                    buckets[info.key] = { key: info.key, label: info.label, sort: info.sort, files: [] };
                }
                buckets[info.key].files.push(file);
            });
            Object.keys(buckets).map(function(key) { return buckets[key]; })
                .sort(function(a, b) { return b.sort - a.sort; })
                .forEach(function(group) {
                    group.files.sort(function(a, b) {
                        const dateA = parseDate(a);
                        const dateB = parseDate(b);
                        const timeA = dateA ? dateA.getTime() : 0;
                        const timeB = dateB ? dateB.getTime() : 0;
                        if (timeB !== timeA) return timeB - timeA;
                        return compareNames(a, b);
                    });
                    groups.push({ key: group.key, label: group.label, files: group.files });
                });
            return groups;
        }

        const quizBuckets = {};
        const unreferenced = [];
        items.forEach(function(file) {
            const refs = quizRefs(file);
            if (!refs.length) {
                unreferenced.push(file);
                return;
            }
            refs.forEach(function(quiz) {
                const key = quiz.id || quiz.name || 'quiz';
                if (!quizBuckets[key]) {
                    quizBuckets[key] = {
                        key: key,
                        label: quiz.name || 'Untitled Quiz',
                        files: []
                    };
                }
                quizBuckets[key].files.push(file);
            });
        });

        Object.keys(quizBuckets).map(function(key) { return quizBuckets[key]; })
            .sort(function(a, b) { return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }); })
            .forEach(function(group) {
                group.files.sort(compareNames);
                groups.push(group);
            });

        if (unreferenced.length) {
            unreferenced.sort(compareNames);
            groups.push({ key: 'unreferenced', label: 'Unreferenced', files: unreferenced });
        }
        return groups;
    }

    function collapseId(mode, groupKey) {
        return normalizeMode(mode) + ':' + String(groupKey || '');
    }

    function loadCollapsed() {
        try {
            const raw = window.localStorage.getItem(COLLAPSE_KEY) || window.sessionStorage.getItem(COLLAPSE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }

    function saveCollapsed(ids) {
        try {
            window.localStorage.setItem(COLLAPSE_KEY, JSON.stringify(ids));
        } catch (e) {}
    }

    function isCollapsed(mode, groupKey) {
        return loadCollapsed().indexOf(collapseId(mode, groupKey)) >= 0;
    }

    function setCollapsed(mode, groupKey, collapsed) {
        const id = collapseId(mode, groupKey);
        const ids = loadCollapsed().filter(function(item) { return item !== id; });
        if (collapsed) ids.push(id);
        saveCollapsed(ids);
    }

    function applyCollapsed(wrap, collapsed) {
        const heading = wrap.querySelector('.media-group-header');
        const content = wrap.querySelector('.media-group-content');
        const icon = wrap.querySelector('.media-group-collapse-icon');
        if (!heading || !content) return;
        heading.dataset.collapsed = collapsed ? 'true' : 'false';
        heading.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        content.style.display = collapsed ? 'none' : 'block';
        if (icon) icon.style.transform = collapsed ? 'rotate(-90deg)' : 'rotate(0deg)';
    }

    function renderGroups(container, files, createItem, mode) {
        if (!container) return;
        container.innerHTML = '';
        const groupMode = mode || getMode();
        const groups = groupFiles(files, groupMode);
        groups.forEach(function(group) {
            const wrap = document.createElement('div');
            wrap.className = 'media-group';
            wrap.dataset.groupKey = group.key;

            const heading = document.createElement('button');
            heading.type = 'button';
            heading.className = 'media-group-header';
            heading.innerHTML = '<span>' + group.label + ' (' + group.files.length + ')</span>' +
                '<span class="media-group-collapse-icon" aria-hidden="true">▼</span>';

            const content = document.createElement('div');
            content.className = 'media-group-content';
            group.files.forEach(function(file) {
                content.appendChild(createItem(file));
            });

            heading.addEventListener('click', function() {
                const nextCollapsed = heading.dataset.collapsed !== 'true';
                setCollapsed(groupMode, group.key, nextCollapsed);
                applyCollapsed(wrap, nextCollapsed);
            });

            wrap.appendChild(heading);
            wrap.appendChild(content);
            applyCollapsed(wrap, isCollapsed(groupMode, group.key));
            container.appendChild(wrap);
        });
    }

    function restoreDropdown(selectEl) {
        if (!selectEl) return getMode();
        const mode = getMode();
        selectEl.value = mode;
        return mode;
    }

    function bindDropdown(selectEl, onChange) {
        if (!selectEl) return;
        restoreDropdown(selectEl);
        if (selectEl.dataset.mediaGroupBound === 'true') return;
        selectEl.dataset.mediaGroupBound = 'true';
        selectEl.addEventListener('change', function() {
            const mode = setMode(selectEl.value);
            selectEl.value = mode;
            if (typeof onChange === 'function') onChange(mode);
        });
    }

    window.MediaGroup = {
        getMode: getMode,
        setMode: setMode,
        groupFiles: groupFiles,
        renderGroups: renderGroups,
        restoreDropdown: restoreDropdown,
        bindDropdown: bindDropdown
    };
})(window);
