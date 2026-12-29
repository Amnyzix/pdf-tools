const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const vendorDir = path.join(rootDir, 'public', 'vendor');
const fontsDir = path.join(rootDir, 'public', 'css', 'fonts');

const assets = [
    {
        from: path.join(rootDir, 'node_modules', 'pdf-lib', 'dist', 'pdf-lib.min.js'),
        to: path.join(vendorDir, 'pdf-lib.min.js')
    },
    {
        from: path.join(rootDir, 'node_modules', 'sortablejs', 'Sortable.min.js'),
        to: path.join(vendorDir, 'Sortable.min.js')
    },
    {
        from: path.join(rootDir, 'node_modules', 'lucide', 'dist', 'umd', 'lucide.min.js'),
        to: path.join(vendorDir, 'lucide.min.js')
    },
    {
        from: path.join(rootDir, 'node_modules', 'pdfjs-dist', 'build', 'pdf.min.js'),
        to: path.join(vendorDir, 'pdf.min.js')
    },
    {
        from: path.join(rootDir, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.js'),
        to: path.join(vendorDir, 'pdf.worker.min.js')
    }
];

const fonts = [
    {
        from: path.join(rootDir, 'node_modules', '@fontsource-variable', 'newsreader', 'files', 'newsreader-latin-opsz-normal.woff2'),
        to: path.join(fontsDir, 'newsreader-latin-opsz-normal.woff2')
    },
    {
        from: path.join(rootDir, 'node_modules', '@fontsource-variable', 'dm-sans', 'files', 'dm-sans-latin-opsz-normal.woff2'),
        to: path.join(fontsDir, 'dm-sans-latin-opsz-normal.woff2')
    },
    {
        from: path.join(rootDir, 'node_modules', '@fontsource-variable', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-wght-normal.woff2'),
        to: path.join(fontsDir, 'jetbrains-mono-latin-wght-normal.woff2')
    }
];

fs.mkdirSync(vendorDir, { recursive: true });
fs.rmSync(fontsDir, { recursive: true, force: true });
fs.mkdirSync(fontsDir, { recursive: true });

for (const asset of [...assets, ...fonts]) {
    if (!fs.existsSync(asset.from)) {
        console.error(`Missing vendor asset: ${asset.from}`);
        process.exit(1);
    }
    fs.copyFileSync(asset.from, asset.to);
    console.log(`Copied ${path.relative(rootDir, asset.from)} -> ${path.relative(rootDir, asset.to)}`);
}
