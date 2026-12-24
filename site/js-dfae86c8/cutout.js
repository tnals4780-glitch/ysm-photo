const scenes=new URL('../assets/scenes/',import.meta.url)
export const SCENES=[
  {id:'',name:'원래대로'},{id:'blur',name:'흐리게'},
  ...[['hearth','벽난로'],['village','눈 마을'],['forest','전나무 숲'],['lights','불빛'],['shop','선물 가게'],['aurora','오로라']]
    .map(([id,name])=>({id,name,src:scenes+id+'.webp',thumb:scenes+id+'-s.webp'})),
  {id:'cran',name:'크랜베리',color:'#A3182F'},
  {id:'pine',name:'솔잎',color:'#1F4B3F'},
  {id:'cream',name:'크림',color:'#F1E6D2'},
  {id:'frost',name:'서리',color:'#BFD9DA'}
]

let loading
export function loadCutter(){
  return loading??=init().catch(e=>{loading=null;throw e})
}

async function init(){
  const base=new URL('../vendor/mediapipe/',import.meta.url).href
  const {FilesetResolver,ImageSegmenter}=await import(base+'vision_bundle.mjs')
  const files=await FilesetResolver.forVisionTasks(base.slice(0,-1))
  async function read(url){
    const r=await fetch(url)
    if(!r.ok)throw Error('배경 모델을 받지 못했어요. 다시 시도해 주세요.')
    return r.blob()
  }
  const [model,wasm]=await Promise.all([read(base+'selfie_segmenter.tflite'),read(files.wasmBinaryPath)])
  const url=URL.createObjectURL(wasm)
  try{
    const detector=await ImageSegmenter.createFromOptions({...files,wasmBinaryPath:url},{
      baseOptions:{modelAssetBuffer:new Uint8Array(await model.arrayBuffer()),delegate:'CPU'},
      runningMode:'IMAGE',outputConfidenceMasks:true
    })
    return src=>{
      const k=Math.min(1,512/Math.max(src.width,src.height))
      const w=Math.max(1,Math.round(src.width*k)),h=Math.max(1,Math.round(src.height*k))
      const ctx=resize(guide,w,h)
      ctx.drawImage(src,0,0,w,h)
      const result=detector.segment(guide)
      try{
        const mask=result.confidenceMasks[0]
        return refine(ctx,w,h,mask.getAsFloat32Array(),mask.width,mask.height)
      }finally{result.close()}
    }
  }finally{URL.revokeObjectURL(url)}
}

const canvas=()=>document.createElement('canvas')
const guide=canvas(),layer=canvas(),tiny=canvas()
function resize(c,w,h){
  if(c.width!==w)c.width=w
  if(c.height!==h)c.height=h
  return c.getContext('2d',{willReadFrequently:c!==layer})
}

// 누적합으로 각 점 주변 13×13 영역의 평균을 구한다.
function refine(ctx,w,h,mask,mw,mh){
  const image=ctx.getImageData(0,0,w,h),data=image.data
  const n=w*h,stride=w+1,sum=new Float64Array(stride*(h+1))
  function mean(values){
    for(let y=0,i=0;y<h;y++){
      let row=0
      for(let x=0;x<w;x++,i++){
        row+=values[i]
        sum[i+y+stride+1]=sum[i+y+1]+row
      }
    }
    for(let y=0,i=0;y<h;y++){
      const top=Math.max(0,y-6)*stride,bottom=Math.min(h,y+7)*stride
      for(let x=0;x<w;x++,i++){
        const l=Math.max(0,x-6),r=Math.min(w,x+7)
        values[i]=(sum[bottom+r]-sum[top+r]-sum[bottom+l]+sum[top+l])*stride/((bottom-top)*(r-l))
      }
    }
  }
  const lum=new Float32Array(n),p=new Float32Array(n),a=new Float32Array(n),b=new Float32Array(n)
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    const v=lum[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])/1020
    p[i]=mask[Math.floor((y+.5)*mh/h)*mw+Math.floor((x+.5)*mw/w)]
    a[i]=v*p[i]
    b[i]=v*v
  }
  // 밝기와 인물 확률의 국소 선형 관계로 머리카락과 옷의 경계를 복원한다.
  const m=lum.slice()
  mean(m);mean(p);mean(a);mean(b)
  for(let i=0;i<n;i++){
    a[i]=(a[i]-m[i]*p[i])/(b[i]-m[i]*m[i]+.002)
    b[i]=p[i]-a[i]*m[i]
  }
  mean(a);mean(b)
  let area=0
  for(let i=0;i<n;i++){
    const t=Math.min(1,Math.max(0,(a[i]*lum[i]+b[i]-.36)/.49))
    data[4*i+3]=255*t*t*(3-2*t)
    area+=data[4*i+3]
  }
  if(area<255*n*.01)return null
  const out=canvas()
  resize(out,w,h).putImageData(image,0,0)
  return out
}

function blurred(ctx,w,h,src,mask){
  const k=32/Math.max(w,h)
  const g=resize(tiny,Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k)))
  const {width,height}=tiny
  const bg=resize(guide,mask.width,mask.height)
  bg.drawImage(src,0,0,guide.width,guide.height)
  bg.globalCompositeOperation='destination-out'
  bg.drawImage(mask,0,0)
  bg.globalCompositeOperation='source-over'
  g.clearRect(0,0,width,height)
  g.imageSmoothingQuality='high'
  g.drawImage(guide,0,0,width,height)
  // getImageData는 알파로 나눈 색을 돌려준다. 비어 있는 안쪽은 인접 배경색으로 채운다.
  const image=g.getImageData(0,0,width,height),d=image.data
  const queue=[]
  for(let i=0;i<d.length;i+=4)if(d[i+3]>215)queue.push(i)
  if(!queue.length)return ctx.drawImage(src,0,0,w,h)
  for(let j=0;j<queue.length;j++){
    const i=queue[j]
    d[i+3]=255
    for(const next of [i-4,i+4,i-width*4,i+width*4]){
      if(d[next+3]<=215&&Math.abs(next/4%width-i/4%width)<=1){
        d.set(d.subarray(i,i+4),next)
        queue.push(next)
      }
    }
  }
  g.putImageData(image,0,0)
  ctx.drawImage(tiny,0,0,w,h)
}

export function drawScene(ctx,w,h,src,mask,id,art){
  if(!mask||!id)return ctx.drawImage(src,0,0,w,h)
  const g=resize(layer,w,h)
  g.globalCompositeOperation='copy'
  g.drawImage(src,0,0,w,h)
  g.globalCompositeOperation='destination-in'
  g.drawImage(mask,0,0,w,h)
  g.globalCompositeOperation='source-over'
  ctx.save()
  if(id==='blur')blurred(ctx,w,h,src,mask)
  else if(art?.width){
    const k=Math.max(w/art.width,h/art.height)
    const sw=w/k,sh=h/k
    ctx.drawImage(art,(art.width-sw)/2,(art.height-sh)/2,sw,sh,0,0,w,h)
  }else{
    ctx.fillStyle=SCENES.find(s=>s.id===id)?.color||'#D0C3B4'
    ctx.fillRect(0,0,w,h)
    const shade=ctx.createRadialGradient(w/2,h*.42,0,w/2,h*.42,Math.hypot(w,h)*.57)
    shade.addColorStop(0,'#ffffff21')
    shade.addColorStop(1,'#00000016')
    ctx.fillStyle=shade
    ctx.fillRect(0,0,w,h)
  }
  ctx.drawImage(layer,0,0)
  ctx.restore()
}
