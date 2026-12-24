export async function isHeic(blob){
  return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(new TextDecoder().decode(await blob.slice(4,12).arrayBuffer()))
}
let loading
async function load(){
  const base=new URL('../vendor/libheif/',import.meta.url)
  const script=document.createElement('script')
  script.src=base+'libheif.js'
  const ready=new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=reject})
  document.head.append(script)
  const [wasmBinary]=await Promise.all([fetch(base+'libheif.wasm').then(r=>r.arrayBuffer()),ready])
  return window.libheif({wasmBinary})
}
export async function readHeic(blob){
  const lib=await (loading??=load().catch(e=>{loading=null;throw e}))
  const decoder=new lib.HeifDecoder()
  const images=decoder.decode(new Uint8Array(await blob.arrayBuffer()))
  try{
    const img=images.find(i=>i.is_primary())||images[0]
    if(!img)throw Error('decode')
    const canvas=Object.assign(document.createElement('canvas'),{width:img.get_width(),height:img.get_height()})
    const pixels=await new Promise(resolve=>img.display(new ImageData(canvas.width,canvas.height),resolve))
    if(!pixels)throw Error('decode')
    canvas.getContext('2d').putImageData(pixels,0,0)
    return canvas
  }finally{
    images.forEach(i=>i.free())
    if(decoder.decoder)lib.heif_context_free(decoder.decoder)
  }
}
