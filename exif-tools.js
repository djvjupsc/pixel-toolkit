/* PixelToolkit EXIF parser and metadata-block remover.
 * Supports JPEG APP1/Exif, PNG eXIf, and WebP EXIF chunks.
 * It edits only metadata containers; image payloads are copied byte-for-byte.
 */
(function (root) {
  "use strict";
  const TAGS = {
    0x010f:"Camera Make",0x0110:"Camera Model",0x0132:"Date Modified",
    0x9003:"Date Taken",0x9004:"Date Digitized",0x0131:"Software",
    0x829a:"Exposure Time",0x829d:"F-Number",0x8827:"ISO",
    0x920a:"Focal Length",0xa002:"Image Width",0xa003:"Image Height"
  };
  const GPS = {1:"GPS Latitude Ref",2:"GPS Latitude",3:"GPS Longitude Ref",4:"GPS Longitude",5:"GPS Altitude Ref",6:"GPS Altitude",7:"GPS Time",16:"GPS Direction Ref",17:"GPS Direction"};
  const u16=(v,o,le)=>le?v.getUint16(o,true):v.getUint16(o,false);
  const u32=(v,o,le)=>le?v.getUint32(o,true):v.getUint32(o,false);
  function parseTiff(bytes) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(bytes.length<8) throw Error("EXIF TIFF header is incomplete");
    const le=bytes[0]===0x49&&bytes[1]===0x49;
    if(!le&&!(bytes[0]===0x4d&&bytes[1]===0x4d)) throw Error("Invalid EXIF byte order");
    if(u16(view,2,le)!==42) throw Error("Invalid EXIF TIFF marker");
    const base=0, out={};
    const typeSize={1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8};
    function readValue(type,count,offset) {
      const size=typeSize[type]; if(!size||count>100000) return null;
      const total=size*count, start=total<=4?offset:base+offset;
      if(start<0||start+total>bytes.length) return null;
      const vals=[];
      for(let i=0;i<count;i++){
        const p=start+i*size;
        if(type===2){let end=p;while(end<start+total&&bytes[end]!==0)end++;vals.push(new TextDecoder().decode(bytes.subarray(p,end)));}
        else if(type===3) vals.push(u16(view,p,le));
        else if(type===4||type===9) vals.push(type===9?(le?view.getInt32(p,true):view.getInt32(p,false)):u32(view,p,le));
        else if(type===5||type===10){const n=u32(view,p,le),d=u32(view,p+4,le);vals.push(d?n/d:null);}
        else vals.push(bytes[p]);
      }
      return count===1?vals[0]:vals;
    }
    function ifd(offset,kind,depth) {
      if(depth>3||offset<8||offset+2>bytes.length)return;
      const count=u16(view,offset,le);if(count>2048||offset+2+count*12+4>bytes.length)return;
      for(let i=0;i<count;i++){
        const p=offset+2+i*12,tag=u16(view,p,le),type=u16(view,p+2,le),n=u32(view,p+4,le);
        const value=readValue(type,n,p+8);if(value===null)continue;
        const name=kind==="gps"?(GPS[tag]||"GPS Tag "+tag):(TAGS[tag]||"EXIF Tag 0x"+tag.toString(16));
        if(TAGS[tag]||kind==="gps")out[name]=value;
        if(kind==="ifd0"&&tag===0x8769&&Number.isInteger(value))ifd(value,"exif",depth+1);
        if(kind==="ifd0"&&tag===0x8825&&Number.isInteger(value))ifd(value,"gps",depth+1);
      }
    }
    ifd(u32(view,4,le),"ifd0",0);
    return out;
  }
  function jpegExif(bytes) {
    if(bytes.length<4||bytes[0]!==255||bytes[1]!==216)throw Error("Not a JPEG file");
    let p=2;
    while(p+4<=bytes.length&&bytes[p]===255){
      while(bytes[p]===255)p++;
      const marker=bytes[p++];if(marker===0xda||marker===0xd9)break;
      if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue;
      const len=(bytes[p]<<8)|bytes[p+1];if(len<2||p+len>bytes.length)break;
      if(marker===0xe1&&len>=8&&bytes[p+2]===0x45&&bytes[p+3]===0x78&&bytes[p+4]===0x69&&bytes[p+5]===0x66&&bytes[p+6]===0&&bytes[p+7]===0)
        return parseTiff(bytes.subarray(p+8,p+len));
      p+=len;
    }
    return {};
  }
  function pngExif(bytes) {
    const sig=[137,80,78,71,13,10,26,10];if(bytes.length<8||sig.some((v,i)=>bytes[i]!==v))throw Error("Not a PNG file");
    let p=8;
    while(p+12<=bytes.length){const n=(bytes[p]*0x1000000)+(bytes[p+1]<<16)+(bytes[p+2]<<8)+bytes[p+3];if(n>bytes.length-p-12)break;
      const type=String.fromCharCode(...bytes.subarray(p+4,p+8));
      if(type==="eXIf")return parseTiff(bytes.subarray(p+8,p+8+n));
      p+=12+n;if(type==="IEND")break;
    }return {};
  }
  function webpExif(bytes) {
    if(bytes.length<12||String.fromCharCode(...bytes.subarray(0,4))!=="RIFF"||String.fromCharCode(...bytes.subarray(8,12))!=="WEBP")throw Error("Not a WebP file");
    let p=12;
    while(p+8<=bytes.length){const type=String.fromCharCode(...bytes.subarray(p,p+4)),n=bytes[p+4]|(bytes[p+5]<<8)|(bytes[p+6]<<16)|(bytes[p+7]<<24);if(n<0||p+8+n>bytes.length)break;
      if(type==="EXIF"){let data=bytes.subarray(p+8,p+8+n);if(data[0]===0x45&&data[1]===0x78&&data[2]===0x69&&data[3]===0x66)data=data.subarray(4);return parseTiff(data);}
      p+=8+n+(n&1);
    }return {};
  }
  function inspect(buffer,type) {
    const b=new Uint8Array(buffer),mime=(type||"").toLowerCase();
    if(mime==="image/jpeg"||mime==="image/jpg"||(b[0]===255&&b[1]===216))return {format:"JPEG",metadata:jpegExif(b)};
    if(mime==="image/png"||(b[0]===137&&b[1]===80))return {format:"PNG",metadata:pngExif(b)};
    if(mime==="image/webp"||(String.fromCharCode(...b.subarray(0,4))==="RIFF"&&String.fromCharCode(...b.subarray(8,12))==="WEBP"))return {format:"WebP",metadata:webpExif(b)};
    throw Error("Supported formats: JPEG, PNG and WebP. GIF, HEIC/HEIF, AVIF and other formats are not modified.");
  }
  function strip(buffer,type) {
    const b=new Uint8Array(buffer),info=inspect(buffer,type),parts=[];
    if(info.format==="JPEG"){
      parts.push(b.subarray(0,2));let p=2,removed=0;
      while(p+4<=b.length&&b[p]===255){
        const start=p;while(b[p]===255)p++;const marker=b[p++];
        if(marker===0xda||marker===0xd9){parts.push(b.subarray(start));p=b.length;break;}
        if(marker===0x01||(marker>=0xd0&&marker<=0xd7)){parts.push(b.subarray(start,p));continue;}
        const len=(b[p]<<8)|b[p+1];if(len<2||p+len>b.length)throw Error("Malformed JPEG segment; original file was not changed");
        const end=p+len,exif=marker===0xe1&&len>=8&&b[p+2]===69&&b[p+3]===120&&b[p+4]===105&&b[p+5]===102&&b[p+6]===0&&b[p+7]===0;
        if(exif)removed++;else parts.push(b.subarray(start,end));p=end;
      }
      if(p<b.length)parts.push(b.subarray(p));
      if(!removed)return {blob:new Blob([buffer],{type:"image/jpeg"}),removed:0,format:"JPEG"};
      return {blob:new Blob(parts,{type:"image/jpeg"}),removed,format:"JPEG"};
    }
    if(info.format==="PNG"){
      const sig=b.subarray(0,8);parts.push(sig);let p=8,removed=0;
      while(p+12<=b.length){const n=(b[p]*0x1000000)+(b[p+1]<<16)+(b[p+2]<<8)+b[p+3];if(n>b.length-p-12)throw Error("Malformed PNG chunk; original file was not changed");
        const t=String.fromCharCode(...b.subarray(p+4,p+8)),end=p+12+n;if(t==="eXIf")removed++;else parts.push(b.subarray(p,end));p=end;if(t==="IEND")break;
      }
      if(p<b.length)parts.push(b.subarray(p));
      return {blob:new Blob(parts,{type:"image/png"}),removed,format:"PNG"};
    }
    // WebP RIFF size must be recalculated after removing EXIF chunks.
    parts.push(b.subarray(0,12));let p=12,removed=0;
    while(p+8<=b.length){const n=b[p+4]|(b[p+5]<<8)|(b[p+6]<<16)|(b[p+7]<<24),end=p+8+n+(n&1);if(n<0||end>b.length)throw Error("Malformed WebP chunk; original file was not changed");
      const t=String.fromCharCode(...b.subarray(p,p+4));if(t==="EXIF")removed++;else parts.push(b.subarray(p,end));p=end;
    }
    if(p<b.length)parts.push(b.subarray(p));
    const merged=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const part of parts){merged.set(part,at);at+=part.length;}
    const size=merged.length-8;merged[4]=size&255;merged[5]=(size>>>8)&255;merged[6]=(size>>>16)&255;merged[7]=(size>>>24)&255;
    return {blob:new Blob([merged],{type:"image/webp"}),removed,format:"WebP"};
  }
  root.PixelToolkitExif={inspect,strip};
})(typeof window!=="undefined"?window:globalThis);
