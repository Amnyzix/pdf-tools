import { showView } from './navigation.js';
import { formatBytes, isOcrAvailable, sendFileToTool } from './utils.js';
import { showToast } from './toast.js';

function isPdfFile(file) {
    const mime = (file.type || '').toLowerCase();
    const name = (file.name || '').toLowerCase();
    return mime === 'application/pdf' || ((mime === '' || mime === 'application/octet-stream') && name.endsWith('.pdf'));
}

function isImageFile(file) {
    const mime = (file.type || '').toLowerCase();
    const name = (file.name || '').toLowerCase();
    return (
        mime === 'image/jpeg' ||
        mime === 'image/png' ||
        ((mime === '' || mime === 'application/octet-stream') && /\.(jpe?g|png)$/.test(name))
    );
}

function hasExternalFiles(e) {
    return Array.from(e.dataTransfer?.types || []).includes('Files');
}

export function initSmartDrop() {
    const overlay = document.getElementById('smartDropOverlay');
    const modal = document.getElementById('smartDropModal');
    const backdrop = document.getElementById('smartDropBackdrop');
    const btnClose = document.getElementById('btnSmartDropClose');
    const titleEl = document.getElementById('smartDropTitle');
    const subtitleEl = document.getElementById('smartDropSubtitle');
    const actionsEl = document.getElementById('smartDropActions');

    if (!overlay || !modal) return;

    let dragDepth = 0;

    function hideOverlay() {
        dragDepth = 0;
        overlay.classList.add('hidden');
    }

    function closeModal() {
        modal.classList.add('hidden');
        actionsEl.textContent = '';
    }

    function createActionButton({ label, icon, accentClass, fullWidth = false, onClick }) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `${fullWidth ? 'sm:col-span-2 ' : ''}flex items-center gap-3 p-3 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800/70 hover:bg-white dark:hover:bg-neutral-800 hover:border-gray-300 dark:hover:border-neutral-600 text-left transition`;

        const iconWrap = document.createElement('div');
        iconWrap.className = `w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${accentClass}`;
        const iconEl = document.createElement('i');
        iconEl.setAttribute('data-lucide', icon);
        iconEl.className = 'w-5 h-5';
        iconWrap.appendChild(iconEl);

        const text = document.createElement('span');
        text.className = 'font-semibold text-sm text-gray-800 dark:text-neutral-100';
        text.textContent = label;

        btn.appendChild(iconWrap);
        btn.appendChild(text);
        btn.addEventListener('click', () => {
            closeModal();
            onClick();
        });
        return btn;
    }

    function openSinglePdfModal(file) {
        titleEl.textContent = 'What do you want to do?';
        subtitleEl.textContent = `${file.name} · ${formatBytes(file.size)}`;
        actionsEl.textContent = '';

        const actions = [
            {
                label: 'Edit PDF',
                icon: 'file-pen-line',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'edit', 'editInput', 'Edit PDF')
            },
            {
                label: 'Compress PDF',
                icon: 'minimize-2',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'compress', 'compressInput', 'Compress')
            },
            {
                label: 'Split / Extract',
                icon: 'scissors',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'split', 'splitInput', 'Split')
            },
            {
                label: 'Organize pages',
                icon: 'layout-grid',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'organize', 'organizeInput', 'Organize')
            },
            {
                label: 'Sign PDF',
                icon: 'pen-tool',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'sign', 'signInput', 'Sign')
            },
            {
                label: 'Page Numbers',
                icon: 'hash',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'pagenumbers', 'pnInput', 'Page Numbers')
            },
            {
                label: 'Lock (Vault)',
                icon: 'lock',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'vault', 'lockInput', 'Vault (Lock)')
            },
            {
                label: 'Unlock (Vault)',
                icon: 'unlock',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'vault', 'unlockInput', 'Vault (Unlock)')
            }
        ];

        if (isOcrAvailable()) {
            actions.push({
                label: 'Run OCR',
                icon: 'scan-text',
                accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
                onClick: () => sendFileToTool(file, 'ocr', 'ocrInput', 'OCR')
            });
        }

        actions.forEach((action) => actionsEl.appendChild(createActionButton(action)));
        modal.classList.remove('hidden');
        lucide.createIcons();
    }

    function openMultiPdfModal(pdfFiles) {
        const totalSize = pdfFiles.reduce((sum, f) => sum + f.size, 0);
        titleEl.textContent = `${pdfFiles.length} PDF files dropped`;
        subtitleEl.textContent = `Total size: ${formatBytes(totalSize)}`;
        actionsEl.textContent = '';

        actionsEl.appendChild(createActionButton({
            label: `Merge these ${pdfFiles.length} PDFs`,
            icon: 'copy-plus',
            accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
            fullWidth: true,
            onClick: () => {
                const mergeInput = document.getElementById('mergeInput');
                if (!mergeInput) return;
                const dt = new DataTransfer();
                pdfFiles.forEach((f) => dt.items.add(f));
                mergeInput.files = dt.files;
                showView('merge');
                mergeInput.dispatchEvent(new Event('change'));
                showToast(`Added ${pdfFiles.length} PDFs to Merge.`, 'info');
            }
        }));

        modal.classList.remove('hidden');
        lucide.createIcons();
    }

    function openImagesModal(imageFiles) {
        const totalSize = imageFiles.reduce((sum, f) => sum + f.size, 0);
        titleEl.textContent = imageFiles.length === 1
            ? '1 image dropped'
            : `${imageFiles.length} images dropped`;
        subtitleEl.textContent = imageFiles.length === 1
            ? `${imageFiles[0].name} · ${formatBytes(totalSize)}`
            : `Total size: ${formatBytes(totalSize)}`;
        actionsEl.textContent = '';

        actionsEl.appendChild(createActionButton({
            label: 'Scan & Align (Crop + Enhance)',
            icon: 'camera',
            accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
            fullWidth: true,
            onClick: () => {
                const scanInput = document.getElementById('scanInput');
                if (!scanInput) return;
                const dt = new DataTransfer();
                imageFiles.forEach((f) => dt.items.add(f));
                scanInput.files = dt.files;
                showView('scan');
                scanInput.dispatchEvent(new Event('change'));
                showToast(`Opened ${imageFiles.length} image(s) in Scan.`, 'info');
            }
        }));

        actionsEl.appendChild(createActionButton({
            label: 'Images to PDF (Raw)',
            icon: 'images',
            accentClass: 'bg-accent/[0.08] text-accent ring-1 ring-inset ring-accent/15 dark:bg-accent/15 dark:ring-accent/20',
            fullWidth: true,
            onClick: () => {
                const imgInput = document.getElementById('imgInput');
                if (!imgInput) return;
                const dt = new DataTransfer();
                imageFiles.forEach((f) => dt.items.add(f));
                imgInput.files = dt.files;
                showView('img2pdf');
                imgInput.dispatchEvent(new Event('change'));
                showToast(`Added ${imageFiles.length} image(s) to Images to PDF.`, 'info');
            }
        }));

        modal.classList.remove('hidden');
        lucide.createIcons();
    }

    btnClose?.addEventListener('click', closeModal);
    backdrop?.addEventListener('click', closeModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
            closeModal();
        }
    });

    window.addEventListener('dragenter', (e) => {
        if (!hasExternalFiles(e)) return;
        e.preventDefault();
        dragDepth += 1;
        overlay.classList.remove('hidden');
    });

    window.addEventListener('dragover', (e) => {
        if (!hasExternalFiles(e)) return;
        e.preventDefault();
    });

    window.addEventListener('dragleave', (e) => {
        if (!hasExternalFiles(e)) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) {
            overlay.classList.add('hidden');
        }
    });

    // Always hide overlay even if a tool's dropzone stops propagation
    window.addEventListener('drop', () => {
        hideOverlay();
    }, true);

    // Handle drops that weren't consumed by a specific tool dropzone
    window.addEventListener('drop', (e) => {
        if (!hasExternalFiles(e)) return;
        e.preventDefault();
        hideOverlay();

        const files = Array.from(e.dataTransfer.files || []);
        if (files.length === 0) return;

        const pdfs = files.filter(isPdfFile);
        const images = files.filter(isImageFile);

        if (pdfs.length === 0 && images.length === 0) {
            showToast('Unsupported files. Drop PDF, JPG, or PNG files.', 'error');
            return;
        }

        if (images.length > 0 && pdfs.length === 0) {
            openImagesModal(images);
            return;
        }

        if (pdfs.length >= 2) {
            openMultiPdfModal(pdfs);
            return;
        }

        openSinglePdfModal(pdfs[0]);
    });
}
