import { downloadPdf, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';

export function initMerge() {
    let mergeFiles = [];
    const mergeInput = document.getElementById('mergeInput');
    const mergeList = document.getElementById('mergeList');
    const mergeOutputName = document.getElementById('mergeOutputName');
    const btnMergeAction = document.getElementById('btnMergeAction');
    const btnMergeReset = document.getElementById('btnMergeReset');
    const mergeResultBar = document.getElementById('mergeResultBar');

    new Sortable(mergeList, {
        animation: 150,
        handle: '.drag-handle',
        onEnd: (evt) => {
            if (evt.oldIndex === evt.newIndex) return;
            const item = mergeFiles.splice(evt.oldIndex, 1)[0];
            mergeFiles.splice(evt.newIndex, 0, item);
        }
    });

    function clearResultBar() {
        mergeResultBar.classList.add('hidden');
        mergeResultBar.textContent = '';
    }

    function reset() {
        mergeFiles = [];
        mergeInput.value = '';
        mergeOutputName.value = 'Merged_Document.pdf';
        clearResultBar();
        renderMergeList();
    }

    btnMergeReset.addEventListener('click', reset);

    mergeInput.addEventListener('change', (e) => {
        const added = Array.from(e.target.files);
        if (added.length === 0) return;
        mergeFiles = [...mergeFiles, ...added];
        clearResultBar();
        renderMergeList();
        mergeInput.value = '';
    });

    function updateActionState() {
        const isDisabled = mergeFiles.length < 2;
        btnMergeAction.disabled = isDisabled;
        btnMergeAction.classList.toggle('opacity-50', isDisabled);
        btnMergeAction.classList.toggle('cursor-not-allowed', isDisabled);
        btnMergeReset.classList.toggle('hidden', mergeFiles.length === 0);
    }

    function renderMergeList() {
        mergeList.textContent = '';

        mergeFiles.forEach((file, index) => {
            const li = document.createElement('li');
            li.className = 'flex items-center gap-2.5 p-3 bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-lg shadow-sm';

            const handle = document.createElement('button');
            handle.type = 'button';
            handle.className = 'drag-handle cursor-grab active:cursor-grabbing text-gray-400 dark:text-neutral-500 hover:text-gray-600 dark:hover:text-neutral-300 p-1 touch-none shrink-0';
            handle.setAttribute('aria-label', 'Drag to reorder');
            const gripIcon = document.createElement('i');
            gripIcon.setAttribute('data-lucide', 'grip-vertical');
            gripIcon.className = 'w-5 h-5';
            handle.appendChild(gripIcon);

            const fileIcon = document.createElement('i');
            fileIcon.setAttribute('data-lucide', 'file-text');
            fileIcon.className = 'text-blue-500 dark:text-blue-400 w-5 h-5 shrink-0';

            const info = document.createElement('div');
            info.className = 'min-w-0 flex-1';

            const name = document.createElement('p');
            name.className = 'font-medium text-sm text-gray-700 dark:text-neutral-100 truncate';
            name.textContent = file.name;

            const size = document.createElement('p');
            size.className = 'text-xs text-gray-400 dark:text-neutral-400';
            size.textContent = formatBytes(file.size);

            info.appendChild(name);
            info.appendChild(size);

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'text-gray-400 hover:text-rose-500 transition-colors p-2 rounded shrink-0';
            removeBtn.title = 'Remove';
            removeBtn.setAttribute('aria-label', `Remove ${file.name}`);
            const trashIcon = document.createElement('i');
            trashIcon.setAttribute('data-lucide', 'trash-2');
            trashIcon.className = 'w-5 h-5';
            removeBtn.appendChild(trashIcon);
            removeBtn.addEventListener('click', () => {
                mergeFiles.splice(index, 1);
                clearResultBar();
                renderMergeList();
            });

            li.appendChild(handle);
            li.appendChild(fileIcon);
            li.appendChild(info);
            li.appendChild(removeBtn);
            mergeList.appendChild(li);
        });

        updateActionState();
        lucide.createIcons();
    }

    btnMergeAction.addEventListener('click', async () => {
        if (mergeFiles.length < 2) return;

        try {
            btnMergeAction.textContent = '';
            const spinner = document.createElement('i');
            spinner.setAttribute('data-lucide', 'loader-2');
            spinner.className = 'w-5 h-5 animate-spin';
            btnMergeAction.appendChild(spinner);
            btnMergeAction.appendChild(document.createTextNode(' Merging...'));
            btnMergeAction.disabled = true;
            lucide.createIcons();

            const { PDFDocument } = PDFLib;
            const mergedPdf = await PDFDocument.create();

            for (const file of mergeFiles) {
                const doc = await PDFDocument.load(await file.arrayBuffer());
                const pages = await mergedPdf.copyPages(doc, doc.getPageIndices());
                pages.forEach((p) => mergedPdf.addPage(p));
            }

            const pdfBytes = await mergedPdf.save();
            const outputName = ensurePdfFilename(mergeOutputName.value, 'Merged_Document.pdf');
            downloadPdf(pdfBytes, outputName);
            showToast(`Merged ${mergeFiles.length} PDFs into ${outputName}.`, 'success');

            renderChainBar(mergeResultBar, pdfBytes, outputName, {
                excludeView: 'merge',
                summaryText: `Merged ${mergeFiles.length} files (${formatBytes(pdfBytes.byteLength)})`,
                summaryTone: 'success',
                onReset: reset
            });
        } catch (err) {
            console.error(err);
            showToast('An error occurred while merging the PDFs.', 'error');
        } finally {
            btnMergeAction.textContent = '';
            const dlIcon = document.createElement('i');
            dlIcon.setAttribute('data-lucide', 'download');
            dlIcon.className = 'w-5 h-5';
            btnMergeAction.appendChild(dlIcon);
            btnMergeAction.appendChild(document.createTextNode(' Merge and Download'));
            updateActionState();
            lucide.createIcons();
        }
    });
}
