import { downloadPdf, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';
import { openPageLightbox } from '../core/lightbox.js';

export function initOrganize() {
    let organizeFile = null;
    let organizeRawData = null;
    let activePdfDoc = null;

    const organizeInput = document.getElementById('organizeInput');
    const organizeUploadZone = document.getElementById('organizeUploadZone');
    const organizeWorkspace = document.getElementById('organizeWorkspace');
    const organizeGrid = document.getElementById('organizeGrid');
    const organizePageCount = document.getElementById('organizePageCount');
    const organizeOutputName = document.getElementById('organizeOutputName');
    const btnOrganizeAction = document.getElementById('btnOrganizeAction');
    const btnOrganizeCancel = document.getElementById('btnOrganizeCancel');
    const organizeResultBar = document.getElementById('organizeResultBar');

    new Sortable(organizeGrid, {
        animation: 150,
        ghostClass: 'opacity-40',
        handle: '.drag-handle'
    });

    function clearResultBar() {
        organizeResultBar.classList.add('hidden');
        organizeResultBar.textContent = '';
    }

    function reset() {
        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }
        organizeFile = null;
        organizeRawData = null;
        organizeInput.value = '';
        organizeOutputName.value = '';
        organizeGrid.textContent = '';
        organizeUploadZone.classList.remove('hidden');
        organizeWorkspace.classList.add('hidden');
        organizePageCount.classList.add('hidden');
        clearResultBar();
    }

    function openOrganizeLightboxAt(targetCard) {
        if (!activePdfDoc) return;
        const cards = Array.from(organizeGrid.querySelectorAll('.organize-card'));
        const startIndex = cards.indexOf(targetCard);
        if (startIndex === -1) return;

        const pages = cards.map((c) => {
            const origPage = parseInt(c.dataset.originalIndex, 10) + 1;
            return {
                pageNumber: origPage,
                label: `Page ${origPage}`,
                rotation: parseInt(c.dataset.rotation, 10) || 0
            };
        });

        openPageLightbox({ pdfDoc: activePdfDoc, pages, startIndex });
    }

    btnOrganizeCancel.addEventListener('click', reset);

    organizeInput.addEventListener('change', async (e) => {
        if (e.target.files.length === 0) return;

        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }

        organizeFile = e.target.files[0];
        clearResultBar();

        try {
            organizeRawData = await organizeFile.arrayBuffer();
            organizeUploadZone.classList.add('hidden');
            organizeWorkspace.classList.remove('hidden');
            organizePageCount.classList.remove('hidden');
            organizeOutputName.value = `Organized_${organizeFile.name}`;

            organizeGrid.textContent = '';
            const loading = document.createElement('p');
            loading.className = 'col-span-full text-center text-gray-500 dark:text-neutral-400 py-10';
            loading.textContent = 'Loading pages...';
            organizeGrid.appendChild(loading);

            activePdfDoc = await pdfjsLib.getDocument(new Uint8Array(organizeRawData.slice(0))).promise;
            const totalPages = activePdfDoc.numPages;
            organizeGrid.textContent = '';

            for (let i = 1; i <= totalPages; i++) {
                const page = await activePdfDoc.getPage(i);
                const viewport = page.getViewport({ scale: 0.4 });

                const card = document.createElement('div');
                card.className = 'organize-card relative group bg-white dark:bg-neutral-900 p-2.5 sm:p-3 rounded-lg shadow-sm border border-gray-200 dark:border-neutral-700 flex flex-col items-center justify-between';
                card.dataset.originalIndex = i - 1;
                card.dataset.rotation = 0;

                const topBar = document.createElement('div');
                topBar.className = 'w-full flex items-center justify-between gap-1 mb-1.5';

                const handle = document.createElement('button');
                handle.type = 'button';
                handle.className = 'drag-handle cursor-grab active:cursor-grabbing p-1.5 text-gray-400 dark:text-neutral-500 hover:text-indigo-600 dark:hover:text-indigo-400 rounded touch-none';
                handle.setAttribute('aria-label', 'Drag to reorder');
                const gripIcon = document.createElement('i');
                gripIcon.setAttribute('data-lucide', 'grip-vertical');
                gripIcon.className = 'w-4 h-4';
                handle.appendChild(gripIcon);

                const toolbar = document.createElement('div');
                toolbar.className = 'flex gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity';

                const btnLeft = document.createElement('button');
                btnLeft.type = 'button';
                btnLeft.className = 'p-1.5 text-gray-600 dark:text-neutral-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded';
                btnLeft.title = 'Rotate Left';
                btnLeft.setAttribute('aria-label', 'Rotate page left');
                const leftIcon = document.createElement('i');
                leftIcon.setAttribute('data-lucide', 'rotate-ccw');
                leftIcon.className = 'w-4 h-4';
                btnLeft.appendChild(leftIcon);

                const btnRight = document.createElement('button');
                btnRight.type = 'button';
                btnRight.className = 'p-1.5 text-gray-600 dark:text-neutral-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded';
                btnRight.title = 'Rotate Right';
                btnRight.setAttribute('aria-label', 'Rotate page right');
                const rightIcon = document.createElement('i');
                rightIcon.setAttribute('data-lucide', 'rotate-cw');
                rightIcon.className = 'w-4 h-4';
                btnRight.appendChild(rightIcon);

                const btnZoom = document.createElement('button');
                btnZoom.type = 'button';
                btnZoom.className = 'p-1.5 text-gray-600 dark:text-neutral-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded';
                btnZoom.title = 'Preview page';
                btnZoom.setAttribute('aria-label', 'Preview page');
                const zoomIcon = document.createElement('i');
                zoomIcon.setAttribute('data-lucide', 'zoom-in');
                zoomIcon.className = 'w-4 h-4';
                btnZoom.appendChild(zoomIcon);

                const btnDel = document.createElement('button');
                btnDel.type = 'button';
                btnDel.className = 'p-1.5 text-gray-600 dark:text-neutral-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded';
                btnDel.title = 'Delete Page';
                btnDel.setAttribute('aria-label', 'Delete page');
                const delIcon = document.createElement('i');
                delIcon.setAttribute('data-lucide', 'trash-2');
                delIcon.className = 'w-4 h-4';
                btnDel.appendChild(delIcon);

                toolbar.appendChild(btnZoom);
                toolbar.appendChild(btnLeft);
                toolbar.appendChild(btnRight);
                toolbar.appendChild(btnDel);

                topBar.appendChild(handle);
                topBar.appendChild(toolbar);

                const canvasWrapper = document.createElement('div');
                canvasWrapper.className = 'w-full aspect-[1/1.4] flex items-center justify-center overflow-hidden bg-gray-50 dark:bg-neutral-800 rounded mb-2 cursor-zoom-in';

                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                canvas.className = 'max-w-full max-h-full object-contain transition-transform duration-200';
                canvasWrapper.appendChild(canvas);

                const badge = document.createElement('span');
                badge.className = 'text-xs font-semibold text-gray-600 dark:text-neutral-400';
                badge.textContent = `Page ${i}`;

                card.appendChild(topBar);
                card.appendChild(canvasWrapper);
                card.appendChild(badge);
                organizeGrid.appendChild(card);

                page.render({ canvasContext: canvas.getContext('2d'), viewport });

                btnZoom.addEventListener('click', (evt) => {
                    evt.stopPropagation();
                    openOrganizeLightboxAt(card);
                });

                canvasWrapper.addEventListener('dblclick', (evt) => {
                    evt.stopPropagation();
                    openOrganizeLightboxAt(card);
                });

                // Unbounded angle values prevent CSS transition spin-back glitches
                btnLeft.addEventListener('click', (evt) => {
                    evt.stopPropagation();
                    const nextRot = parseInt(card.dataset.rotation, 10) - 90;
                    card.dataset.rotation = nextRot;
                    canvas.style.transform = `rotate(${nextRot}deg)`;
                });

                btnRight.addEventListener('click', (evt) => {
                    evt.stopPropagation();
                    const nextRot = parseInt(card.dataset.rotation, 10) + 90;
                    card.dataset.rotation = nextRot;
                    canvas.style.transform = `rotate(${nextRot}deg)`;
                });

                btnDel.addEventListener('click', (evt) => {
                    evt.stopPropagation();
                    if (organizeGrid.querySelectorAll('.organize-card').length <= 1) {
                        showToast('You cannot delete the last remaining page.', 'warning');
                        return;
                    }
                    card.remove();
                    updateOrganizeCount();
                });
            }

            updateOrganizeCount();
            lucide.createIcons();
        } catch (err) {
            console.error(err);
            showToast('Could not read this PDF file.', 'error');
            reset();
        }
    });

    function updateOrganizeCount() {
        const remaining = organizeGrid.querySelectorAll('.organize-card').length;
        organizePageCount.textContent = `${remaining} page(s) remaining`;
    }

    btnOrganizeAction.addEventListener('click', async () => {
        const cards = Array.from(organizeGrid.querySelectorAll('.organize-card'));
        if (cards.length === 0 || !organizeRawData) return;

        try {
            btnOrganizeAction.textContent = '';
            const spinner = document.createElement('i');
            spinner.setAttribute('data-lucide', 'loader-2');
            spinner.className = 'w-5 h-5 animate-spin';
            btnOrganizeAction.appendChild(spinner);
            btnOrganizeAction.appendChild(document.createTextNode(' Saving...'));
            btnOrganizeAction.disabled = true;
            lucide.createIcons();

            const { PDFDocument, degrees } = PDFLib;
            const sourcePdf = await PDFDocument.load(organizeRawData.slice(0));
            const newPdf = await PDFDocument.create();

            for (const card of cards) {
                const origIndex = parseInt(card.dataset.originalIndex, 10);
                const addedRotation = parseInt(card.dataset.rotation, 10);
                const [copiedPage] = await newPdf.copyPages(sourcePdf, [origIndex]);

                const normalizedRotation = ((addedRotation % 360) + 360) % 360;
                if (normalizedRotation !== 0) {
                    const currentRotation = copiedPage.getRotation().angle;
                    copiedPage.setRotation(degrees((currentRotation + normalizedRotation) % 360));
                }

                newPdf.addPage(copiedPage);
            }

            const pdfBytes = await newPdf.save();
            const outputName = ensurePdfFilename(organizeOutputName.value, `Organized_${organizeFile.name}`);
            downloadPdf(pdfBytes, outputName);
            showToast(`Saved ${outputName} (${cards.length} page(s)).`, 'success');

            renderChainBar(organizeResultBar, pdfBytes, outputName, {
                excludeView: 'organize',
                summaryText: `Saved ${cards.length} page(s) (${formatBytes(pdfBytes.byteLength)})`,
                summaryTone: 'success',
                onReset: reset
            });
        } catch (err) {
            console.error(err);
            showToast('An error occurred while saving the organized PDF.', 'error');
        } finally {
            btnOrganizeAction.textContent = '';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', 'save');
            icon.className = 'w-5 h-5';
            btnOrganizeAction.appendChild(icon);
            btnOrganizeAction.appendChild(document.createTextNode(' Save PDF'));
            btnOrganizeAction.disabled = false;
            lucide.createIcons();
        }
    });
}
