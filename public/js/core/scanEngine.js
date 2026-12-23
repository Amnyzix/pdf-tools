const FALLBACK_CORNERS = [
    { x: 0.08, y: 0.08 },
    { x: 0.92, y: 0.08 },
    { x: 0.92, y: 0.92 },
    { x: 0.08, y: 0.92 }
];

function cloneFallback() {
    return FALLBACK_CORNERS.map((p) => ({ x: p.x, y: p.y }));
}

function dist(a, b) {
    return Math.hypot(b.x - a.x, b.y - a.y);
}

function cross(o, a, b) {
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function triangleArea(a, b, c) {
    return Math.abs(cross(a, b, c)) * 0.5;
}

function polygonArea(pts) {
    let sum = 0;
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) * 0.5;
}

export function orderQuadPoints(points) {
    if (!Array.isArray(points) || points.length !== 4) {
        return cloneFallback();
    }

    const cx = points.reduce((s, p) => s + p.x, 0) / 4;
    const cy = points.reduce((s, p) => s + p.y, 0) / 4;

    // Sort clockwise around centroid (y points downward in image coords)
    const sorted = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));

    // Rotate so top-left (smallest x + y) is index 0
    let tlIdx = 0;
    let minSum = Infinity;
    for (let i = 0; i < 4; i++) {
        const sum = sorted[i].x + sorted[i].y;
        if (sum < minSum) {
            minSum = sum;
            tlIdx = i;
        }
    }

    return [
        { x: sorted[tlIdx].x, y: sorted[tlIdx].y },
        { x: sorted[(tlIdx + 1) % 4].x, y: sorted[(tlIdx + 1) % 4].y },
        { x: sorted[(tlIdx + 2) % 4].x, y: sorted[(tlIdx + 2) % 4].y },
        { x: sorted[(tlIdx + 3) % 4].x, y: sorted[(tlIdx + 3) % 4].y }
    ];
}

function computeOtsuThreshold(gray) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) {
        hist[gray[i]] += 1;
    }

    const total = gray.length;
    let sum = 0;
    for (let t = 0; t < 256; t++) {
        sum += t * hist[t];
    }

    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let threshold = 128;

    for (let t = 0; t < 256; t++) {
        wB += hist[t];
        if (wB === 0) continue;
        const wF = total - wB;
        if (wF === 0) break;

        sumB += t * hist[t];
        const mB = sumB / wB;
        const mF = (sum - sumB) / wF;
        const betweenVar = wB * wF * (mB - mF) * (mB - mF);
        if (betweenVar > maxVar) {
            maxVar = betweenVar;
            threshold = t;
        }
    }

    return threshold;
}

function convexHull(points) {
    if (points.length <= 3) return points;
    const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));

    const lower = [];
    for (const p of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
            lower.pop();
        }
        lower.push(p);
    }

    const upper = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
        const p = sorted[i];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
            upper.pop();
        }
        upper.push(p);
    }

    lower.pop();
    upper.pop();
    return lower.concat(upper);
}

function simplifyHullToQuad(hull) {
    const pts = hull.map((p) => ({ x: p.x, y: p.y }));
    if (pts.length < 4) return null;

    // Greedy Visvalingam-style pruning: drop vertex contributing smallest triangle area
    while (pts.length > 4) {
        let minIdx = 0;
        let minArea = Infinity;
        for (let i = 0; i < pts.length; i++) {
            const prev = pts[(i - 1 + pts.length) % pts.length];
            const curr = pts[i];
            const next = pts[(i + 1) % pts.length];
            const area = triangleArea(prev, curr, next);
            if (area < minArea) {
                minArea = area;
                minIdx = i;
            }
        }
        pts.splice(minIdx, 1);
    }

    return pts;
}

export function detectDocumentCorners({ data, width, height }) {
    if (!data || width < 16 || height < 16) {
        return { corners: cloneFallback(), detected: false };
    }

    const total = width * height;
    const rawGray = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
        const off = i * 4;
        rawGray[i] = Math.round(0.299 * data[off] + 0.587 * data[off + 1] + 0.114 * data[off + 2]);
    }

    // 3x3 box blur to suppress sensor noise
    const blurred = new Uint8Array(total);
    for (let y = 0; y < height; y++) {
        const y0 = Math.max(0, y - 1);
        const y1 = Math.min(height - 1, y + 1);
        for (let x = 0; x < width; x++) {
            const x0 = Math.max(0, x - 1);
            const x1 = Math.min(width - 1, x + 1);
            let sum = 0;
            let count = 0;
            for (let yy = y0; yy <= y1; yy++) {
                const row = yy * width;
                for (let xx = x0; xx <= x1; xx++) {
                    sum += rawGray[row + xx];
                    count += 1;
                }
            }
            blurred[y * width + x] = Math.round(sum / count);
        }
    }

    // Reject uniform low-contrast frames quickly
    let minVal = 255;
    let maxVal = 0;
    for (let i = 0; i < total; i++) {
        const v = blurred[i];
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
    }
    if (maxVal - minVal < 28) {
        return { corners: cloneFallback(), detected: false };
    }

    const otsu = computeOtsuThreshold(blurred);
    const threshold = Math.max(otsu, 95);
    const mask = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
        if (blurred[i] >= threshold) mask[i] = 1;
    }

    // Find largest 4-connected bright region
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let bestBoundary = null;
    let bestArea = 0;

    for (let start = 0; start < total; start++) {
        if (!mask[start] || visited[start]) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        const boundary = [];

        while (head < tail) {
            const idx = queue[head++];
            const x = idx % width;
            const y = (idx - x) / width;

            let isBoundary = x === 0 || y === 0 || x === width - 1 || y === height - 1;

            if (x > 0) {
                const n = idx - 1;
                if (!mask[n]) isBoundary = true;
                else if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
            }
            if (x < width - 1) {
                const n = idx + 1;
                if (!mask[n]) isBoundary = true;
                else if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
            }
            if (y > 0) {
                const n = idx - width;
                if (!mask[n]) isBoundary = true;
                else if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
            }
            if (y < height - 1) {
                const n = idx + width;
                if (!mask[n]) isBoundary = true;
                else if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
            }

            if (isBoundary) {
                boundary.push({ x, y });
            }
        }

        if (tail > bestArea) {
            bestArea = tail;
            bestBoundary = boundary;
        }
    }

    const areaRatio = bestArea / total;
    if (!bestBoundary || areaRatio < 0.12 || areaRatio > 0.96) {
        return { corners: cloneFallback(), detected: false };
    }

    const hull = convexHull(bestBoundary);
    const quad = simplifyHullToQuad(hull);
    if (!quad) {
        return { corners: cloneFallback(), detected: false };
    }

    const ordered = orderQuadPoints(quad);
    const quadAreaRatio = polygonArea(ordered) / total;
    const minEdge = Math.min(
        dist(ordered[0], ordered[1]),
        dist(ordered[1], ordered[2]),
        dist(ordered[2], ordered[3]),
        dist(ordered[3], ordered[0])
    );

    if (quadAreaRatio < 0.1 || minEdge < Math.min(width, height) * 0.12) {
        return { corners: cloneFallback(), detected: false };
    }

    const normalized = ordered.map((p) => ({
        x: Math.max(0, Math.min(1, p.x / (width - 1))),
        y: Math.max(0, Math.min(1, p.y / (height - 1)))
    }));

    return { corners: normalized, detected: true };
}

export function computeOutputDimensions(srcCornersPx, maxDim = 2200) {
    const [tl, tr, br, bl] = orderQuadPoints(srcCornersPx);
    let outW = Math.max(dist(tl, tr), dist(bl, br));
    let outH = Math.max(dist(tl, bl), dist(tr, br));

    const maxEdge = Math.max(outW, outH);
    if (maxEdge > maxDim) {
        const scale = maxDim / maxEdge;
        outW *= scale;
        outH *= scale;
    }

    return {
        width: Math.max(64, Math.round(outW)),
        height: Math.max(64, Math.round(outH))
    };
}

function solveLinearSystem8(matrix, rhs) {
    const n = 8;
    const aug = matrix.map((row, i) => [...row, rhs[i]]);

    for (let col = 0; col < n; col++) {
        let pivotRow = col;
        let maxAbs = Math.abs(aug[col][col]);
        for (let r = col + 1; r < n; r++) {
            const val = Math.abs(aug[r][col]);
            if (val > maxAbs) {
                maxAbs = val;
                pivotRow = r;
            }
        }
        if (maxAbs < 1e-10) {
            return null;
        }
        if (pivotRow !== col) {
            const tmp = aug[col];
            aug[col] = aug[pivotRow];
            aug[pivotRow] = tmp;
        }

        const pivot = aug[col][col];
        for (let j = col; j <= n; j++) {
            aug[col][j] /= pivot;
        }

        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const factor = aug[r][col];
            for (let j = col; j <= n; j++) {
                aug[r][j] -= factor * aug[col][j];
            }
        }
    }

    return aug.map((row) => row[n]);
}

// Computes projective homography H mapping srcQuad -> dstQuad
export function computeHomography(srcQuad, dstQuad) {
    const matrix = [];
    const rhs = [];

    for (let i = 0; i < 4; i++) {
        const sx = srcQuad[i].x;
        const sy = srcQuad[i].y;
        const dx = dstQuad[i].x;
        const dy = dstQuad[i].y;

        matrix.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
        rhs.push(dx);
        matrix.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
        rhs.push(dy);
    }

    const sol = solveLinearSystem8(matrix, rhs);
    if (!sol) return null;

    return Float64Array.from([
        sol[0], sol[1], sol[2],
        sol[3], sol[4], sol[5],
        sol[6], sol[7], 1
    ]);
}

export function warpPerspective(srcImageData, srcCornersPx, { maxDim = 2200 } = {}) {
    const ordered = orderQuadPoints(srcCornersPx);
    const { width: outW, height: outH } = computeOutputDimensions(ordered, maxDim);

    const dstQuad = [
        { x: 0, y: 0 },
        { x: outW - 1, y: 0 },
        { x: outW - 1, y: outH - 1 },
        { x: 0, y: outH - 1 }
    ];

    // Inverse mapping: dst -> src
    const invH = computeHomography(dstQuad, ordered);
    if (!invH) {
        return {
            data: new Uint8ClampedArray(srcImageData.data),
            width: srcImageData.width,
            height: srcImageData.height
        };
    }

    const srcW = srcImageData.width;
    const srcH = srcImageData.height;
    const srcData = srcImageData.data;
    const outData = new Uint8ClampedArray(outW * outH * 4);

    const h0 = invH[0];
    const h1 = invH[1];
    const h2 = invH[2];
    const h3 = invH[3];
    const h4 = invH[4];
    const h5 = invH[5];
    const h6 = invH[6];
    const h7 = invH[7];
    const maxSrcX = srcW - 1;
    const maxSrcY = srcH - 1;

    for (let y = 0; y < outH; y++) {
        const yRow = y * outW;
        const h1y = h1 * y + h2;
        const h4y = h4 * y + h5;
        const h7y = h7 * y + 1;

        for (let x = 0; x < outW; x++) {
            const denom = h6 * x + h7y;
            const sx = (h0 * x + h1y) / denom;
            const sy = (h3 * x + h4y) / denom;
            const outOff = (yRow + x) * 4;

            if (sx < 0 || sy < 0 || sx > maxSrcX || sy > maxSrcY) {
                outData[outOff] = 255;
                outData[outOff + 1] = 255;
                outData[outOff + 2] = 255;
                outData[outOff + 3] = 255;
                continue;
            }

            const x0 = Math.floor(sx);
            const y0 = Math.floor(sy);
            const x1 = x0 < maxSrcX ? x0 + 1 : x0;
            const y1 = y0 < maxSrcY ? y0 + 1 : y0;
            const fx = sx - x0;
            const fy = sy - y0;
            const w00 = (1 - fx) * (1 - fy);
            const w10 = fx * (1 - fy);
            const w01 = (1 - fx) * fy;
            const w11 = fx * fy;

            const i00 = (y0 * srcW + x0) * 4;
            const i10 = (y0 * srcW + x1) * 4;
            const i01 = (y1 * srcW + x0) * 4;
            const i11 = (y1 * srcW + x1) * 4;

            outData[outOff] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
            outData[outOff + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
            outData[outOff + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
            outData[outOff + 3] = 255;
        }
    }

    return { data: outData, width: outW, height: outH };
}

function buildIntegralTable(channel, width, height) {
    const stride = width + 1;
    const table = new Float64Array(stride * (height + 1));

    for (let y = 0; y < height; y++) {
        let rowSum = 0;
        const currRow = (y + 1) * stride;
        const prevRow = y * stride;
        const srcRow = y * width;

        for (let x = 0; x < width; x++) {
            rowSum += channel[srcRow + x];
            table[currRow + x + 1] = table[prevRow + x + 1] + rowSum;
        }
    }

    return table;
}

function boxMean(integral, stride, width, height, x, y, radius) {
    const x0 = Math.max(0, x - radius);
    const y0 = Math.max(0, y - radius);
    const x1 = Math.min(width - 1, x + radius);
    const y1 = Math.min(height - 1, y + radius);

    const area = (x1 - x0 + 1) * (y1 - y0 + 1);
    const sum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];

    return sum / area;
}

function clamp255(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
}

export function applyDocumentFilter(imageData, mode = 'magic') {
    const { data, width, height } = imageData;
    const total = width * height;

    if (mode === 'original') {
        return { data: new Uint8ClampedArray(data), width, height };
    }

    const radius = Math.max(16, Math.min(75, Math.round(Math.max(width, height) / 20)));
    const stride = width + 1;
    const out = new Uint8ClampedArray(data.length);

    if (mode === 'bw' || mode === 'grayscale') {
        const gray = new Uint8Array(total);
        for (let i = 0; i < total; i++) {
            const off = i * 4;
            gray[i] = Math.round(0.299 * data[off] + 0.587 * data[off + 1] + 0.114 * data[off + 2]);
        }

        const integral = buildIntegralTable(gray, width, height);

        for (let y = 0; y < height; y++) {
            const row = y * width;
            for (let x = 0; x < width; x++) {
                const idx = row + x;
                const localMean = Math.max(1, boxMean(integral, stride, width, height, x, y, radius));
                const ratio = gray[idx] / localMean;
                let value;

                if (mode === 'bw') {
                    // Anti-aliased adaptive threshold for photocopy-clean B&W
                    if (ratio <= 0.72) {
                        value = 0;
                    } else if (ratio >= 0.93) {
                        value = 255;
                    } else {
                        const t = (ratio - 0.72) / (0.93 - 0.72);
                        value = Math.round(t * t * (3 - 2 * t) * 255);
                    }
                } else {
                    const normalized = ratio * 246;
                    const contrasted = (normalized - 135) * 1.18 + 145;
                    value = contrasted >= 228 ? 255 : clamp255(contrasted);
                }

                const off = idx * 4;
                out[off] = value;
                out[off + 1] = value;
                out[off + 2] = value;
                out[off + 3] = 255;
            }
        }

        return { data: out, width, height };
    }

    // 'magic': per-channel local illumination normalization removes shadows & color casts
    const rChan = new Uint8Array(total);
    const gChan = new Uint8Array(total);
    const bChan = new Uint8Array(total);

    for (let i = 0; i < total; i++) {
        const off = i * 4;
        rChan[i] = data[off];
        gChan[i] = data[off + 1];
        bChan[i] = data[off + 2];
    }

    const rInt = buildIntegralTable(rChan, width, height);
    const gInt = buildIntegralTable(gChan, width, height);
    const bInt = buildIntegralTable(bChan, width, height);

    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            const idx = row + x;
            const rMean = Math.max(1, boxMean(rInt, stride, width, height, x, y, radius));
            const gMean = Math.max(1, boxMean(gInt, stride, width, height, x, y, radius));
            const bMean = Math.max(1, boxMean(bInt, stride, width, height, x, y, radius));

            let nr = (rChan[idx] / rMean) * 248;
            let ng = (gChan[idx] / gMean) * 248;
            let nb = (bChan[idx] / bMean) * 248;

            // Gentle contrast punch to keep ink/highlights crisp
            nr = (nr - 128) * 1.16 + 132;
            ng = (ng - 128) * 1.16 + 132;
            nb = (nb - 128) * 1.16 + 132;

            // Snap near-white paper to pure white
            if (nr >= 224 && ng >= 224 && nb >= 224) {
                nr = 255;
                ng = 255;
                nb = 255;
            }

            const off = idx * 4;
            out[off] = clamp255(nr);
            out[off + 1] = clamp255(ng);
            out[off + 2] = clamp255(nb);
            out[off + 3] = 255;
        }
    }

    return { data: out, width, height };
}
