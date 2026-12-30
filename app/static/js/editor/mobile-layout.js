// Mobile-only editor chrome: collapsed left nav and a closable properties drawer.
(function() {
    'use strict';

    const MOBILE_QUERY = '(max-width: 900px)';

    function isMobileEditor() {
        return window.matchMedia(MOBILE_QUERY).matches;
    }

    function editorRoot() {
        return document.querySelector('.editor-container');
    }

    function setSidebarOpen(open) {
        const root = editorRoot();
        const toggle = document.getElementById('mobile-sidebar-toggle');
        if (!root) return;
        root.classList.toggle('mobile-sidebar-open', !!open && isMobileEditor());
        if (toggle) {
            toggle.setAttribute('aria-expanded', open && isMobileEditor() ? 'true' : 'false');
            toggle.setAttribute('aria-label', open && isMobileEditor() ? 'Close navigation' : 'Open navigation');
            toggle.textContent = open && isMobileEditor() ? '‹' : '›';
        }
    }

    function setPropertiesOpen(open) {
        const root = editorRoot();
        if (!root) return;
        root.classList.toggle('mobile-properties-open', !!open && isMobileEditor());
    }

    function syncMode() {
        const root = editorRoot();
        if (!root) return;
        if (!isMobileEditor()) {
            root.classList.remove('mobile-sidebar-open', 'mobile-properties-open');
            setSidebarOpen(false);
            return;
        }
        if (!root.classList.contains('mobile-sidebar-open')) {
            setSidebarOpen(false);
        }
    }

    function initMobileEditorLayout() {
        const toggle = document.getElementById('mobile-sidebar-toggle');
        const closeBtn = document.getElementById('mobile-properties-close');
        const pagesList = document.getElementById('pages-list');

        if (toggle) {
            toggle.addEventListener('click', function() {
                const root = editorRoot();
                const open = !(root && root.classList.contains('mobile-sidebar-open'));
                setSidebarOpen(open);
            });
        }

        if (closeBtn) {
            closeBtn.addEventListener('click', function() {
                setPropertiesOpen(false);
            });
        }

        document.addEventListener('quizia-editor-select', function() {
            if (isMobileEditor()) {
                setPropertiesOpen(true);
            }
        });

        document.addEventListener('quizia-editor-deselect', function() {
            if (isMobileEditor()) {
                setPropertiesOpen(false);
            }
        });

        if (pagesList) {
            pagesList.addEventListener('click', function(event) {
                if (!isMobileEditor()) return;
                if (event.target.closest('.page-item')) {
                    setSidebarOpen(false);
                }
            });
        }

        window.addEventListener('resize', syncMode);
        if (window.matchMedia) {
            const media = window.matchMedia(MOBILE_QUERY);
            if (media.addEventListener) {
                media.addEventListener('change', syncMode);
            } else if (media.addListener) {
                media.addListener(syncMode);
            }
        }
        syncMode();
    }

    document.addEventListener('DOMContentLoaded', initMobileEditorLayout);
})();
