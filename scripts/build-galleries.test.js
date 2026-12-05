const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const baseIndex = '<!-- GALLERY_NAV_START --><!-- GALLERY_NAV_END -->\n' +
  '<!-- GALLERY_CARDS_START --><!-- GALLERY_CARDS_END -->';
const filename = 'Winnats Pass.jpg';
const staged = 'scotland-nov-26-loch-ard-test.jpg';
const variants = [768, 1280, 2048].map(width => ({
  width, src: `images/responsive/winnats-${width}.webp`
}));

function createFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-build-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, content) => {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
  };
  const json = (file, content, bom = false) =>
    write(file, (bom ? '\uFEFF' : '') + JSON.stringify(content));
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  for (const file of ['build-galleries.js', 'templates/gallery.html']) {
    write('scripts/' + file, fs.readFileSync(path.join(__dirname, file)));
  }
  write('index.html', baseIndex);
  for (const file of [filename, staged]) write('images/' + file, 'fixture photo');
  for (const { src } of variants) write(src, 'fixture WebP');
  json('data/tags/all-tags.json', {
    ['images/' + filename]: ['Peak District', 'Autumn Landscapes'],
    ['images/' + staged]: ['Scotland Nov 26']
  }, true);
  json('data/captions.json', {
    'peak-district-gallery.html': { ['images/' + filename]: 'Legacy Winnats caption' },
    ['images/' + filename.toLowerCase()]: 'Winnats & Mam Tor',
    'scotland-nov-26-gallery.html': { ['images/' + staged]: 'Loch Ard' }
  });
  json('data/gallery-meta.json', {
    'All Photos': { title: 'All Photos', slug: 'all-photos' },
    'Peak District': { cover: 'images/Winnats%20Pass.jpg' }
  });
  json('data/exif.json', [filename, staged].map(file => ({
    SourceFile: (file === staged ? 'images/' : 'C:/repository/images/') + file,
    ImageWidth: 5000, ImageHeight: 2600,
    DateTimeOriginal: '2026:11:11 08:02:00'
  })), true);
  json('data/responsive-images.json', {
    'images/Winnats%20Pass.jpg': { gridWidths: [768, 1280], variants }
  });
  const build = () => spawnSync(process.execPath, [path.join(root, 'scripts/build-galleries.js')], {
    cwd: root, encoding: 'utf8'
  });
  return { root, build, read };
}

test('A rebuild retains responsive variants in every gallery and preserves import metadata', t => {
  const { build, read } = createFixture(t);
  const r = build();
  assert.equal(r.status, 0, r.stderr);
  const files = ['peak-district-gallery.html', 'all-photos-gallery.html', 'autumn-landscapes-gallery.html'];
  for (const file of files) {
    const markup = read(file);
    assert.match(markup, /src="images\/Winnats%20Pass\.jpg" srcset="images\/responsive\/winnats-768\.webp 768w, images\/responsive\/winnats-1280\.webp 1280w"/);
    assert.match(markup, /data-view-srcset="[^"]*winnats-2048\.webp 2048w"/);
    assert.match(markup, /alt="Winnats &amp; Mam Tor"/);
    assert.match(markup, /width="5000" height="2600"/);
  }
  assert.match(read('index.html'), /data-images="[^"]*images\/responsive\/winnats-768\.webp/);
  assert.match(read('index.html'), /src="images\/responsive\/winnats-768\.webp" alt="Peak District preview"/);
  const newAlbum = read('scotland-nov-26-gallery.html');
  assert.match(newAlbum, /alt="Loch Ard"/);
  assert.doesNotMatch(newAlbum, /srcset=/);
  const records = JSON.parse(read('data/images.json'));
  assert(records.some(item => item.src === 'images/Winnats%20Pass.jpg' && item.caption === 'Winnats & Mam Tor'));
  assert(records.some(item => item.src === 'images/' + staged && item.tags.includes('Scotland Nov 26')));
  const previous = ['index.html', ...files].map(read);
  assert.equal(build().status, 0);
  assert.deepEqual(['index.html', ...files].map(read), previous);
});

test('Missing responsive copy stops the rebuild before overwriting galleries', t => {
  const { root, build, read } = createFixture(t);
  fs.unlinkSync(path.join(root, variants[0].src));
  const r = build();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Missing or invalid WebP variant/);
  assert.equal(read('index.html'), baseIndex);
  assert(!fs.existsSync(path.join(root, 'data/images.json')));
});

test('Without a responsive manifest, the builder still supports ordinary JPEG-only checkouts', t => {
  const { root, build, read } = createFixture(t);
  fs.unlinkSync(path.join(root, 'data/responsive-images.json'));
  const r = build();
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(read('all-photos-gallery.html'), /srcset=/);
});

test('Latest Uploads uses persisted addition order, caps at 50 and does not move edited photos', t => {
  const {root, build, read}=createFixture(t);
  const save=(f,x)=>fs.writeFileSync(path.join(root,f), JSON.stringify(x));
  const paths=Array.from({length:52},(_,i)=>'images/archive-'+String(i).padStart(2,'0')+'.jpg');
  const pic='images/new-old-capture.jpg';
  const use=all=>{all.forEach(f=>fs.writeFileSync(path.join(root,f),'fixture'));
    save('data/exif.json', all.map(f=>({SourceFile:f,DateTimeOriginal:f===pic?'2001-11-11':'2026-11-11'})));};
  save('data/upload-order.json',paths);
  use(paths);
  assert.equal(build().status,0);
  const imgs=()=>Array.from(read('latest-uploads-gallery.html').matchAll(/<img src="([^"]+)"/g),x=>x[1]);
  assert.deepEqual(imgs(),paths.slice(2).reverse());
  use([...paths].reverse().concat(pic));
  assert.equal(build().status,0);
  assert.deepEqual(imgs(),[pic,...paths.slice(3).reverse()]);
  assert.deepEqual(JSON.parse(read('data/upload-order.json')),[...paths,pic]);
  save('data/captions.json',{[paths[0]]:'An edited caption'});
  assert.equal(build().status,0);
  assert.deepEqual(imgs(),[pic,...paths.slice(3).reverse()]);
  assert.match(read('index.html'),/href="latest-uploads-gallery.html"/);
});
