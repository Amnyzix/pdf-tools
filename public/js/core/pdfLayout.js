export function hexToRgb01(hex) {
    const clean = String(hex || '#111827').trim().replace(/^#/, '');
    const normalized = clean.length === 3
        ? clean.split('').map((c) => c + c).join('')
        : clean;
    const match = /^[0-9a-f]{6}$/i.exec(normalized);
    if (!match) {
        return { r: 0.067, g: 0.094, b: 0.153 };
    }
    return {
        r: parseInt(normalized.slice(0, 2), 16) / 255,
        g: parseInt(normalized.slice(2, 4), 16) / 255,
        b: parseInt(normalized.slice(4, 6), 16) / 255
    };
}

export function normalizedBoxToPdfRect(box, pageWidth, pageHeight, pageRotation = 0) {
    const rot = (((Number(pageRotation) || 0) % 360) + 360) % 360;
    const { x, y, w, h } = box;

    if (rot === 90) {
        return {
            x: (y + h) * pageWidth,
            y: x * pageHeight,
            width: w * pageHeight,
            height: h * pageWidth,
            rotateDeg: 90
        };
    }

    if (rot === 180) {
        return {
            x: (1 - x) * pageWidth,
            y: (y + h) * pageHeight,
            width: w * pageWidth,
            height: h * pageHeight,
            rotateDeg: 180
        };
    }

    if (rot === 270) {
        return {
            x: (1 - y - h) * pageWidth,
            y: (1 - x) * pageHeight,
            width: w * pageHeight,
            height: h * pageWidth,
            rotateDeg: 270
        };
    }

    return {
        x: x * pageWidth,
        y: (1 - y - h) * pageHeight,
        width: w * pageWidth,
        height: h * pageHeight,
        rotateDeg: 0
    };
}

export function formatPageNumber(format, displayNum, totalDisplay) {
    switch (format) {
        case 'n':
            return `${displayNum}`;
        case 'page_n_of_total':
            return `Page ${displayNum} of ${totalDisplay}`;
        case 'dash_n':
            return `- ${displayNum} -`;
        case 'n_of_total':
        default:
            return `${displayNum} / ${totalDisplay}`;
    }
}

export function computePageNumberPosition({
    position = 'bottom-center',
    pageWidth,
    pageHeight,
    textWidth,
    fontSize,
    margin
}) {
    let x;
    if (position.endsWith('-left')) {
        x = margin;
    } else if (position.endsWith('-right')) {
        x = pageWidth - margin - textWidth;
    } else {
        x = (pageWidth - textWidth) / 2;
    }

    const y = position.startsWith('top-')
        ? pageHeight - margin - fontSize * 0.8
        : margin;

    return { x, y };
}
