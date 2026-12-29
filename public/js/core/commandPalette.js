import { showView } from './navigation.js';
import { isOcrAvailable } from './utils.js';

function getCommands() {
    const isDark = document.documentElement.classList.contains('dark');
    const commands = [
        {
            id: 'home',
            title: 'Home',
            subtitle: 'All PDF tools',
            icon: 'blocks',
            keywords: 'home accueil start index',
            action: () => showView('home')
        },
        {
            id: 'scan',
            title: 'Scan Document',
            subtitle: 'Photo to aligned, cropped & enhanced PDF',
            icon: 'camera',
            keywords: 'scan numeriser camera photo crop recadrer align document',
            action: () => showView('scan')
        },
        {
            id: 'edit',
            title: 'Edit PDF',
            subtitle: 'Add text, whiteout, draw, highlight, shapes & images',
            icon: 'file-pen-line',
            keywords: 'edit editer modifier annotate annoter text texte draw dessiner highlight surligner whiteout blanc shape forme arrow fleche image',
            action: () => showView('edit')
        },
        {
            id: 'merge',
            title: 'Merge PDF',
            subtitle: 'Combine multiple PDFs into one',
            icon: 'copy-plus',
            keywords: 'merge fusionner combine join assembler',
            action: () => showView('merge')
        },
        {
            id: 'split',
            title: 'Split / Extract',
            subtitle: 'Extract specific pages or ranges',
            icon: 'scissors',
            keywords: 'split extract decouper extraire pages',
            action: () => showView('split')
        },
        {
            id: 'img2pdf',
            title: 'Images to PDF',
            subtitle: 'Convert JPG/PNG images to PDF',
            icon: 'images',
            keywords: 'images photo jpg png convert convertir',
            action: () => showView('img2pdf')
        },
        {
            id: 'organize',
            title: 'Organize PDF',
            subtitle: 'Reorder, rotate, or delete pages',
            icon: 'layout-grid',
            keywords: 'organize organiser rotate tourner trier supprimer delete',
            action: () => showView('organize')
        },
        {
            id: 'sign',
            title: 'Sign PDF',
            subtitle: 'Draw or upload a signature and date stamp',
            icon: 'pen-tool',
            keywords: 'sign signer signature paraphe date stamp tampon',
            action: () => showView('sign')
        },
        {
            id: 'pagenumbers',
            title: 'Page Numbers',
            subtitle: 'Add numbering to PDF pages',
            icon: 'hash',
            keywords: 'page numbers numerotation numeroter pagination footer header',
            action: () => showView('pagenumbers')
        },
        {
            id: 'compress',
            title: 'Compress PDF',
            subtitle: 'Reduce PDF file size',
            icon: 'minimize-2',
            keywords: 'compress compresser reduire size taille ghostscript',
            action: () => showView('compress')
        },
        {
            id: 'vault',
            title: 'Vault (Security)',
            subtitle: 'Lock or unlock PDF with password',
            icon: 'lock',
            keywords: 'vault lock unlock password securiser mot de passe coffre chiffrer',
            action: () => showView('vault')
        }
    ];

    if (isOcrAvailable()) {
        commands.push({
            id: 'ocr',
            title: 'OCR PDF',
            subtitle: 'Recognize text in scanned PDFs',
            icon: 'scan-text',
            keywords: 'ocr scan text texte reconnaissance tesseract',
            action: () => showView('ocr')
        });
    }

    commands.push({
        id: 'theme',
        title: isDark ? 'Switch to light mode' : 'Switch to dark mode',
        subtitle: 'Toggle interface appearance',
        icon: isDark ? 'sun' : 'moon',
        keywords: 'theme dark light sombre clair mode appearance',
        action: () => document.getElementById('btnThemeToggle')?.click()
    });

    return commands;
}

export function initCommandPalette() {
    const modal = document.getElementById('commandPaletteModal');
    const backdrop = document.getElementById('commandPaletteBackdrop');
    const input = document.getElementById('commandPaletteInput');
    const list = document.getElementById('commandPaletteList');
    const triggerBtn = document.getElementById('btnCommandPalette');

    if (!modal || !input || !list) return;

    let filtered = [];
    let activeIndex = 0;

    function isOpen() {
        return !modal.classList.contains('hidden');
    }

    function close() {
        modal.classList.add('hidden');
        input.value = '';
    }

    function execute(cmd) {
        if (!cmd) return;
        close();
        cmd.action();
    }

    function render() {
        list.textContent = '';

        if (filtered.length === 0) {
            const empty = document.createElement('li');
            empty.className = 'px-4 py-8 text-center text-sm text-gray-500 dark:text-neutral-400';
            empty.textContent = 'No matching commands.';
            list.appendChild(empty);
            return;
        }

        filtered.forEach((cmd, idx) => {
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            const isSelected = idx === activeIndex;
            btn.className = `w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition ${
                isSelected
                    ? 'bg-accent/10 dark:bg-accent/15 text-accent'
                    : 'text-gray-700 dark:text-neutral-200 hover:bg-gray-100 dark:hover:bg-carbon-800'
            }`;

            const iconWrap = document.createElement('div');
            iconWrap.className = isSelected
                ? 'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-accent/15 text-accent dark:bg-accent/20'
                : 'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-accent/[0.08] text-accent dark:bg-accent/15';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', cmd.icon);
            icon.className = 'w-4 h-4';
            iconWrap.appendChild(icon);

            const textWrap = document.createElement('div');
            textWrap.className = 'min-w-0 flex-1';

            const title = document.createElement('p');
            title.className = 'text-sm font-semibold truncate';
            title.textContent = cmd.title;

            const subtitle = document.createElement('p');
            subtitle.className = 'text-xs text-gray-500 dark:text-neutral-400 truncate';
            subtitle.textContent = cmd.subtitle;

            textWrap.appendChild(title);
            textWrap.appendChild(subtitle);
            btn.appendChild(iconWrap);
            btn.appendChild(textWrap);

            if (isSelected) {
                const enterIcon = document.createElement('i');
                enterIcon.setAttribute('data-lucide', 'corner-down-left');
                enterIcon.className = 'w-4 h-4 opacity-60 shrink-0';
                btn.appendChild(enterIcon);
            }

            btn.addEventListener('mouseenter', () => {
                if (activeIndex !== idx) {
                    activeIndex = idx;
                    render();
                }
            });
            btn.addEventListener('click', () => execute(cmd));

            li.appendChild(btn);
            list.appendChild(li);
        });

        lucide.createIcons();
    }

    function updateFilter() {
        const query = input.value.trim().toLowerCase();
        const all = getCommands();
        filtered = query
            ? all.filter((cmd) => `${cmd.title} ${cmd.subtitle} ${cmd.keywords}`.toLowerCase().includes(query))
            : all;
        activeIndex = 0;
        render();
    }

    function open() {
        modal.classList.remove('hidden');
        input.value = '';
        updateFilter();
        input.focus();
    }

    triggerBtn?.addEventListener('click', open);
    backdrop?.addEventListener('click', close);
    input.addEventListener('input', updateFilter);

    input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (filtered.length === 0) return;
            activeIndex = (activeIndex + 1) % filtered.length;
            render();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (filtered.length === 0) return;
            activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
            render();
        } else if (e.key === 'Enter') {
            e.preventDefault();
            execute(filtered[activeIndex]);
        }
    });

    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            if (isOpen()) close();
            else open();
        } else if (e.key === 'Escape' && isOpen()) {
            e.preventDefault();
            close();
        }
    });
}
