import { downloadPdf, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';
import {
    detectDocumentCorners,
    orderQuadPoints,
    warpPerspective,
    applyDocumentFilter
} from '../core/scanEngine.js';

const MAX_SOURCE_DIM = 2000;
const MAX_WARP_DIM = 1800;
const DETECT_DIM = 420;
const A4_SHORT = 595.28;
const A4_LONG = 841.89;
const A4_MARGIN = 18;

const ACTIVE_FILTER_CLASSES = [
    'border-sky-600', 'dark:border-sky-400',
    'bg-sky-50', 'dark:bg-sky-950/60',
    'text-sky-700', 'dark:text-sky-300'
];
const INACTIVE_FILTER_CLASSES = [
    'border-gray-300', 'dark:border-neutral-700',
    'bg-white', 'dark:bg-neutral-800',
    'text-gray-700', 'dark:text-neutral-200',
    'hover:border-gray-400', 'dark:hover:border-neutral-600'
];

function cloneCorners(corners) {
    return corners.map((p) => ({ x: p.x, y: p.y }));
}

function rotateCanvas90CW(srcCanvas) {
    const out = document.createElement('canvas');
    out.width = srcCanvas.height;
    out.height = srcCanvas.width;
    const ctx = out.getContext('2d');
    ctx.translate(out.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(srcCanvas, 0, 0);
    return out;
}

function rotateImageData90CW(imgData) {
    const { data, width, height } = imgData;
    const out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const srcOff = (y * width + x) * 4;
            const nx = height - 1 - y;
            const ny = x;
            const dstOff = (ny * height + nx) * 4;
            out[dstOff] = data[srcOff];
            out[dstOff + 1] = data[srcOff + 1];
            out[dstOff + 2] = data[srcOff + 2];
            out[dstOff + 3] = data[srcOff + 3];
        }
    }
    return new ImageData(out, height, width);
}

async function loadImageToCanvas(file, maxDim = MAX_SOURCE_DIM) {
    let source = null;
    let revokeUrl = null;

    if (typeof createImageBitmap === 'function') {
        try {
            source = await createImageBitmap(file, { imageOrientation: 'from-image' });
        } catch {
            try {
                source = await createImageBitmap(file);
            } catch {
                source = null;
            }
        }
    }

    if (!source) {
        revokeUrl = URL.createObjectURL(file);
        source = await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = revokeUrl;
        });
    }

    try {
        const rawW = source.width;
        const rawH = source.height;
        const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(rawW * scale));
        canvas.height = Math.max(1, Math.round(rawH * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        return canvas;
    } finally {
        if (source && typeof source.close === 'function') {
            source.close();
        }
        if (revokeUrl) {
            URL.revokeObjectURL(revokeUrl);
        }
    }
}

function autoDetectOnCanvas(srcCanvas) {
    const scale = Math.min(1, DETECT_DIM / Math.max(srcCanvas.width, srcCanvas.height));
    const dw = Math.max(16, Math.round(srcCanvas.width * scale));
    const dh = Math.max(16, Math.round(srcCanvas.height * scale));
    const off = document.createElement('canvas');
    off.width = dw;
    off.height = dh;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(srcCanvas, 0, 0, dw, dh);
    return detectDocumentCorners(ctx.getImageData(0, 0, dw, dh));
}

function canvasToJpegBlob(canvas, quality = 0.86) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (blob) resolve(blob);
                else reject(new Error('Failed to encode scanned page.'));
            },
            'image/jpeg',
            quality
        );
    });
}

function makeThumbnailDataUrl(canvas, maxWidth = 320) {
    const scale = Math.min(1, maxWidth / canvas.width);
    const thumb = document.createElement('canvas');
    thumb.width = Math.max(1, Math.round(canvas.width * scale));
    thumb.height = Math.max(1, Math.round(canvas.height * scale));
    thumb.getContext('2d').drawImage(canvas, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL('image/jpeg', 0.72);
}

export function initScan() {
    let scannedPages = [];
    let pendingQueue = [];
    let editingIndex = null;

    let currentSourceCanvas = null;
    let currentCorners = null;
    let currentWarpedData = null;
    let currentFilter = 'magic';
    let draggingCornerIdx = -1;
    let drawRect = { x: 0, y: 0, w: 1, h: 1 };
    let nextPageId = 1;

    const scanCameraInput = document.getElementById('scanCameraInput');
    const scanInput = document.getElementById('scanInput');
    const scanCaptureZone = document.getElementById('scanCaptureZone');
    const btnScanReset = document.getElementById('btnScanReset');

    const scanCropPanel = document.getElementById('scanCropPanel');
    const scanCropCanvas = document.getElementById('scanCropCanvas');
    const scanCropHint = document.getElementById('scanCropHint');
    const scanQueueBadge = document.getElementById('scanQueueBadge');
    const btnScanAutoDetect = document.getElementById('btnScanAutoDetect');
    const btnScanFullFrame = document.getElementById('btnScanFullFrame');
    const btnScanRotateSrc = document.getElementById('btnScanRotateSrc');
    const btnScanCancelEdit = document.getElementById('btnScanCancelEdit');
    const btnScanApplyCrop = document.getElementById('btnScanApplyCrop');

    const scanEnhancePanel = document.getElementById('scanEnhancePanel');
    const scanPreviewCanvas = document.getElementById('scanPreviewCanvas');
    const filterButtons = Array.from(document.querySelectorAll('[data-scan-filter]'));
    const btnScanRecrop = document.getElementById('btnScanRecrop');
    const btnScanRotatePreview = document.getElementById('btnScanRotatePreview');
    const btnScanConfirmPage = document.getElementById('btnScanConfirmPage');

    const scanPagesPanel = document.getElementById('scanPagesPanel');
    const scanPageCount = document.getElementById('scanPageCount');
    const scanPagesList = document.getElementById('scanPagesList');
    const scanOutputName = document.getElementById('scanOutputName');
    const btnScanGeneratePdf = document.getElementById('btnScanGeneratePdf');
    const scanResultBar = document.getElementById('scanResultBar');

    if (!scanCropCanvas || !scanPreviewCanvas) return;

    new Sortable(scanPagesList, {
        animation: 150,
        ghostClass: 'opacity-40',
        handle: '.drag-handle',
        onEnd: (evt) => {
            if (evt.oldIndex === evt.newIndex) return;
            const moved = scannedPages.splice(evt.oldIndex, 1)[0];
            scannedPages.splice(evt.newIndex, 0, moved);
            renderPagesList();
        }
    });

    function clearResultBar() {
        scanResultBar.classList.add('hidden');
        scanResultBar.textContent = '';
    }

    function updateFilterButtons() {
        filterButtons.forEach((btn) => {
            const active = btn.dataset.scanFilter === currentFilter;
            if (active) {
                btn.classList.remove(...INACTIVE_FILTER_CLASSES);
                btn.classList.add(...ACTIVE_FILTER_CLASSES);
            } else {
                btn.classList.remove(...ACTIVE_FILTER_CLASSES);
                btn.classList.add(...INACTIVE_FILTER_CLASSES);
            }
        });
    }

    function updateTopVisibility() {
        const hasPages = scannedPages.length > 0;
        const inEditor = !scanCropPanel.classList.contains('hidden') || !scanEnhancePanel.classList.contains('hidden');
        scanCaptureZone.classList.toggle('hidden', inEditor || hasPages);
        scanPagesPanel.classList.toggle('hidden', !hasPages || inEditor);
        const showScanReset = hasPages || inEditor;
        btnScanReset.classList.toggle('hidden', !showScanReset);
        btnScanReset.classList.toggle('inline-flex', showScanReset);

        if (pendingQueue.length > 0 && inEditor) {
            scanQueueBadge.textContent = `${pendingQueue.length} more queued`;
            scanQueueBadge.classList.remove('hidden');
        } else {
            scanQueueBadge.classList.add('hidden');
        }
    }

    function resetAll() {
        scannedPages = [];
        pendingQueue = [];
        editingIndex = null;
        currentSourceCanvas = null;
        currentCorners = null;
        currentWarpedData = null;
        currentFilter = 'magic';
        draggingCornerIdx = -1;
        scanCameraInput.value = '';
        scanInput.value = '';
        scanOutputName.value = 'Scanned_Document.pdf';
        scanCropPanel.classList.add('hidden');
        scanEnhancePanel.classList.add('hidden');
        clearResultBar();
        renderPagesList();
        updateTopVisibility();
    }

    btnScanReset.addEventListener('click', resetAll);

    function drawCropEditor() {
        if (!currentSourceCanvas || !currentCorners) return;

        const maxCssW = Math.min(760, Math.max(260, scanCropCanvas.parentElement.clientWidth - 16));
        const maxCssH = Math.min(540, Math.round(window.innerHeight * 0.62));
        const scale = Math.min(maxCssW / currentSourceCanvas.width, maxCssH / currentSourceCanvas.height);

        const pad = 22;
        const imgW = Math.round(currentSourceCanvas.width * scale);
        const imgH = Math.round(currentSourceCanvas.height * scale);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const totalW = imgW + pad * 2;
        const totalH = imgH + pad * 2;
        scanCropCanvas.width = Math.round(totalW * dpr);
        scanCropCanvas.height = Math.round(totalH * dpr);
        scanCropCanvas.style.width = `${totalW}px`;
        scanCropCanvas.style.height = `${totalH}px`;

        drawRect = { x: pad, y: pad, w: imgW, h: imgH };

        const ctx = scanCropCanvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, totalW, totalH);

        // Draw photo
        ctx.drawImage(currentSourceCanvas, pad, pad, imgW, imgH);

        const pts = currentCorners.map((c) => ({
            x: pad + c.x * imgW,
            y: pad + c.y * imgH
        }));

        // Dim area outside the crop quad
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
        ctx.beginPath();
        ctx.rect(pad, pad, imgW, imgH);
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.fill('evenodd');
        ctx.restore();

        // Crisp quad outline
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.stroke();

        // Subtle edge midpoint ticks
        ctx.fillStyle = '#38bdf8';
        for (let i = 0; i < 4; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % 4];
            ctx.beginPath();
            ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 3, 0, Math.PI * 2);
            ctx.fill();
        }

        // Double-ring corner handles
        pts.forEach((p, idx) => {
            const isActive = idx === draggingCornerIdx;
            ctx.beginPath();
            ctx.arc(p.x, p.y, isActive ? 14 : 11, 0, Math.PI * 2);
            ctx.fillStyle = isActive ? '#0ea5e9' : 'rgba(14, 165, 233, 0.9)';
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
        });
        ctx.restore();

        // Magnifier loupe while dragging so a finger never hides the corner
        if (draggingCornerIdx !== -1) {
            const c = currentCorners[draggingCornerIdx];
            const p = pts[draggingCornerIdx];
            const loupeR = 46;
            const zoom = 2.6;
            const offsetY = p.y < loupeR * 2.2 ? loupeR + 34 : -(loupeR + 34);
            const lx = Math.max(loupeR + 6, Math.min(totalW - loupeR - 6, p.x));
            const ly = Math.max(loupeR + 6, Math.min(totalH - loupeR - 6, p.y + offsetY));

            const srcX = c.x * currentSourceCanvas.width;
            const srcY = c.y * currentSourceCanvas.height;
            const sampleW = (loupeR * 2) / (scale * zoom);
            const sampleH = (loupeR * 2) / (scale * zoom);

            ctx.save();
            ctx.beginPath();
            ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
            ctx.clip();
            ctx.fillStyle = '#000';
            ctx.fillRect(lx - loupeR, ly - loupeR, loupeR * 2, loupeR * 2);
            ctx.drawImage(
                currentSourceCanvas,
                srcX - sampleW / 2,
                srcY - sampleH / 2,
                sampleW,
                sampleH,
                lx - loupeR,
                ly - loupeR,
                loupeR * 2,
                loupeR * 2
            );
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(lx - 12, ly);
            ctx.lineTo(lx + 12, ly);
            ctx.moveTo(lx, ly - 12);
            ctx.lineTo(lx, ly + 12);
            ctx.stroke();
            ctx.restore();

            ctx.save();
            ctx.beginPath();
            ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
            ctx.restore();
        }
    }

    function getPointerCanvasCoords(e) {
        const rect = scanCropCanvas.getBoundingClientRect();
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top
        };
    }

    scanCropCanvas.addEventListener('pointerdown', (e) => {
        if (!currentCorners) return;
        const pos = getPointerCanvasCoords(e);
        const hitRadius = e.pointerType === 'touch' ? 40 : 24;

        let bestIdx = -1;
        let bestDist = hitRadius;
        currentCorners.forEach((c, idx) => {
            const px = drawRect.x + c.x * drawRect.w;
            const py = drawRect.y + c.y * drawRect.h;
            const d = Math.hypot(pos.x - px, pos.y - py);
            if (d <= bestDist) {
                bestDist = d;
                bestIdx = idx;
            }
        });

        if (bestIdx !== -1) {
            draggingCornerIdx = bestIdx;
            scanCropCanvas.setPointerCapture(e.pointerId);
            drawCropEditor();
        }
    });

    scanCropCanvas.addEventListener('pointermove', (e) => {
        if (draggingCornerIdx === -1 || !currentCorners) return;
        const pos = getPointerCanvasCoords(e);
        const nx = Math.max(0, Math.min(1, (pos.x - drawRect.x) / drawRect.w));
        const ny = Math.max(0, Math.min(1, (pos.y - drawRect.y) / drawRect.h));
        currentCorners[draggingCornerIdx] = { x: nx, y: ny };
        drawCropEditor();
    });

    function endDrag(e) {
        if (draggingCornerIdx === -1) return;
        if (scanCropCanvas.hasPointerCapture(e.pointerId)) {
            scanCropCanvas.releasePointerCapture(e.pointerId);
        }
        draggingCornerIdx = -1;
        currentCorners = orderQuadPoints(currentCorners);
        drawCropEditor();
    }

    scanCropCanvas.addEventListener('pointerup', endDrag);
    scanCropCanvas.addEventListener('pointercancel', endDrag);

    function openCropEditor(sourceCanvas, corners, detectedMsg = null) {
        currentSourceCanvas = sourceCanvas;
        currentCorners = cloneCorners(corners);
        scanCropHint.textContent = detectedMsg || 'Drag the 4 corners onto the document edges.';
        scanEnhancePanel.classList.add('hidden');
        scanCropPanel.classList.remove('hidden');
        updateTopVisibility();
        drawCropEditor();
        requestAnimationFrame(() => drawCropEditor());
    }

    function renderEnhancedPreview() {
        if (!currentWarpedData) return;
        const filtered = applyDocumentFilter(currentWarpedData, currentFilter);
        scanPreviewCanvas.width = filtered.width;
        scanPreviewCanvas.height = filtered.height;
        scanPreviewCanvas.getContext('2d').putImageData(
            new ImageData(filtered.data, filtered.width, filtered.height),
            0,
            0
        );
        updateFilterButtons();
    }

    async function processNextQueuedFile() {
        if (pendingQueue.length === 0) {
            editingIndex = null;
            currentSourceCanvas = null;
            currentCorners = null;
            currentWarpedData = null;
            scanCropPanel.classList.add('hidden');
            scanEnhancePanel.classList.add('hidden');
            updateTopVisibility();
            return;
        }

        const file = pendingQueue.shift();
        try {
            showToast('Opening photo...', 'info', 2000);
            const canvas = await loadImageToCanvas(file);
            const result = autoDetectOnCanvas(canvas);
            editingIndex = null;
            currentFilter = 'magic';
            openCropEditor(
                canvas,
                result.corners,
                result.detected
                    ? 'Document detected! Adjust corners if needed.'
                    : 'Could not auto-detect edges. Drag corners manually.'
            );
        } catch (err) {
            console.error(err);
            showToast(`Could not open "${file.name}".`, 'error');
            processNextQueuedFile();
        }
    }

    function enqueueFiles(fileList) {
        const files = Array.from(fileList || []).filter(Boolean);
        if (files.length === 0) return;
        clearResultBar();
        pendingQueue = [...pendingQueue, ...files];
        if (scanCropPanel.classList.contains('hidden') && scanEnhancePanel.classList.contains('hidden')) {
            processNextQueuedFile();
        } else {
            updateTopVisibility();
            showToast(`Added ${files.length} photo(s) to queue.`, 'info');
        }
    }

    scanCameraInput.addEventListener('change', (e) => {
        const captured = Array.from(e.target.files || []);
        enqueueFiles(captured);
        setTimeout(() => {
            scanCameraInput.value = '';
        }, 0);
    });

    scanInput.addEventListener('change', (e) => {
        const picked = Array.from(e.target.files || []);
        enqueueFiles(picked);
        setTimeout(() => {
            scanInput.value = '';
        }, 0);
    });

    btnScanAutoDetect.addEventListener('click', () => {
        if (!currentSourceCanvas) return;
        const result = autoDetectOnCanvas(currentSourceCanvas);
        currentCorners = result.corners;
        scanCropHint.textContent = result.detected
            ? 'Document edges updated.'
            : 'Auto-detection found no clear border. Adjust manually.';
        drawCropEditor();
    });

    btnScanFullFrame.addEventListener('click', () => {
        currentCorners = [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 }
        ];
        drawCropEditor();
    });

    btnScanRotateSrc.addEventListener('click', () => {
        if (!currentSourceCanvas) return;
        currentSourceCanvas = rotateCanvas90CW(currentSourceCanvas);
        const result = autoDetectOnCanvas(currentSourceCanvas);
        currentCorners = result.corners;
        drawCropEditor();
    });

    btnScanCancelEdit.addEventListener('click', () => {
        editingIndex = null;
        processNextQueuedFile();
    });

    btnScanApplyCrop.addEventListener('click', () => {
        if (!currentSourceCanvas || !currentCorners) return;

        try {
            const srcCtx = currentSourceCanvas.getContext('2d', { willReadFrequently: true });
            const srcData = srcCtx.getImageData(0, 0, currentSourceCanvas.width, currentSourceCanvas.height);
            const srcCornersPx = orderQuadPoints(currentCorners).map((c) => ({
                x: c.x * (currentSourceCanvas.width - 1),
                y: c.y * (currentSourceCanvas.height - 1)
            }));

            const warped = warpPerspective(srcData, srcCornersPx, { maxDim: MAX_WARP_DIM });
            currentWarpedData = new ImageData(warped.data, warped.width, warped.height);

            btnScanConfirmPage.textContent = '';
            const checkIcon = document.createElement('i');
            checkIcon.setAttribute('data-lucide', 'check');
            checkIcon.className = 'w-4 h-4';
            btnScanConfirmPage.appendChild(checkIcon);
            btnScanConfirmPage.appendChild(
                document.createTextNode(editingIndex !== null ? ' Save changes' : ' Add page')
            );

            scanCropPanel.classList.add('hidden');
            scanEnhancePanel.classList.remove('hidden');
            renderEnhancedPreview();
            if (window.lucide) window.lucide.createIcons();
            updateTopVisibility();
        } catch (err) {
            console.error(err);
            showToast('Failed to straighten this image.', 'error');
        }
    });

    filterButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            currentFilter = btn.dataset.scanFilter;
            renderEnhancedPreview();
        });
    });

    btnScanRecrop.addEventListener('click', () => {
        if (!currentSourceCanvas || !currentCorners) return;
        openCropEditor(currentSourceCanvas, currentCorners);
    });

    btnScanRotatePreview.addEventListener('click', () => {
        if (!currentWarpedData) return;
        currentWarpedData = rotateImageData90CW(currentWarpedData);
        renderEnhancedPreview();
    });

    btnScanConfirmPage.addEventListener('click', async () => {
        if (!currentWarpedData || !currentSourceCanvas) return;

        try {
            btnScanConfirmPage.disabled = true;
            const jpegBlob = await canvasToJpegBlob(scanPreviewCanvas, 0.86);
            const previewDataUrl = makeThumbnailDataUrl(scanPreviewCanvas, 320);

            const entry = {
                id: editingIndex !== null ? scannedPages[editingIndex].id : nextPageId++,
                sourceCanvas: currentSourceCanvas,
                corners: cloneCorners(currentCorners),
                filter: currentFilter,
                jpegBlob,
                previewDataUrl,
                width: scanPreviewCanvas.width,
                height: scanPreviewCanvas.height
            };

            if (editingIndex !== null) {
                scannedPages[editingIndex] = entry;
                showToast(`Updated page ${editingIndex + 1}.`, 'success');
            } else {
                scannedPages.push(entry);
                showToast(`Added page ${scannedPages.length}.`, 'success');
            }

            clearResultBar();
            renderPagesList();
            editingIndex = null;
            processNextQueuedFile();
        } catch (err) {
            console.error(err);
            showToast('Could not save scanned page.', 'error');
        } finally {
            btnScanConfirmPage.disabled = false;
        }
    });

    function renderPagesList() {
        scanPagesList.textContent = '';
        scanPageCount.textContent = String(scannedPages.length);

        scannedPages.forEach((page, index) => {
            const card = document.createElement('div');
            card.className = 'relative group bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl shadow-sm overflow-hidden flex flex-col';

            const topBar = document.createElement('div');
            topBar.className = 'flex items-center justify-between px-2 py-1.5 bg-gray-50 dark:bg-neutral-900 border-b border-gray-100 dark:border-neutral-700';

            const handle = document.createElement('button');
            handle.type = 'button';
            handle.className = 'drag-handle cursor-grab active:cursor-grabbing p-1 text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 rounded touch-none';
            handle.setAttribute('aria-label', 'Drag to reorder');
            const gripIcon = document.createElement('i');
            gripIcon.setAttribute('data-lucide', 'grip-vertical');
            gripIcon.className = 'w-4 h-4';
            handle.appendChild(gripIcon);

            const actions = document.createElement('div');
            actions.className = 'flex items-center gap-0.5';

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'p-1 text-gray-500 dark:text-neutral-400 hover:text-sky-600 dark:hover:text-sky-400 rounded';
            editBtn.title = 'Re-crop or change filter';
            editBtn.setAttribute('aria-label', `Edit page ${index + 1}`);
            const editIcon = document.createElement('i');
            editIcon.setAttribute('data-lucide', 'crop');
            editIcon.className = 'w-4 h-4';
            editBtn.appendChild(editIcon);
            editBtn.addEventListener('click', () => {
                editingIndex = index;
                currentFilter = page.filter;
                openCropEditor(page.sourceCanvas, page.corners, `Editing page ${index + 1}`);
            });

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'p-1 text-gray-500 dark:text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 rounded';
            delBtn.title = 'Delete page';
            delBtn.setAttribute('aria-label', `Delete page ${index + 1}`);
            const delIcon = document.createElement('i');
            delIcon.setAttribute('data-lucide', 'trash-2');
            delIcon.className = 'w-4 h-4';
            delBtn.appendChild(delIcon);
            delBtn.addEventListener('click', () => {
                scannedPages.splice(index, 1);
                clearResultBar();
                renderPagesList();
                updateTopVisibility();
            });

            actions.appendChild(editBtn);
            actions.appendChild(delBtn);
            topBar.appendChild(handle);
            topBar.appendChild(actions);

            const imgWrap = document.createElement('div');
            imgWrap.className = 'p-2 flex items-center justify-center bg-neutral-100 dark:bg-neutral-900/50 aspect-[1/1.3]';
            const img = document.createElement('img');
            img.src = page.previewDataUrl;
            img.alt = `Scanned page ${index + 1}`;
            img.className = 'max-w-full max-h-full object-contain rounded shadow-sm bg-white';
            imgWrap.appendChild(img);

            const footer = document.createElement('div');
            footer.className = 'px-2 py-1 text-center text-xs font-semibold text-gray-600 dark:text-neutral-400 border-t border-gray-100 dark:border-neutral-700';
            footer.textContent = `Page ${index + 1}`;

            card.appendChild(topBar);
            card.appendChild(imgWrap);
            card.appendChild(footer);
            scanPagesList.appendChild(card);
        });

        if (window.lucide) window.lucide.createIcons();
    }

    btnScanGeneratePdf.addEventListener('click', async () => {
        if (scannedPages.length === 0) return;

        try {
            btnScanGeneratePdf.textContent = '';
            const spinner = document.createElement('i');
            spinner.setAttribute('data-lucide', 'loader-2');
            spinner.className = 'w-5 h-5 animate-spin';
            btnScanGeneratePdf.appendChild(spinner);
            btnScanGeneratePdf.appendChild(document.createTextNode(' Generating PDF...'));
            btnScanGeneratePdf.disabled = true;
            lucide.createIcons();

            const formatRadio = document.querySelector('input[name="scanPageFormat"]:checked');
            const format = formatRadio ? formatRadio.value : 'a4';

            const { PDFDocument } = PDFLib;
            const pdfDoc = await PDFDocument.create();

            for (const entry of scannedPages) {
                const jpgBytes = await entry.jpegBlob.arrayBuffer();
                const embedded = await pdfDoc.embedJpg(jpgBytes);

                if (format === 'a4') {
                    const isLandscape = embedded.width > embedded.height;
                    const pageW = isLandscape ? A4_LONG : A4_SHORT;
                    const pageH = isLandscape ? A4_SHORT : A4_LONG;
                    const maxW = pageW - A4_MARGIN * 2;
                    const maxH = pageH - A4_MARGIN * 2;
                    const scale = Math.min(maxW / embedded.width, maxH / embedded.height);
                    const drawW = embedded.width * scale;
                    const drawH = embedded.height * scale;

                    const page = pdfDoc.addPage([pageW, pageH]);
                    page.drawImage(embedded, {
                        x: (pageW - drawW) / 2,
                        y: (pageH - drawH) / 2,
                        width: drawW,
                        height: drawH
                    });
                } else {
                    const pxToPt = 72 / 150;
                    const pageW = embedded.width * pxToPt;
                    const pageH = embedded.height * pxToPt;
                    const page = pdfDoc.addPage([pageW, pageH]);
                    page.drawImage(embedded, {
                        x: 0,
                        y: 0,
                        width: pageW,
                        height: pageH
                    });
                }
            }

            const pdfBytes = await pdfDoc.save();
            const outputName = ensurePdfFilename(scanOutputName.value, 'Scanned_Document.pdf');
            downloadPdf(pdfBytes, outputName);
            showToast(`Scanned ${scannedPages.length} page(s) into ${outputName}.`, 'success');

            renderChainBar(scanResultBar, pdfBytes, outputName, {
                excludeView: 'scan',
                summaryText: `Scanned PDF ready: ${scannedPages.length} page(s) (${formatBytes(pdfBytes.byteLength)})`,
                summaryTone: 'success',
                onReset: resetAll
            });
        } catch (err) {
            console.error(err);
            showToast('An error occurred while generating the scanned PDF.', 'error');
        } finally {
            btnScanGeneratePdf.textContent = '';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', 'download');
            icon.className = 'w-5 h-5';
            btnScanGeneratePdf.appendChild(icon);
            btnScanGeneratePdf.appendChild(document.createTextNode(' Generate PDF'));
            btnScanGeneratePdf.disabled = false;
            if (window.lucide) window.lucide.createIcons();
        }
    });

    window.addEventListener('resize', () => {
        if (!scanCropPanel.classList.contains('hidden')) {
            drawCropEditor();
        }
    });

    updateFilterButtons();
}
