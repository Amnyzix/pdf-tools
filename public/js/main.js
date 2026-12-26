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
import { initSign } from './features/sign.js';
import { initPageNumbers } from './features/pageNumbers.js';
import { initEdit } from './features/edit.js';

function safeInit(name, fn) {
    try {
        fn();
    } catch (err) {
        console.error(`[${name}] init failed:`, err);
    }
}

function bootstrap() {
    if (window.pdfjsLib) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.js';
    }
    safeInit('theme', initTheme);
    safeInit('navigation', initNavigation);
    safeInit('dragAndDrop', initDragAndDrop);
    safeInit('smartDrop', initSmartDrop);
    safeInit('commandPalette', initCommandPalette);
    safeInit('merge', initMerge);
    safeInit('split', initSplit);
    safeInit('compress', initCompress);
    safeInit('img2pdf', initImg2Pdf);
    safeInit('organize', initOrganize);
    safeInit('vault', initVault);
    safeInit('ocr', initOcr);
    safeInit('scan', initScan);
    safeInit('sign', initSign);
    safeInit('pageNumbers', initPageNumbers);
    safeInit('edit', initEdit);
    if (window.lucide) {
        window.lucide.createIcons();
    }
}

if (document.readyState !== 'loading') {
    bootstrap();
} else {
    document.addEventListener('DOMContentLoaded', bootstrap);
}
