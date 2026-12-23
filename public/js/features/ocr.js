import { downloadBlob, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showView } from '../core/navigation.js';
import { showToast } from '../core/toast.js';

const LANGUAGE_LABELS = {
    fra: 'Français (fra)',
    eng: 'English (eng)',
    deu: 'Deutsch (deu)',
    spa: 'Español (spa)',
    ita: 'Italiano (ita)',
    por: 'Português (por)',
    nld: 'Nederlands (nld)'
};

const POLL_INTERVAL_MS = 1500;

function formatElapsed(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return minutes > 0
        ? `Elapsed: ${minutes}m ${String(seconds).padStart(2, '0')}s`
        : `Elapsed: ${seconds}s`;
}

export async function initOcr() {
    let ocrEnabled = false;
    let availableLanguages = [];

    try {
        const res = await fetch('/api/capabilities');
        if (!res.ok) return;
        const data = await res.json();
        if (!data?.ocr?.enabled || !Array.isArray(data.ocr.languages) || data.ocr.languages.length === 0) {
            document.documentElement.classList.remove('ocr-enabled');
            return;
        }
        ocrEnabled = true;
        availableLanguages = data.ocr.languages;
    } catch {
        return;
    }

    if (!ocrEnabled) return;

    document.documentElement.classList.add('ocr-enabled');
    document.querySelectorAll('[data-ocr-only]').forEach((el) => {
        el.classList.remove('hidden');
    });

    if (window.location.hash === '#ocr') {
        showView('ocr', { updateHash: false });
    }

    let ocrFile = null;
    let currentJobId = null;
    let pollTimer = null;

    const ocrInput = document.getElementById('ocrInput');
    const ocrUploadZone = document.getElementById('ocrUploadZone');
    const ocrControls = document.getElementById('ocrControls');
    const ocrFileInfo = document.getElementById('ocrFileInfo');
    const ocrOriginalSize = document.getElementById('ocrOriginalSize');
    const ocrLanguages = document.getElementById('ocrLanguages');
    const ocrDeskew = document.getElementById('ocrDeskew');
    const ocrRotatePages = document.getElementById('ocrRotatePages');
    const ocrOutputName = document.getElementById('ocrOutputName');
    const btnOcrReset = document.getElementById('btnOcrReset');
    const btnOcrAction = document.getElementById('btnOcrAction');

    const ocrProgress = document.getElementById('ocrProgress');
    const ocrStatusIcon = document.getElementById('ocrStatusIcon');
    const ocrStatusText = document.getElementById('ocrStatusText');
    const ocrElapsed = document.getElementById('ocrElapsed');
    const ocrFeedback = document.getElementById('ocrFeedback');
    const btnOcrCancel = document.getElementById('btnOcrCancel');
    const btnOcrNew = document.getElementById('btnOcrNew');
    const ocrResultBar = document.getElementById('ocrResultBar');

    function getSelectedLanguages() {
        return Array.from(ocrLanguages.querySelectorAll('input[type="checkbox"]:checked'))
            .map((input) => input.value);
    }

    function updateStartButtonState() {
        const hasLang = getSelectedLanguages().length > 0;
        btnOcrAction.disabled = !hasLang;
        btnOcrAction.classList.toggle('opacity-50', !hasLang);
        btnOcrAction.classList.toggle('cursor-not-allowed', !hasLang);
    }

    function renderLanguageOptions() {
        ocrLanguages.textContent = '';
        const defaultSet = new Set(['fra', 'eng'].filter((l) => availableLanguages.includes(l)));
        if (defaultSet.size === 0 && availableLanguages.length > 0) {
            defaultSet.add(availableLanguages[0]);
        }

        availableLanguages.forEach((code) => {
            const label = document.createElement('label');
            label.className = 'inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white dark:bg-neutral-900 border border-gray-300 dark:border-neutral-600 text-sm text-gray-700 dark:text-neutral-200 cursor-pointer hover:border-teal-500 transition';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = code;
            checkbox.checked = defaultSet.has(code);
            checkbox.className = 'accent-teal-600 w-4 h-4';
            checkbox.addEventListener('change', updateStartButtonState);

            const text = document.createElement('span');
            text.textContent = LANGUAGE_LABELS[code] || code;

            label.appendChild(checkbox);
            label.appendChild(text);
            ocrLanguages.appendChild(label);
        });

        updateStartButtonState();
    }

    function stopPolling() {
        if (pollTimer) {
            clearTimeout(pollTimer);
            pollTimer = null;
        }
    }

    function setStatusIcon(iconName, extraClass) {
        ocrStatusIcon.textContent = '';
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', iconName);
        icon.className = extraClass;
        ocrStatusIcon.appendChild(icon);
        lucide.createIcons();
    }

    function showFeedback(message, tone) {
        ocrFeedback.textContent = message;
        ocrFeedback.className = 'text-sm rounded-lg px-4 py-2 w-full';
        if (tone === 'error') {
            ocrFeedback.classList.add('bg-rose-50', 'dark:bg-rose-950/50', 'text-rose-700', 'dark:text-rose-200', 'border', 'border-rose-200', 'dark:border-rose-800');
        } else if (tone === 'success') {
            ocrFeedback.classList.add('bg-emerald-50', 'dark:bg-emerald-950/50', 'text-emerald-700', 'dark:text-emerald-200', 'border', 'border-emerald-200', 'dark:border-emerald-800');
        } else {
            ocrFeedback.classList.add('bg-gray-100', 'dark:bg-neutral-700', 'text-gray-700', 'dark:text-neutral-200', 'border', 'border-gray-200', 'dark:border-neutral-600');
        }
    }

    function showFinishedState(iconName, iconClass, statusText, feedbackMessage, tone) {
        stopPolling();
        currentJobId = null;
        setStatusIcon(iconName, iconClass);
        ocrStatusText.textContent = statusText;
        btnOcrCancel.classList.add('hidden');
        btnOcrNew.classList.remove('hidden');
        if (feedbackMessage) {
            showFeedback(feedbackMessage, tone);
        }
    }

    function resetView() {
        stopPolling();
        currentJobId = null;
        ocrFile = null;
        ocrInput.value = '';
        ocrOutputName.value = '';
        ocrUploadZone.classList.remove('hidden');
        ocrControls.classList.add('hidden');
        ocrProgress.classList.add('hidden');
        ocrFeedback.classList.add('hidden');
        ocrResultBar.classList.add('hidden');
        ocrResultBar.textContent = '';
        ocrElapsed.textContent = '';
        btnOcrCancel.classList.remove('hidden');
        btnOcrCancel.disabled = false;
        btnOcrNew.classList.add('hidden');
        updateStartButtonState();
    }

    async function pollJob(jobId) {
        if (currentJobId !== jobId) return;

        try {
            const res = await fetch(`/api/ocr/${encodeURIComponent(jobId)}`);
            if (!res.ok) {
                const errText = (await res.text()).trim();
                showFinishedState(
                    'alert-circle',
                    'w-8 h-8 text-rose-600',
                    'OCR failed',
                    errText || 'Lost track of the OCR job.',
                    'error'
                );
                return;
            }

            const status = await res.json();
            if (currentJobId !== jobId) return;

            if (status.status === 'queued') {
                setStatusIcon('loader-2', 'w-8 h-8 text-teal-600 dark:text-teal-400 animate-spin');
                ocrStatusText.textContent = status.queuePosition > 1
                    ? `Queued (position ${status.queuePosition})...`
                    : 'Waiting in queue...';
                ocrElapsed.textContent = '';
                pollTimer = setTimeout(() => pollJob(jobId), POLL_INTERVAL_MS);
                return;
            }

            if (status.status === 'running') {
                setStatusIcon('loader-2', 'w-8 h-8 text-teal-600 dark:text-teal-400 animate-spin');
                ocrStatusText.textContent = 'Running text recognition...';
                ocrElapsed.textContent = formatElapsed(status.elapsedMs || 0);
                pollTimer = setTimeout(() => pollJob(jobId), POLL_INTERVAL_MS);
                return;
            }

            if (status.status === 'done') {
                ocrStatusText.textContent = 'Downloading OCR PDF...';
                ocrElapsed.textContent = formatElapsed(status.elapsedMs || 0);

                const dlRes = await fetch(`/api/ocr/${encodeURIComponent(jobId)}/download`);
                if (!dlRes.ok) {
                    const errText = (await dlRes.text()).trim();
                    showFinishedState(
                        'alert-circle',
                        'w-8 h-8 text-rose-600',
                        'Download failed',
                        errText || 'Could not download the OCR result.',
                        'error'
                    );
                    return;
                }

                const blob = await dlRes.blob();
                const fallbackName = ocrFile ? `OCR_${ocrFile.name}` : 'OCR_Document.pdf';
                const fileName = ensurePdfFilename(ocrOutputName.value, fallbackName);
                downloadBlob(blob, fileName);
                showToast(`OCR complete: downloaded ${fileName}.`, 'success');

                showFinishedState(
                    'check-circle-2',
                    'w-8 h-8 text-emerald-600 dark:text-emerald-400',
                    'OCR complete',
                    `Downloaded ${fileName}. Temporary server files have been deleted.`,
                    'success'
                );

                renderChainBar(ocrResultBar, blob, fileName, {
                    excludeView: 'ocr',
                    summaryText: `OCR complete (${formatBytes(blob.size)})`,
                    summaryTone: 'success',
                    onReset: resetView
                });
                return;
            }

            if (status.status === 'cancelled') {
                showFinishedState(
                    'alert-circle',
                    'w-8 h-8 text-gray-500',
                    'OCR cancelled',
                    'The job was cancelled and temporary files were removed.',
                    'neutral'
                );
                return;
            }

            showFinishedState(
                'alert-circle',
                'w-8 h-8 text-rose-600',
                'OCR failed',
                status.error || 'Error during OCR processing.',
                'error'
            );
        } catch (err) {
            console.error(err);
            showFinishedState(
                'alert-circle',
                'w-8 h-8 text-rose-600',
                'Connection error',
                err.message || 'Unable to reach the server.',
                'error'
            );
        }
    }

    renderLanguageOptions();
    lucide.createIcons();

    ocrInput.addEventListener('change', (e) => {
        if (e.target.files.length === 0) return;
        ocrFile = e.target.files[0];

        ocrFileInfo.textContent = ocrFile.name;
        ocrOriginalSize.textContent = formatBytes(ocrFile.size);
        ocrOutputName.value = `OCR_${ocrFile.name}`;

        ocrUploadZone.classList.add('hidden');
        ocrProgress.classList.add('hidden');
        ocrResultBar.classList.add('hidden');
        ocrControls.classList.remove('hidden');
        updateStartButtonState();
        lucide.createIcons();
    });

    btnOcrReset.addEventListener('click', resetView);
    btnOcrNew.addEventListener('click', resetView);

    btnOcrCancel.addEventListener('click', async () => {
        if (!currentJobId) return;
        const jobId = currentJobId;
        btnOcrCancel.disabled = true;
        stopPolling();

        try {
            await fetch(`/api/ocr/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
        } catch (err) {
            console.error(err);
        }

        showToast('OCR job cancelled.', 'info');
        showFinishedState(
            'alert-circle',
            'w-8 h-8 text-gray-500',
            'OCR cancelled',
            'The job was cancelled and temporary files were removed.',
            'neutral'
        );
    });

    btnOcrAction.addEventListener('click', async () => {
        if (!ocrFile) return;
        const selectedLanguages = getSelectedLanguages();
        if (selectedLanguages.length === 0) return;

        ocrControls.classList.add('hidden');
        ocrProgress.classList.remove('hidden');
        ocrFeedback.classList.add('hidden');
        ocrResultBar.classList.add('hidden');
        ocrResultBar.textContent = '';
        ocrElapsed.textContent = '';
        btnOcrCancel.classList.remove('hidden');
        btnOcrCancel.disabled = false;
        btnOcrNew.classList.add('hidden');
        setStatusIcon('loader-2', 'w-8 h-8 text-teal-600 dark:text-teal-400 animate-spin');
        ocrStatusText.textContent = 'Uploading PDF...';

        try {
            const formData = new FormData();
            formData.append('pdf', ocrFile);
            formData.append('languages', selectedLanguages.join(','));
            formData.append('deskew', String(ocrDeskew.checked));
            formData.append('rotatePages', String(ocrRotatePages.checked));

            const response = await fetch('/api/ocr', { method: 'POST', body: formData });
            if (!response.ok) {
                const errorText = (await response.text()).trim();
                throw new Error(errorText || 'Failed to start OCR job.');
            }

            const data = await response.json();
            currentJobId = data.jobId;
            ocrStatusText.textContent = data.queuePosition > 1
                ? `Queued (position ${data.queuePosition})...`
                : 'Queued for processing...';
            pollTimer = setTimeout(() => pollJob(currentJobId), 500);
        } catch (err) {
            console.error(err);
            showToast(err.message || 'An error occurred while starting OCR.', 'error');
            showFinishedState(
                'alert-circle',
                'w-8 h-8 text-rose-600',
                'OCR could not start',
                err.message || 'An error occurred while starting OCR.',
                'error'
            );
        }
    });
}
