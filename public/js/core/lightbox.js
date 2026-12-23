let activeSession = null;

export function openPageLightbox({ pdfDoc, pages, startIndex = 0 }) {
    const modal = document.getElementById('pageLightbox');
    const backdrop = document.getElementById('lightboxBackdrop');
    const titleEl = document.getElementById('lightboxTitle');
    const canvas = document.getElementById('lightboxCanvas');
    const loadingEl = document.getElementById('lightboxLoading');
    const btnClose = document.getElementById('btnLightboxClose');
    const btnPrev = document.getElementById('btnLightboxPrev');
    const btnNext = document.getElementById('btnLightboxNext');

    if (!modal || !pdfDoc || !Array.isArray(pages) || pages.length === 0) return;

    if (activeSession) {
        activeSession.close();
    }

    let currentIndex = Math.max(0, Math.min(startIndex, pages.length - 1));
    let currentRenderTask = null;
    let renderToken = 0;

    async function renderCurrentPage() {
        const item = pages[currentIndex];
        if (!item) return;

        titleEl.textContent = item.label
            ? `${item.label} (${currentIndex + 1} / ${pages.length})`
            : `Page ${item.pageNumber} (${currentIndex + 1} / ${pages.length})`;

        btnPrev.disabled = currentIndex <= 0;
        btnNext.disabled = currentIndex >= pages.length - 1;

        if (currentRenderTask) {
            try {
                currentRenderTask.cancel();
            } catch {
                // Ignore cancellation errors
            }
            currentRenderTask = null;
        }

        const myToken = ++renderToken;
        loadingEl.classList.remove('hidden');

        try {
            const page = await pdfDoc.getPage(item.pageNumber);
            if (myToken !== renderToken) return;

            const extraRotation = Number(item.rotation) || 0;
            const totalRotation = (((page.rotate || 0) + extraRotation) % 360 + 360) % 360;
            const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });

            const maxW = Math.max(320, window.innerWidth - 96);
            const maxH = Math.max(320, window.innerHeight * 0.82);
            const fitScale = Math.min(maxW / baseViewport.width, maxH / baseViewport.height);
            const cssScale = Math.min(2.2, Math.max(0.8, fitScale * 1.15));
            const dpr = Math.min(window.devicePixelRatio || 1, 2);

            const viewport = page.getViewport({ scale: cssScale * dpr, rotation: totalRotation });
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);

            currentRenderTask = page.render({
                canvasContext: canvas.getContext('2d'),
                viewport
            });

            await currentRenderTask.promise;
        } catch (err) {
            if (!err || err.name !== 'RenderingCancelledException') {
                console.error(err);
            }
        } finally {
            if (myToken === renderToken) {
                currentRenderTask = null;
                loadingEl.classList.add('hidden');
            }
        }
    }

    function goPrev() {
        if (currentIndex > 0) {
            currentIndex -= 1;
            renderCurrentPage();
        }
    }

    function goNext() {
        if (currentIndex < pages.length - 1) {
            currentIndex += 1;
            renderCurrentPage();
        }
    }

    function onKeyDown(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            close();
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            goPrev();
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            goNext();
        }
    }

    function close() {
        if (currentRenderTask) {
            try {
                currentRenderTask.cancel();
            } catch {
                // Ignore cancellation errors
            }
            currentRenderTask = null;
        }
        renderToken += 1;
        modal.classList.add('hidden');
        document.body.classList.remove('overflow-hidden');
        btnClose.removeEventListener('click', close);
        backdrop.removeEventListener('click', close);
        btnPrev.removeEventListener('click', goPrev);
        btnNext.removeEventListener('click', goNext);
        document.removeEventListener('keydown', onKeyDown);
        if (activeSession && activeSession.close === close) {
            activeSession = null;
        }
    }

    activeSession = { close };
    btnClose.addEventListener('click', close);
    backdrop.addEventListener('click', close);
    btnPrev.addEventListener('click', goPrev);
    btnNext.addEventListener('click', goNext);
    document.addEventListener('keydown', onKeyDown);

    document.body.classList.add('overflow-hidden');
    modal.classList.remove('hidden');
    renderCurrentPage();
}
