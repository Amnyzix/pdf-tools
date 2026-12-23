import { downloadPdf, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';
import { openPageLightbox } from '../core/lightbox.js';

export function initSplit() {
    let splitFile = null;
    let splitRawData = null;
    let activePdfDoc = null;
    let selectedPages = new Set();
    let maxPages = 0;

    const splitInput = document.getElementById('splitInput');
    const splitWorkspace = document.getElementById('splitWorkspace');
    const splitUploadZone = document.getElementById('splitUploadZone');
    const splitFileInfo = document.getElementById('splitFileInfo');
    const previewColumn = document.getElementById('previewColumn');
    const pagesToExtractInput = document.getElementById('pagesToExtract');
    const selectedPagesCount = document.getElementById('selectedPagesCount');
    const splitOutputName = document.getElementById('splitOutputName');
    const btnSplitReset = document.getElementById('btnSplitReset');
    const btnSplitSelectAll = document.getElementById('btnSplitSelectAll');
    const btnSplitClear = document.getElementById('btnSplitClear');
    const btnSplitAction = document.getElementById('btnSplitAction');
    const splitResultBar = document.getElementById('splitResultBar');

    function clearResultBar() {
        splitResultBar.classList.add('hidden');
        splitResultBar.textContent = '';
    }

    function reset() {
        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }
        splitFile = null;
        splitRawData = null;
        selectedPages.clear();
        maxPages = 0;
        splitInput.value = '';
        pagesToExtractInput.value = '';
        splitOutputName.value = '';
        previewColumn.textContent = '';
        splitUploadZone.classList.remove('hidden');
        splitWorkspace.classList.add('hidden');
        btnSplitReset.classList.add('hidden');
        clearResultBar();
        updateVisualHighlights();
    }

    btnSplitReset.addEventListener('click', reset);

    btnSplitSelectAll.addEventListener('click', () => {
        selectedPages = new Set(Array.from({ length: maxPages }, (_, idx) => idx + 1));
        updateVisualHighlights();
        updateTextInputFromSelection();
    });

    btnSplitClear.addEventListener('click', () => {
        selectedPages.clear();
        updateVisualHighlights();
        updateTextInputFromSelection();
    });

    splitInput.addEventListener('change', async (e) => {
        if (e.target.files.length === 0) return;

        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }

        splitFile = e.target.files[0];
        clearResultBar();

        try {
            splitRawData = await splitFile.arrayBuffer();
            splitUploadZone.classList.add('hidden');
            splitWorkspace.classList.remove('hidden');
            btnSplitReset.classList.remove('hidden');
            previewColumn.textContent = '';
            const loadingMsg = document.createElement('p');
            loadingMsg.className = 'text-center text-gray-500 dark:text-neutral-400 mt-10';
            loadingMsg.textContent = 'Generating previews...';
            previewColumn.appendChild(loadingMsg);

            selectedPages.clear();
            pagesToExtractInput.value = '';
            splitOutputName.value = `Extracted_${splitFile.name}`;

            // Clone buffer to prevent PDF.js worker from detaching the original ArrayBuffer
            activePdfDoc = await pdfjsLib.getDocument(new Uint8Array(splitRawData.slice(0))).promise;
            maxPages = activePdfDoc.numPages;
            splitFileInfo.textContent = `File: ${splitFile.name} (${maxPages} pages)`;
            previewColumn.textContent = '';

            for (let i = 1; i <= maxPages; i++) {
                const page = await activePdfDoc.getPage(i);
                const viewport = page.getViewport({ scale: 0.7 });

                const pageDiv = document.createElement('div');
                pageDiv.className = 'relative bg-white border-4 border-transparent shadow-lg cursor-pointer hover:shadow-xl transition-all rounded-md overflow-hidden max-w-full';
                pageDiv.id = `page-preview-${i}`;

                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                canvas.className = 'block max-w-full h-auto';

                const checkDiv = document.createElement('div');
                checkDiv.className = 'check-icon hidden absolute top-3 right-3 bg-emerald-500 text-white p-1.5 rounded-full shadow-lg';
                const checkIcon = document.createElement('i');
                checkIcon.setAttribute('data-lucide', 'check');
                checkIcon.className = 'w-5 h-5';
                checkDiv.appendChild(checkIcon);

                const zoomBtn = document.createElement('button');
                zoomBtn.type = 'button';
                zoomBtn.className = 'absolute top-3 left-3 p-1.5 rounded-full bg-black/55 text-white hover:bg-black/80 transition z-10';
                zoomBtn.title = 'Preview page';
                zoomBtn.setAttribute('aria-label', `Preview page ${i}`);
                const zoomIcon = document.createElement('i');
                zoomIcon.setAttribute('data-lucide', 'zoom-in');
                zoomIcon.className = 'w-4 h-4';
                zoomBtn.appendChild(zoomIcon);

                const openZoom = () => {
                    const pages = Array.from({ length: maxPages }, (_, idx) => ({
                        pageNumber: idx + 1,
                        label: `Page ${idx + 1}`,
                        rotation: 0
                    }));
                    openPageLightbox({ pdfDoc: activePdfDoc, pages, startIndex: i - 1 });
                };

                zoomBtn.addEventListener('click', (evt) => {
                    evt.stopPropagation();
                    openZoom();
                });

                const badge = document.createElement('div');
                badge.className = 'absolute bottom-0 w-full bg-black bg-opacity-70 text-white text-center text-xs py-1.5 font-semibold tracking-wide';
                badge.textContent = `PAGE ${i}`;

                pageDiv.appendChild(canvas);
                pageDiv.appendChild(zoomBtn);
                pageDiv.appendChild(checkDiv);
                pageDiv.appendChild(badge);
                previewColumn.appendChild(pageDiv);

                page.render({ canvasContext: canvas.getContext('2d'), viewport });

                pageDiv.addEventListener('dblclick', (evt) => {
                    evt.stopPropagation();
                    openZoom();
                });

                pageDiv.addEventListener('click', () => {
                    if (selectedPages.has(i)) selectedPages.delete(i);
                    else selectedPages.add(i);

                    updateVisualHighlights();
                    updateTextInputFromSelection();
                });
            }

            updateVisualHighlights();
            lucide.createIcons();
        } catch (err) {
            console.error(err);
            showToast('Could not read this PDF file.', 'error');
            reset();
        }
    });

    pagesToExtractInput.addEventListener('input', () => {
        selectedPages = new Set(parsePageRange(pagesToExtractInput.value, maxPages));
        updateVisualHighlights();
    });

    function updateVisualHighlights() {
        for (let i = 1; i <= maxPages; i++) {
            const pageDiv = document.getElementById(`page-preview-${i}`);
            if (pageDiv) pageDiv.classList.toggle('page-selected', selectedPages.has(i));
        }

        const isEmpty = selectedPages.size === 0;
        selectedPagesCount.textContent = selectedPages.size;
        btnSplitAction.disabled = isEmpty;
        btnSplitAction.classList.toggle('opacity-50', isEmpty);
        btnSplitAction.classList.toggle('cursor-not-allowed', isEmpty);
    }

    function updateTextInputFromSelection() {
        if (selectedPages.size === 0) {
            pagesToExtractInput.value = '';
            return;
        }

        const pages = Array.from(selectedPages).sort((a, b) => a - b);
        const ranges = [];
        let start = pages[0];
        let end = pages[0];

        for (let i = 1; i < pages.length; i++) {
            if (pages[i] === end + 1) {
                end = pages[i];
            } else {
                ranges.push(start === end ? `${start}` : `${start}-${end}`);
                start = pages[i];
                end = pages[i];
            }
        }
        ranges.push(start === end ? `${start}` : `${start}-${end}`);
        pagesToExtractInput.value = ranges.join(', ');
    }

    btnSplitAction.addEventListener('click', async () => {
        if (selectedPages.size === 0 || !splitRawData) return;

        try {
            btnSplitAction.textContent = '';
            const spinner = document.createElement('i');
            spinner.setAttribute('data-lucide', 'loader-2');
            spinner.className = 'w-5 h-5 animate-spin';
            btnSplitAction.appendChild(spinner);
            btnSplitAction.appendChild(document.createTextNode(' Processing...'));
            btnSplitAction.disabled = true;
            lucide.createIcons();

            const { PDFDocument } = PDFLib;
            const sourcePdf = await PDFDocument.load(splitRawData.slice(0));
            const newPdf = await PDFDocument.create();

            const sortedPages = Array.from(selectedPages).sort((a, b) => a - b);
            const copiedPages = await newPdf.copyPages(sourcePdf, sortedPages.map((p) => p - 1));
            copiedPages.forEach((p) => newPdf.addPage(p));

            const pdfBytes = await newPdf.save();
            const outputName = ensurePdfFilename(splitOutputName.value, `Extracted_${splitFile.name}`);
            downloadPdf(pdfBytes, outputName);
            showToast(`Extracted ${sortedPages.length} page(s) into ${outputName}.`, 'success');

            renderChainBar(splitResultBar, pdfBytes, outputName, {
                excludeView: 'split',
                summaryText: `Extracted ${sortedPages.length} page(s) (${formatBytes(pdfBytes.byteLength)})`,
                summaryTone: 'success',
                onReset: reset
            });
        } catch (err) {
            console.error(err);
            showToast('An error occurred during extraction.', 'error');
        } finally {
            btnSplitAction.textContent = '';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', 'file-output');
            icon.className = 'w-5 h-5';
            btnSplitAction.appendChild(icon);
            btnSplitAction.appendChild(document.createTextNode(' Extract PDF'));
            updateVisualHighlights();
            lucide.createIcons();
        }
    });
}

function parsePageRange(input, max) {
    if (!max || max <= 0) return [];
    const pages = new Set();
    input.replace(/\s+/g, '').split(',').forEach((part) => {
        if (!part) return;
        if (part.includes('-')) {
            const [rawStart, rawEnd] = part.split('-').map(Number);
            if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) return;
            const start = Math.max(1, Math.min(Math.floor(rawStart), max));
            const end = Math.min(max, Math.floor(rawEnd));
            for (let i = start; i <= end; i++) {
                pages.add(i);
            }
        } else {
            const p = Math.floor(Number(part));
            if (Number.isFinite(p) && p >= 1 && p <= max) pages.add(p);
        }
    });
    return Array.from(pages).sort((a, b) => a - b);
}
