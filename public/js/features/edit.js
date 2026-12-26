import { downloadPdf, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';
import {
    applyEditsToPdfDoc,
    computeArrowHead,
    hitTestAnnotation,
    normalizeAngle,
    normalizeBox,
    rotateVisualPoint,
    wrapTextLines
} from '../core/editEngine.js';

const MAX_HISTORY = 30;
const BASE_RENDER_SCALE = 1.35;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.0;

const FONT_CSS_MAP = {
    helvetica: 'Helvetica, Arial, sans-serif',
    times: '"Times New Roman", Times, Georgia, serif',
    courier: '"Courier New", Courier, monospace'
};

function cloneAnnotations(list) {
    return list.map((item) => ({
        ...item,
        points: Array.isArray(item.points) ? item.points.map((p) => ({ x: p.x, y: p.y })) : undefined
    }));
}

function offsetAnnotation(item, dx, dy) {
    if (item.type === 'line' || item.type === 'arrow') {
        item.x1 = Math.max(0, Math.min(1, item.x1 + dx));
        item.y1 = Math.max(0, Math.min(1, item.y1 + dy));
        item.x2 = Math.max(0, Math.min(1, item.x2 + dx));
        item.y2 = Math.max(0, Math.min(1, item.y2 + dy));
    } else if (item.type === 'draw' && Array.isArray(item.points)) {
        item.points = item.points.map((p) => ({
            x: Math.max(0, Math.min(1, p.x + dx)),
            y: Math.max(0, Math.min(1, p.y + dy))
        }));
    } else {
        item.x = Math.max(0, Math.min(1 - item.w, item.x + dx));
        item.y = Math.max(0, Math.min(1 - item.h, item.y + dy));
    }
}

function getAnnotationBounds(item) {
    if (!item) return null;
    if (item.type === 'line' || item.type === 'arrow') {
        return {
            x: Math.min(item.x1, item.x2),
            y: Math.min(item.y1, item.y2),
            w: Math.abs(item.x2 - item.x1),
            h: Math.abs(item.y2 - item.y1)
        };
    }
    if (item.type === 'draw' && Array.isArray(item.points) && item.points.length > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of item.points) {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        }
        return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    return normalizeBox(item);
}

async function imageFileToPngBytes(file, maxDim = 1200) {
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

        const blob = await new Promise((resolve, reject) => {
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode image.'))), 'image/png');
        });
        return {
            pngBytes: new Uint8Array(await blob.arrayBuffer()),
            dataUrl: canvas.toDataURL('image/png'),
            width: canvas.width,
            height: canvas.height,
            mimeType: 'image/png'
        };
    } finally {
        if (source && typeof source.close === 'function') source.close();
        if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    }
}

async function renderFallbackTextPng(item, visW, visH) {
    const scale = 3;
    const box = normalizeBox(item);
    const wPt = Math.max(24, box.w * visW);
    const hPt = Math.max(16, box.h * visH);
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(wPt * scale);
    canvas.height = Math.ceil(hPt * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    const fontSize = Math.max(6, Math.min(144, Number(item.fontSize) || 14));
    const lineHeight = fontSize * 1.28;
    const padX = 4;
    const padY = 3;
    const weight = item.bold ? 'bold ' : '';
    const style = item.italic ? 'italic ' : '';
    const cssFont = FONT_CSS_MAP[item.fontFamily] || FONT_CSS_MAP.helvetica;
    ctx.font = `${style}${weight}${fontSize}px ${cssFont}`;
    ctx.fillStyle = item.color || '#111827';
    ctx.textBaseline = 'top';

    const maxW = Math.max(12, wPt - padX * 2);
    const lines = wrapTextLines(String(item.text || ''), maxW, (s) => ctx.measureText(s).width);
    for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], padX, padY + i * lineHeight);
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
}

export function initEdit() {
    const viewSection = document.getElementById('view-edit');
    const editInput = document.getElementById('editInput');
    const editImageInput = document.getElementById('editImageInput');
    const editUploadZone = document.getElementById('editUploadZone');
    const editWorkspace = document.getElementById('editWorkspace');
    const btnEditReset = document.getElementById('btnEditReset');

    const toolButtons = Array.from(document.querySelectorAll('[data-edit-tool]'));
    const btnEditUndo = document.getElementById('btnEditUndo');
    const btnEditRedo = document.getElementById('btnEditRedo');
    const btnEditZoomOut = document.getElementById('btnEditZoomOut');
    const btnEditZoomIn = document.getElementById('btnEditZoomIn');
    const editZoomLabel = document.getElementById('editZoomLabel');
    const btnEditPrevPage = document.getElementById('btnEditPrevPage');
    const btnEditNextPage = document.getElementById('btnEditNextPage');
    const editPageIndicator = document.getElementById('editPageIndicator');

    const colorSwatches = Array.from(document.querySelectorAll('[data-edit-color]'));
    const editColorPicker = document.getElementById('editColorPicker');
    const editTextProps = document.getElementById('editTextProps');
    const editFontFamily = document.getElementById('editFontFamily');
    const editFontSize = document.getElementById('editFontSize');
    const btnEditBold = document.getElementById('btnEditBold');
    const btnEditItalic = document.getElementById('btnEditItalic');
    const btnEditTextBg = document.getElementById('btnEditTextBg');

    const editShapeProps = document.getElementById('editShapeProps');
    const editStrokeWidth = document.getElementById('editStrokeWidth');
    const editOpacity = document.getElementById('editOpacity');
    const editFillMode = document.getElementById('editFillMode');

    const editSelectionActions = document.getElementById('editSelectionActions');
    const btnEditRotate90 = document.getElementById('btnEditRotate90');
    const btnEditDuplicate = document.getElementById('btnEditDuplicate');
    const btnEditDelete = document.getElementById('btnEditDelete');

    const editStageScroll = document.getElementById('editStageScroll');
    const editPagesContainer = document.getElementById('editPagesContainer');

    const editItemCount = document.getElementById('editItemCount');
    const editOutputName = document.getElementById('editOutputName');
    const btnEditSave = document.getElementById('btnEditSave');
    const editResultBar = document.getElementById('editResultBar');

    if (!viewSection || !editStageScroll || !editPagesContainer) return;

    let editRawData = null;
    let activePdfDoc = null;
    let pageSlots = [];
    let pageObserver = null;
    let scrollRaf = null;
    let currentPage = 1;
    let totalPages = 0;
    let zoom = 1.0;

    let annotations = [];
    let undoStack = [];
    let redoStack = [];
    let nextId = 1;
    let activeTool = 'select';
    let selectedId = null;
    let editingTextId = null;
    let draft = null;
    let dragState = null;

    let clipboardItem = null;
    let pasteCounter = 0;

    const styleState = {
        color: '#111827',
        fontFamily: 'helvetica',
        fontSize: 16,
        bold: false,
        italic: false,
        whiteoutBg: false,
        strokeWidth: 2.5,
        opacity: 1,
        fillMode: 'outline'
    };

    function getSelectedItem() {
        return annotations.find((a) => a.id === selectedId) || null;
    }

    function getSlot(pageIndex) {
        return pageSlots[pageIndex] || null;
    }

    function clearResultBar() {
        editResultBar.classList.add('hidden');
        editResultBar.textContent = '';
    }

    function updatePageIndicator() {
        editPageIndicator.textContent = `${currentPage} / ${Math.max(1, totalPages)}`;
        btnEditPrevPage.disabled = currentPage <= 1;
        btnEditNextPage.disabled = currentPage >= totalPages;
        editZoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    }

    function pushHistory() {
        undoStack.push(cloneAnnotations(annotations));
        if (undoStack.length > MAX_HISTORY) undoStack.shift();
        redoStack = [];
        updateHistoryButtons();
    }

    function updateHistoryButtons() {
        btnEditUndo.disabled = undoStack.length === 0;
        btnEditRedo.disabled = redoStack.length === 0;
    }

    function updateItemCount() {
        const count = annotations.length;
        editItemCount.textContent = count === 1 ? '1 edit' : `${count} edits`;
    }

    function syncColorSwatches(hex) {
        const lower = String(hex || '').toLowerCase();
        editColorPicker.value = /^#[0-9a-f]{6}$/i.test(lower) ? lower : '#111827';
        colorSwatches.forEach((btn) => {
            const active = btn.dataset.editColor.toLowerCase() === lower;
            btn.classList.toggle('ring-2', active);
            btn.classList.toggle('ring-offset-2', active);
            btn.classList.toggle('ring-fuchsia-500', active);
            btn.classList.toggle('dark:ring-offset-neutral-900', active);
        });
    }

    function updateToggleBtn(btn, active) {
        btn.classList.toggle('bg-fuchsia-100', active);
        btn.classList.toggle('text-fuchsia-700', active);
        btn.classList.toggle('border-fuchsia-400', active);
        btn.classList.toggle('dark:bg-fuchsia-950/70', active);
        btn.classList.toggle('dark:text-fuchsia-300', active);
        btn.classList.toggle('dark:border-fuchsia-600', active);
    }

    function getCursorForTool() {
        if (activeTool === 'text') return 'text';
        if (activeTool === 'select') return 'default';
        return 'crosshair';
    }

    function syncToolButtons() {
        toolButtons.forEach((btn) => {
            const active = btn.dataset.editTool === activeTool;
            btn.classList.toggle('bg-fuchsia-600', active);
            btn.classList.toggle('text-white', active);
            btn.classList.toggle('shadow-sm', active);
            btn.classList.toggle('text-gray-700', !active);
            btn.classList.toggle('dark:text-neutral-200', !active);
            btn.classList.toggle('hover:bg-gray-200/80', !active);
            btn.classList.toggle('dark:hover:bg-neutral-700', !active);
        });

        const cursor = getCursorForTool();
        pageSlots.forEach((slot) => {
            slot.drawCanvas.style.cursor = cursor;
        });
    }

    function syncPropsBar() {
        const sel = getSelectedItem();
        const isText = (sel && sel.type === 'text') || (!sel && activeTool === 'text');
        const isShape = (sel && ['draw', 'highlight', 'rect', 'ellipse', 'line', 'arrow'].includes(sel.type))
            || (!sel && ['draw', 'highlight', 'rect', 'ellipse', 'line', 'arrow'].includes(activeTool));
        const hasFill = (sel && (sel.type === 'rect' || sel.type === 'ellipse'))
            || (!sel && (activeTool === 'rect' || activeTool === 'ellipse'));

        editTextProps.classList.toggle('hidden', !isText);
        editShapeProps.classList.toggle('hidden', !isShape);
        editFillMode.classList.toggle('hidden', !hasFill);
        editSelectionActions.classList.toggle('hidden', !sel);

        const src = sel || styleState;
        syncColorSwatches(src.color || styleState.color);

        if (isText) {
            editFontFamily.value = src.fontFamily || styleState.fontFamily;
            editFontSize.value = String(src.fontSize || styleState.fontSize);
            updateToggleBtn(btnEditBold, Boolean(src.bold));
            updateToggleBtn(btnEditItalic, Boolean(src.italic));
            updateToggleBtn(btnEditTextBg, Boolean(src.whiteoutBg));
        }

        if (isShape) {
            editStrokeWidth.value = String(src.strokeWidth ?? styleState.strokeWidth);
            editOpacity.value = String(src.opacity ?? (activeTool === 'highlight' ? 0.35 : styleState.opacity));
            if (hasFill) {
                editFillMode.value = src.fillMode || styleState.fillMode;
            }
        }
    }

    function drawSingleVector(ctx, item, w, h, pxPerPt) {
        const opacity = Number.isFinite(item.opacity) ? Math.max(0, Math.min(1, item.opacity)) : 1;
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (item.type === 'highlight') {
            const box = normalizeBox(item);
            const itemRot = Number(item.rotation) || 0;
            const cx = (box.x + box.w / 2) * w;
            const cy = (box.y + box.h / 2) * h;
            ctx.globalAlpha = Number.isFinite(item.opacity) ? Math.max(0.05, Math.min(1, item.opacity)) : 0.35;
            ctx.fillStyle = item.color || '#facc15';
            if (itemRot) {
                ctx.translate(cx, cy);
                ctx.rotate((itemRot * Math.PI) / 180);
                ctx.fillRect((-box.w * w) / 2, (-box.h * h) / 2, box.w * w, box.h * h);
            } else {
                ctx.fillRect(box.x * w, box.y * h, box.w * w, box.h * h);
            }
        } else if (item.type === 'rect') {
            const box = normalizeBox(item);
            const itemRot = Number(item.rotation) || 0;
            const fillMode = item.fillMode || 'outline';
            const rx = itemRot ? (-box.w * w) / 2 : box.x * w;
            const ry = itemRot ? (-box.h * h) / 2 : box.y * h;
            if (itemRot) {
                ctx.translate((box.x + box.w / 2) * w, (box.y + box.h / 2) * h);
                ctx.rotate((itemRot * Math.PI) / 180);
            }
            if (fillMode === 'filled') {
                ctx.fillStyle = item.color || '#dc2626';
                ctx.fillRect(rx, ry, box.w * w, box.h * h);
            } else if (fillMode === 'whiteout') {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(rx, ry, box.w * w, box.h * h);
            } else {
                ctx.strokeStyle = item.color || '#dc2626';
                ctx.lineWidth = Math.max(0.5, Number(item.strokeWidth) || 2) * pxPerPt;
                ctx.strokeRect(rx, ry, box.w * w, box.h * h);
            }
        } else if (item.type === 'ellipse') {
            const box = normalizeBox(item);
            const itemRot = Number(item.rotation) || 0;
            const cx = (box.x + box.w / 2) * w;
            const cy = (box.y + box.h / 2) * h;
            const rx = Math.max(0.5, (box.w * w) / 2);
            const ry = Math.max(0.5, (box.h * h) / 2);
            ctx.beginPath();
            if (itemRot) {
                ctx.translate(cx, cy);
                ctx.rotate((itemRot * Math.PI) / 180);
                ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
            } else {
                ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
            }
            const fillMode = item.fillMode || 'outline';
            if (fillMode === 'filled') {
                ctx.fillStyle = item.color || '#dc2626';
                ctx.fill();
            } else if (fillMode === 'whiteout') {
                ctx.fillStyle = '#ffffff';
                ctx.fill();
            } else {
                ctx.strokeStyle = item.color || '#dc2626';
                ctx.lineWidth = Math.max(0.5, Number(item.strokeWidth) || 2) * pxPerPt;
                ctx.stroke();
            }
        } else if (item.type === 'line' || item.type === 'arrow') {
            const x1 = item.x1 * w;
            const y1 = item.y1 * h;
            const x2 = item.x2 * w;
            const y2 = item.y2 * h;
            const lw = Math.max(0.5, Number(item.strokeWidth) || 2) * pxPerPt;
            ctx.strokeStyle = item.color || '#dc2626';
            ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            if (item.type === 'arrow') {
                const head = computeArrowHead(x1, y1, x2, y2, Math.max(10, (Number(item.strokeWidth) || 2) * 4.5) * pxPerPt);
                ctx.beginPath();
                ctx.moveTo(x2, y2);
                ctx.lineTo(head.left.x, head.left.y);
                ctx.moveTo(x2, y2);
                ctx.lineTo(head.right.x, head.right.y);
                ctx.stroke();
            }
        } else if (item.type === 'draw' && Array.isArray(item.points) && item.points.length > 0) {
            const lw = Math.max(0.5, Number(item.strokeWidth) || 2.5) * pxPerPt;
            ctx.strokeStyle = item.color || '#111827';
            ctx.fillStyle = item.color || '#111827';
            ctx.lineWidth = lw;
            if (item.points.length === 1) {
                ctx.beginPath();
                ctx.arc(item.points[0].x * w, item.points[0].y * h, lw / 2, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.moveTo(item.points[0].x * w, item.points[0].y * h);
                for (let i = 1; i < item.points.length; i++) {
                    ctx.lineTo(item.points[i].x * w, item.points[i].y * h);
                }
                ctx.stroke();
            }
        }

        ctx.restore();
    }

    function renderSlotDrawCanvas(slot) {
        if (!slot) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, slot.cssW);
        const h = Math.max(1, slot.cssH);
        const pxW = Math.round(w * dpr);
        const pxH = Math.round(h * dpr);
        if (slot.drawCanvas.width !== pxW || slot.drawCanvas.height !== pxH) {
            slot.drawCanvas.width = pxW;
            slot.drawCanvas.height = pxH;
        }
        const ctx = slot.drawCanvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const pxPerPt = w / Math.max(1, slot.visW);
        for (const item of annotations) {
            if (item.pageIndex !== slot.pageIndex) continue;
            if (item.type === 'text' || item.type === 'image') continue;
            drawSingleVector(ctx, item, w, h, pxPerPt);
        }

        if (draft && draft.pageIndex === slot.pageIndex) {
            drawSingleVector(ctx, draft, w, h, pxPerPt);
        }
    }

    function renderAllDrawCanvases() {
        pageSlots.forEach(renderSlotDrawCanvas);
    }

    function snapAngle(deg, shiftHeld) {
        let a = normalizeAngle(deg);
        if (shiftHeld) {
            a = Math.round(a / 15) * 15;
            return normalizeAngle(a);
        }
        for (const target of [0, 90, -90, 180, -180]) {
            if (Math.abs(a - target) <= 3) {
                return target === -180 ? 180 : target;
            }
        }
        return Math.round(a * 10) / 10;
    }

    function attachBoxGizmoHandles(containerEl, item, slot, isVectorOverlay) {
        const corners = [
            { id: 'nw', sx: -1, sy: -1, cls: '-top-2 -left-2 cursor-nwse-resize' },
            { id: 'ne', sx: 1, sy: -1, cls: '-top-2 -right-2 cursor-nesw-resize' },
            { id: 'sw', sx: -1, sy: 1, cls: '-bottom-2 -left-2 cursor-nesw-resize' },
            { id: 'se', sx: 1, sy: 1, cls: '-bottom-2 -right-2 cursor-nwse-resize' }
        ];

        corners.forEach((corner) => {
            const handle = document.createElement('div');
            handle.dataset.editHandle = `resize-${corner.id}`;
            handle.setAttribute('aria-label', `Resize ${corner.id}`);
            handle.className = `absolute ${corner.cls} w-3.5 h-3.5 rounded-full bg-white border-2 border-fuchsia-600 shadow pointer-events-auto touch-none hover:scale-110 transition-transform`;

            handle.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                pushHistory();

                const rect = slot.overlayLayer.getBoundingClientRect();
                const stageW = Math.max(1, rect.width);
                const stageH = Math.max(1, rect.height);
                const origBounds = getAnnotationBounds(item);
                const origW = Math.max(8, origBounds.w * stageW);
                const origH = Math.max(8, origBounds.h * stageH);
                const cx = (origBounds.x + origBounds.w / 2) * stageW;
                const cy = (origBounds.y + origBounds.h / 2) * stageH;
                const origPoints = item.type === 'draw' && Array.isArray(item.points)
                    ? item.points.map((p) => ({ x: p.x, y: p.y }))
                    : null;

                const rotDeg = item.type === 'draw' ? 0 : (Number(item.rotation) || 0);
                const rotRad = (rotDeg * Math.PI) / 180;
                const ux = Math.cos(rotRad);
                const uy = Math.sin(rotRad);
                const vx = -Math.sin(rotRad);
                const vy = Math.cos(rotRad);

                const sx = corner.sx;
                const sy = corner.sy;
                const anchorX = cx + (-sx * origW) / 2 * ux + (-sy * origH) / 2 * vx;
                const anchorY = cy + (-sx * origW) / 2 * uy + (-sy * origH) / 2 * vy;

                handle.setPointerCapture(e.pointerId);

                const onMove = (ev) => {
                    const mx = ev.clientX - rect.left;
                    const my = ev.clientY - rect.top;
                    const dx = mx - anchorX;
                    const dy = my - anchorY;
                    let newW = Math.max(16, sx * (dx * ux + dy * uy));
                    let newH = Math.max(16, sy * (dx * vx + dy * vy));

                    if (item.type === 'image' || ev.shiftKey) {
                        const minScale = Math.max(16 / origW, 16 / origH);
                        const scale = Math.max(minScale, Math.max(newW / origW, newH / origH));
                        newW = origW * scale;
                        newH = origH * scale;
                    }

                    const newCx = anchorX + (sx * newW) / 2 * ux + (sy * newH) / 2 * vx;
                    const newCy = anchorY + (sx * newW) / 2 * uy + (sy * newH) / 2 * vy;
                    const nextX = Math.max(0, Math.min(1 - newW / stageW, (newCx - newW / 2) / stageW));
                    const nextY = Math.max(0, Math.min(1 - newH / stageH, (newCy - newH / 2) / stageH));
                    const nextW = Math.min(1 - nextX, newW / stageW);
                    const nextH = Math.min(1 - nextY, newH / stageH);

                    if (item.type === 'draw' && origPoints) {
                        const bw = Math.max(1e-5, origBounds.w);
                        const bh = Math.max(1e-5, origBounds.h);
                        item.points = origPoints.map((p) => ({
                            x: nextX + ((p.x - origBounds.x) / bw) * nextW,
                            y: nextY + ((p.y - origBounds.y) / bh) * nextH
                        }));
                    } else {
                        item.x = nextX;
                        item.y = nextY;
                        item.w = nextW;
                        item.h = nextH;
                    }

                    containerEl.style.left = `${nextX * 100}%`;
                    containerEl.style.top = `${nextY * 100}%`;
                    containerEl.style.width = `${nextW * 100}%`;
                    containerEl.style.height = `${nextH * 100}%`;

                    if (isVectorOverlay) {
                        renderSlotDrawCanvas(slot);
                    }
                };

                const onUp = (ev) => {
                    handle.removeEventListener('pointermove', onMove);
                    handle.removeEventListener('pointerup', onUp);
                    handle.removeEventListener('pointercancel', onUp);
                    if (handle.hasPointerCapture(ev.pointerId)) {
                        handle.releasePointerCapture(ev.pointerId);
                    }
                    clearResultBar();
                    renderSlotDrawCanvas(slot);
                    renderSlotOverlay(slot);
                };

                handle.addEventListener('pointermove', onMove);
                handle.addEventListener('pointerup', onUp);
                handle.addEventListener('pointercancel', onUp);
            });

            containerEl.appendChild(handle);
        });

        // Rotation stem + circular knob above top edge
        const stem = document.createElement('div');
        stem.className = 'absolute -top-6 left-1/2 -translate-x-1/2 w-px h-6 bg-fuchsia-500 pointer-events-none';
        containerEl.appendChild(stem);

        const rotHandle = document.createElement('button');
        rotHandle.type = 'button';
        rotHandle.dataset.editHandle = 'rotate';
        rotHandle.title = 'Drag to rotate (Shift snaps 15°)';
        rotHandle.setAttribute('aria-label', 'Rotate element');
        rotHandle.className = 'absolute -top-9 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-white border-2 border-fuchsia-600 text-fuchsia-600 shadow flex items-center justify-center cursor-grab active:cursor-grabbing pointer-events-auto touch-none hover:scale-110 transition-transform';
        const rotIcon = document.createElement('i');
        rotIcon.setAttribute('data-lucide', 'rotate-cw');
        rotIcon.className = 'w-3 h-3 pointer-events-none';
        rotHandle.appendChild(rotIcon);

        const angleBadge = document.createElement('div');
        angleBadge.className = 'hidden absolute -top-16 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-neutral-900 text-white text-[10px] font-semibold tabular-nums whitespace-nowrap shadow pointer-events-none';
        containerEl.appendChild(angleBadge);

        rotHandle.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            pushHistory();

            const rect = slot.overlayLayer.getBoundingClientRect();
            const stageW = Math.max(1, rect.width);
            const stageH = Math.max(1, rect.height);
            const origBounds = getAnnotationBounds(item);
            const cx = (origBounds.x + origBounds.w / 2) * stageW;
            const cy = (origBounds.y + origBounds.h / 2) * stageH;
            const origPoints = item.type === 'draw' && Array.isArray(item.points)
                ? item.points.map((p) => ({ x: p.x, y: p.y }))
                : null;
            const origRot = item.type === 'draw' ? 0 : (Number(item.rotation) || 0);
            const startPointerAngle = (Math.atan2(e.clientY - rect.top - cy, e.clientX - rect.left - cx) * 180) / Math.PI;

            angleBadge.classList.remove('hidden');
            rotHandle.setPointerCapture(e.pointerId);

            const onMove = (ev) => {
                const mx = ev.clientX - rect.left;
                const my = ev.clientY - rect.top;
                const currPointerAngle = (Math.atan2(my - cy, mx - cx) * 180) / Math.PI;
                const deltaDeg = currPointerAngle - startPointerAngle;
                const nextAngle = snapAngle(origRot + deltaDeg, ev.shiftKey);

                angleBadge.textContent = `${Math.round(nextAngle)}°`;

                if (item.type === 'draw' && origPoints) {
                    item.points = origPoints.map((p) => {
                        const rp = rotateVisualPoint(p.x * stageW, p.y * stageH, cx, cy, nextAngle);
                        return {
                            x: Math.max(0, Math.min(1, rp.x / stageW)),
                            y: Math.max(0, Math.min(1, rp.y / stageH))
                        };
                    });
                    renderSlotDrawCanvas(slot);
                } else {
                    item.rotation = nextAngle;
                    containerEl.style.transform = nextAngle ? `rotate(${nextAngle}deg)` : '';
                    if (isVectorOverlay) {
                        renderSlotDrawCanvas(slot);
                    }
                }
            };

            const onUp = (ev) => {
                angleBadge.classList.add('hidden');
                rotHandle.removeEventListener('pointermove', onMove);
                rotHandle.removeEventListener('pointerup', onUp);
                rotHandle.removeEventListener('pointercancel', onUp);
                if (rotHandle.hasPointerCapture(ev.pointerId)) {
                    rotHandle.releasePointerCapture(ev.pointerId);
                }
                clearResultBar();
                renderSlotDrawCanvas(slot);
                renderSlotOverlay(slot);
            };

            rotHandle.addEventListener('pointermove', onMove);
            rotHandle.addEventListener('pointerup', onUp);
            rotHandle.addEventListener('pointercancel', onUp);
        });

        containerEl.appendChild(rotHandle);
    }

    function attachLineEndpointsGizmo(item, slot) {
        const endpoints = [
            { id: 'start', get: () => ({ x: item.x1, y: item.y1 }), fixed: () => ({ x: item.x2, y: item.y2 }), set: (x, y) => { item.x1 = x; item.y1 = y; } },
            { id: 'end', get: () => ({ x: item.x2, y: item.y2 }), fixed: () => ({ x: item.x1, y: item.y1 }), set: (x, y) => { item.x2 = x; item.y2 = y; } }
        ];

        endpoints.forEach((ep) => {
            const pos = ep.get();
            const handle = document.createElement('div');
            handle.dataset.editHandle = `endpoint-${ep.id}`;
            handle.setAttribute('aria-label', `Move ${ep.id} point`);
            handle.className = 'absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-2 border-fuchsia-600 shadow cursor-move pointer-events-auto touch-none hover:scale-110 transition-transform';
            handle.style.left = `${pos.x * 100}%`;
            handle.style.top = `${pos.y * 100}%`;

            handle.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                pushHistory();

                const rect = slot.overlayLayer.getBoundingClientRect();
                const stageW = Math.max(1, rect.width);
                const stageH = Math.max(1, rect.height);
                const anchor = ep.fixed();
                const ax = anchor.x * stageW;
                const ay = anchor.y * stageH;

                handle.setPointerCapture(e.pointerId);

                const onMove = (ev) => {
                    let mx = Math.max(0, Math.min(stageW, ev.clientX - rect.left));
                    let my = Math.max(0, Math.min(stageH, ev.clientY - rect.top));

                    if (ev.shiftKey) {
                        const dx = mx - ax;
                        const dy = my - ay;
                        const dist = Math.hypot(dx, dy);
                        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
                        mx = Math.max(0, Math.min(stageW, ax + dist * Math.cos(ang)));
                        my = Math.max(0, Math.min(stageH, ay + dist * Math.sin(ang)));
                    }

                    const nx = mx / stageW;
                    const ny = my / stageH;
                    ep.set(nx, ny);
                    handle.style.left = `${nx * 100}%`;
                    handle.style.top = `${ny * 100}%`;
                    renderSlotDrawCanvas(slot);
                };

                const onUp = (ev) => {
                    handle.removeEventListener('pointermove', onMove);
                    handle.removeEventListener('pointerup', onUp);
                    handle.removeEventListener('pointercancel', onUp);
                    if (handle.hasPointerCapture(ev.pointerId)) {
                        handle.releasePointerCapture(ev.pointerId);
                    }
                    clearResultBar();
                    renderSlotDrawCanvas(slot);
                    renderSlotOverlay(slot);
                };

                handle.addEventListener('pointermove', onMove);
                handle.addEventListener('pointerup', onUp);
                handle.addEventListener('pointercancel', onUp);
            });

            slot.overlayLayer.appendChild(handle);
        });
    }

    function renderSlotOverlay(slot) {
        if (!slot) return;
        slot.overlayLayer.textContent = '';
        const pxPerPt = slot.cssW / Math.max(1, slot.visW);
        const allowDomEvents = activeTool === 'select';

        for (const item of annotations) {
            if (item.pageIndex !== slot.pageIndex) continue;
            if (item.type !== 'text' && item.type !== 'image') continue;

            const isSelected = item.id === selectedId;
            const isEditingText = item.id === editingTextId;

            const box = document.createElement('div');
            box.className = `absolute select-none ${
                allowDomEvents || isEditingText ? 'pointer-events-auto' : 'pointer-events-none'
            } ${
                isSelected
                    ? 'outline outline-2 outline-dashed outline-fuchsia-500 rounded-sm'
                    : allowDomEvents
                        ? 'hover:outline hover:outline-1 hover:outline-dashed hover:outline-fuchsia-400/70 rounded-sm'
                        : ''
            }`;
            box.style.left = `${item.x * 100}%`;
            box.style.top = `${item.y * 100}%`;
            box.style.width = `${item.w * 100}%`;
            box.style.height = `${item.h * 100}%`;
            box.style.transformOrigin = 'center center';
            box.style.transform = item.rotation ? `rotate(${item.rotation}deg)` : '';

            if (item.type === 'text') {
                if (item.whiteoutBg) {
                    box.style.backgroundColor = '#ffffff';
                }

                const fontSizePx = Math.max(7, (Number(item.fontSize) || 14) * pxPerPt);
                const padXPx = 4 * pxPerPt;
                const padYPx = 3 * pxPerPt;
                const cssFont = FONT_CSS_MAP[item.fontFamily] || FONT_CSS_MAP.helvetica;

                if (isEditingText) {
                    const ta = document.createElement('textarea');
                    ta.value = item.text || '';
                    ta.placeholder = 'Type text...';
                    ta.className = 'w-full h-full bg-transparent outline-none resize-none overflow-hidden m-0 p-0';
                    ta.style.fontFamily = cssFont;
                    ta.style.fontSize = `${fontSizePx}px`;
                    ta.style.lineHeight = '1.28';
                    ta.style.fontWeight = item.bold ? '700' : '400';
                    ta.style.fontStyle = item.italic ? 'italic' : 'normal';
                    ta.style.color = item.color || '#111827';
                    ta.style.padding = `${padYPx}px ${padXPx}px`;

                    ta.addEventListener('pointerdown', (e) => e.stopPropagation());
                    ta.addEventListener('input', () => {
                        item.text = ta.value;
                        const neededH = (ta.scrollHeight + 2) / Math.max(1, slot.cssH);
                        if (neededH > item.h) {
                            item.h = Math.min(1 - item.y, neededH);
                            box.style.height = `${item.h * 100}%`;
                        }
                        clearResultBar();
                    });
                    ta.addEventListener('keydown', (e) => {
                        if (e.key === 'Escape') {
                            e.preventDefault();
                            ta.blur();
                        }
                    });
                    ta.addEventListener('blur', () => {
                        if (editingTextId === item.id) {
                            editingTextId = null;
                        }
                        if (!String(item.text || '').trim()) {
                            annotations = annotations.filter((a) => a.id !== item.id);
                            if (selectedId === item.id) selectedId = null;
                            updateItemCount();
                            syncPropsBar();
                        }
                        renderSlotOverlay(slot);
                    });

                    box.appendChild(ta);
                    setTimeout(() => ta.focus(), 0);
                } else {
                    const textEl = document.createElement('div');
                    textEl.className = 'w-full h-full whitespace-pre-wrap break-words overflow-hidden pointer-events-none';
                    textEl.textContent = item.text || '';
                    textEl.style.fontFamily = cssFont;
                    textEl.style.fontSize = `${fontSizePx}px`;
                    textEl.style.lineHeight = '1.28';
                    textEl.style.fontWeight = item.bold ? '700' : '400';
                    textEl.style.fontStyle = item.italic ? 'italic' : 'normal';
                    textEl.style.color = item.color || '#111827';
                    textEl.style.padding = `${padYPx}px ${padXPx}px`;
                    box.appendChild(textEl);

                    box.addEventListener('dblclick', (e) => {
                        if (activeTool !== 'select') return;
                        e.stopPropagation();
                        currentPage = slot.pageNum;
                        updatePageIndicator();
                        selectedId = item.id;
                        editingTextId = item.id;
                        syncPropsBar();
                        renderAllOverlays();
                    });
                }
            } else if (item.type === 'image') {
                const img = document.createElement('img');
                img.src = item.dataUrl;
                img.alt = 'Inserted image';
                img.draggable = false;
                img.className = 'w-full h-full object-contain pointer-events-none';
                box.appendChild(img);
            }

            if (allowDomEvents && !isEditingText) {
                box.style.cursor = 'move';
                box.style.touchAction = 'none';

                let lastTap = 0;
                box.addEventListener('pointerdown', (e) => {
                    if (e.target.dataset && e.target.dataset.editHandle) return;
                    e.preventDefault();
                    e.stopPropagation();

                    currentPage = slot.pageNum;
                    updatePageIndicator();

                    const now = Date.now();
                    if (item.type === 'text' && now - lastTap < 320) {
                        selectedId = item.id;
                        editingTextId = item.id;
                        syncPropsBar();
                        renderAllOverlays();
                        return;
                    }
                    lastTap = now;

                    selectedId = item.id;
                    syncPropsBar();
                    renderAllDrawCanvases();

                    const rect = slot.overlayLayer.getBoundingClientRect();
                    const startX = e.clientX;
                    const startY = e.clientY;
                    const origX = item.x;
                    const origY = item.y;
                    let moved = false;

                    box.setPointerCapture(e.pointerId);

                    const onMove = (ev) => {
                        const dx = (ev.clientX - startX) / rect.width;
                        const dy = (ev.clientY - startY) / rect.height;
                        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 2) {
                            pushHistory();
                            moved = true;
                        }
                        if (moved) {
                            item.x = Math.max(0, Math.min(1 - item.w, origX + dx));
                            item.y = Math.max(0, Math.min(1 - item.h, origY + dy));
                            box.style.left = `${item.x * 100}%`;
                            box.style.top = `${item.y * 100}%`;
                        }
                    };

                    const onUp = (ev) => {
                        box.removeEventListener('pointermove', onMove);
                        box.removeEventListener('pointerup', onUp);
                        box.removeEventListener('pointercancel', onUp);
                        if (box.hasPointerCapture(ev.pointerId)) {
                            box.releasePointerCapture(ev.pointerId);
                        }
                        if (moved) clearResultBar();
                        renderAllOverlays();
                    };

                    box.addEventListener('pointermove', onMove);
                    box.addEventListener('pointerup', onUp);
                    box.addEventListener('pointercancel', onUp);
                });
            }

            if (isSelected && allowDomEvents && !isEditingText) {
                attachBoxGizmoHandles(box, item, slot, false);
            }

            slot.overlayLayer.appendChild(box);
        }

        // Selection gizmo for vector annotations (shapes, highlights, freehand, lines, arrows)
        const sel = getSelectedItem();
        if (allowDomEvents && sel && sel.pageIndex === slot.pageIndex && sel.type !== 'text' && sel.type !== 'image') {
            if (sel.type === 'line' || sel.type === 'arrow') {
                attachLineEndpointsGizmo(sel, slot);
            } else {
                const bounds = getAnnotationBounds(sel);
                if (bounds) {
                    const gizmo = document.createElement('div');
                    gizmo.dataset.editGizmo = 'vector';
                    gizmo.className = 'absolute outline outline-2 outline-dashed outline-fuchsia-500 rounded-sm pointer-events-auto cursor-move touch-none';
                    gizmo.style.left = `${bounds.x * 100}%`;
                    gizmo.style.top = `${bounds.y * 100}%`;
                    gizmo.style.width = `${Math.max(0.015, bounds.w) * 100}%`;
                    gizmo.style.height = `${Math.max(0.015, bounds.h) * 100}%`;
                    gizmo.style.transformOrigin = 'center center';
                    gizmo.style.transform = sel.rotation ? `rotate(${sel.rotation}deg)` : '';

                    gizmo.addEventListener('pointerdown', (e) => {
                        if (e.target.dataset && e.target.dataset.editHandle) return;
                        e.preventDefault();
                        e.stopPropagation();
                        currentPage = slot.pageNum;
                        updatePageIndicator();

                        const rect = slot.overlayLayer.getBoundingClientRect();
                        const startX = e.clientX;
                        const startY = e.clientY;
                        const orig = cloneAnnotations([sel])[0];
                        let moved = false;

                        gizmo.setPointerCapture(e.pointerId);

                        const onMove = (ev) => {
                            const dx = (ev.clientX - startX) / rect.width;
                            const dy = (ev.clientY - startY) / rect.height;
                            if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 2) {
                                pushHistory();
                                moved = true;
                            }
                            if (moved) {
                                if (sel.type === 'draw' && Array.isArray(orig.points)) {
                                    sel.points = orig.points.map((p) => ({
                                        x: Math.max(0, Math.min(1, p.x + dx)),
                                        y: Math.max(0, Math.min(1, p.y + dy))
                                    }));
                                } else {
                                    sel.x = Math.max(0, Math.min(1 - sel.w, orig.x + dx));
                                    sel.y = Math.max(0, Math.min(1 - sel.h, orig.y + dy));
                                }
                                const nextB = getAnnotationBounds(sel);
                                gizmo.style.left = `${nextB.x * 100}%`;
                                gizmo.style.top = `${nextB.y * 100}%`;
                                renderSlotDrawCanvas(slot);
                            }
                        };

                        const onUp = (ev) => {
                            gizmo.removeEventListener('pointermove', onMove);
                            gizmo.removeEventListener('pointerup', onUp);
                            gizmo.removeEventListener('pointercancel', onUp);
                            if (gizmo.hasPointerCapture(ev.pointerId)) {
                                gizmo.releasePointerCapture(ev.pointerId);
                            }
                            if (moved) clearResultBar();
                            renderSlotDrawCanvas(slot);
                            renderSlotOverlay(slot);
                        };

                        gizmo.addEventListener('pointermove', onMove);
                        gizmo.addEventListener('pointerup', onUp);
                        gizmo.addEventListener('pointercancel', onUp);
                    });

                    attachBoxGizmoHandles(gizmo, sel, slot, true);
                    slot.overlayLayer.appendChild(gizmo);
                }
            }
        }

        if (window.lucide && slot.overlayLayer.querySelector('[data-lucide]')) {
            window.lucide.createIcons();
        }
    }

    function renderAllOverlays() {
        pageSlots.forEach(renderSlotOverlay);
    }

    function setActiveTool(tool) {
        activeTool = tool;
        if (tool !== 'select') {
            selectedId = null;
            editingTextId = null;
        }
        if (tool === 'highlight') {
            styleState.color = '#facc15';
            styleState.opacity = 0.35;
        } else if (tool === 'text' && styleState.color === '#facc15') {
            styleState.color = '#111827';
            styleState.opacity = 1;
        } else if (['draw', 'rect', 'ellipse', 'line', 'arrow'].includes(tool) && styleState.opacity < 0.5) {
            styleState.opacity = 1;
            if (styleState.color === '#facc15') styleState.color = '#dc2626';
        }
        syncToolButtons();
        syncPropsBar();
        renderAllDrawCanvases();
        renderAllOverlays();
    }

    function getAvailableWidth() {
        return Math.max(260, (editStageScroll.clientWidth || 720) - 40);
    }

    function applySlotSizing(slot, availW = getAvailableWidth()) {
        const fitScale = Math.min(BASE_RENDER_SCALE, availW / Math.max(1, slot.visW));
        const cssScale = fitScale * zoom;
        slot.cssScale = cssScale;
        slot.cssW = Math.max(1, Math.round(slot.visW * cssScale));
        slot.cssH = Math.max(1, Math.round(slot.visH * cssScale));

        slot.stage.style.width = `${slot.cssW}px`;
        slot.stage.style.height = `${slot.cssH}px`;
        slot.pdfCanvas.style.width = `${slot.cssW}px`;
        slot.pdfCanvas.style.height = `${slot.cssH}px`;
    }

    async function renderSlotPdf(slot, { force = false } = {}) {
        if (!activePdfDoc || !slot) return;
        if (!force && slot.renderedZoom === zoom) return;

        if (slot.renderTask) {
            try { slot.renderTask.cancel(); } catch { /* ignore */ }
            slot.renderTask = null;
        }

        const page = slot.pdfPage || await activePdfDoc.getPage(slot.pageNum);
        slot.pdfPage = page;

        const baseViewport = page.getViewport({ scale: 1 });
        slot.visW = baseViewport.width;
        slot.visH = baseViewport.height;
        slot.aspect = slot.visW / Math.max(1, slot.visH);

        applySlotSizing(slot);

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const renderViewport = page.getViewport({ scale: slot.cssScale * dpr });

        slot.pdfCanvas.width = Math.round(renderViewport.width);
        slot.pdfCanvas.height = Math.round(renderViewport.height);

        const task = page.render({
            canvasContext: slot.pdfCanvas.getContext('2d'),
            viewport: renderViewport
        });
        slot.renderTask = task;

        try {
            await task.promise;
            slot.renderedZoom = zoom;
        } catch (err) {
            if (err && err.name === 'RenderingCancelledException') return;
            throw err;
        } finally {
            if (slot.renderTask === task) slot.renderTask = null;
        }

        renderSlotDrawCanvas(slot);
        renderSlotOverlay(slot);
    }

    function getSlotNormPoint(slot, e) {
        const rect = slot.drawCanvas.getBoundingClientRect();
        return {
            x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
            y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)))
        };
    }

    function bindSlotEvents(slot) {
        slot.drawCanvas.addEventListener('pointerdown', (e) => {
            if (!activePdfDoc) return;
            currentPage = slot.pageNum;
            updatePageIndicator();
            const pt = getSlotNormPoint(slot, e);

            if (activeTool === 'select') {
                const pageItems = annotations.filter(
                    (a) => a.pageIndex === slot.pageIndex && a.type !== 'text' && a.type !== 'image'
                );
                let hit = null;
                for (let i = pageItems.length - 1; i >= 0; i--) {
                    if (hitTestAnnotation(pageItems[i], pt.x, pt.y, slot.aspect)) {
                        hit = pageItems[i];
                        break;
                    }
                }

                if (editingTextId !== null) {
                    editingTextId = null;
                }

                if (hit) {
                    selectedId = hit.id;
                    syncPropsBar();
                    renderAllDrawCanvases();
                    renderAllOverlays();

                    dragState = {
                        slot,
                        item: hit,
                        startPt: pt,
                        orig: cloneAnnotations([hit])[0],
                        moved: false
                    };
                    slot.drawCanvas.setPointerCapture(e.pointerId);
                } else {
                    selectedId = null;
                    syncPropsBar();
                    renderAllDrawCanvases();
                    renderAllOverlays();
                }
                return;
            }

            if (activeTool === 'text') {
                pushHistory();
                const defaultW = 0.28;
                const defaultH = Math.max(0.055, ((styleState.fontSize * 1.6) / Math.max(1, slot.visH)));
                const item = {
                    id: nextId++,
                    type: 'text',
                    pageIndex: slot.pageIndex,
                    x: Math.max(0, Math.min(1 - defaultW, pt.x)),
                    y: Math.max(0, Math.min(1 - defaultH, pt.y - defaultH * 0.25)),
                    w: defaultW,
                    h: defaultH,
                    text: '',
                    color: styleState.color,
                    fontFamily: styleState.fontFamily,
                    fontSize: styleState.fontSize,
                    bold: styleState.bold,
                    italic: styleState.italic,
                    whiteoutBg: styleState.whiteoutBg,
                    opacity: 1
                };
                annotations.push(item);
                selectedId = item.id;
                editingTextId = item.id;
                activeTool = 'select';
                updateItemCount();
                clearResultBar();
                syncToolButtons();
                syncPropsBar();
                renderAllDrawCanvases();
                renderAllOverlays();
                return;
            }

            e.preventDefault();
            slot.drawCanvas.setPointerCapture(e.pointerId);

            if (activeTool === 'draw') {
                draft = {
                    id: -1,
                    type: 'draw',
                    pageIndex: slot.pageIndex,
                    points: [pt],
                    color: styleState.color,
                    strokeWidth: styleState.strokeWidth,
                    opacity: styleState.opacity
                };
            } else if (activeTool === 'line' || activeTool === 'arrow') {
                draft = {
                    id: -1,
                    type: activeTool,
                    pageIndex: slot.pageIndex,
                    x1: pt.x,
                    y1: pt.y,
                    x2: pt.x,
                    y2: pt.y,
                    color: styleState.color,
                    strokeWidth: styleState.strokeWidth,
                    opacity: styleState.opacity
                };
            } else {
                draft = {
                    id: -1,
                    type: activeTool,
                    pageIndex: slot.pageIndex,
                    x: pt.x,
                    y: pt.y,
                    w: 0,
                    h: 0,
                    color: activeTool === 'highlight' ? (styleState.color || '#facc15') : styleState.color,
                    strokeWidth: styleState.strokeWidth,
                    opacity: activeTool === 'highlight' ? Math.min(0.85, styleState.opacity) : styleState.opacity,
                    fillMode: styleState.fillMode
                };
            }
            renderSlotDrawCanvas(slot);
        });

        slot.drawCanvas.addEventListener('pointermove', (e) => {
            const pt = getSlotNormPoint(slot, e);

            if (dragState && dragState.slot === slot) {
                const dx = pt.x - dragState.startPt.x;
                const dy = pt.y - dragState.startPt.y;
                if (!dragState.moved && Math.hypot(dx, dy) > 0.004) {
                    pushHistory();
                    dragState.moved = true;
                }
                if (dragState.moved) {
                    const { item, orig } = dragState;
                    if (item.type === 'line' || item.type === 'arrow') {
                        item.x1 = Math.max(0, Math.min(1, orig.x1 + dx));
                        item.y1 = Math.max(0, Math.min(1, orig.y1 + dy));
                        item.x2 = Math.max(0, Math.min(1, orig.x2 + dx));
                        item.y2 = Math.max(0, Math.min(1, orig.y2 + dy));
                    } else if (item.type === 'draw' && Array.isArray(orig.points)) {
                        item.points = orig.points.map((p) => ({
                            x: Math.max(0, Math.min(1, p.x + dx)),
                            y: Math.max(0, Math.min(1, p.y + dy))
                        }));
                    } else {
                        item.x = Math.max(0, Math.min(1 - item.w, orig.x + dx));
                        item.y = Math.max(0, Math.min(1 - item.h, orig.y + dy));
                    }
                    renderSlotDrawCanvas(slot);
                }
                return;
            }

            if (!draft || draft.pageIndex !== slot.pageIndex) return;

            if (draft.type === 'draw') {
                const last = draft.points[draft.points.length - 1];
                if (Math.hypot(pt.x - last.x, pt.y - last.y) > 0.002) {
                    draft.points.push(pt);
                }
            } else if (draft.type === 'line' || draft.type === 'arrow') {
                draft.x2 = pt.x;
                draft.y2 = pt.y;
            } else {
                draft.w = pt.x - draft.x;
                draft.h = pt.y - draft.y;
            }
            renderSlotDrawCanvas(slot);
        });

        const finishPointer = (e) => {
            if (slot.drawCanvas.hasPointerCapture(e.pointerId)) {
                slot.drawCanvas.releasePointerCapture(e.pointerId);
            }

            if (dragState && dragState.slot === slot) {
                if (dragState.moved) clearResultBar();
                dragState = null;
                return;
            }

            if (!draft || draft.pageIndex !== slot.pageIndex) return;
            const finished = draft;
            draft = null;

            let valid = false;
            if (finished.type === 'draw') {
                valid = finished.points.length >= 1;
            } else if (finished.type === 'line' || finished.type === 'arrow') {
                valid = Math.hypot(finished.x2 - finished.x1, finished.y2 - finished.y1) > 0.008;
            } else {
                const box = normalizeBox(finished);
                finished.x = box.x;
                finished.y = box.y;
                finished.w = box.w;
                finished.h = box.h;
                valid = box.w > 0.008 && box.h > 0.008;
            }

            if (valid) {
                pushHistory();
                finished.id = nextId++;
                annotations.push(finished);
                selectedId = finished.id;
                updateItemCount();
                clearResultBar();
                syncPropsBar();
            }
            renderSlotDrawCanvas(slot);
        };

        slot.drawCanvas.addEventListener('pointerup', finishPointer);
        slot.drawCanvas.addEventListener('pointercancel', finishPointer);
    }

    function destroyPageSlots() {
        if (pageObserver) {
            pageObserver.disconnect();
            pageObserver = null;
        }
        pageSlots.forEach((slot) => {
            if (slot.renderTask) {
                try { slot.renderTask.cancel(); } catch { /* ignore */ }
                slot.renderTask = null;
            }
        });
        pageSlots = [];
        editPagesContainer.textContent = '';
    }

    async function buildPageSlots() {
        destroyPageSlots();
        if (!activePdfDoc) return;

        const firstPage = await activePdfDoc.getPage(1);
        const firstVp = firstPage.getViewport({ scale: 1 });
        const availW = getAvailableWidth();
        const cursor = getCursorForTool();

        for (let i = 0; i < totalPages; i++) {
            const pageNum = i + 1;

            const card = document.createElement('div');
            card.className = 'flex flex-col items-center gap-1.5';
            card.dataset.editPageCard = String(pageNum);

            const label = document.createElement('div');
            label.className = 'text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400 select-none';
            label.textContent = `Page ${pageNum}`;

            const stage = document.createElement('div');
            stage.className = 'relative shadow-xl bg-white select-none shrink-0 rounded-sm';

            const pdfCanvas = document.createElement('canvas');
            pdfCanvas.className = 'block rounded-sm';

            const drawCanvas = document.createElement('canvas');
            drawCanvas.className = 'absolute inset-0 w-full h-full touch-none rounded-sm';
            drawCanvas.style.cursor = cursor;

            const overlayLayer = document.createElement('div');
            overlayLayer.className = 'absolute inset-0 pointer-events-none';

            stage.appendChild(pdfCanvas);
            stage.appendChild(drawCanvas);
            stage.appendChild(overlayLayer);
            card.appendChild(label);
            card.appendChild(stage);
            editPagesContainer.appendChild(card);

            const slot = {
                pageIndex: i,
                pageNum,
                card,
                stage,
                pdfCanvas,
                drawCanvas,
                overlayLayer,
                pdfPage: i === 0 ? firstPage : null,
                visW: firstVp.width,
                visH: firstVp.height,
                aspect: firstVp.width / Math.max(1, firstVp.height),
                cssW: firstVp.width,
                cssH: firstVp.height,
                cssScale: 1,
                renderedZoom: null,
                renderTask: null,
                isNearViewport: i <= 1
            };

            applySlotSizing(slot, availW);
            bindSlotEvents(slot);
            pageSlots.push(slot);
        }

        if (typeof IntersectionObserver === 'function') {
            pageObserver = new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        const pageNum = Number(entry.target.dataset.editPageCard);
                        const slot = getSlot(pageNum - 1);
                        if (!slot) continue;
                        slot.isNearViewport = entry.isIntersecting;
                        if (entry.isIntersecting && slot.renderedZoom !== zoom) {
                            renderSlotPdf(slot).catch((err) => console.error(err));
                        }
                    }
                },
                { root: editStageScroll, rootMargin: '450px 0px' }
            );
            pageSlots.forEach((slot) => pageObserver.observe(slot.card));
        }

        const initialCount = Math.min(pageSlots.length, 2);
        for (let i = 0; i < initialCount; i++) {
            await renderSlotPdf(pageSlots[i]);
        }
    }

    function updateCurrentPageFromScroll() {
        if (pageSlots.length === 0) return;
        const containerRect = editStageScroll.getBoundingClientRect();
        const centerY = containerRect.top + containerRect.height * 0.45;

        let bestPage = currentPage;
        let bestDist = Infinity;

        for (const slot of pageSlots) {
            const r = slot.card.getBoundingClientRect();
            if (r.top <= centerY && r.bottom >= centerY) {
                bestPage = slot.pageNum;
                break;
            }
            const mid = (r.top + r.bottom) / 2;
            const d = Math.abs(mid - centerY);
            if (d < bestDist) {
                bestDist = d;
                bestPage = slot.pageNum;
            }
        }

        if (bestPage !== currentPage) {
            currentPage = bestPage;
            updatePageIndicator();
        }
    }

    editStageScroll.addEventListener('scroll', () => {
        if (scrollRaf !== null) return;
        scrollRaf = requestAnimationFrame(() => {
            scrollRaf = null;
            updateCurrentPageFromScroll();
        });
    }, { passive: true });

    function scrollToPage(pageNum) {
        const target = Math.max(1, Math.min(totalPages, pageNum));
        const slot = getSlot(target - 1);
        if (!slot) return;
        currentPage = target;
        updatePageIndicator();
        try {
            slot.card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch {
            slot.card.scrollIntoView();
        }
    }

    function applyZoomChange(nextZoom) {
        zoom = nextZoom;
        updatePageIndicator();
        const availW = getAvailableWidth();
        pageSlots.forEach((slot) => {
            slot.renderedZoom = null;
            applySlotSizing(slot, availW);
        });
        renderAllDrawCanvases();
        renderAllOverlays();

        pageSlots.forEach((slot) => {
            const nearCurrent = Math.abs(slot.pageNum - currentPage) <= 1;
            if (slot.isNearViewport || nearCurrent) {
                renderSlotPdf(slot, { force: true }).catch((err) => console.error(err));
            }
        });
    }

    // Toolbar controls
    toolButtons.forEach((btn) => {
        btn.addEventListener('click', () => setActiveTool(btn.dataset.editTool));
    });

    function applyStyleUpdate(mutateFn) {
        const sel = getSelectedItem();
        if (sel) {
            pushHistory();
            mutateFn(sel);
            clearResultBar();
            syncPropsBar();
            renderAllDrawCanvases();
            renderAllOverlays();
        } else {
            mutateFn(styleState);
            syncPropsBar();
        }
    }

    colorSwatches.forEach((btn) => {
        btn.addEventListener('click', () => {
            const hex = btn.dataset.editColor;
            styleState.color = hex;
            applyStyleUpdate((target) => { target.color = hex; });
        });
    });

    editColorPicker.addEventListener('input', () => {
        const hex = editColorPicker.value;
        styleState.color = hex;
        const sel = getSelectedItem();
        if (sel) {
            sel.color = hex;
            clearResultBar();
            renderAllDrawCanvases();
            renderAllOverlays();
        }
        syncColorSwatches(hex);
    });

    editFontFamily.addEventListener('change', () => {
        styleState.fontFamily = editFontFamily.value;
        applyStyleUpdate((target) => { target.fontFamily = editFontFamily.value; });
    });

    editFontSize.addEventListener('change', () => {
        const size = Math.max(8, Math.min(72, Number(editFontSize.value) || 16));
        editFontSize.value = String(size);
        styleState.fontSize = size;
        applyStyleUpdate((target) => { target.fontSize = size; });
    });

    btnEditBold.addEventListener('click', () => {
        const sel = getSelectedItem();
        const next = sel ? !sel.bold : !styleState.bold;
        styleState.bold = next;
        applyStyleUpdate((target) => { target.bold = next; });
    });

    btnEditItalic.addEventListener('click', () => {
        const sel = getSelectedItem();
        const next = sel ? !sel.italic : !styleState.italic;
        styleState.italic = next;
        applyStyleUpdate((target) => { target.italic = next; });
    });

    btnEditTextBg.addEventListener('click', () => {
        const sel = getSelectedItem();
        const next = sel ? !sel.whiteoutBg : !styleState.whiteoutBg;
        styleState.whiteoutBg = next;
        applyStyleUpdate((target) => { target.whiteoutBg = next; });
    });

    editStrokeWidth.addEventListener('input', () => {
        const val = Number(editStrokeWidth.value) || 2.5;
        styleState.strokeWidth = val;
        const sel = getSelectedItem();
        if (sel) {
            sel.strokeWidth = val;
            clearResultBar();
            renderSlotDrawCanvas(getSlot(sel.pageIndex));
        }
    });

    editOpacity.addEventListener('input', () => {
        const val = Math.max(0.1, Math.min(1, Number(editOpacity.value) || 1));
        styleState.opacity = val;
        const sel = getSelectedItem();
        if (sel) {
            sel.opacity = val;
            clearResultBar();
            renderSlotDrawCanvas(getSlot(sel.pageIndex));
        }
    });

    editFillMode.addEventListener('change', () => {
        styleState.fillMode = editFillMode.value;
        applyStyleUpdate((target) => { target.fillMode = editFillMode.value; });
    });

    function performUndo() {
        if (undoStack.length === 0) return;
        redoStack.push(cloneAnnotations(annotations));
        annotations = undoStack.pop();
        selectedId = null;
        editingTextId = null;
        updateHistoryButtons();
        updateItemCount();
        syncPropsBar();
        clearResultBar();
        renderAllDrawCanvases();
        renderAllOverlays();
    }

    function performRedo() {
        if (redoStack.length === 0) return;
        undoStack.push(cloneAnnotations(annotations));
        annotations = redoStack.pop();
        selectedId = null;
        editingTextId = null;
        updateHistoryButtons();
        updateItemCount();
        syncPropsBar();
        clearResultBar();
        renderAllDrawCanvases();
        renderAllOverlays();
    }

    function deleteSelected() {
        if (selectedId === null) return;
        pushHistory();
        annotations = annotations.filter((a) => a.id !== selectedId);
        selectedId = null;
        editingTextId = null;
        updateItemCount();
        syncPropsBar();
        clearResultBar();
        renderAllDrawCanvases();
        renderAllOverlays();
    }

    function duplicateSelected() {
        const sel = getSelectedItem();
        if (!sel) return;
        pushHistory();
        const copy = cloneAnnotations([sel])[0];
        copy.id = nextId++;
        offsetAnnotation(copy, 0.025, 0.025);
        annotations.push(copy);
        selectedId = copy.id;
        updateItemCount();
        syncPropsBar();
        clearResultBar();
        renderAllDrawCanvases();
        renderAllOverlays();
    }

    function copySelected() {
        const sel = getSelectedItem();
        if (!sel) return false;
        clipboardItem = cloneAnnotations([sel])[0];
        pasteCounter = 0;
        showToast('Copied.', 'info');
        return true;
    }

    function cutSelected() {
        const sel = getSelectedItem();
        if (!sel) return false;
        clipboardItem = cloneAnnotations([sel])[0];
        pasteCounter = 0;
        pushHistory();
        annotations = annotations.filter((a) => a.id !== sel.id);
        selectedId = null;
        editingTextId = null;
        updateItemCount();
        syncPropsBar();
        clearResultBar();
        renderAllDrawCanvases();
        renderAllOverlays();
        showToast('Cut.', 'info');
        return true;
    }

    function pasteClipboard() {
        if (!clipboardItem) return false;
        const targetPageIndex = Math.max(0, Math.min(totalPages - 1, currentPage - 1));
        pushHistory();
        const copy = cloneAnnotations([clipboardItem])[0];
        copy.id = nextId++;
        const sameOriginPage = targetPageIndex === clipboardItem.pageIndex;
        copy.pageIndex = targetPageIndex;
        if (sameOriginPage || pasteCounter > 0) {
            pasteCounter += 1;
            const shift = 0.025 * pasteCounter;
            offsetAnnotation(copy, shift, shift);
        } else {
            pasteCounter = 1;
        }
        annotations.push(copy);
        activeTool = 'select';
        selectedId = copy.id;
        editingTextId = null;
        updateItemCount();
        clearResultBar();
        syncToolButtons();
        syncPropsBar();
        renderAllDrawCanvases();
        renderAllOverlays();
        return true;
    }

    function rotateSelected90() {
        const sel = getSelectedItem();
        if (!sel) return;
        const slot = getSlot(sel.pageIndex);
        const w = slot ? slot.visW : 595;
        const h = slot ? slot.visH : 842;

        pushHistory();
        if (sel.type === 'line' || sel.type === 'arrow') {
            const cx = ((sel.x1 + sel.x2) / 2) * w;
            const cy = ((sel.y1 + sel.y2) / 2) * h;
            const r1 = rotateVisualPoint(sel.x1 * w, sel.y1 * h, cx, cy, 90);
            const r2 = rotateVisualPoint(sel.x2 * w, sel.y2 * h, cx, cy, 90);
            sel.x1 = Math.max(0, Math.min(1, r1.x / w));
            sel.y1 = Math.max(0, Math.min(1, r1.y / h));
            sel.x2 = Math.max(0, Math.min(1, r2.x / w));
            sel.y2 = Math.max(0, Math.min(1, r2.y / h));
        } else if (sel.type === 'draw' && Array.isArray(sel.points) && sel.points.length > 0) {
            const b = getAnnotationBounds(sel);
            const cx = (b.x + b.w / 2) * w;
            const cy = (b.y + b.h / 2) * h;
            sel.points = sel.points.map((p) => {
                const rp = rotateVisualPoint(p.x * w, p.y * h, cx, cy, 90);
                return {
                    x: Math.max(0, Math.min(1, rp.x / w)),
                    y: Math.max(0, Math.min(1, rp.y / h))
                };
            });
        } else {
            sel.rotation = normalizeAngle((Number(sel.rotation) || 0) + 90);
        }
        clearResultBar();
        renderAllDrawCanvases();
        renderAllOverlays();
    }

    btnEditUndo.addEventListener('click', performUndo);
    btnEditRedo.addEventListener('click', performRedo);
    btnEditRotate90?.addEventListener('click', rotateSelected90);
    btnEditDelete.addEventListener('click', deleteSelected);
    btnEditDuplicate.addEventListener('click', duplicateSelected);

    btnEditZoomIn.addEventListener('click', () => {
        applyZoomChange(Math.min(MAX_ZOOM, Math.round((zoom + 0.2) * 10) / 10));
    });

    btnEditZoomOut.addEventListener('click', () => {
        applyZoomChange(Math.max(MIN_ZOOM, Math.round((zoom - 0.2) * 10) / 10));
    });

    btnEditPrevPage.addEventListener('click', () => {
        if (currentPage > 1) scrollToPage(currentPage - 1);
    });

    btnEditNextPage.addEventListener('click', () => {
        if (currentPage < totalPages) scrollToPage(currentPage + 1);
    });

    editImageInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        setTimeout(() => { editImageInput.value = ''; }, 0);
        if (!file || !activePdfDoc) return;

        try {
            const targetIndex = Math.max(0, Math.min(totalPages - 1, currentPage - 1));
            const slot = getSlot(targetIndex);
            const aspectPage = slot ? slot.aspect : 0.707;
            const imgData = await imageFileToPngBytes(file);
            const aspect = imgData.width / Math.max(1, imgData.height);
            let w = 0.28;
            let h = (w * aspectPage) / aspect;
            if (h > 0.4) {
                h = 0.4;
                w = (h * aspect) / aspectPage;
            }
            pushHistory();
            const item = {
                id: nextId++,
                type: 'image',
                pageIndex: targetIndex,
                x: Math.max(0, 0.5 - w / 2),
                y: Math.max(0, 0.5 - h / 2),
                w,
                h,
                aspect,
                pngBytes: imgData.pngBytes,
                dataUrl: imgData.dataUrl,
                mimeType: imgData.mimeType,
                opacity: 1
            };
            annotations.push(item);
            activeTool = 'select';
            selectedId = item.id;
            updateItemCount();
            clearResultBar();
            syncToolButtons();
            syncPropsBar();
            renderAllDrawCanvases();
            renderAllOverlays();
            showToast('Image added! Drag or resize it on the page.', 'info');
        } catch (err) {
            console.error(err);
            showToast('Could not load that image.', 'error');
        }
    });

    // Keyboard shortcuts when view-edit is visible
    document.addEventListener('keydown', (e) => {
        if (viewSection.classList.contains('hidden')) return;
        const tag = (document.activeElement?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (!activePdfDoc) return;

        const mod = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();

        if (mod && key === 'z') {
            e.preventDefault();
            if (e.shiftKey) performRedo();
            else performUndo();
        } else if (mod && key === 'y') {
            e.preventDefault();
            performRedo();
        } else if (mod && key === 'c') {
            if (selectedId !== null) {
                e.preventDefault();
                copySelected();
            }
        } else if (mod && key === 'x') {
            if (selectedId !== null) {
                e.preventDefault();
                cutSelected();
            }
        } else if (mod && key === 'v') {
            if (clipboardItem) {
                e.preventDefault();
                pasteClipboard();
            }
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
            if (selectedId !== null) {
                e.preventDefault();
                deleteSelected();
            }
        } else if (e.key === 'Escape') {
            if (selectedId !== null || activeTool !== 'select') {
                e.preventDefault();
                selectedId = null;
                editingTextId = null;
                setActiveTool('select');
            }
        }
    });

    function setResetBtnVisible(visible) {
        btnEditReset.classList.toggle('hidden', !visible);
        btnEditReset.classList.toggle('inline-flex', visible);
    }

    function reset() {
        destroyPageSlots();
        if (activePdfDoc) {
            activePdfDoc.destroy().catch(() => {});
            activePdfDoc = null;
        }
        editRawData = null;
        currentPage = 1;
        totalPages = 0;
        zoom = 1.0;
        annotations = [];
        undoStack = [];
        redoStack = [];
        clipboardItem = null;
        pasteCounter = 0;
        selectedId = null;
        editingTextId = null;
        draft = null;
        dragState = null;
        editInput.value = '';
        editOutputName.value = 'Edited_Document.pdf';
        editUploadZone.classList.remove('hidden');
        editWorkspace.classList.add('hidden');
        setResetBtnVisible(false);
        clearResultBar();
        updateHistoryButtons();
        updateItemCount();
        updatePageIndicator();
        setActiveTool('select');
    }

    btnEditReset.addEventListener('click', reset);

    editInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;

        try {
            const buffer = await file.arrayBuffer();
            const raw = new Uint8Array(buffer);
            const doc = await window.pdfjsLib.getDocument({ data: raw.slice(0) }).promise;

            destroyPageSlots();
            if (activePdfDoc) {
                activePdfDoc.destroy().catch(() => {});
            }

            editRawData = raw;
            activePdfDoc = doc;
            currentPage = 1;
            totalPages = doc.numPages;
            zoom = 1.0;
            annotations = [];
            undoStack = [];
            redoStack = [];
            clipboardItem = null;
            pasteCounter = 0;
            selectedId = null;
            editingTextId = null;
            draft = null;
            dragState = null;

            const baseName = file.name.replace(/\.pdf$/i, '');
            editOutputName.value = `${baseName}_edited.pdf`;

            editUploadZone.classList.add('hidden');
            editWorkspace.classList.remove('hidden');
            setResetBtnVisible(true);
            clearResultBar();
            updateHistoryButtons();
            updateItemCount();
            updatePageIndicator();
            setActiveTool('select');

            editStageScroll.scrollTop = 0;
            await buildPageSlots();
            if (window.lucide) window.lucide.createIcons();
        } catch (err) {
            console.error(err);
            showToast('Could not open this PDF file.', 'error');
        }
    });

    btnEditSave.addEventListener('click', async () => {
        if (!activePdfDoc || !editRawData) return;

        const outName = ensurePdfFilename(editOutputName.value, 'Edited_Document.pdf');
        btnEditSave.disabled = true;
        btnEditSave.classList.add('opacity-60');

        try {
            const pdfDoc = await window.PDFLib.PDFDocument.load(editRawData.slice(0), { ignoreEncryption: false });
            await applyEditsToPdfDoc(pdfDoc, window.PDFLib, annotations, { renderFallbackTextPng });
            const savedBytes = await pdfDoc.save();
            downloadPdf(savedBytes, outName);

            const summary = `Saved ${outName} (${formatBytes(savedBytes.byteLength)}) with ${annotations.length} edit${annotations.length === 1 ? '' : 's'}.`;
            showToast(summary, 'success');
            renderChainBar(editResultBar, savedBytes, outName, {
                excludeView: 'edit',
                summaryText: summary,
                onDownloadAgain: () => downloadPdf(savedBytes, outName),
                onReset: reset
            });
        } catch (err) {
            console.error(err);
            showToast('Failed to export edited PDF. Is the file encrypted?', 'error');
        } finally {
            btnEditSave.disabled = false;
            btnEditSave.classList.remove('opacity-60');
        }
    });

    syncToolButtons();
    syncPropsBar();
}
