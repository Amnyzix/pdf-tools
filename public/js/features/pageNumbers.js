import { downloadPdf, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';
import {
    computePageNumberPosition,
    formatPageNumber,
    hexToRgb01
} from '../core/pdfLayout.js';

export function initPageNumbers() {
    let pnFile = null;
    let pnRawData = null;
    let activePdfDoc = null;
    let totalPages = 0;
    let previewScale = 1;

    const pnInput = document.getElementById('pnInput');
    const pnUploadZone = document.getElementById('pnUploadZone');
    const pnWorkspace = document.getElementById('pnWorkspace');
    const pnFileInfo = document.getElementById('pnFileInfo');
    const btnPnReset = document.getElementById('btnPnReset');

    const pnFormat = document.getElementById('pnFormat');
    const pnStartNumber = document.getElementById('pnStartNumber');
    const pnFontSize = document.getElementById('pnFontSize');
    const pnMargin = document.getElementById('pnMargin');
    const pnColor = document.getElementById('pnColor');
    const pnSkipFirst = document.getElementById('pnSkipFirst');
    const pnOutputName = document.getElementById('pnOutputName');
    const btnPnAction = document.getElementById('btnPnAction');
    const pnResultBar = document.getElementById('pnResultBar');

    const pnPreviewLabel = document.getElementById('pnPreviewLabel');
    const pnPreviewCanvas = document.getElementById('pnPreviewCanvas');
    const pnPreviewBadge = document.getElementById('pnPreviewBadge');

    if (!pnPreviewCanvas || !pnPreviewBadge) return;

    function getOptions() {
        const posInput = document.querySelector('input[name="pnPosition"]:checked');
        const startNum = Math.max(1, parseInt(pnStartNumber.value, 10) || 1);
        return {
            position: posInput ? posInput.value : 'bottom-center',
            format: pnFormat.value || 'n_of_total',
            startNumber: startNum,
            fontSize: parseInt(pnFontSize.value, 10) || 11,
            margin: parseInt(pnMargin.value, 10) || 28,
            color: pnColor.value || '#374151',
            skipFirst: Boolean(pnSkipFirst.checked)
        };
    }

    function clearResultBar() {
        pnResultBar.classList.add('hidden');
        pnResultBar.textContent = '';
    }

    function reset() {
        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }
        pnFile = null;
        pnRawData = null;
        totalPages = 0;
        pnInput.value = '';
        pnOutputName.value = '';
        pnUploadZone.classList.remove('hidden');
        pnWorkspace.classList.add('hidden');
        btnPnReset.classList.add('hidden');
        clearResultBar();
    }

    btnPnReset.addEventListener('click', reset);

    function updatePreviewBadge() {
        if (!activePdfDoc) return;
        const opts = getOptions();
        const previewPageNum = opts.skipFirst && totalPages > 1 ? 2 : 1;
        const numberedCount = opts.skipFirst ? Math.max(0, totalPages - 1) : totalPages;
        const totalDisplay = opts.startNumber + Math.max(0, numberedCount - 1);

        if (opts.skipFirst && totalPages === 1) {
            pnPreviewBadge.textContent = '';
            pnPreviewLabel.textContent = 'Live preview · Page 1 (skipped)';
            return;
        }

        pnPreviewLabel.textContent = `Live preview · Page ${previewPageNum}`;
        pnPreviewBadge.textContent = formatPageNumber(opts.format, opts.startNumber, totalDisplay);
        pnPreviewBadge.style.color = opts.color;
        pnPreviewBadge.style.fontSize = `${Math.max(8, opts.fontSize * previewScale)}px`;

        const marginPctX = (opts.margin / Math.max(1, pnPreviewCanvas.width / previewScale)) * 100;
        const marginPctY = (opts.margin / Math.max(1, pnPreviewCanvas.height / previewScale)) * 100;

        pnPreviewBadge.style.top = '';
        pnPreviewBadge.style.bottom = '';
        pnPreviewBadge.style.left = '';
        pnPreviewBadge.style.right = '';
        pnPreviewBadge.style.transform = '';

        if (opts.position.startsWith('top-')) {
            pnPreviewBadge.style.top = `${marginPctY}%`;
        } else {
            pnPreviewBadge.style.bottom = `${marginPctY}%`;
        }

        if (opts.position.endsWith('-left')) {
            pnPreviewBadge.style.left = `${marginPctX}%`;
        } else if (opts.position.endsWith('-right')) {
            pnPreviewBadge.style.right = `${marginPctX}%`;
        } else {
            pnPreviewBadge.style.left = '50%';
            pnPreviewBadge.style.transform = 'translateX(-50%)';
        }
    }

    async function renderPreviewPage() {
        if (!activePdfDoc) return;
        const opts = getOptions();
        const pageNum = opts.skipFirst && totalPages > 1 ? 2 : 1;
        const page = await activePdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.0 });
        previewScale = viewport.scale;

        pnPreviewCanvas.width = viewport.width;
        pnPreviewCanvas.height = viewport.height;
        await page.render({ canvasContext: pnPreviewCanvas.getContext('2d'), viewport }).promise;
        updatePreviewBadge();
    }

    document.querySelectorAll('input[name="pnPosition"]').forEach((radio) => {
        radio.addEventListener('change', updatePreviewBadge);
    });
    [pnFormat, pnStartNumber, pnFontSize, pnMargin, pnColor].forEach((el) => {
        el.addEventListener('input', updatePreviewBadge);
        el.addEventListener('change', updatePreviewBadge);
    });
    pnSkipFirst.addEventListener('change', () => {
        renderPreviewPage();
    });

    pnInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;

        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }

        pnFile = file;
        clearResultBar();

        try {
            pnRawData = await pnFile.arrayBuffer();
            activePdfDoc = await pdfjsLib.getDocument(new Uint8Array(pnRawData.slice(0))).promise;
            totalPages = activePdfDoc.numPages;

            pnFileInfo.textContent = `File: ${pnFile.name} (${totalPages} pages)`;
            pnOutputName.value = `Numbered_${pnFile.name}`;
            pnUploadZone.classList.add('hidden');
            pnWorkspace.classList.remove('hidden');
            btnPnReset.classList.remove('hidden');

            await renderPreviewPage();
            if (window.lucide) window.lucide.createIcons();
        } catch (err) {
            console.error(err);
            showToast('Could not read this PDF file.', 'error');
            reset();
        }
    });

    btnPnAction.addEventListener('click', async () => {
        if (!pnRawData) return;
        const opts = getOptions();
        if (opts.skipFirst && totalPages <= 1) {
            showToast('Cannot skip the only page of this document.', 'warning');
            return;
        }

        try {
            btnPnAction.textContent = '';
            const spinner = document.createElement('i');
            spinner.setAttribute('data-lucide', 'loader-2');
            spinner.className = 'w-5 h-5 animate-spin';
            btnPnAction.appendChild(spinner);
            btnPnAction.appendChild(document.createTextNode(' Applying...'));
            btnPnAction.disabled = true;
            if (window.lucide) window.lucide.createIcons();

            const { PDFDocument, StandardFonts, rgb } = PDFLib;
            const pdfDoc = await PDFDocument.load(pnRawData.slice(0));
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
            const { r, g, b } = hexToRgb01(opts.color);
            const textColor = rgb(r, g, b);

            const pages = pdfDoc.getPages();
            const numberedCount = opts.skipFirst ? Math.max(0, pages.length - 1) : pages.length;
            const totalDisplay = opts.startNumber + Math.max(0, numberedCount - 1);

            let displayNum = opts.startNumber;
            for (let i = 0; i < pages.length; i++) {
                if (opts.skipFirst && i === 0) continue;

                const page = pages[i];
                const { width: pageWidth, height: pageHeight } = page.getSize();
                const label = formatPageNumber(opts.format, displayNum, totalDisplay);
                const textWidth = font.widthOfTextAtSize(label, opts.fontSize);

                const { x, y } = computePageNumberPosition({
                    position: opts.position,
                    pageWidth,
                    pageHeight,
                    textWidth,
                    fontSize: opts.fontSize,
                    margin: opts.margin
                });

                page.drawText(label, {
                    x,
                    y,
                    size: opts.fontSize,
                    font,
                    color: textColor
                });

                displayNum += 1;
            }

            const pdfBytes = await pdfDoc.save();
            const outputName = ensurePdfFilename(pnOutputName.value, `Numbered_${pnFile.name}`);
            downloadPdf(pdfBytes, outputName);
            showToast(`Added page numbers to ${numberedCount} page(s).`, 'success');

            renderChainBar(pnResultBar, pdfBytes, outputName, {
                excludeView: 'pagenumbers',
                summaryText: `Numbered ${numberedCount} page(s) (${formatBytes(pdfBytes.byteLength)})`,
                summaryTone: 'success',
                onReset: reset
            });
        } catch (err) {
            console.error(err);
            showToast('An error occurred while adding page numbers.', 'error');
        } finally {
            btnPnAction.textContent = '';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', 'download');
            icon.className = 'w-5 h-5';
            btnPnAction.appendChild(icon);
            btnPnAction.appendChild(document.createTextNode(' Apply & Download'));
            btnPnAction.disabled = false;
            if (window.lucide) window.lucide.createIcons();
        }
    });
}
