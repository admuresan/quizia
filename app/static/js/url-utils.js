// URL normalization utility - prevents mixed content errors
// Used by both editor and runtime views

(function(window) {
    'use strict';

    /**
     * Normalize image/media URLs to prevent mixed content errors.
     * Converts HTTP URLs to HTTPS when page is loaded over HTTPS,
     * or converts absolute URLs to relative URLs when they match the current origin.
     * 
     * @param {string} url - The URL to normalize
     * @returns {string} - Normalized URL
     */
    function appBasePath() {
        return window.APP_BASE_PATH || '';
    }

    if (typeof window.appUrl !== 'function') {
        window.appUrl = function(path) {
            if (!path) return appBasePath() || '/';
            if (/^(https?:|blob:|data:)/i.test(path)) return path;
            if (path.charAt(0) !== '/') path = '/' + path;
            var base = appBasePath();
            if (base && (path === base || path.indexOf(base + '/') === 0)) return path;
            return base + path;
        };
    }

    function mediaServeSuffix(url) {
        const marker = '/api/media/serve/';
        const index = String(url || '').indexOf(marker);
        if (index === -1) {
            return '';
        }
        return String(url).substring(index);
    }

    function isLocalMediaHost(hostname) {
        const host = String(hostname || '').toLowerCase();
        const current = String(window.location.hostname || '').toLowerCase();
        return host === current
            || host === 'localhost'
            || host === '127.0.0.1'
            || host === '192.168.2.86'
            || host === 'blackgrid.ddns.net'
            || host.startsWith('192.168.')
            || host.startsWith('10.');
    }

    function localMediaUrl(url) {
        const suffix = mediaServeSuffix(url);
        if (!suffix) {
            return '';
        }
        return appBasePath() + suffix;
    }

    function normalizeMediaUrl(url) {
        if (!url || typeof url !== 'string') {
            return url || '';
        }

        // Same-server media must stay on this origin and include the /quizia prefix.
        if (url.startsWith('/')) {
            return localMediaUrl(url) || (appBasePath() + url);
        }
        
        // If it's not an absolute URL, assume it's a filename and make it relative
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            return appBasePath() + '/api/media/serve/' + url;
        }
        
        // Handle absolute URLs
        try {
            const urlObj = new URL(url);
            const currentOrigin = window.location.origin;
            const currentProtocol = window.location.protocol;
            const rewrittenMedia = localMediaUrl(urlObj.pathname + (urlObj.search || ''));

            // Migrated quizzes store https://192.168.2.86/quizia/api/media/serve/... .
            // That host is a different origin from blackgrid.ddns.net, so rewrite it.
            if (rewrittenMedia && isLocalMediaHost(urlObj.hostname)) {
                return rewrittenMedia;
            }
            
            // If the URL is from the same origin, convert to relative (with base path when under proxy)
            if (urlObj.origin === currentOrigin) {
                const path = urlObj.pathname + (urlObj.search || '') + (urlObj.hash || '');
                if (appBasePath() && path.startsWith(appBasePath() + '/')) {
                    return path;
                }
                return appBasePath() + path;
            }
            
            // If page is HTTPS but URL is HTTP, ALWAYS convert HTTP URLs to relative if they point to /api/media/serve/
            // This is critical for IP addresses which can't be upgraded to HTTPS
            if (currentProtocol === 'https:' && urlObj.protocol === 'http:') {
                // If the path is /api/media/serve/, ALWAYS convert to relative URL
                // This handles IP addresses and any HTTP URLs pointing to the same server's media API
                if (urlObj.pathname.indexOf('/api/media/serve/') !== -1) {
                    return localMediaUrl(urlObj.pathname + (urlObj.search || '')) || url;
                }
                // For other HTTP URLs on HTTPS pages, try converting to HTTPS
                // But this will fail for IP addresses, so we should still convert to relative if possible
                // Check if it's likely the same server (same port or common ports)
                const currentPort = window.location.port || (currentProtocol === 'https:' ? '443' : '80');
                const urlPort = urlObj.port || (urlObj.protocol === 'https:' ? '443' : '80');
                // If ports match or URL is on common media-serving ports, convert to relative
                if (urlPort === currentPort || urlObj.pathname.startsWith('/api/') || urlObj.pathname.startsWith('/static/')) {
                    return appBasePath() + urlObj.pathname + (urlObj.search || '') + (urlObj.hash || '');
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
    }

    // Export function
    window.UrlUtils = {
        normalizeMediaUrl: normalizeMediaUrl
    };

    // Also export to Editor.Utils for backwards compatibility with editor code
    if (typeof window.Editor === 'undefined') {
        window.Editor = {};
    }
    if (!window.Editor.Utils) {
        window.Editor.Utils = {};
    }
    window.Editor.Utils.normalizeMediaUrl = normalizeMediaUrl;

})(window);
