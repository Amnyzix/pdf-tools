const STORAGE_KEY = 'pdf-suite-theme';

function applyTheme(isDark, persist = false) {
    document.documentElement.classList.toggle('dark', isDark);

    const meta = document.getElementById('metaThemeColor');
    if (meta) {
        meta.setAttribute('content', isDark ? '#0a0a0a' : '#2563eb');
    }

    const toggle = document.getElementById('btnThemeToggle');
    if (toggle) {
        toggle.textContent = '';
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
        icon.className = 'w-5 h-5';
        toggle.appendChild(icon);
        toggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
        toggle.setAttribute('title', isDark ? 'Light mode' : 'Dark mode');
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    if (persist) {
        try {
            localStorage.setItem(STORAGE_KEY, isDark ? 'dark' : 'light');
        } catch {
            // Ignore storage errors
        }
    }
}

export function initTheme() {
    const toggle = document.getElementById('btnThemeToggle');
    const isDark = document.documentElement.classList.contains('dark');
    applyTheme(isDark, false);

    if (toggle) {
        toggle.addEventListener('click', () => {
            const nextDark = !document.documentElement.classList.contains('dark');
            applyTheme(nextDark, true);
        });
    }
}
