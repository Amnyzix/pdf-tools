const fs = require('fs');
const path = require('path');
const { copyFonts } = require('local-suite-ui/copy-fonts');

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

fs.mkdirSync(vendorDir, { recursive: true });

for (const asset of assets) {
    if (!fs.existsSync(asset.from)) {
        console.error(`Missing vendor asset: ${asset.from}`);
        process.exit(1);
    }
    fs.copyFileSync(asset.from, asset.to);
    console.log(`Copied ${path.relative(rootDir, asset.from)} -> ${path.relative(rootDir, asset.to)}`);
}

const copiedFonts = copyFonts(fontsDir);
for (const fontPath of copiedFonts) {
    console.log(`Copied font -> ${path.relative(rootDir, fontPath)}`);
}
