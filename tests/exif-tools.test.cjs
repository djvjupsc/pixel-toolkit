const test = require("node:test");
const assert = require("node:assert/strict");
require("../exif-tools.js");
const api = globalThis.PixelToolkitExif;
function tiffWithMake() {
  return Uint8Array.from([
    0x49,0x49,0x2a,0x00,0x08,0x00,0x00,0x00,
    0x01,0x00,
    0x0f,0x01,0x02,0x00,0x06,0x00,0x00,0x00,0x1a,0x00,0x00,0x00,
    0x00,0x00,0x00,0x00,
    0x41,0x63,0x6d,0x65,0x00,0x00
  ]);
}
function jpeg() {
  const t=tiffWithMake(), payload=Uint8Array.from([69,120,105,102,0,0,...t]);
  const len=payload.length+2;
  return Uint8Array.from([255,216,255,225,len>>8,len&255,...payload,255,217]);
}
function png() {
  const t=tiffWithMake(), chunk=Uint8Array.from([t.length>>>24,(t.length>>>16)&255,(t.length>>>8)&255,t.length&255,101,88,73,102,...t,0,0,0,0]);
  return Uint8Array.from([137,80,78,71,13,10,26,10,...chunk,0,0,0,0,73,69,78,68,0,0,0,0]);
}
function webp() {
  const t=tiffWithMake(), n=t.length+4, chunk=Uint8Array.from([69,88,73,70,n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255,69,120,105,102,...t]);
  const body=Uint8Array.from([87,69,66,80,...chunk]);
  return Uint8Array.from([82,73,70,70,body.length&255,(body.length>>>8)&255,(body.length>>>16)&255,(body.length>>>24)&255,...body]);
}
test("reads Make from JPEG EXIF",()=>assert.equal(api.inspect(jpeg().buffer,"image/jpeg").metadata["Camera Make"],"Acme"));
test("removes JPEG EXIF and verifies no tags remain",async()=>{const r=api.strip(jpeg().buffer,"image/jpeg");assert.equal(r.removed,1);assert.deepEqual(api.inspect(await r.blob.arrayBuffer(),"image/jpeg").metadata,{});});
test("removes PNG eXIf chunk",async()=>{const r=api.strip(png().buffer,"image/png");assert.equal(r.removed,1);assert.deepEqual(api.inspect(await r.blob.arrayBuffer(),"image/png").metadata,{});});
test("removes WebP EXIF chunk and fixes RIFF length",async()=>{const r=api.strip(webp().buffer,"image/webp");assert.equal(r.removed,1);const b=new Uint8Array(await r.blob.arrayBuffer());assert.equal(new DataView(b.buffer).getUint32(4,true),b.length-8);assert.deepEqual(api.inspect(b.buffer,"image/webp").metadata,{});});
test("rejects unsupported GIF without changing it",()=>assert.throws(()=>api.strip(Uint8Array.from([71,73,70,56,57,97]).buffer,"image/gif"),/Supported formats/));
