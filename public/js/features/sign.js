import { downloadPdf, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';
import { normalizedBoxToPdfRect } from '../core/pdfLayout.js';

function getTodayLabel() {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${d}/${m}/${now.getFullYear()}`;
}

async function canvasToPngData(canvas) {
    const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG.'))), 'image/png');
    });
    const pngBytes = new Uint8Array(await blob.arrayBuffer());
    const dataUrl = canvas.toDataURL('image/png');
    return {
        pngBytes,
        dataUrl,
        width: canvas.width,
        height: canvas.height
    };
}

function cropCanvasToPng(srcCanvas, pad = 12) {
    const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const { data, width, height } = ctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] > 10) {
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
            }
        }
    }

    if (maxX < minX || maxY < minY) {
        return null;
    }

    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    out.getContext('2d').drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return canvasToPngData(out);
}

function renderTextStampToCanvas(text, color) {
    const fontSize = 56;
    const padX = 24;
    const padY = 18;
    const font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;

    const measure = document.createElement('canvas').getContext('2d');
    measure.font = font;
    const textWidth = Math.ceil(measure.measureText(text).width);

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(60, textWidth + padX * 2);
    canvas.height = Math.round(fontSize * 1.4) + padY * 2;
    const ctx = canvas.getContext('2d');
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, padX, canvas.height / 2);

    return canvasToPngData(canvas);
}

async function imageFileToPngData(file, maxDim = 900) {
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
        const scale = Math.min(1, maxDim / Math.max(source.width, source.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(source.width * scale));
        canvas.height = Math.max(1, Math.round(source.height * scale));
        canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
        return await canvasToPngData(canvas);
    } finally {
        if (source && typeof source.close === 'function') source.close();
        if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    }
}

export function initSign() {
    let signFile = null;
    let signRawData = null;
    let activePdfDoc = null;
    let currentPage = 1;
    let totalPages = 0;
    let pageAspect = 0.707;
    let inkColor = '#111827';
    let stamps = [];
    let nextStampId = 1;
    let hasDrawing = false;

    const signInput = document.getElementById('signInput');
    const signUploadZone = document.getElementById('signUploadZone');
    const signWorkspace = document.getElementById('signWorkspace');
    const signFileInfo = document.getElementById('signFileInfo');
    const signStampCount = document.getElementById('signStampCount');
    const btnSignReset = document.getElementById('btnSignReset');

    const signPadCanvas = document.getElementById('signPadCanvas');
    const colorButtons = Array.from(document.querySelectorAll('[data-sign-color]'));
    const btnSignPadClear = document.getElementById('btnSignPadClear');
    const btnSignAddDrawn = document.getElementById('btnSignAddDrawn');
    const signImageInput = document.getElementById('signImageInput');
    const signTextStamp = document.getElementById('signTextStamp');
    const btnSignAddText = document.getElementById('btnSignAddText');

    const signOutputName = document.getElementById('signOutputName');
    const btnSignSave = document.getElementById('btnSignSave');
    const signResultBar = document.getElementById('signResultBar');

    const btnSignPrevPage = document.getElementById('btnSignPrevPage');
    const btnSignNextPage = document.getElementById('btnSignNextPage');
    const signPageIndicator = document.getElementById('signPageIndicator');
    const signPageCanvas = document.getElementById('signPageCanvas');
    const signOverlayLayer = document.getElementById('signOverlayLayer');

    if (!signPadCanvas || !signPageCanvas) return;

    signTextStamp.value = getTodayLabel();

    // Signature pad drawing setup
    let drawing = false;
    let lastPt = null;
    const padCtx = signPadCanvas.getContext('2d');

    function initPadSize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(240, signPadCanvas.clientWidth || 320);
        const h = Math.max(120, signPadCanvas.clientHeight || 144);
        if (signPadCanvas.width === Math.round(w * dpr) && signPadCanvas.height === Math.round(h * dpr)) {
            return;
        }
        signPadCanvas.width = Math.round(w * dpr);
        signPadCanvas.height = Math.round(h * dpr);
        padCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        padCtx.lineCap = 'round';
        padCtx.lineJoin = 'round';
        padCtx.lineWidth = 2.8;
        padCtx.strokeStyle = inkColor;
        hasDrawing = false;
    }

    function clearPad() {
        padCtx.save();
        padCtx.setTransform(1, 0, 0, 1, 0, 0);
        padCtx.clearRect(0, 0, signPadCanvas.width, signPadCanvas.height);
        padCtx.restore();
        hasDrawing = false;
    }

    function getPadPoint(e) {
        const rect = signPadCanvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    signPadCanvas.addEventListener('pointerdown', (e) => {
        initPadSize();
        drawing = true;
        lastPt = getPadPoint(e);
        padCtx.strokeStyle = inkColor;
        padCtx.beginPath();
        padCtx.moveTo(lastPt.x, lastPt.y);
        padCtx.lineTo(lastPt.x + 0.1, lastPt.y + 0.1);
        padCtx.stroke();
        hasDrawing = true;
        signPadCanvas.setPointerCapture(e.pointerId);
    });

    signPadCanvas.addEventListener('pointermove', (e) => {
        if (!drawing || !lastPt) return;
        const pt = getPadPoint(e);
        padCtx.strokeStyle = inkColor;
        padCtx.beginPath();
        padCtx.moveTo(lastPt.x, lastPt.y);
        padCtx.lineTo(pt.x, pt.y);
        padCtx.stroke();
        lastPt = pt;
    });

    function stopDrawing(e) {
        if (!drawing) return;
        drawing = false;
        lastPt = null;
        if (signPadCanvas.hasPointerCapture(e.pointerId)) {
            signPadCanvas.releasePointerCapture(e.pointerId);
        }
    }

    signPadCanvas.addEventListener('pointerup', stopDrawing);
    signPadCanvas.addEventListener('pointercancel', stopDrawing);

    colorButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            inkColor = btn.dataset.signColor;
            colorButtons.forEach((other) => {
                const active = other === btn;
                other.classList.toggle('ring-2', active);
                other.classList.toggle('ring-offset-2', active);
                other.classList.toggle('ring-violet-500', active);
                other.classList.toggle('dark:ring-offset-neutral-800', active);
            });
        });
    });

    btnSignPadClear.addEventListener('click', clearPad);

    function clearResultBar() {
        signResultBar.classList.add('hidden');
        signResultBar.textContent = '';
    }

    function updateStampCount() {
        const count = stamps.length;
        signStampCount.textContent = `${count} placed`;
        btnSignSave.disabled = count === 0;
        btnSignSave.classList.toggle('opacity-50', count === 0);
        btnSignSave.classList.toggle('cursor-not-allowed', count === 0);
    }

    function reset() {
        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }
        signFile = null;
        signRawData = null;
        currentPage = 1;
        totalPages = 0;
        stamps = [];
        signInput.value = '';
        signOutputName.value = '';
        signOverlayLayer.textContent = '';
        signUploadZone.classList.remove('hidden');
        signWorkspace.classList.add('hidden');
        btnSignReset.classList.add('hidden');
        clearResultBar();
        clearPad();
        updateStampCount();
    }

    btnSignReset.addEventListener('click', reset);

    function renderOverlayStamps() {
        signOverlayLayer.textContent = '';

        const pageStamps = stamps.filter((s) => s.pageIndex === currentPage - 1);
        pageStamps.forEach((stamp) => {
            const box = document.createElement('div');
            box.className = 'absolute border-2 border-dashed border-violet-500/80 bg-violet-500/5 rounded cursor-move touch-none select-none';
            box.style.left = `${stamp.x * 100}%`;
            box.style.top = `${stamp.y * 100}%`;
            box.style.width = `${stamp.w * 100}%`;
            box.style.height = `${stamp.h * 100}%`;

            const img = document.createElement('img');
            img.src = stamp.dataUrl;
            img.alt = 'Placed signature';
            img.draggable = false;
            img.className = 'w-full h-full object-contain pointer-events-none';

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'absolute -top-3 -right-3 w-6 h-6 rounded-full bg-rose-600 text-white shadow flex items-center justify-center hover:bg-rose-700 transition';
            delBtn.setAttribute('aria-label', 'Remove signature');
            const xIcon = document.createElement('i');
            xIcon.setAttribute('data-lucide', 'x');
            xIcon.className = 'w-3.5 h-3.5';
            delBtn.appendChild(xIcon);
            delBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
            delBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                stamps = stamps.filter((s) => s.id !== stamp.id);
                clearResultBar();
                updateStampCount();
                renderOverlayStamps();
            });

            const resizeHandle = document.createElement('div');
            resizeHandle.className = 'absolute -bottom-2 -right-2 w-5 h-5 rounded-full bg-violet-600 border-2 border-white shadow cursor-nwse-resize touch-none';
            resizeHandle.setAttribute('aria-label', 'Resize signature');

            // Drag move
            box.addEventListener('pointerdown', (e) => {
                if (e.target === resizeHandle || e.target === delBtn) return;
                e.preventDefault();
                const rect = signOverlayLayer.getBoundingClientRect();
                const startX = e.clientX;
                const startY = e.clientY;
                const origX = stamp.x;
                const origY = stamp.y;

                box.setPointerCapture(e.pointerId);

                const onMove = (ev) => {
                    const dx = (ev.clientX - startX) / rect.width;
                    const dy = (ev.clientY - startY) / rect.height;
                    stamp.x = Math.max(0, Math.min(1 - stamp.w, origX + dx));
                    stamp.y = Math.max(0, Math.min(1 - stamp.h, origY + dy));
                    box.style.left = `${stamp.x * 100}%`;
                    box.style.top = `${stamp.y * 100}%`;
                };

                const onUp = (ev) => {
                    box.removeEventListener('pointermove', onMove);
                    box.removeEventListener('pointerup', onUp);
                    box.removeEventListener('pointercancel', onUp);
                    if (box.hasPointerCapture(ev.pointerId)) {
                        box.releasePointerCapture(ev.pointerId);
                    }
                    clearResultBar();
                };

                box.addEventListener('pointermove', onMove);
                box.addEventListener('pointerup', onUp);
                box.addEventListener('pointercancel', onUp);
            });

            // Corner resize preserving aspect ratio
            resizeHandle.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = signOverlayLayer.getBoundingClientRect();
                const startX = e.clientX;
                const origW = stamp.w;

                resizeHandle.setPointerCapture(e.pointerId);

                const onMove = (ev) => {
                    const dw = (ev.clientX - startX) / rect.width;
                    const maxW = Math.min(1 - stamp.x, ((1 - stamp.y) / pageAspect) * stamp.aspect);
                    const nextW = Math.max(0.06, Math.min(maxW, origW + dw));
                    const nextH = (nextW * pageAspect) / stamp.aspect;
                    stamp.w = nextW;
                    stamp.h = nextH;
                    box.style.width = `${stamp.w * 100}%`;
                    box.style.height = `${stamp.h * 100}%`;
                };

                const onUp = (ev) => {
                    resizeHandle.removeEventListener('pointermove', onMove);
                    resizeHandle.removeEventListener('pointerup', onUp);
                    resizeHandle.removeEventListener('pointercancel', onUp);
                    if (resizeHandle.hasPointerCapture(ev.pointerId)) {
                        resizeHandle.releasePointerCapture(ev.pointerId);
                    }
                    clearResultBar();
                };

                resizeHandle.addEventListener('pointermove', onMove);
                resizeHandle.addEventListener('pointerup', onUp);
                resizeHandle.addEventListener('pointercancel', onUp);
            });

            box.appendChild(img);
            box.appendChild(delBtn);
            box.appendChild(resizeHandle);
            signOverlayLayer.appendChild(box);
        });

        if (window.lucide) window.lucide.createIcons();
    }

    function placeStamp(pngData, defaultWidth = 0.28) {
        const aspect = pngData.width / Math.max(1, pngData.height);
        let w = Math.min(0.6, defaultWidth);
        let h = (w * pageAspect) / aspect;
        if (h > 0.35) {
            h = 0.35;
            w = (h * aspect) / pageAspect;
        }

        const stamp = {
            id: nextStampId++,
            pageIndex: currentPage - 1,
            dataUrl: pngData.dataUrl,
            pngBytes: pngData.pngBytes,
            x: Math.max(0, Math.min(1 - w, 0.5 - w / 2)),
            y: Math.max(0, Math.min(1 - h, 0.72 - h / 2)),
            w,
            h,
            aspect
        };

        stamps.push(stamp);
        clearResultBar();
        updateStampCount();
        renderOverlayStamps();
    }

    btnSignAddDrawn.addEventListener('click', async () => {
        if (!activePdfDoc) return;
        if (!hasDrawing) {
            showToast('Draw your signature in the box first.', 'warning');
            return;
        }
        try {
            const cropped = await cropCanvasToPng(signPadCanvas);
            if (!cropped) {
                showToast('Draw your signature in the box first.', 'warning');
                return;
            }
            placeStamp(cropped, 0.28);
            showToast('Signature placed! Drag or resize it on the page.', 'info');
        } catch (err) {
            console.error(err);
            showToast('Could not create signature image.', 'error');
        }
    });

    signImageInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        setTimeout(() => {
            signImageInput.value = '';
        }, 0);
        if (!file || !activePdfDoc) return;

        try {
            const pngData = await imageFileToPngData(file);
            placeStamp(pngData, 0.28);
            showToast('Signature image placed on the page.', 'info');
        } catch (err) {
            console.error(err);
            showToast('Could not load signature image.', 'error');
        }
    });

    btnSignAddText.addEventListener('click', async () => {
        if (!activePdfDoc) return;
        const text = signTextStamp.value.trim();
        if (!text) {
            showToast('Enter a date or short text first.', 'warning');
            return;
        }
        try {
            const pngData = await renderTextStampToCanvas(text, inkColor);
            placeStamp(pngData, Math.min(0.32, Math.max(0.14, text.length * 0.018)));
            showToast('Stamp placed on the page.', 'info');
        } catch (err) {
            console.error(err);
            showToast('Could not create text stamp.', 'error');
        }
    });

    async function renderCurrentPage() {
        if (!activePdfDoc) return;
        const page = await activePdfDoc.getPage(currentPage);
        const viewport = page.getViewport({ scale: 1.4 });
        pageAspect = viewport.width / viewport.height;

        signPageCanvas.width = viewport.width;
        signPageCanvas.height = viewport.height;
        await page.render({ canvasContext: signPageCanvas.getContext('2d'), viewport }).promise;

        signPageIndicator.textContent = `Page ${currentPage} / ${totalPages}`;
        btnSignPrevPage.disabled = currentPage <= 1;
        btnSignNextPage.disabled = currentPage >= totalPages;
        renderOverlayStamps();
    }

    btnSignPrevPage.addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage -= 1;
            renderCurrentPage();
        }
    });

    btnSignNextPage.addEventListener('click', () => {
        if (currentPage < totalPages) {
            currentPage += 1;
            renderCurrentPage();
        }
    });

    signInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;

        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }

        signFile = file;
        stamps = [];
        currentPage = 1;
        clearResultBar();

        try {
            signRawData = await signFile.arrayBuffer();
            activePdfDoc = await pdfjsLib.getDocument(new Uint8Array(signRawData.slice(0))).promise;
            totalPages = activePdfDoc.numPages;

            signFileInfo.textContent = `${signFile.name} (${totalPages} p.)`;
            signOutputName.value = `Signed_${signFile.name}`;
            signUploadZone.classList.add('hidden');
            signWorkspace.classList.remove('hidden');
            btnSignReset.classList.remove('hidden');
            updateStampCount();

            await renderCurrentPage();
            requestAnimationFrame(initPadSize);
            if (window.lucide) window.lucide.createIcons();
        } catch (err) {
            console.error(err);
            showToast('Could not read this PDF file.', 'error');
            reset();
        }
    });

    btnSignSave.addEventListener('click', async () => {
        if (!signRawData || stamps.length === 0) return;

        try {
            btnSignSave.textContent = '';
            const spinner = document.createElement('i');
            spinner.setAttribute('data-lucide', 'loader-2');
            spinner.className = 'w-5 h-5 animate-spin';
            btnSignSave.appendChild(spinner);
            btnSignSave.appendChild(document.createTextNode(' Saving...'));
            btnSignSave.disabled = true;
            if (window.lucide) window.lucide.createIcons();

            const { PDFDocument, degrees } = PDFLib;
            const pdfDoc = await PDFDocument.load(signRawData.slice(0));
            const pages = pdfDoc.getPages();

            for (const stamp of stamps) {
                const page = pages[stamp.pageIndex];
                if (!page) continue;

                const embedded = await pdfDoc.embedPng(stamp.pngBytes);
                const { width: pageW, height: pageH } = page.getSize();
                const rot = page.getRotation().angle;
                const rect = normalizedBoxToPdfRect(stamp, pageW, pageH, rot);

                const drawOpts = {
                    x: rect.x,
                    y: rect.y,
                    width: rect.width,
                    height: rect.height
                };
                if (rect.rotateDeg !== 0) {
                    drawOpts.rotate = degrees(rect.rotateDeg);
                }

                page.drawImage(embedded, drawOpts);
            }

            const pdfBytes = await pdfDoc.save();
            const outputName = ensurePdfFilename(signOutputName.value, `Signed_${signFile.name}`);
            downloadPdf(pdfBytes, outputName);
            showToast(`Saved signed PDF as ${outputName}.`, 'success');

            renderChainBar(signResultBar, pdfBytes, outputName, {
                excludeView: 'sign',
                summaryText: `Signed with ${stamps.length} item(s) (${formatBytes(pdfBytes.byteLength)})`,
                summaryTone: 'success',
                onReset: reset
            });
        } catch (err) {
            console.error(err);
            showToast('An error occurred while signing the PDF.', 'error');
        } finally {
            btnSignSave.textContent = '';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', 'download');
            icon.className = 'w-5 h-5';
            btnSignSave.appendChild(icon);
            btnSignSave.appendChild(document.createTextNode(' Save Signed PDF'));
            updateStampCount();
            if (window.lucide) window.lucide.createIcons();
        }
    });
}
