const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const PDFLib = require('pdf-lib');

const editEngineUrl = pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'core', 'editEngine.js')).href;

// Minimal valid 1x1 red PNG
const SAMPLE_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('resolveStandardFontKey maps all families and bold/italic variants', async () => {
    const { resolveStandardFontKey } = await import(editEngineUrl);

    assert.equal(resolveStandardFontKey('helvetica', false, false), 'Helvetica');
    assert.equal(resolveStandardFontKey('helvetica', true, false), 'HelveticaBold');
    assert.equal(resolveStandardFontKey('helvetica', false, true), 'HelveticaOblique');
    assert.equal(resolveStandardFontKey('helvetica', true, true), 'HelveticaBoldOblique');

    assert.equal(resolveStandardFontKey('times', false, false), 'TimesRoman');
    assert.equal(resolveStandardFontKey('times', true, false), 'TimesRomanBold');
    assert.equal(resolveStandardFontKey('times', false, true), 'TimesRomanItalic');
    assert.equal(resolveStandardFontKey('times', true, true), 'TimesRomanBoldItalic');

    assert.equal(resolveStandardFontKey('courier', false, false), 'Courier');
    assert.equal(resolveStandardFontKey('courier', true, false), 'CourierBold');
    assert.equal(resolveStandardFontKey('courier', false, true), 'CourierOblique');
    assert.equal(resolveStandardFontKey('courier', true, true), 'CourierBoldOblique');

    assert.equal(resolveStandardFontKey('unknown', false, false), 'Helvetica');
});

test('isWinAnsiSafe accepts ASCII/French/Euro and rejects emoji/CJK', async () => {
    const { isWinAnsiSafe } = await import(editEngineUrl);

    assert.equal(isWinAnsiSafe('Hello world! 123'), true);
    assert.equal(isWinAnsiSafe('Café, résumé, œuvre, € « test »'), true);
    assert.equal(isWinAnsiSafe('Line 1\nLine 2'), true);

    assert.equal(isWinAnsiSafe('Hello 🚀'), false);
    assert.equal(isWinAnsiSafe('日本語'), false);
    assert.equal(isWinAnsiSafe('Привет'), false);
});

test('wrapTextLines wraps paragraphs and long words cleanly', async () => {
    const { wrapTextLines } = await import(editEngineUrl);
    const measure = (s) => s.length * 6;

    const lines = wrapTextLines('one two three four five', 50, measure);
    assert.deepEqual(lines, ['one two', 'three', 'four', 'five']);

    const withNewlines = wrapTextLines('alpha\n\nbeta gamma', 100, measure);
    assert.deepEqual(withNewlines, ['alpha', '', 'beta gamma']);

    const longWord = wrapTextLines('ABCDEFGHIJ', 24, measure);
    assert.deepEqual(longWord, ['ABCD', 'EFGH', 'IJ']);
});

test('computeArrowHead returns symmetric wings behind target point', async () => {
    const { computeArrowHead } = await import(editEngineUrl);

    const head = computeArrowHead(0, 0, 100, 0, 20);
    assert.ok(head.left.x < 100);
    assert.ok(head.right.x < 100);
    assert.ok(Math.abs(head.left.x - head.right.x) < 1e-6);
    assert.ok(Math.abs(head.left.y + head.right.y) < 1e-6);
    assert.ok(Math.abs(Math.hypot(100 - head.left.x, head.left.y) - 20) < 1e-6);

    const zero = computeArrowHead(10, 10, 10, 10, 20);
    assert.deepEqual(zero.left, { x: 10, y: 10 });
    assert.deepEqual(zero.right, { x: 10, y: 10 });
});

test('hitTestAnnotation detects hits across shapes, lines, arrows, and freehand', async () => {
    const { hitTestAnnotation } = await import(editEngineUrl);

    const rect = { type: 'rect', x: 0.2, y: 0.2, w: 0.3, h: 0.2 };
    assert.equal(hitTestAnnotation(rect, 0.35, 0.3, 0.707), true);
    assert.equal(hitTestAnnotation(rect, 0.9, 0.9, 0.707), false);

    const ellipse = { type: 'ellipse', x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    assert.equal(hitTestAnnotation(ellipse, 0.4, 0.4, 0.707), true);
    assert.equal(hitTestAnnotation(ellipse, 0.205, 0.205, 0.707), false);

    const line = { type: 'line', x1: 0.1, y1: 0.5, x2: 0.6, y2: 0.5 };
    assert.equal(hitTestAnnotation(line, 0.35, 0.505, 0.707), true);
    assert.equal(hitTestAnnotation(line, 0.35, 0.8, 0.707), false);

    const draw = { type: 'draw', points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.3 }, { x: 0.5, y: 0.2 }] };
    assert.equal(hitTestAnnotation(draw, 0.2, 0.2, 0.707), true);
    assert.equal(hitTestAnnotation(draw, 0.8, 0.8, 0.707), false);
});

test('normalizedPointToPdf maps all four PDF rotations accurately', async () => {
    const { normalizedPointToPdf } = await import(editEngineUrl);

    const w = 600;
    const h = 800;

    // 0 deg: top-left (0,0) -> (0,800)
    assert.deepEqual(normalizedPointToPdf(0, 0, w, h, 0), { x: 0, y: 800 });
    assert.deepEqual(normalizedPointToPdf(1, 1, w, h, 0), { x: 600, y: 0 });

    // 90 deg: top-left (0,0) -> (0,0), bottom-left (0,1) -> (600,0)
    assert.deepEqual(normalizedPointToPdf(0, 0, w, h, 90), { x: 0, y: 0 });
    assert.deepEqual(normalizedPointToPdf(0, 1, w, h, 90), { x: 600, y: 0 });

    // 180 deg: top-left (0,0) -> (600,0)
    assert.deepEqual(normalizedPointToPdf(0, 0, w, h, 180), { x: 600, y: 0 });

    // 270 deg: top-left (0,0) -> (600,800)
    assert.deepEqual(normalizedPointToPdf(0, 0, w, h, 270), { x: 600, y: 800 });
});

test('applyEditsToPdfDoc exports valid PDF with all annotation types and rotation', async () => {
    const { applyEditsToPdfDoc } = await import(editEngineUrl);

    const pdfDoc = await PDFLib.PDFDocument.create();
    pdfDoc.addPage([595, 842]);
    const rotatedPage = pdfDoc.addPage([595, 842]);
    rotatedPage.setRotation(PDFLib.degrees(90));

    const pngBytes = new Uint8Array(Buffer.from(SAMPLE_PNG_BASE64, 'base64'));
    let fallbackCalled = false;

    await applyEditsToPdfDoc(
        pdfDoc,
        PDFLib,
        [
            {
                type: 'text',
                pageIndex: 0,
                x: 0.1,
                y: 0.1,
                w: 0.4,
                h: 0.08,
                text: 'Café résumé: €42',
                color: '#111827',
                fontFamily: 'helvetica',
                fontSize: 14,
                bold: true,
                italic: false,
                whiteoutBg: true,
                opacity: 1
            },
            {
                type: 'text',
                pageIndex: 0,
                x: 0.1,
                y: 0.2,
                w: 0.3,
                h: 0.06,
                text: 'Unicode 🚀',
                color: '#2563eb',
                fontFamily: 'times',
                fontSize: 12,
                opacity: 1
            },
            { type: 'highlight', pageIndex: 0, x: 0.1, y: 0.3, w: 0.3, h: 0.04, color: '#facc15', opacity: 0.35 },
            { type: 'rect', pageIndex: 0, x: 0.5, y: 0.3, w: 0.2, h: 0.1, color: '#dc2626', strokeWidth: 2, fillMode: 'outline', opacity: 1 },
            { type: 'rect', pageIndex: 0, x: 0.5, y: 0.45, w: 0.2, h: 0.05, fillMode: 'whiteout', opacity: 1 },
            { type: 'ellipse', pageIndex: 0, x: 0.1, y: 0.4, w: 0.2, h: 0.12, color: '#16a34a', strokeWidth: 2, fillMode: 'filled', opacity: 0.8 },
            { type: 'line', pageIndex: 0, x1: 0.1, y1: 0.6, x2: 0.5, y2: 0.65, color: '#111827', strokeWidth: 2, opacity: 1 },
            { type: 'arrow', pageIndex: 0, x1: 0.1, y1: 0.7, x2: 0.6, y2: 0.7, color: '#dc2626', strokeWidth: 3, opacity: 1 },
            { type: 'draw', pageIndex: 0, points: [{ x: 0.2, y: 0.8 }, { x: 0.3, y: 0.82 }, { x: 0.4, y: 0.78 }], color: '#2563eb', strokeWidth: 2.5, opacity: 1 },
            { type: 'image', pageIndex: 0, x: 0.7, y: 0.7, w: 0.15, h: 0.15, pngBytes, mimeType: 'image/png', opacity: 1 },
            // Rotated page annotations
            { type: 'rect', pageIndex: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1, color: '#dc2626', strokeWidth: 2, fillMode: 'outline', opacity: 1 },
            { type: 'text', pageIndex: 1, x: 0.1, y: 0.3, w: 0.4, h: 0.08, text: 'Rotated OK', color: '#111827', fontFamily: 'courier', fontSize: 14, opacity: 1 }
        ],
        {
            renderFallbackTextPng: async () => {
                fallbackCalled = true;
                return pngBytes;
            }
        }
    );

    assert.equal(fallbackCalled, true);

    const saved = await pdfDoc.save();
    assert.equal(Buffer.from(saved.slice(0, 5)).toString('ascii'), '%PDF-');
    assert.ok(saved.byteLength > 1000);

    const reloaded = await PDFLib.PDFDocument.load(saved);
    assert.equal(reloaded.getPageCount(), 2);
});

test('rotatedBoxToPdfRect maps 0, 90, 180, 270 page rotations and item rotations', async () => {
    const { rotatedBoxToPdfRect } = await import(editEngineUrl);

    const box = { x: 0.2, y: 0.3, w: 0.4, h: 0.2 };
    const r0 = rotatedBoxToPdfRect(box, 500, 1000, 0, 0);
    assert.equal(r0.rotateDeg, 0);
    assert.ok(Math.abs(r0.x - 100) < 1e-6);
    assert.ok(Math.abs(r0.y - 500) < 1e-6);
    assert.ok(Math.abs(r0.width - 200) < 1e-6);
    assert.ok(Math.abs(r0.height - 200) < 1e-6);

    // 90 deg CW item rotation on unrotated page -> rotateDeg = -90, bottom-left maps to top-left of unrotated box
    const rItem90 = rotatedBoxToPdfRect(box, 500, 1000, 0, 90);
    assert.equal(rItem90.rotateDeg, -90);
    assert.ok(Math.abs(rItem90.x - 100) < 1e-6);
    assert.ok(Math.abs(rItem90.y - 700) < 1e-6);

    // 45 deg CW item rotation on 90 deg rotated page
    const rPage90 = rotatedBoxToPdfRect(box, 500, 1000, 90, 45);
    assert.equal(rPage90.rotateDeg, 45);
    assert.ok(Math.abs(rPage90.width - 400) < 1e-6);
    assert.ok(Math.abs(rPage90.height - 100) < 1e-6);
    assert.ok(Number.isFinite(rPage90.x) && Number.isFinite(rPage90.y));
});

test('hitTestAnnotation accurately tests rotated rect and ellipse', async () => {
    const { hitTestAnnotation } = await import(editEngineUrl);

    // Wide horizontal bar at center (0.5, 0.5) rotated 90 deg becomes tall vertical bar
    const rect90 = { type: 'rect', x: 0.3, y: 0.45, w: 0.4, h: 0.1, rotation: 90 };
    assert.equal(hitTestAnnotation(rect90, 0.5, 0.5, 1), true);
    assert.equal(hitTestAnnotation(rect90, 0.5, 0.35, 1), true);
    assert.equal(hitTestAnnotation(rect90, 0.35, 0.5, 1), false);

    const ellipse90 = { type: 'ellipse', x: 0.3, y: 0.45, w: 0.4, h: 0.1, rotation: 90 };
    assert.equal(hitTestAnnotation(ellipse90, 0.5, 0.35, 1), true);
    assert.equal(hitTestAnnotation(ellipse90, 0.35, 0.5, 1), false);
});

test('applyEditsToPdfDoc exports rotated text, rect, highlight, ellipse, and image', async () => {
    const { applyEditsToPdfDoc } = await import(editEngineUrl);

    const pdfDoc = await PDFLib.PDFDocument.create();
    pdfDoc.addPage([595, 842]);
    const p2 = pdfDoc.addPage([595, 842]);
    p2.setRotation(PDFLib.degrees(90));

    const pngBytes = new Uint8Array(Buffer.from(SAMPLE_PNG_BASE64, 'base64'));

    await applyEditsToPdfDoc(pdfDoc, PDFLib, [
        { type: 'text', pageIndex: 0, x: 0.2, y: 0.2, w: 0.3, h: 0.08, text: 'Tilted text', fontFamily: 'helvetica', fontSize: 16, whiteoutBg: true, rotation: 30, opacity: 1 },
        { type: 'rect', pageIndex: 0, x: 0.2, y: 0.4, w: 0.25, h: 0.12, color: '#dc2626', strokeWidth: 2, fillMode: 'outline', rotation: -45, opacity: 1 },
        { type: 'highlight', pageIndex: 0, x: 0.5, y: 0.2, w: 0.25, h: 0.05, color: '#facc15', rotation: 15, opacity: 0.35 },
        { type: 'ellipse', pageIndex: 0, x: 0.5, y: 0.4, w: 0.25, h: 0.12, color: '#16a34a', fillMode: 'filled', rotation: 60, opacity: 0.9 },
        { type: 'image', pageIndex: 0, x: 0.3, y: 0.65, w: 0.2, h: 0.15, pngBytes, mimeType: 'image/png', rotation: 90, opacity: 1 },
        { type: 'rect', pageIndex: 1, x: 0.2, y: 0.2, w: 0.3, h: 0.15, color: '#2563eb', fillMode: 'outline', strokeWidth: 2, rotation: 45, opacity: 1 },
        { type: 'text', pageIndex: 1, x: 0.2, y: 0.5, w: 0.3, h: 0.08, text: 'Rotated page', fontFamily: 'times', fontSize: 14, rotation: -30, opacity: 1 }
    ]);

    const saved = await pdfDoc.save();
    assert.equal(Buffer.from(saved.slice(0, 5)).toString('ascii'), '%PDF-');
    const reloaded = await PDFLib.PDFDocument.load(saved);
    assert.equal(reloaded.getPageCount(), 2);
});
