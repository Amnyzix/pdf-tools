(function () {
    try {
        var stored = localStorage.getItem('pdf-suite-theme');
        var isDark = stored === 'dark';
        document.documentElement.classList.toggle('dark', isDark);
        var meta = document.getElementById('metaThemeColor');
        if (meta) meta.setAttribute('content', isDark ? '#115e59' : '#0f766e');
    } catch (e) {
        // Ignore storage errors in restricted browsing contexts
    }
})();
