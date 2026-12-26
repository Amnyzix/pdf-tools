import { hexToRgb01, normalizedBoxToPdfRect } from './pdfLayout.js';

export function resolveStandardFontKey(family = 'helvetica', bold = false, italic = false) {
    const fam = String(family || 'helvetica').toLowerCase();
    if (fam === 'times') {
        if (bold && italic) return 'TimesRomanBoldItalic';
        if (bold) return 'TimesRomanBold';
        if (italic) return 'TimesRomanItalic';
        return 'TimesRoman';
    }
    if (fam === 'courier') {
        if (bold && italic) return 'CourierBoldOblique';
        if (bold) return 'CourierBold';
        if (italic) return 'CourierOblique';
        return 'Courier';
    }
    if (bold && italic) return 'HelveticaBoldOblique';
    if (bold) return 'HelveticaBold';
    if (italic) return 'HelveticaOblique';
    return 'Helvetica';
}

const WIN_ANSI_EXTRA = new Set([
    0x20ac, // €
    0x201a, // ‚
    0x0192, // ƒ
    0x201e, // „
    0x2026, // …
    0x2020, // †
    0x2021, // ‡
    0x02c6, // ˆ
    0x2030, // ‰
    0x0160, // Š
    0x2039, // ‹
    0x0152, // Œ
    0x017d, // Ž
    0x2018, // ‘
    0x2019, // ’
    0x201c, // “
    0x201d, // ”
    0x2022, // •
    0x2013, // –
    0x2014, // em dash
    0x02dc, // ˜
    0x2122, // ™
    0x0161, // š
    0x203a, // ›
    0x0153, // œ
    0x017e, // ž
    0x0178  // Ÿ
]);

export function isWinAnsiSafe(text) {
    const str = String(text ?? '');
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        if (code === 0x0a || code === 0x0d || code === 0x09) continue;
        if (code >= 0x20 && code <= 0x7e) continue;
        if (code >= 0xa0 && code <= 0xff) continue;
        if (WIN_ANSI_EXTRA.has(code)) continue;
        return false;
    }
    return true;
}

export function wrapTextLines(text, maxWidth, measureFn) {
    const rawParagraphs = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
    const lines = [];
    const safeMax = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : Infinity;

    for (const para of rawParagraphs) {
        if (para === '') {
            lines.push('');
            continue;
        }
        const words = para.split(/\s+/).filter((w) => w.length > 0);
        if (words.length === 0) {
            lines.push('');
            continue;
        }

        let current = '';
        for (const word of words) {
            const candidate = current ? `${current} ${word}` : word;
            if (!current || measureFn(candidate) <= safeMax) {
                if (current) {
                    current = candidate;
                } else if (measureFn(word) <= safeMax) {
                    current = word;
                } else {
                    // Break oversized single word by character
                    let chunk = '';
                    for (const ch of word) {
                        const nextChunk = chunk + ch;
                        if (chunk && measureFn(nextChunk) > safeMax) {
                            lines.push(chunk);
                            chunk = ch;
                        } else {
                            chunk = nextChunk;
                        }
                    }
                    current = chunk;
                }
            } else {
                lines.push(current);
                if (measureFn(word) <= safeMax) {
                    current = word;
                } else {
                    let chunk = '';
                    for (const ch of word) {
                        const nextChunk = chunk + ch;
                        if (chunk && measureFn(nextChunk) > safeMax) {
                            lines.push(chunk);
                            chunk = ch;
                        } else {
                            chunk = nextChunk;
                        }
                    }
                    current = chunk;
                }
            }
        }
        if (current) lines.push(current);
    }

    return lines.length > 0 ? lines : [''];
}

export function computeArrowHead(x1, y1, x2, y2, headLen = 14) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) {
        return {
            left: { x: x2, y: y2 },
            right: { x: x2, y: y2 }
        };
    }
    const angle = Math.atan2(dy, dx);
    const spread = Math.PI / 6; // 30 deg
    const len = Math.min(headLen, dist * 0.45);
    return {
        left: {
            x: x2 - len * Math.cos(angle - spread),
            y: y2 - len * Math.sin(angle - spread)
        },
        right: {
            x: x2 - len * Math.cos(angle + spread),
            y: y2 - len * Math.sin(angle + spread)
        }
    };
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function normalizeAngle(angleDeg) {
    let a = (Number(angleDeg) || 0) % 360;
    if (a > 180) a -= 360;
    if (a <= -180) a += 360;
    return Math.abs(a) < 1e-9 ? 0 : a;
}

export function rotateVisualPoint(vx, vy, cx, cy, angleDeg) {
    const rad = ((Number(angleDeg) || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = vx - cx;
    const dy = vy - cy;
    return {
        x: cx + dx * cos - dy * sin,
        y: cy + dx * sin + dy * cos
    };
}

export function rotatedBoxToPdfRect(box, pageWidth, pageHeight, pageRotation = 0, itemRotationDeg = 0) {
    const rot = (((Number(pageRotation) || 0) % 360) + 360) % 360;
    const itemRot = Number(itemRotationDeg) || 0;
    if (Math.abs(itemRot) < 1e-6) {
        return normalizedBoxToPdfRect(box, pageWidth, pageHeight, rot);
    }

    const visW = rot === 90 || rot === 270 ? pageHeight : pageWidth;
    const visH = rot === 90 || rot === 270 ? pageWidth : pageHeight;
    const bw = box.w * visW;
    const bh = box.h * visH;
    const vcx = (box.x + box.w / 2) * visW;
    const vcy = (box.y + box.h / 2) * visH;

    const blVis = rotateVisualPoint(vcx - bw / 2, vcy + bh / 2, vcx, vcy, itemRot);
    const blPdf = normalizedPointToPdf(blVis.x / visW, blVis.y / visH, pageWidth, pageHeight, rot);

    return {
        x: blPdf.x,
        y: blPdf.y,
        width: bw,
        height: bh,
        rotateDeg: rot - itemRot
    };
}

export function hitTestAnnotation(item, nx, ny, pageAspect = 0.707) {
    if (!item) return false;
    const aspect = Number.isFinite(pageAspect) && pageAspect > 0 ? pageAspect : 0.707;
    const tol = 0.025;

    if (item.type === 'rect' || item.type === 'highlight' || item.type === 'text' || item.type === 'image') {
        const minX = Math.min(item.x, item.x + (item.w || 0));
        const maxX = Math.max(item.x, item.x + (item.w || 0));
        const minY = Math.min(item.y, item.y + (item.h || 0));
        const maxY = Math.max(item.y, item.y + (item.h || 0));
        let tx = nx;
        let ty = ny;
        if (item.rotation) {
            const cx = (minX + maxX) / 2;
            const cy = (minY + maxY) / 2;
            const unrot = rotateVisualPoint(nx * aspect, ny, cx * aspect, cy, -item.rotation);
            tx = unrot.x / aspect;
            ty = unrot.y;
        }
        return tx >= minX - tol * 0.4 && tx <= maxX + tol * 0.4 && ty >= minY - tol * 0.4 && ty <= maxY + tol * 0.4;
    }

    if (item.type === 'ellipse') {
        const rx = Math.abs(item.w || 0) / 2;
        const ry = Math.abs(item.h || 0) / 2;
        if (rx < 1e-5 || ry < 1e-5) return false;
        const cx = item.x + (item.w || 0) / 2;
        const cy = item.y + (item.h || 0) / 2;
        let tx = nx;
        let ty = ny;
        if (item.rotation) {
            const unrot = rotateVisualPoint(nx * aspect, ny, cx * aspect, cy, -item.rotation);
            tx = unrot.x / aspect;
            ty = unrot.y;
        }
        const ex = (tx - cx) / (rx + tol * 0.35);
        const ey = (ty - cy) / (ry + tol * 0.35);
        return ex * ex + ey * ey <= 1;
    }

    if (item.type === 'line' || item.type === 'arrow') {
        const d = pointToSegmentDist(
            nx * aspect,
            ny,
            item.x1 * aspect,
            item.y1,
            item.x2 * aspect,
            item.y2
        );
        return d <= tol;
    }

    if (item.type === 'draw' && Array.isArray(item.points) && item.points.length > 0) {
        if (item.points.length === 1) {
            const p = item.points[0];
            return Math.hypot((nx - p.x) * aspect, ny - p.y) <= tol;
        }
        for (let i = 1; i < item.points.length; i++) {
            const a = item.points[i - 1];
            const b = item.points[i];
            const d = pointToSegmentDist(
                nx * aspect,
                ny,
                a.x * aspect,
                a.y,
                b.x * aspect,
                b.y
            );
            if (d <= tol) return true;
        }
        return false;
    }

    return false;
}

export function normalizedPointToPdf(nx, ny, pageWidth, pageHeight, pageRotation = 0) {
    const rot = (((Number(pageRotation) || 0) % 360) + 360) % 360;
    if (rot === 90) {
        return { x: ny * pageWidth, y: nx * pageHeight };
    }
    if (rot === 180) {
        return { x: (1 - nx) * pageWidth, y: ny * pageHeight };
    }
    if (rot === 270) {
        return { x: (1 - ny) * pageWidth, y: (1 - nx) * pageHeight };
    }
    return { x: nx * pageWidth, y: (1 - ny) * pageHeight };
}

export function normalizeBox(box) {
    const x = Math.min(box.x, box.x + box.w);
    const y = Math.min(box.y, box.y + box.h);
    return {
        x,
        y,
        w: Math.abs(box.w),
        h: Math.abs(box.h)
    };
}

export async function applyEditsToPdfDoc(pdfDoc, PDFLibRef, annotations = [], options = {}) {
    const { rgb, degrees, LineCapStyle, StandardFonts } = PDFLibRef;
    const { renderFallbackTextPng } = options;
    const pages = pdfDoc.getPages();
    const fontCache = new Map();

    async function getFont(family, bold, italic) {
        const key = resolveStandardFontKey(family, bold, italic);
        if (!fontCache.has(key)) {
            const embedded = await pdfDoc.embedFont(StandardFonts[key]);
            fontCache.set(key, embedded);
        }
        return fontCache.get(key);
    }

    const toColor = (hex) => {
        const c = hexToRgb01(hex);
        return rgb(c.r, c.g, c.b);
    };

    for (const item of annotations) {
        if (!item) continue;
        const page = pages[item.pageIndex];
        if (!page) continue;

        const { width: pageW, height: pageH } = page.getSize();
        const rot = (((page.getRotation().angle || 0) % 360) + 360) % 360;
        const visW = rot === 90 || rot === 270 ? pageH : pageW;
        const visH = rot === 90 || rot === 270 ? pageW : pageH;
        const opacity = Number.isFinite(item.opacity) ? Math.max(0, Math.min(1, item.opacity)) : 1;

        if (item.type === 'highlight') {
            const box = normalizeBox(item);
            if (box.w < 1e-4 || box.h < 1e-4) continue;
            const rect = rotatedBoxToPdfRect(box, pageW, pageH, rot, Number(item.rotation) || 0);
            page.drawRectangle({
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                rotate: degrees(rect.rotateDeg),
                color: toColor(item.color || '#facc15'),
                opacity: Number.isFinite(item.opacity) ? Math.max(0.05, Math.min(1, item.opacity)) : 0.35
            });
            continue;
        }

        if (item.type === 'rect') {
            const box = normalizeBox(item);
            if (box.w < 1e-4 || box.h < 1e-4) continue;
            const rect = rotatedBoxToPdfRect(box, pageW, pageH, rot, Number(item.rotation) || 0);
            const fillMode = item.fillMode || 'outline';
            const opts = {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                rotate: degrees(rect.rotateDeg),
                opacity,
                borderOpacity: opacity
            };
            if (fillMode === 'filled') {
                opts.color = toColor(item.color || '#dc2626');
            } else if (fillMode === 'whiteout') {
                opts.color = rgb(1, 1, 1);
            } else {
                opts.borderColor = toColor(item.color || '#dc2626');
                opts.borderWidth = Math.max(0.5, Number(item.strokeWidth) || 2);
            }
            page.drawRectangle(opts);
            continue;
        }

        if (item.type === 'ellipse') {
            const box = normalizeBox(item);
            if (box.w < 1e-4 || box.h < 1e-4) continue;
            const itemRot = Number(item.rotation) || 0;
            const center = normalizedPointToPdf(box.x + box.w / 2, box.y + box.h / 2, pageW, pageH, rot);
            const visRadiusX = (box.w * visW) / 2;
            const visRadiusY = (box.h * visH) / 2;
            const fillMode = item.fillMode || 'outline';
            const opts = {
                x: center.x,
                y: center.y,
                xScale: visRadiusX,
                yScale: visRadiusY,
                rotate: degrees(rot - itemRot),
                opacity,
                borderOpacity: opacity
            };
            if (fillMode === 'filled') {
                opts.color = toColor(item.color || '#dc2626');
            } else if (fillMode === 'whiteout') {
                opts.color = rgb(1, 1, 1);
            } else {
                opts.borderColor = toColor(item.color || '#dc2626');
                opts.borderWidth = Math.max(0.5, Number(item.strokeWidth) || 2);
            }
            page.drawEllipse(opts);
            continue;
        }

        if (item.type === 'line' || item.type === 'arrow') {
            const p1 = normalizedPointToPdf(item.x1, item.y1, pageW, pageH, rot);
            const p2 = normalizedPointToPdf(item.x2, item.y2, pageW, pageH, rot);
            const color = toColor(item.color || '#dc2626');
            const thickness = Math.max(0.5, Number(item.strokeWidth) || 2);
            const lineCap = LineCapStyle ? LineCapStyle.Round : undefined;

            page.drawLine({
                start: p1,
                end: p2,
                thickness,
                color,
                opacity,
                lineCap
            });

            if (item.type === 'arrow') {
                const vx1 = item.x1 * visW;
                const vy1 = item.y1 * visH;
                const vx2 = item.x2 * visW;
                const vy2 = item.y2 * visH;
                const head = computeArrowHead(vx1, vy1, vx2, vy2, Math.max(10, thickness * 4.5));
                const leftPdf = normalizedPointToPdf(head.left.x / visW, head.left.y / visH, pageW, pageH, rot);
                const rightPdf = normalizedPointToPdf(head.right.x / visW, head.right.y / visH, pageW, pageH, rot);
                page.drawLine({ start: p2, end: leftPdf, thickness, color, opacity, lineCap });
                page.drawLine({ start: p2, end: rightPdf, thickness, color, opacity, lineCap });
            }
            continue;
        }

        if (item.type === 'draw' && Array.isArray(item.points) && item.points.length > 0) {
            const color = toColor(item.color || '#111827');
            const thickness = Math.max(0.5, Number(item.strokeWidth) || 2.5);
            const lineCap = LineCapStyle ? LineCapStyle.Round : undefined;

            if (item.points.length === 1) {
                const p = normalizedPointToPdf(item.points[0].x, item.points[0].y, pageW, pageH, rot);
                page.drawCircle({
                    x: p.x,
                    y: p.y,
                    size: thickness / 2,
                    color,
                    opacity
                });
            } else {
                for (let i = 1; i < item.points.length; i++) {
                    const a = normalizedPointToPdf(item.points[i - 1].x, item.points[i - 1].y, pageW, pageH, rot);
                    const b = normalizedPointToPdf(item.points[i].x, item.points[i].y, pageW, pageH, rot);
                    page.drawLine({
                        start: a,
                        end: b,
                        thickness,
                        color,
                        opacity,
                        lineCap
                    });
                }
            }
            continue;
        }

        if (item.type === 'image' && item.pngBytes) {
            const box = normalizeBox(item);
            if (box.w < 1e-4 || box.h < 1e-4) continue;
            const rect = rotatedBoxToPdfRect(box, pageW, pageH, rot, Number(item.rotation) || 0);
            const mime = String(item.mimeType || 'image/png').toLowerCase();
            const embeddedImg = mime === 'image/jpeg' || mime === 'image/jpg'
                ? await pdfDoc.embedJpg(item.pngBytes)
                : await pdfDoc.embedPng(item.pngBytes);
            page.drawImage(embeddedImg, {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                rotate: degrees(rect.rotateDeg),
                opacity
            });
            continue;
        }

        if (item.type === 'text') {
            const content = String(item.text || '');
            if (!content.trim()) continue;

            const box = normalizeBox(item);
            const itemRot = Number(item.rotation) || 0;
            const fontSize = Math.max(6, Math.min(144, Number(item.fontSize) || 14));
            const lineHeightPt = fontSize * 1.28;
            const padXPt = 4;
            const padYPt = 3;

            if (item.whiteoutBg) {
                const bgRect = rotatedBoxToPdfRect(box, pageW, pageH, rot, itemRot);
                page.drawRectangle({
                    x: bgRect.x,
                    y: bgRect.y,
                    width: bgRect.width,
                    height: bgRect.height,
                    rotate: degrees(bgRect.rotateDeg),
                    color: rgb(1, 1, 1),
                    opacity: 1
                });
            }

            if (!isWinAnsiSafe(content) && typeof renderFallbackTextPng === 'function') {
                const pngBytes = await renderFallbackTextPng(item, visW, visH);
                if (pngBytes) {
                    const embedded = await pdfDoc.embedPng(pngBytes);
                    const imgRect = rotatedBoxToPdfRect(box, pageW, pageH, rot, itemRot);
                    page.drawImage(embedded, {
                        x: imgRect.x,
                        y: imgRect.y,
                        width: imgRect.width,
                        height: imgRect.height,
                        rotate: degrees(imgRect.rotateDeg),
                        opacity
                    });
                    continue;
                }
            }

            const font = await getFont(item.fontFamily, item.bold, item.italic);
            const maxLineWidthPt = Math.max(12, box.w * visW - padXPt * 2);
            const safeText = isWinAnsiSafe(content)
                ? content
                : content.replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '?');
            const lines = wrapTextLines(safeText, maxLineWidthPt, (s) => font.widthOfTextAtSize(s, fontSize));
            const color = toColor(item.color || '#111827');
            const vcx = (box.x + box.w / 2) * visW;
            const vcy = (box.y + box.h / 2) * visH;

            for (let i = 0; i < lines.length; i++) {
                const lineText = lines[i];
                if (!lineText) continue;
                const rawVisX = box.x * visW + padXPt;
                const rawVisY = box.y * visH + padYPt + i * lineHeightPt + fontSize * 0.88;
                const visPt = itemRot
                    ? rotateVisualPoint(rawVisX, rawVisY, vcx, vcy, itemRot)
                    : { x: rawVisX, y: rawVisY };
                const pdfPt = normalizedPointToPdf(visPt.x / visW, visPt.y / visH, pageW, pageH, rot);
                page.drawText(lineText, {
                    x: pdfPt.x,
                    y: pdfPt.y,
                    size: fontSize,
                    font,
                    color,
                    opacity,
                    rotate: degrees(rot - itemRot)
                });
            }
        }
    }
}
