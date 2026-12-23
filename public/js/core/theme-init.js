(function () {
    try {
        var stored = localStorage.getItem('pdf-suite-theme');
        var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        var isDark = stored === 'dark' || (stored !== 'light' && prefersDark);
        document.documentElement.classList.toggle('dark', isDark);
        var meta = document.getElementById('metaThemeColor');
        if (meta) meta.setAttribute('content', isDark ? '#0a0a0a' : '#2563eb');
    } catch (e) {
        // Ignore storage errors in restricted browsing contexts
    }
})();
