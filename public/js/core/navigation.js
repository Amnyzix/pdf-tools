const VALID_VIEWS = new Set(['home', 'scan', 'edit', 'merge', 'split', 'img2pdf', 'organize', 'sign', 'pagenumbers', 'compress', 'vault', 'ocr']);
const ACTIVE_NAV_CLASSES = ['bg-blue-50', 'text-blue-700', 'dark:bg-white/10', 'dark:text-white', 'font-semibold'];
const INACTIVE_NAV_CLASSES = ['text-gray-600', 'dark:text-neutral-300', 'font-medium'];

function getViewFromHash() {
    const raw = (window.location.hash || '').replace(/^#/, '').trim();
    return VALID_VIEWS.has(raw) ? raw : 'home';
}

function updateActiveNav(viewName) {
    document.querySelectorAll('[data-nav-view]').forEach((btn) => {
        const isActive = btn.dataset.navView === viewName;
        if (isActive) {
            btn.classList.remove(...INACTIVE_NAV_CLASSES);
            btn.classList.add(...ACTIVE_NAV_CLASSES);
            btn.setAttribute('aria-current', 'page');
            if (btn.offsetParent !== null && btn.closest('.overflow-x-auto')) {
                try {
                    btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                } catch {
                    btn.scrollIntoView();
                }
            }
        } else {
            btn.classList.remove(...ACTIVE_NAV_CLASSES);
            btn.classList.add(...INACTIVE_NAV_CLASSES);
            btn.removeAttribute('aria-current');
        }
    });
}

export function showView(viewName, { updateHash = true } = {}) {
    const targetName = VALID_VIEWS.has(viewName) ? viewName : 'home';

    document.querySelectorAll('main > section').forEach((section) => {
        section.classList.add('hidden');
    });

    const target = document.getElementById(`view-${targetName}`);
    if (target) {
        target.classList.remove('hidden');
    }

    updateActiveNav(targetName);

    if (updateHash) {
        const nextHash = targetName === 'home' ? '' : `#${targetName}`;
        if (window.location.hash !== nextHash) {
            if (nextHash) {
                window.location.hash = nextHash;
            } else {
                history.pushState(null, '', window.location.pathname + window.location.search);
            }
        }
    }

    window.scrollTo(0, 0);
}

export function initNavigation() {
    document.querySelectorAll('[data-view]').forEach((trigger) => {
        trigger.addEventListener('click', () => {
            showView(trigger.dataset.view);
        });
    });

    document.querySelectorAll('[data-file-trigger]').forEach((trigger) => {
        trigger.addEventListener('click', () => {
            const input = document.getElementById(trigger.dataset.fileTrigger);
            if (input) input.click();
        });
    });

    window.addEventListener('hashchange', () => {
        showView(getViewFromHash(), { updateHash: false });
    });

    const initialView = getViewFromHash();
    if (initialView === 'ocr' && !document.documentElement.classList.contains('ocr-enabled')) {
        showView('home', { updateHash: false });
    } else {
        showView(initialView, { updateHash: false });
    }
}
