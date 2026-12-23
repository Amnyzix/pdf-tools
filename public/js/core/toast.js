const TOAST_STYLES = {
    success: {
        classes: 'bg-white dark:bg-neutral-800 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200',
        icon: 'check-circle-2',
        iconClass: 'text-emerald-500'
    },
    error: {
        classes: 'bg-white dark:bg-neutral-800 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200',
        icon: 'alert-circle',
        iconClass: 'text-rose-500'
    },
    warning: {
        classes: 'bg-white dark:bg-neutral-800 border-amber-200 dark:border-amber-700 text-amber-800 dark:text-amber-200',
        icon: 'alert-circle',
        iconClass: 'text-amber-500'
    },
    info: {
        classes: 'bg-white dark:bg-neutral-800 border-blue-200 dark:border-blue-700 text-neutral-800 dark:text-neutral-100',
        icon: 'info',
        iconClass: 'text-blue-500'
    }
};

export function showToast(message, type = 'info', durationMs = 4000) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const style = TOAST_STYLES[type] || TOAST_STYLES.info;

    const toast = document.createElement('div');
    toast.setAttribute('role', 'status');
    toast.className = `pointer-events-auto animate-toastIn flex items-start gap-3 p-3.5 rounded-xl border shadow-lg text-sm ${style.classes}`;

    const icon = document.createElement('i');
    icon.setAttribute('data-lucide', style.icon);
    icon.className = `w-5 h-5 shrink-0 mt-0.5 ${style.iconClass}`;

    const text = document.createElement('p');
    text.className = 'flex-1 min-w-0 break-words font-medium';
    text.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'text-gray-400 hover:text-gray-600 dark:hover:text-neutral-200 p-0.5 rounded shrink-0';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    const closeIcon = document.createElement('i');
    closeIcon.setAttribute('data-lucide', 'x');
    closeIcon.className = 'w-4 h-4';
    closeBtn.appendChild(closeIcon);

    let timer = null;
    const dismiss = () => {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        toast.remove();
    };

    closeBtn.addEventListener('click', dismiss);

    toast.appendChild(icon);
    toast.appendChild(text);
    toast.appendChild(closeBtn);
    container.appendChild(toast);

    if (window.lucide) {
        window.lucide.createIcons();
    }

    if (durationMs > 0) {
        timer = setTimeout(dismiss, durationMs);
    }
}
