import { showView } from './navigation.js';
import { showToast } from './toast.js';

export function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

export function downloadPdf(bytes, filename) {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    downloadBlob(blob, filename);
}

export function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
    if (bytes < 1024 * 1024) {
        return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ensurePdfFilename(rawName, fallback = 'document.pdf') {
    const cleaned = String(rawName || '')
        .trim()
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const base = cleaned || fallback;
    return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

export function isOcrAvailable() {
    return document.documentElement.classList.contains('ocr-enabled');
}

export function sendFileToTool(file, targetView, targetInputId, targetLabel) {
    const input = document.getElementById(targetInputId);
    if (!input) return;

    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    showView(targetView);
    input.dispatchEvent(new Event('change'));
    showToast(`Sent "${file.name}" to ${targetLabel}.`, 'info');
}

const CHAIN_TARGETS = [
    { view: 'edit', inputId: 'editInput', label: 'Edit', icon: 'file-pen-line', ocrOnly: false },
    { view: 'sign', inputId: 'signInput', label: 'Sign', icon: 'pen-tool', ocrOnly: false },
    { view: 'pagenumbers', inputId: 'pnInput', label: 'Numbers', icon: 'hash', ocrOnly: false },
    { view: 'compress', inputId: 'compressInput', label: 'Compress', icon: 'minimize-2', ocrOnly: false },
    { view: 'organize', inputId: 'organizeInput', label: 'Organize', icon: 'layout-grid', ocrOnly: false },
    { view: 'split', inputId: 'splitInput', label: 'Split', icon: 'scissors', ocrOnly: false },
    { view: 'vault', inputId: 'lockInput', label: 'Lock', icon: 'lock', ocrOnly: false },
    { view: 'ocr', inputId: 'ocrInput', label: 'OCR', icon: 'scan-text', ocrOnly: true }
];

export function renderChainBar(
    containerEl,
    blobOrBytes,
    filename,
    { excludeView, summaryText, summaryTone = 'success', onDownloadAgain, onReset } = {}
) {
    if (!containerEl) return;

    const blob = blobOrBytes instanceof Blob
        ? blobOrBytes
        : new Blob([blobOrBytes], { type: 'application/pdf' });
    const safeName = ensurePdfFilename(filename);

    containerEl.textContent = '';
    containerEl.classList.remove('hidden');

    const card = document.createElement('div');
    card.className = 'mt-5 p-4 sm:p-5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800/70 space-y-4 animate-fadeIn';

    if (summaryText) {
        const banner = document.createElement('div');
        const toneClasses = summaryTone === 'warning'
            ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
            : summaryTone === 'info'
                ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
                : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200';
        banner.className = `flex items-center gap-2.5 p-3 rounded-lg border text-sm font-medium ${toneClasses}`;

        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', summaryTone === 'warning' ? 'alert-circle' : 'check-circle-2');
        icon.className = 'w-5 h-5 shrink-0';

        const text = document.createElement('span');
        text.className = 'min-w-0 break-words';
        text.textContent = summaryText;

        banner.appendChild(icon);
        banner.appendChild(text);
        card.appendChild(banner);
    }

    const primaryActions = document.createElement('div');
    primaryActions.className = 'flex flex-wrap gap-2';

    const btnDl = document.createElement('button');
    btnDl.type = 'button';
    btnDl.className = 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-white dark:bg-neutral-700 border border-gray-300 dark:border-neutral-600 text-gray-700 dark:text-neutral-100 hover:bg-gray-100 dark:hover:bg-neutral-600 transition';
    const dlIcon = document.createElement('i');
    dlIcon.setAttribute('data-lucide', 'download');
    dlIcon.className = 'w-4 h-4';
    btnDl.appendChild(dlIcon);
    btnDl.appendChild(document.createTextNode('Download again'));
    btnDl.addEventListener('click', () => {
        if (onDownloadAgain) onDownloadAgain();
        else downloadBlob(blob, safeName);
    });
    primaryActions.appendChild(btnDl);

    if (onReset) {
        const btnReset = document.createElement('button');
        btnReset.type = 'button';
        btnReset.className = 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-white dark:bg-neutral-700 border border-gray-300 dark:border-neutral-600 text-gray-700 dark:text-neutral-100 hover:bg-gray-100 dark:hover:bg-neutral-600 transition';
        const resetIcon = document.createElement('i');
        resetIcon.setAttribute('data-lucide', 'file-plus-2');
        resetIcon.className = 'w-4 h-4';
        btnReset.appendChild(resetIcon);
        btnReset.appendChild(document.createTextNode('New file'));
        btnReset.addEventListener('click', onReset);
        primaryActions.appendChild(btnReset);
    }

    card.appendChild(primaryActions);

    const ocrEnabled = isOcrAvailable();
    const targets = CHAIN_TARGETS.filter((t) => t.view !== excludeView && (!t.ocrOnly || ocrEnabled));

    if (targets.length > 0) {
        const chainWrap = document.createElement('div');
        chainWrap.className = 'pt-3 border-t border-gray-200 dark:border-neutral-700';

        const label = document.createElement('p');
        label.className = 'text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-neutral-400 mb-2';
        label.textContent = 'Continue with another tool';
        chainWrap.appendChild(label);

        const row = document.createElement('div');
        row.className = 'flex flex-wrap gap-2';

        targets.forEach((target) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-600 text-gray-700 dark:text-neutral-200 hover:border-blue-500 hover:text-blue-600 dark:hover:border-blue-400 dark:hover:text-blue-300 transition';
            const tIcon = document.createElement('i');
            tIcon.setAttribute('data-lucide', target.icon);
            tIcon.className = 'w-3.5 h-3.5';
            btn.appendChild(tIcon);
            btn.appendChild(document.createTextNode(target.label));
            btn.addEventListener('click', () => {
                const file = new File([blob], safeName, { type: 'application/pdf' });
                sendFileToTool(file, target.view, target.inputId, target.label);
            });
            row.appendChild(btn);
        });

        chainWrap.appendChild(row);
        card.appendChild(chainWrap);
    }

    containerEl.appendChild(card);
    if (window.lucide) {
        window.lucide.createIcons();
    }
}
