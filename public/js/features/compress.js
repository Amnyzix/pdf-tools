import { downloadBlob, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';

export function initCompress() {
    let compressFile = null;

    const compressInput = document.getElementById('compressInput');
    const compressUploadZone = document.getElementById('compressUploadZone');
    const compressControls = document.getElementById('compressControls');
    const compressFileInfo = document.getElementById('compressFileInfo');
    const compressOriginalSize = document.getElementById('compressOriginalSize');
    const compressOutputName = document.getElementById('compressOutputName');
    const btnCompressReset = document.getElementById('btnCompressReset');
    const btnCompressAction = document.getElementById('btnCompressAction');
    const compressResultBar = document.getElementById('compressResultBar');

    function clearResultBar() {
        compressResultBar.classList.add('hidden');
        compressResultBar.textContent = '';
    }

    function reset() {
        compressFile = null;
        compressInput.value = '';
        compressOutputName.value = '';
        compressUploadZone.classList.remove('hidden');
        compressControls.classList.add('hidden');
        btnCompressReset.classList.add('hidden');
        clearResultBar();
    }

    btnCompressReset.addEventListener('click', reset);

    compressInput.addEventListener('change', (e) => {
        if (e.target.files.length === 0) return;
        compressFile = e.target.files[0];

        compressFileInfo.textContent = compressFile.name;
        compressOriginalSize.textContent = formatBytes(compressFile.size);
        compressOutputName.value = `Compressed_${compressFile.name}`;

        compressUploadZone.classList.add('hidden');
        compressControls.classList.remove('hidden');
        btnCompressReset.classList.remove('hidden');
        clearResultBar();
        lucide.createIcons();
    });

    btnCompressAction.addEventListener('click', async () => {
        if (!compressFile) return;

        try {
            btnCompressAction.textContent = '';
            const spinner = document.createElement('i');
            spinner.setAttribute('data-lucide', 'loader-2');
            spinner.className = 'w-5 h-5 animate-spin';
            btnCompressAction.appendChild(spinner);
            btnCompressAction.appendChild(document.createTextNode(' Compressing...'));
            btnCompressAction.disabled = true;
            lucide.createIcons();

            const selectedRadio = document.querySelector('input[name="compressQuality"]:checked');
            const gsQuality = selectedRadio ? selectedRadio.value : 'ebook';

            const formData = new FormData();
            formData.append('pdf', compressFile);
            formData.append('quality', gsQuality);

            const response = await fetch('/api/compress', { method: 'POST', body: formData });
            if (!response.ok) {
                const errorText = (await response.text()).trim();
                throw new Error(errorText || 'Server compression failed.');
            }

            const compressedBlob = await response.blob();
            const outputName = ensurePdfFilename(compressOutputName.value, `Compressed_${compressFile.name}`);
            downloadBlob(compressedBlob, outputName);

            const origBytes = compressFile.size;
            const newBytes = compressedBlob.size;
            const diffPct = origBytes > 0 ? Math.round(((origBytes - newBytes) / origBytes) * 100) : 0;

            let summaryText;
            let summaryTone;
            if (newBytes < origBytes) {
                summaryText = `${formatBytes(origBytes)} → ${formatBytes(newBytes)} (-${diffPct}% saved)`;
                summaryTone = 'success';
                showToast(`Compressed PDF saved (-${diffPct}%).`, 'success');
            } else {
                summaryText = `${formatBytes(origBytes)} → ${formatBytes(newBytes)} (already optimized — try Maximum 72 dpi)`;
                summaryTone = 'warning';
                showToast('Output was not smaller than the original.', 'warning');
            }

            renderChainBar(compressResultBar, compressedBlob, outputName, {
                excludeView: 'compress',
                summaryText,
                summaryTone,
                onReset: reset
            });
        } catch (err) {
            console.error(err);
            showToast(err.message || 'An error occurred during compression.', 'error');
        } finally {
            btnCompressAction.textContent = '';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', 'minimize');
            icon.className = 'w-5 h-5';
            btnCompressAction.appendChild(icon);
            btnCompressAction.appendChild(document.createTextNode(' Start compression'));
            btnCompressAction.disabled = false;
            lucide.createIcons();
        }
    });
}
