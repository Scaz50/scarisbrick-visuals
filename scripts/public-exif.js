'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function imagePath(value) {
  if (typeof value !== 'string') return '';
  const slashed = value.replace(/\\/g, '/');
  const marker = slashed.toLowerCase().lastIndexOf('/images/');
  const relative = marker >= 0 ? slashed.slice(marker + 1) : slashed;
  return relative.startsWith('images/') && !/[\x00-\x1f<>:"|?*]/.test(relative) &&
    relative.split('/').every(part => part && part !== '.' && part !== '..') &&
    /\.(?:jpe?g|png)$/i.test(relative) ? relative : '';
}
const textFields = ['Make', 'Model', 'LensModel', 'LensID'];
const numericFields = ['FNumber', 'ExposureTime', 'ISO', 'FocalLength'];
const firstPositive = (...values) => values.map(v => typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN).find(v => Number.isFinite(v) && v > 0);
function publicRecord(entry) {
  if (!entry || entry.Error) return null;
  const SourceFile = imagePath(entry.SourceFile);
  if (!SourceFile) return null;
  const output = { SourceFile };
  const w = firstPositive(entry.ImageWidth, entry.ExifImageWidth, entry.SourceImageWidth);
  const h = firstPositive(entry.ImageHeight, entry.ExifImageHeight, entry.SourceImageHeight);
  if (Number.isSafeInteger(w)) output.ImageWidth = w;
  if (Number.isSafeInteger(h)) output.ImageHeight = h;
  for (const key of textFields) {
    const value = key === 'LensID' && typeof entry[key] === 'number' && Number.isFinite(entry[key]) ? String(entry[key]) : entry[key];
    if (typeof value === 'string' && value.trim() && value.length <= 160 && !/[\x00-\x1f<>\\]/.test(value)) output[key] = value.trim();
  }
  for (const key of numericFields) {
    const value = firstPositive(entry[key]);
    if (value !== undefined) output[key] = value;
  }
  const date = [entry.DateTimeOriginal, entry.CreateDate].map(v =>
    typeof v === 'string' ? /^(\d{4})[:-](\d{2})[:-](\d{2})(?:$|[T ])/.exec(v) : null).find(Boolean);
  if (date) output.DateTimeOriginal = date.slice(1, 4).join('-');
  return output;
}
function sanitize(list) {
  if (!Array.isArray(list)) throw new Error('Expected a list of image records.');
  const result = list.map(publicRecord).filter(Boolean);
  const keys = new Set(result.map(x => x.SourceFile.toLowerCase()));
  if (keys.size !== result.length) throw new Error('Duplicate source image paths.');
  return result;
}
const readJson = filename => JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
function indexFromScan(current, prior, responsive) {
  const ready = sanitize(current);
  // New web-only fallbacks deliberately have no embedded capture EXIF.
  // Preserve their previous public settings if a later scan finds only pixels.
  const webOnly = new Set(Object.entries(responsive).filter(([, v]) => v?.source === 'web-only')
    .map(([name]) => decodeURIComponent(name).toLowerCase()));
  const before = new Map(sanitize(prior).map(x => [x.SourceFile.toLowerCase(), x]));
  return ready.map(record => {
    const key = record.SourceFile.toLowerCase();
    return webOnly.has(key) ? { ...before.get(key), ...record } : record;
  });
}
if (require.main === module) {
  const root = path.join(__dirname, '..');
  const dest = path.join(root, 'data', 'exif.json');
  const manifest = path.join(root, 'data', 'responsive-images.json');
  const [mode, value] = process.argv.slice(2);
  let scan;
  if (mode === '--scan' && value) {
    const flags = ['-SourceFile','-ImageWidth','-ImageHeight','-ExifImageWidth','-ExifImageHeight','-SourceImageWidth','-SourceImageHeight',
      ...textFields.map(x => '-'+x), ...numericFields.map(x => '-'+x), '-DateTimeOriginal','-CreateDate'];
    scan = JSON.parse(execFileSync(value, ['-json','-n','-r','-ext','jpg','-ext','jpeg','-ext','png', ...flags, 'images'],
      { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
  } else if (mode === '--stdin') {
    scan = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
  } else {
    throw new Error('Use --scan with the ExifTool path, or --stdin.');
  }
  const result = indexFromScan(scan, fs.existsSync(dest) ? readJson(dest) : [], fs.existsSync(manifest) ? readJson(manifest) : {});
  if (!result.length) throw new Error('No valid photo records; retained the previous index.');
  fs.mkdirSync(path.dirname(dest), {recursive:true});
  const temp = dest + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(result, null, 2)+'\n');
  fs.renameSync(temp, dest);
  console.log('Wrote '+result.length+' public photo records.');
}
module.exports = { imagePath, publicRecord, sanitize, indexFromScan };
