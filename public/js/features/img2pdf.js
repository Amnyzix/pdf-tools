import { downloadPdf, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';

export function initImg2Pdf() {
    let imgFiles = [];
    let objectUrls = [];

    const imgInput = document.getElementById('imgInput');
    const imgList = document.getElementById('imgList');
    const imgOutputName = document.getElementById('imgOutputName');
    const btnImgReset = document.getElementById('btnImgReset');
    const btnImgAction = document.getElementById('btnImgAction');
    const imgResultBar = document.getElementById('imgResultBar');

    new Sortable(imgList, {
        animation: 150,
        ghostClass: 'opacity-50',
        handle: '.drag-handle',
        onEnd: (evt) => {
            if (evt.oldIndex === evt.newIndex) return;
            const item = imgFiles.splice(evt.oldIndex, 1)[0];
            imgFiles.splice(evt.newIndex, 0, item);
        }
    });

    function revokeAllUrls() {
        objectUrls.forEach((url) => URL.revokeObjectURL(url));
        objectUrls = [];
    }

    function clearResultBar() {
        imgResultBar.classList.add('hidden');
        imgResultBar.textContent = '';
    }

    function reset() {
        revokeAllUrls();
        imgFiles = [];
        imgInput.value = '';
        imgOutputName.value = 'Converted_Images.pdf';
        clearResultBar();
        renderImgList();
    }

    btnImgReset.addEventListener('click', reset);

    imgInput.addEventListener('change', (e) => {
        const added = Array.from(e.target.files);
        if (added.length === 0) return;
        imgFiles = [...imgFiles, ...added];
        clearResultBar();
        renderImgList();
        imgInput.value = '';
    });

    function updateActionState() {
        const isEmpty = imgFiles.length === 0;
        btnImgAction.disabled = isEmpty;
        btnImgAction.classList.toggle('opacity-50', isEmpty);
        btnImgAction.classList.toggle('cursor-not-allowed', isEmpty);
        btnImgReset.classList.toggle('hidden', isEmpty);
    }

    function renderImgList() {
        revokeAllUrls();
        imgList.textContent = '';

        imgFiles.forEach((file, index) => {
            const imgUrl = URL.createObjectURL(file);
            objectUrls.push(imgUrl);

            const div = document.createElement('div');
            div.className = 'relative group bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-lg shadow-sm overflow-hidden aspect-square flex items-center justify-center';

            const img = document.createElement('img');
            img.src = imgUrl;
            img.alt = file.name;
            img.className = 'object-cover w-full h-full';

            const handle = document.createElement('button');
            handle.type = 'button';
            handle.className = 'drag-handle absolute top-1.5 left-1.5 p-1.5 rounded-md bg-black/55 text-white cursor-grab active:cursor-grabbing touch-none z-10';
            handle.setAttribute('aria-label', 'Drag to reorder');
            const gripIcon = document.createElement('i');
            gripIcon.setAttribute('data-lucide', 'grip-vertical');
            gripIcon.className = 'w-4 h-4';
            handle.appendChild(gripIcon);

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 absolute top-1.5 right-1.5 p-1.5 rounded-md bg-black/55 text-white hover:text-rose-300 transition-opacity z-10';
            removeBtn.setAttribute('aria-label', `Remove ${file.name}`);
            const trashIcon = document.createElement('i');
            trashIcon.setAttribute('data-lucide', 'trash-2');
            trashIcon.className = 'w-4 h-4';
            removeBtn.appendChild(trashIcon);
            removeBtn.addEventListener('click', (evt) => {
                evt.stopPropagation();
                imgFiles.splice(index, 1);
                clearResultBar();
                renderImgList();
            });

            const caption = document.createElement('div');
            caption.className = 'absolute bottom-0 left-0 w-full bg-black/65 text-white text-[10px] truncate px-1.5 py-0.5 text-center';
            caption.textContent = file.name;

            div.appendChild(img);
            div.appendChild(handle);
            div.appendChild(removeBtn);
            div.appendChild(caption);
            imgList.appendChild(div);
        });

        updateActionState();
        lucide.createIcons();
    }

    btnImgAction.addEventListener('click', async () => {
        if (imgFiles.length === 0) return;

        try {
            btnImgAction.textContent = '';
            const spinner = document.createElement('i');
            spinner.setAttribute('data-lucide', 'loader-2');
            spinner.className = 'w-5 h-5 animate-spin';
            btnImgAction.appendChild(spinner);
            btnImgAction.appendChild(document.createTextNode(' Creating PDF...'));
            btnImgAction.disabled = true;
            lucide.createIcons();

            const { PDFDocument } = PDFLib;
            const pdfDoc = await PDFDocument.create();
            let embeddedCount = 0;

            for (const file of imgFiles) {
                const imgBytes = await file.arrayBuffer();
                const mime = (file.type || '').toLowerCase();
                const lowerName = (file.name || '').toLowerCase();
                let pdfImage;

                if (mime === 'image/jpeg' || mime === 'image/jpg' || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
                    pdfImage = await pdfDoc.embedJpg(imgBytes);
                } else if (mime === 'image/png' || lowerName.endsWith('.png')) {
                    pdfImage = await pdfDoc.embedPng(imgBytes);
                } else {
                    continue;
                }

                const page = pdfDoc.addPage([pdfImage.width, pdfImage.height]);
                page.drawImage(pdfImage, {
                    x: 0,
                    y: 0,
                    width: pdfImage.width,
                    height: pdfImage.height
                });
                embeddedCount += 1;
            }

            if (embeddedCount === 0) {
                showToast('No supported JPG or PNG images found.', 'warning');
                return;
            }

            const pdfBytes = await pdfDoc.save();
            const outputName = ensurePdfFilename(imgOutputName.value, 'Converted_Images.pdf');
            downloadPdf(pdfBytes, outputName);
            showToast(`Created ${outputName} from ${embeddedCount} image(s).`, 'success');

            renderChainBar(imgResultBar, pdfBytes, outputName, {
                excludeView: 'img2pdf',
                summaryText: `Converted ${embeddedCount} image(s) (${formatBytes(pdfBytes.byteLength)})`,
                summaryTone: 'success',
                onReset: reset
            });
        } catch (err) {
            console.error(err);
            showToast('Error while creating the PDF.', 'error');
        } finally {
            btnImgAction.textContent = '';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', 'file-text');
            icon.className = 'w-5 h-5';
            btnImgAction.appendChild(icon);
            btnImgAction.appendChild(document.createTextNode(' Generate PDF'));
            updateActionState();
            lucide.createIcons();
        }
    });
}
