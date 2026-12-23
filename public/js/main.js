import { initTheme } from './core/theme.js';
import { initNavigation } from './core/navigation.js';
import { initDragAndDrop } from './core/dragAndDrop.js';
import { initSmartDrop } from './core/smartDrop.js';
import { initCommandPalette } from './core/commandPalette.js';
import { initMerge } from './features/merge.js';
import { initSplit } from './features/split.js';
import { initCompress } from './features/compress.js';
import { initImg2Pdf } from './features/img2pdf.js';
import { initOrganize } from './features/organize.js';
import { initVault } from './features/vault.js';
import { initOcr } from './features/ocr.js';
import { initScan } from './features/scan.js';

document.addEventListener('DOMContentLoaded', () => {
    if (window.pdfjsLib) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.js';
    }
    initTheme();
    initNavigation();
    initDragAndDrop();
    initSmartDrop();
    initCommandPalette();
    initMerge();
    initSplit();
    initCompress();
    initImg2Pdf();
    initOrganize();
    initVault();
    initOcr();
    initScan();
    lucide.createIcons();
});
