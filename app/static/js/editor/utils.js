// Utility functions for the editor

(function(Editor) {
    'use strict';

    let autosaveTimeout = null;

    Editor.Utils = {
        /**
         * Normalize image/media URLs to prevent mixed content errors.
         * Converts HTTP URLs to HTTPS when page is loaded over HTTPS,
         * or converts absolute URLs to relative URLs when they match the current origin.
         * 
         * @param {string} url - The URL to normalize
         * @returns {string} - Normalized URL
         */
        normalizeMediaUrl: function(url) {
            if (window.UrlUtils && window.UrlUtils.normalizeMediaUrl && window.UrlUtils.normalizeMediaUrl !== Editor.Utils.normalizeMediaUrl) {
                return window.UrlUtils.normalizeMediaUrl(url);
            }

            if (!url || typeof url !== 'string') {
                return url || '';
            }

            const base = window.APP_BASE_PATH || '';
            const marker = '/api/media/serve/';
            const markerIndex = url.indexOf(marker);
            if (markerIndex !== -1) {
                return base + url.substring(markerIndex);
            }
            
            // If it's already a relative URL, add the app prefix when served under /quizia
            if (url.startsWith('/')) {
                if (base && (url === base || url.startsWith(base + '/'))) {
                    return url;
                }
                return base + url;
            }
            
            // If it's not an absolute URL, assume it's a filename and make it relative
            if (!url.startsWith('http://') && !url.startsWith('https://')) {
                return base + '/api/media/serve/' + url;
            }
            
            // Handle absolute URLs
            try {
                const urlObj = new URL(url);
                const currentOrigin = window.location.origin;
                const currentProtocol = window.location.protocol;
                const currentHostname = window.location.hostname;
                
                // If the URL is from the same origin, convert to relative
                if (urlObj.origin === currentOrigin) {
                    return urlObj.pathname + (urlObj.search || '') + (urlObj.hash || '');
                }
                
                // If page is HTTPS but URL is HTTP, ALWAYS convert HTTP URLs to relative if they point to /api/media/serve/
                // This is critical for IP addresses which can't be upgraded to HTTPS
                if (currentProtocol === 'https:' && urlObj.protocol === 'http:') {
                    // If the path is /api/media/serve/, ALWAYS convert to relative URL
                    // This handles IP addresses and any HTTP URLs pointing to the same server's media API
                    if (urlObj.pathname.startsWith('/api/media/serve/')) {
                        // Extract the path and convert to relative - this works for same-server scenarios
                        // This is safe because /api/media/serve/ is always served by the same server
                        return urlObj.pathname + (urlObj.search || '') + (urlObj.hash || '');
                    }
                    // For other HTTP URLs on HTTPS pages, try converting to HTTPS
                    // But this will fail for IP addresses, so we should still convert to relative if possible
                    // Check if it's likely the same server (same port or common ports)
                    const currentPort = window.location.port || (currentProtocol === 'https:' ? '443' : '80');
                    const urlPort = urlObj.port || (urlObj.protocol === 'https:' ? '443' : '80');
                    // If ports match or URL is on common media-serving paths, convert to relative
                    if (urlPort === currentPort || urlObj.pathname.startsWith('/api/') || urlObj.pathname.startsWith('/static/')) {
                        return urlObj.pathname + (urlObj.search || '') + (urlObj.hash || '');
                    }
                    // Last resort: try converting HTTP to HTTPS (will fail for IP addresses)
                    urlObj.protocol = 'https:';
                    return urlObj.toString();
                }
                
                // Otherwise return as-is (external HTTPS URL or different origin)
                return url;
            } catch (e) {
                // If URL parsing fails, return as-is
                console.warn('Failed to normalize URL:', url, e);
                return url;
            }
        },

        debounce: function(func, wait) {
            return function executedFunction(...args) {
                const later = () => {
                    clearTimeout(autosaveTimeout);
                    func(...args);
                };
                clearTimeout(autosaveTimeout);
                autosaveTimeout = setTimeout(later, wait);
            };
        },

        getCanvasScale: function() {
            const displayableArea = document.getElementById('displayable-area');
            if (!displayableArea) {
                return { x: 1, y: 1 };
            }
            const rect = displayableArea.getBoundingClientRect();
            const width = displayableArea.offsetWidth || rect.width || 1;
            const height = displayableArea.offsetHeight || rect.height || 1;
            return {
                x: rect.width / width,
                y: rect.height / height
            };
        },

        getCanvasCoordinates: function(clientX, clientY) {
            const displayableArea = document.getElementById('displayable-area');
            if (!displayableArea) {
                return { x: clientX, y: clientY };
            }
            const rect = displayableArea.getBoundingClientRect();
            const scale = this.getCanvasScale();
            return {
                x: (clientX - rect.left) / (scale.x || 1),
                y: (clientY - rect.top) / (scale.y || 1)
            };
        },

        initPropertiesResize: function() {
            const resizeHandle = document.querySelector('.properties-resize-handle');
            const propertiesPanel = document.querySelector('.editor-properties');
            
            if (!resizeHandle || !propertiesPanel) return;
            
            let isResizing = false;
            let startX = 0;
            let startWidth = 0;
            
            resizeHandle.addEventListener('mousedown', (e) => {
                isResizing = true;
                startX = e.clientX;
                startWidth = parseInt(window.getComputedStyle(propertiesPanel).width, 10);
                document.body.style.cursor = 'col-resize';
                document.body.style.userSelect = 'none';
                e.preventDefault();
            });
            
            document.addEventListener('mousemove', (e) => {
                if (!isResizing) return;
                
                const diff = startX - e.clientX;
                const newWidth = startWidth + diff;
                const minWidth = 200;
                const maxWidth = 600;
                
                if (newWidth >= minWidth && newWidth <= maxWidth) {
                    propertiesPanel.style.width = `${newWidth}px`;
                }
            });
            
            document.addEventListener('mouseup', () => {
                if (isResizing) {
                    isResizing = false;
                    document.body.style.cursor = '';
                    document.body.style.userSelect = '';
                }
            });
        }
    };

    if (typeof window.Editor === 'undefined') {
        window.Editor = {};
    }
    window.Editor.Utils = Editor.Utils;

})(typeof Editor !== 'undefined' ? Editor : {});
