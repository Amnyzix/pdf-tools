import { showToast } from './toast.js';

export function initDragAndDrop() {
    const standardInputs = ['scanInput', 'editInput', 'mergeInput', 'splitInput', 'compressInput', 'imgInput', 'organizeInput', 'signInput', 'pnInput', 'ocrInput'];

    standardInputs.forEach((inputId) => {
        const input = document.getElementById(inputId);
        if (!input) return;

        const dropZone = input.parentElement;
        setupDropZone(dropZone, input, ['border-blue-500', 'bg-blue-50', 'dark:bg-blue-950/40', 'scale-[1.01]']);
    });

    const vaultZones = [
        { inputId: 'lockInput', cardId: 'lockCard' },
        { inputId: 'unlockInput', cardId: 'unlockCard' }
    ];

    vaultZones.forEach(({ inputId, cardId }) => {
        const input = document.getElementById(inputId);
        const card = document.getElementById(cardId);
        if (!input || !card) return;

        setupDropZone(card, input, ['ring-2', 'ring-blue-500']);
    });
}

function isSupportedFile(file, accept) {
    const mime = (file.type || '').toLowerCase();
    const name = (file.name || '').toLowerCase();
    const allowPdf = accept.includes('pdf');
    const allowImg = accept.includes('image');

    const isPdf = allowPdf && (
        mime === 'application/pdf' ||
        ((mime === '' || mime === 'application/octet-stream') && name.endsWith('.pdf'))
    );
    const isImg = allowImg && (
        mime === 'image/jpeg' ||
        mime === 'image/png' ||
        (accept.includes('webp') && mime === 'image/webp') ||
        ((mime === '' || mime === 'application/octet-stream') && (accept.includes('webp') ? /\.(jpe?g|png|webp)$/ : /\.(jpe?g|png)$/).test(name))
    );

    return isPdf || isImg;
}

function setupDropZone(zone, input, activeClasses) {
    let dragDepth = 0;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
        zone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
    });

    zone.addEventListener('dragenter', () => {
        dragDepth += 1;
        zone.classList.add(...activeClasses);
    });

    zone.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) {
            zone.classList.remove(...activeClasses);
        }
    });

    zone.addEventListener('drop', (e) => {
        dragDepth = 0;
        zone.classList.remove(...activeClasses);

        const droppedFiles = e.dataTransfer.files;
        if (droppedFiles.length === 0) return;

        const dataTransfer = new DataTransfer();
        const accept = input.getAttribute('accept') || '';

        Array.from(droppedFiles).forEach((file) => {
            if (isSupportedFile(file, accept)) {
                if (!input.multiple && dataTransfer.items.length > 0) return;
                dataTransfer.items.add(file);
            }
        });

        if (dataTransfer.files.length === 0) {
            showToast('Unsupported file format for this tool.', 'error');
            return;
        }

        input.files = dataTransfer.files;
        input.dispatchEvent(new Event('change'));
    });
}
