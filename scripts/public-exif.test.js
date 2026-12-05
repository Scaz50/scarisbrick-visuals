'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {sanitize,indexFromScan} = require('./public-exif');
test('only publishes relative filenames, day and display settings', () => {
  const rows = sanitize([{
    SourceFile:'C:\\Users\\person\\site\\images\\photo.jpg', ExifImageWidth:3000, ExifImageHeight:2000,
    Make:'NIKON', Model:'Z 8', LensModel:'Lens 24-70', ExposureTime:0.005, FNumber:8, FocalLength:42, ISO:64,
    DateTimeOriginal:'2026:11:10 06:45:15', GPSLatitude:53, LensSerialNumber:'private', Artist:'private',
    tags:[{name:'private'}], Directory:'C:/private', SubSecDateTimeOriginal:'private'
  },{SourceFile:'images/../secret.jpg'}]);
  assert.deepEqual(rows,[{SourceFile:'images/photo.jpg',ImageWidth:3000,ImageHeight:2000,Make:'NIKON',Model:'Z 8',LensModel:'Lens 24-70',FNumber:8,ExposureTime:0.005,ISO:64,FocalLength:42,DateTimeOriginal:'2026-11-10'}]);
});
test('a new import retains settings for web-only image fallbacks but never restores private fields',()=>{
  const current=[{SourceFile:'images/new photo.jpg', ImageWidth:2048}];
  const prior=[{SourceFile:'images/new photo.jpg', ImageWidth:7000, ISO:64, SerialNumber:'private'}];
  const manifest={'images/new%20photo.jpg':{source:'web-only'}};
  assert.deepEqual(indexFromScan(current,prior,manifest),[{SourceFile:'images/new photo.jpg',ImageWidth:2048,ISO:64}]);
  assert.deepEqual(indexFromScan(current,prior,{}),current);
});
