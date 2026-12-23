const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let engine;

test.before(async () => {
    engine = await import(pathToFileURL(path.resolve(__dirname, '../public/js/core/scanEngine.js')).href);
});

function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x;
        const yi = poly[i].y;
        const xj = poly[j].x;
        const yj = poly[j].y;
        const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

test('orderQuadPoints returns [TL, TR, BR, BL] clockwise regardless of input order', () => {
    const scrambled = [
        { x: 200, y: 300 }, // BR
        { x: 20, y: 25 },   // TL
        { x: 15, y: 310 },  // BL
        { x: 210, y: 20 }   // TR
    ];

    const ordered = engine.orderQuadPoints(scrambled);
    assert.deepEqual(ordered, [
        { x: 20, y: 25 },
        { x: 210, y: 20 },
        { x: 200, y: 300 },
        { x: 15, y: 310 }
    ]);
});

test('detectDocumentCorners detects a tilted bright document on a dark background', () => {
    const width = 300;
    const height = 400;
    const data = new Uint8ClampedArray(width * height * 4);

    const expected = [
        { x: 55, y: 60 },
        { x: 250, y: 42 },
        { x: 268, y: 345 },
        { x: 40, y: 332 }
    ];

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const off = (y * width + x) * 4;
            const inside = pointInPolygon(x, y, expected);
            const v = inside ? 240 : 40;
            data[off] = v;
            data[off + 1] = v;
            data[off + 2] = v;
            data[off + 3] = 255;
        }
    }

    const result = engine.detectDocumentCorners({ data, width, height });
    assert.equal(result.detected, true);

    result.corners.forEach((pt, idx) => {
        const ex = expected[idx].x / (width - 1);
        const ey = expected[idx].y / (height - 1);
        assert.ok(Math.abs(pt.x - ex) < 0.05, `Corner ${idx} x mismatch: ${pt.x} vs ${ex}`);
        assert.ok(Math.abs(pt.y - ey) < 0.05, `Corner ${idx} y mismatch: ${pt.y} vs ${ey}`);
    });
});

test('detectDocumentCorners returns fallback quad on uniform low-contrast image', () => {
    const width = 120;
    const height = 160;
    const data = new Uint8ClampedArray(width * height * 4).fill(180);
    for (let i = 3; i < data.length; i += 4) data[i] = 255;

    const result = engine.detectDocumentCorners({ data, width, height });
    assert.equal(result.detected, false);
    assert.deepEqual(result.corners, [
        { x: 0.08, y: 0.08 },
        { x: 0.92, y: 0.08 },
        { x: 0.92, y: 0.92 },
        { x: 0.08, y: 0.92 }
    ]);
});

test('warpPerspective aligns colored quadrants from a skewed trapezoid back to corners', () => {
    const srcW = 240;
    const srcH = 240;
    const dstW = 120;
    const dstH = 120;
    const srcData = new Uint8ClampedArray(srcW * srcH * 4).fill(255);

    const srcQuad = [
        { x: 50, y: 40 },
        { x: 190, y: 30 },
        { x: 215, y: 200 },
        { x: 25, y: 205 }
    ];
    const unitQuad = [
        { x: 0, y: 0 },
        { x: dstW - 1, y: 0 },
        { x: dstW - 1, y: dstH - 1 },
        { x: 0, y: dstH - 1 }
    ];

    // Forward homography src -> canonical square to paint 4 colored quadrants
    const fwdH = engine.computeHomography(srcQuad, unitQuad);
    assert.ok(fwdH !== null);

    for (let y = 0; y < srcH; y++) {
        for (let x = 0; x < srcW; x++) {
            const denom = fwdH[6] * x + fwdH[7] * y + 1;
            const u = (fwdH[0] * x + fwdH[1] * y + fwdH[2]) / denom;
            const v = (fwdH[3] * x + fwdH[4] * y + fwdH[5]) / denom;
            if (u < 0 || v < 0 || u >= dstW || v >= dstH) continue;

            const off = (y * srcW + x) * 4;
            if (u < dstW / 2 && v < dstH / 2) {
                srcData[off] = 255; srcData[off + 1] = 0; srcData[off + 2] = 0; // TL red
            } else if (u >= dstW / 2 && v < dstH / 2) {
                srcData[off] = 0; srcData[off + 1] = 255; srcData[off + 2] = 0; // TR green
            } else if (u >= dstW / 2 && v >= dstH / 2) {
                srcData[off] = 0; srcData[off + 1] = 0; srcData[off + 2] = 255; // BR blue
            } else {
                srcData[off] = 255; srcData[off + 1] = 255; srcData[off + 2] = 0; // BL yellow
            }
            srcData[off + 3] = 255;
        }
    }

    const warped = engine.warpPerspective({ data: srcData, width: srcW, height: srcH }, srcQuad);
    const sample = (fx, fy) => {
        const x = Math.round(fx * (warped.width - 1));
        const y = Math.round(fy * (warped.height - 1));
        const o = (y * warped.width + x) * 4;
        return [warped.data[o], warped.data[o + 1], warped.data[o + 2]];
    };

    const [tlR, tlG, tlB] = sample(0.2, 0.2);
    const [trR, trG, trB] = sample(0.8, 0.2);
    const [brR, brG, brB] = sample(0.8, 0.8);
    const [blR, blG, blB] = sample(0.2, 0.8);

    assert.ok(tlR > 220 && tlG < 40 && tlB < 40, `Expected TL red, got ${tlR},${tlG},${tlB}`);
    assert.ok(trG > 220 && trR < 40 && trB < 40, `Expected TR green, got ${trR},${trG},${trB}`);
    assert.ok(brB > 220 && brR < 40 && brG < 40, `Expected BR blue, got ${brR},${brG},${brB}`);
    assert.ok(blR > 220 && blG > 220 && blB < 40, `Expected BL yellow, got ${blR},${blG},${blB}`);
});

test('applyDocumentFilter removes shadow gradient while keeping text dark', () => {
    const width = 200;
    const height = 200;
    const data = new Uint8ClampedArray(width * height * 4);

    // Simulate strong shadow from left (90) to right (235), with dark text stroke in the shadowed zone
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const paper = Math.round(90 + (x / width) * 145);
            const isText = x >= 40 && x <= 44 && y >= 60 && y <= 140;
            const v = isText ? Math.round(paper * 0.2) : paper;
            const off = (y * width + x) * 4;
            data[off] = v;
            data[off + 1] = v;
            data[off + 2] = v;
            data[off + 3] = 255;
        }
    }

    const magic = engine.applyDocumentFilter({ data, width, height }, 'magic');
    const bw = engine.applyDocumentFilter({ data, width, height }, 'bw');

    const px = (img, x, y) => {
        const o = (y * width + x) * 4;
        return img.data[o];
    };

    // Shadowed paper should become bright white
    assert.ok(px(magic, 20, 100) > 230, `Magic shadowed paper should be white, got ${px(magic, 20, 100)}`);
    assert.ok(px(bw, 20, 100) > 230, `BW shadowed paper should be white, got ${px(bw, 20, 100)}`);

    // Text inside shadow should stay dark
    assert.ok(px(magic, 42, 100) < 60, `Magic text should stay dark, got ${px(magic, 42, 100)}`);
    assert.ok(px(bw, 42, 100) < 30, `BW text should stay dark, got ${px(bw, 42, 100)}`);
});
