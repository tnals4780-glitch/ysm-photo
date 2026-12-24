// 이름, 슬롯, 그림 기준점, 얼굴 폭 대비 너비, 기준 랜드마크와 세로 보정
const fit={
  santa:['산타 모자','head',.402,.93,1.577,10,.024],
  antlers:['루돌프 뿔','head',.5,.94,2.57,10,.314],
  tree:['트리 모자','head',.5,.94,1.48,10,.003],
  earmuffs:['귀마개','head',.5,.884,1.56,234,.092],
  bow:['리본','head',.5,.62,.63,10,-.095],
  glasses:['눈꽃 안경','eyes',.5,.5,2.08,168,0],
  nose:['루돌프 코','nose',.5,.5,.19,4,.01],
  beard:['산타 수염','mouth',.49,.273,1.045,13,0]
}
export const PROPS=Object.entries(fit).map(([id,[name,slot]])=>({
  id,name,slot,src:new URL('../assets/props/'+id+'.webp',import.meta.url).href
}))
const headIds=PROPS.filter(p=>p.slot==='head').map(p=>p.id)
const loaded=new Map()
export async function preloadProps(ids=PROPS.map(p=>p.id)){
  if(ids.some(id=>headIds.includes(id)))ids=[...new Set([...ids,...headIds])]
  await Promise.all(ids.map(id=>{
    const prop=PROPS.find(p=>p.id===id)
    if(!prop)return
    if(!loaded.has(id)){
      const img=new Image()
      img.src=prop.src
      loaded.set(id,{img,ready:img.decode().catch(()=>loaded.delete(id))})
    }
    return loaded.get(id).ready
  }))
}
export function drawProps(ctx,w,h,faces,ids,mix){
  const heads=ids.filter(id=>fit[id]?.[1]==='head')
  if(mix&&heads.length<=1)heads.push(...headIds.filter(id=>!heads.includes(id)&&loaded.get(id)?.img.naturalWidth))
  const rest=ids.filter(id=>fit[id]&&fit[id][1]!=='head')
  faces.slice().sort((a,b)=>a.pts[336]-b.pts[336]).forEach(({pts:p,roll,yaw,w:width},i)=>{
    for(const id of [heads[mix?i%heads.length:0],...rest]){
      const img=loaded.get(id)?.img
      if(!img?.naturalWidth)continue
      const [,slot,ax,ay,k,index,offset]=fit[id],size=w*width
      let x=p[index*2]*w,y=p[index*2+1]*h,sw=size*k
      if(slot==='eyes'){
        x=(p[936]+p[946])*w/2
        y=(p[937]+p[947])*h/2
        sw=k*Math.hypot((p[936]-p[946])*w,(p[937]-p[947])*h)
      }
      let sh=sw*img.naturalHeight/img.naturalWidth
      if(id==='antlers')sh*=.742
      ctx.save()
      if(id==='earmuffs'){
        x=(p[468]+p[908])*w/2
        y=(p[469]+p[909])*h/2
        // 가까운 귀는 고정하고 고개가 돌아가면 먼 쪽 띠를 머리 뒤로 보낸다.
        const reach=-Math.max(0,Math.abs(yaw)-.55)*size*.78
        sw+=reach
        x+=Math.sign(yaw)*reach*.5*Math.cos(roll)
        y+=Math.sign(yaw)*reach*.5*Math.sin(roll)
        const forehead=(x-p[20]*w)*Math.sin(roll)+(p[21]*h-y)*Math.cos(roll)
        sh=Math.max(sh,(-forehead+.63*size)/ay)
      }
      if(id==='beard'){
        x=(p[26]+p[28])*w/2
        y=(p[27]+p[29])*h/2
        // 웃을 때 그림의 구멍보다 넓게 드러나는 치아까지 보존한다.
        const opening=new Path2D()
        opening.rect(x-size,y-size,size*2,size*2)
        const lip=[78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95]
        lip.forEach((j,i)=>{
          const u=x+1.09*(p[j*2]*w-x),v=y+1.26*(p[j*2+1]*h-y)
          if(i)opening.lineTo(u,v)
          else opening.moveTo(u,v)
        })
        opening.closePath()
        ctx.clip(opening,'evenodd')
      }
      ctx.translate(x,y)
      ctx.rotate(roll)
      ctx.translate(size*((id==='bow'?-.29:0)-(slot==='eyes'||id==='earmuffs'||id==='beard'?0:yaw*.078)),size*offset)
      if(slot!=='eyes'&&id!=='earmuffs')sw*=1-.18*Math.abs(yaw)
      if(id==='earmuffs'&&Math.abs(yaw)>.55){
        // 옆얼굴 뒤에 숨은 털방울은 그리지 않는다.
        const visible=new Path2D()
        visible.rect(-sw,-sh,2*sw,2*sh)
        visible.rect(yaw>0?0:-sw,-.6*sh,sw,sh)
        ctx.clip(visible,'evenodd')
      }
      if(id==='beard'){
        // 입 위쪽만 인중 길이에 맞추고 아래 수염의 길이는 유지한다.
        const top=Math.max(.14*size,Math.min(.215*size,Math.hypot(x-p[4]*w,y-p[5]*h)+.026*size))
        const split=Math.round(img.naturalHeight*ay)
        ctx.drawImage(img,0,0,img.naturalWidth,split,-ax*sw,-top,sw,top+.5)
        ctx.transform(1,0,-yaw*.32,1,0,0)
        ctx.drawImage(img,0,split,img.naturalWidth,img.naturalHeight-split,-ax*sw,0,sw,sh*(1-ay))
      }else ctx.drawImage(img,-ax*sw,-ay*sh,sw,sh)
      ctx.restore()
    }
  })
}
