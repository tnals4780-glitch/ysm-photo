const base = new URL('../vendor/mediapipe/', import.meta.url).href
const listeners = new Set()
let loading, progress = 0

export function loadFaces(onProgress) {
  if (onProgress) {
    onProgress(progress)
    if (progress < 1) listeners.add(onProgress)
  }
  return loading ??= init().catch(error => {
    loading = null
    progress = 0
    throw error
  }).finally(() => listeners.clear())
}

async function init() {
  const { FaceLandmarker, FilesetResolver } = await import(base + 'vision_bundle.mjs')
  const files = await FilesetResolver.forVisionTasks(base.slice(0,-1))
  const ratios = [0,0]
  function report(n) {
    progress = n
    listeners.forEach(fn => fn(n))
  }
  async function read(url,i) {
    const response = await fetch(url)
    if (!response.ok) throw Error('모델 파일을 받지 못했어요. 다시 시도해 주세요.')
    const size = Number(response.headers.get('content-length'))
    const reader = response.body.getReader(), chunks = []
    let total = 0
    while (true) {
      const {done,value} = await reader.read()
      if (done) break
      chunks.push(value)
      total += value.length
      ratios[i] = size ? Math.min(1,total/size) : 0
      report(.47*(ratios[0]+ratios[1]))
    }
    return new Blob(chunks,{type:i?'application/wasm':'application/octet-stream'})
  }
  const [model,wasm] = await Promise.all([read(base+'face_landmarker.task',0),read(files.wasmBinaryPath,1)])
  const cpu = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (/Mac/.test(navigator.platform) && navigator.maxTouchPoints>1) ||
    (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent))
  async function create(video,delegate=cpu?'CPU':'GPU') {
    const url = URL.createObjectURL(wasm)
    try {
      return await FaceLandmarker.createFromOptions({...files,wasmBinaryPath:url},{
        baseOptions:{modelAssetBuffer:new Uint8Array(await model.arrayBuffer()),delegate},
        ...(delegate==='GPU'?{canvas:document.createElement('canvas')}:{}),
        runningMode:video?'VIDEO':'IMAGE', numFaces:video?4:6,
        minFaceDetectionConfidence:.5,minFacePresenceConfidence:.5,minTrackingConfidence:.5,
        outputFaceBlendshapes:false,outputFacialTransformationMatrixes:false
      })
    } catch (error) {
      if (delegate==='GPU') return create(video,'CPU')
      throw error
    } finally { URL.revokeObjectURL(url) }
  }
  const video = await create(true)
  let photo, last = -1, previous = []
  report(1)
  return {
    live(source,time) {
      last = Math.max(last+1,Math.round(Number.isFinite(time)?time:performance.now()))
      previous = faces(video.detectForVideo(source,last),source,previous.slice())
      return previous
    },
    async still(canvas) {
      const detector = await (photo ??= create(false).catch(e=>{photo=null;throw e}))
      return faces(detector.detect(canvas),canvas,[])
    }
  }
}

function faces(result,source,previous) {
  const aspect = (source.videoHeight||source.height)/(source.videoWidth||source.width)
  return result.faceLandmarks.map(points=>{
    const pts = new Float32Array(points.length*2)
    points.forEach(({x,y},i)=>{pts[i*2]=x;pts[i*2+1]=y})
    const dist = (a,b)=>Math.hypot(pts[a*2]-pts[b*2],aspect*(pts[a*2+1]-pts[b*2+1]))
    let nearest = -1, delta = .35
    previous.forEach(({pts:p,w},i)=>{
      const d = Math.hypot(pts[336]-p[336],aspect*(pts[337]-p[337]))/w
      if (d<delta) {nearest=i;delta=d}
    })
    if (nearest>=0) {
      const old = previous.splice(nearest,1)[0]
      for(let i=0;i<pts.length;i+=2) {
        const dx=pts[i]-old.pts[i], dy=pts[i+1]-old.pts[i+1]
        const keep=Math.max(0,.7-14*Math.max(delta,Math.hypot(dx,dy*aspect)/old.w))
        pts[i]-=keep*dx
        pts[i+1]-=keep*dy
      }
    }
    const l=dist(4,234), r=dist(4,454)
    return {pts,w:dist(234,454),roll:Math.atan2(aspect*(pts[527]-pts[67]),pts[526]-pts[66]),yaw:(l-r)/(l+r||1)}
  })
}
