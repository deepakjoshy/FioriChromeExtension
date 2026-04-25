/**
 * build-zip.js
 * Packages the extension into a distributable .zip for Chrome Web Store upload.
 *
 * Usage:  node scripts/build-zip.js
 *
 * Reads version from manifest.json and outputs:
 *   dist/fiori-tools-extension-<version>.zip
 */

const fs = require('fs');
const path = require('path');
const archiver = require('archiver');

const ROOT = path.resolve(__dirname, '..');
const raw = fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8').replace(/^\uFEFF/, '');
const manifest = JSON.parse(raw);
const version = manifest.version || '0.0.0';

const DIST = path.join(ROOT, 'dist');
if (!fs.existsSync(DIST)) {
  fs.mkdirSync(DIST, { recursive: true });
}

const outPath = path.join(DIST, `fiori-tools-extension-${version}.zip`);
const output = fs.createWriteStream(outPath);
const archive = archiver('zip', { zlib: { level: 9 } });

output.on('close', function () {
  const sizeKB = (archive.pointer() / 1024).toFixed(1);
  console.log(`Built: ${path.relative(ROOT, outPath)} (${sizeKB} KB)`);
});

archive.on('error', function (err) {
  throw err;
});

archive.pipe(output);

// Files and directories to include
const include = [
  'manifest.json',
  'index.html',
  'settings.json',
  'service-worker.js',
  'css/',
  'script/',
  'icon.png',
  'icon48.png',
];

include.forEach(function (entry) {
  const fullPath = path.join(ROOT, entry);
  if (!fs.existsSync(fullPath)) {
    console.warn(`  Skipping missing: ${entry}`);
    return;
  }
  const stat = fs.statSync(fullPath);
  if (stat.isDirectory()) {
    archive.directory(fullPath, entry, (data) => {
      // Exclude test directories and files from the extension package
      if (data.name.includes('__tests__')) return false;
      return data;
    });
  } else {
    archive.file(fullPath, { name: entry });
  }
});

archive.finalize();
