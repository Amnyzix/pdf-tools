const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');

let layout;

test.before(async () => {
    layout = await import(pathToFileURL(path.resolve(__dirname, '../public/js/core/pdfLayout.js')).href);
});

test('formatPageNumber formats all supported numbering styles', () => {
    assert.equal(layout.formatPageNumber('n', 3, 10), '3');
    assert.equal(layout.formatPageNumber('n_of_total', 3, 10), '3 / 10');
    assert.equal(layout.formatPageNumber('page_n_of_total', 3, 10), 'Page 3 of 10');
    assert.equal(layout.formatPageNumber('dash_n', 3, 10), '- 3 -');
});

test('computePageNumberPosition places numbers accurately for all 6 positions', () => {
    const base = { pageWidth: 600, pageHeight: 800, textWidth: 40, fontSize: 10, margin: 30 };

    assert.deepEqual(layout.computePageNumberPosition({ ...base, position: 'bottom-left' }), { x: 30, y: 30 });
    assert.deepEqual(layout.computePageNumberPosition({ ...base, position: 'bottom-center' }), { x: 280, y: 30 });
    assert.deepEqual(layout.computePageNumberPosition({ ...base, position: 'bottom-right' }), { x: 530, y: 30 });

    assert.deepEqual(layout.computePageNumberPosition({ ...base, position: 'top-left' }), { x: 30, y: 762 });
    assert.deepEqual(layout.computePageNumberPosition({ ...base, position: 'top-center' }), { x: 280, y: 762 });
    assert.deepEqual(layout.computePageNumberPosition({ ...base, position: 'top-right' }), { x: 530, y: 762 });
});

test('hexToRgb01 parses 3-digit and 6-digit hex colors', () => {
    assert.deepEqual(layout.hexToRgb01('#ff0000'), { r: 1, g: 0, b: 0 });
    assert.deepEqual(layout.hexToRgb01('#0f0'), { r: 0, g: 1, b: 0 });
    const fallback = layout.hexToRgb01('invalid');
    assert.ok(fallback.r >= 0 && fallback.r <= 1);
});

test('normalizedBoxToPdfRect handles 0, 90, 180, and 270 degree rotations', () => {
    const box = { x: 0.1, y: 0.2, w: 0.3, h: 0.1 };
    const W = 500;
    const H = 800;

    const r0 = layout.normalizedBoxToPdfRect(box, W, H, 0);
    assert.equal(r0.rotateDeg, 0);
    assert.equal(r0.x, 50);
    assert.equal(r0.y, 560);
    assert.equal(r0.width, 150);
    assert.equal(r0.height, 80);

    const r90 = layout.normalizedBoxToPdfRect(box, W, H, 90);
    assert.equal(r90.rotateDeg, 90);
    assert.equal(Math.round(r90.x), 150);
    assert.equal(Math.round(r90.y), 80);
    assert.equal(Math.round(r90.width), 240);
    assert.equal(Math.round(r90.height), 50);

    const r180 = layout.normalizedBoxToPdfRect(box, W, H, 180);
    assert.equal(r180.rotateDeg, 180);
    assert.equal(Math.round(r180.x), 450);
    assert.equal(Math.round(r180.y), 240);
    assert.equal(Math.round(r180.width), 150);
    assert.equal(Math.round(r180.height), 80);

    const r270 = layout.normalizedBoxToPdfRect(box, W, H, 270);
    assert.equal(r270.rotateDeg, 270);
    assert.equal(Math.round(r270.x), 350);
    assert.equal(Math.round(r270.y), 720);
    assert.equal(Math.round(r270.width), 240);
    assert.equal(Math.round(r270.height), 50);
});

test('pdf-lib signs a rotated page with a PNG stamp without errors', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 600]);
    page.setRotation(degrees(90));

    // 1x1 red PNG
    const tinyPng = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
    );
    const img = await doc.embedPng(tinyPng);
    const rect = layout.normalizedBoxToPdfRect({ x: 0.2, y: 0.6, w: 0.25, h: 0.1 }, 400, 600, 90);
    page.drawImage(img, {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        rotate: degrees(rect.rotateDeg)
    });

    const bytes = Buffer.from(await doc.save());
    assert.ok(bytes.subarray(0, 5).equals(Buffer.from('%PDF-')));
});

test('pdf-lib adds page numbers skipping the cover page', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 600]);
    doc.addPage([400, 600]);
    doc.addPage([400, 600]);

    const font = await doc.embedFont(StandardFonts.Helvetica);
    const pages = doc.getPages();
    const color = rgb(0.2, 0.2, 0.2);

    let num = 1;
    const total = pages.length - 1;
    for (let i = 1; i < pages.length; i++) {
        const label = layout.formatPageNumber('n_of_total', num++, total);
        const pos = layout.computePageNumberPosition({
            position: 'bottom-center',
            pageWidth: 400,
            pageHeight: 600,
            textWidth: font.widthOfTextAtSize(label, 11),
            fontSize: 11,
            margin: 28
        });
        pages[i].drawText(label, { x: pos.x, y: pos.y, size: 11, font, color });
    }

    const bytes = Buffer.from(await doc.save());
    assert.ok(bytes.subarray(0, 5).equals(Buffer.from('%PDF-')));
});
