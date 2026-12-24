export const BEAUTY = [   // 슬라이더 정의. 값은 0~100
  { key: 'skin',  name: '피부결',   def: 40 }, { key: 'tone', name: '피부톤', def: 30 }, { key: 'under', name: '눈밑', def: 30 },
  { key: 'jaw',   name: '턱선',     def: 30 }, { key: 'eyes', name: '눈 크기', def: 25 }, { key: 'spark', name: '눈빛', def: 25 },
  { key: 'lips',  name: '입술',     def: 20 }, { key: 'blush', name: '볼터치', def: 15 } ]
export const FILTERS = [ { id: 'none', name: '원본' }, { id: 'snow', name: '첫눈' }, { id: 'cocoa', name: '코코아' }, { id: 'candle', name: '촛불' },
  { id: 'cherry', name: '체리' }, { id: 'pine', name: '솔숲' }, { id: 'film', name: '필름' }, { id: 'mono', name: '흑백' } ]
export const COLOR = [ { key: 'bright', name: '밝기' }, { key: 'contrast', name: '대비' }, { key: 'sat', name: '채도' }, { key: 'warm', name: '온도' } ]  // -50~50, 기본 0
export const defaultBeauty = ()=>Object.fromEntries(BEAUTY.map(b=>[b.key,b.def]))
export const defaultColor = ()=>({filter:'none',amount:80,auto:true,bright:0,contrast:0,sat:0,warm:0})

const vertex = `#version 300 es
layout(location=0) in vec2 point;
layout(location=1) in vec2 uv;
uniform float flip;
out vec2 v;
void main(){v=uv;gl_Position=vec4((point*2.-1.)*vec2(1,flip),0,1);}`
const maskVertex = `#version 300 es
layout(location=0) in vec2 point;
layout(location=1) in vec4 data;
out vec4 m;
void main(){m=data;gl_Position=vec4(point*2.-1.,0,1);}`
const maskFrag = `#version 300 es
precision highp float;
in vec4 m;
out vec4 result;
void main(){result=m;}`
const header = `#version 300 es
precision highp float;
in vec2 v;
out vec4 result;
uniform sampler2D src;
float lum(vec3 c){return dot(c,vec3(.25,.65,.1));}
`
const bilateral = header+`
uniform vec2 stepUV;
uniform sampler2D widths;
void main(){
 vec3 c=texture(src,v).rgb, sum=c;
 float weight=1.;
 float radius=max(1.3,texture(widths,v).r*float(textureSize(widths,0).x)*.016);
 for(int i=-4;i<=4;i++){
   if(i==0)continue;
   float t=float(i);
   vec3 s=texture(src,v+stepUV*t*radius).rgb;
   vec3 d=s-c;
   float k=exp(-.105*t*t-23.*dot(d,d));
   sum+=k*s; weight+=k;
 }
 result=vec4(sum/weight,1);
}`
const finish = header+`
uniform sampler2D low,mask,stats;
uniform vec4 beauty,makeup,color;
uniform vec3 correction;
uniform int filterId;
uniform float amount;
vec3 grade(vec3 c){
 float y=lum(c);
 vec3 curve=c*(1.-c);
 if(filterId==1)return mix(c,vec3(y),.09)+curve*vec3(.17,.29,.38);
 if(filterId==2)return mix(c,vec3(y),.21)+curve*vec3(.12,-.09,-.24)+.024;
 if(filterId==3)return c+curve*vec3(.38,.17,-.24);
 if(filterId==4)return mix(vec3(y),c,1.13)+curve*vec3(.22,-.05,.04);
 if(filterId==5)return mix(c,vec3(y),.1)+vec3(-.035,.07,.034)*(1.-y)*(1.-y);
 if(filterId==6){
   highp uvec2 pixel=uvec2(gl_FragCoord.xy);
   highp uint n=pixel.x+pixel.y*65537u;
   n=(n^(n>>16u))*0x7feb352du;
   n=(n^(n>>15u))*0x846ca68bu;
   float grain=float(n^(n>>16u))/4294967296.-.5;
   return mix(c,vec3(y),.18)*.88+vec3(.087,.072,.064)+grain*.014;
 }
 if(filterId==7)return vec3(.035+.93*y+.26*y*(1.-y)*(y-.5));
 return c;
}
void main(){
 vec3 c=texture(src,v).rgb;
 vec4 m=texture(mask,v), a=texture(stats,v);
 if(dot(m,vec4(1))+a.a>0.){
   vec2 px=1./vec2(textureSize(src,0));
   vec3 weak=.25*(texture(src,v+px).rgb+texture(src,v-px).rgb+
     texture(src,v+px*vec2(1,-1)).rgb+texture(src,v+px*vec2(-1,1)).rgb);
   vec3 high=c-weak, mid=weak-texture(low,v).rgb;
   vec3 d=a.rgb-c;
   float y=lum(c), dy=lum(d);
   vec3 chroma=d-dy;
   float skin=m.r*(1.-smoothstep(.12,.32,length(chroma)+abs(dy)*.6));
   c-=skin*beauty.x*(mid*(.68-.26*smoothstep(-.018,.02,lum(mid)))+.14*high);
   float lift=beauty.z*1.24/(beauty.z+.37);
   float shadow=lum(a.rgb-texture(low,v).rgb);
   float tone=beauty.y*(.42-.18*beauty.y)*4.*y*y*(1.-y)*(1.-y);
   c+=skin*(beauty.y*.26*chroma+tone+max(0.,lum(correction))*3.*y*(1.-y)+
      a.a*lift*clamp(mix(dy,shadow,.75),0.,.245));
   c+=beauty.w*m.g*(.25*high+.095*(c-.38));
   c+=makeup.x*m.b*vec3(.052,-.021,.0065)+skin*makeup.y*m.a*vec3(.038,-.013,-.005);
 }
 c+=correction*4.*c*(1.-c);
 c=(c-.5)*(1.+color.y)+.5+color.x+vec3(1,.13,-1)*color.w;
 c=clamp(mix(vec3(lum(c)),c,1.+color.z),0.,1.);
 result=vec4(mix(c,grade(c),amount),1);
}`

const oval=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
const eyes=[[33,160,158,133,153,145,144],[362,385,387,263,373,374,380]]
const brows=[[70,63,105,66,107,55,65,52,46],[336,296,334,293,300,276,282,295,285]]
const lips=[61,40,37,0,267,270,291,321,314,17,84,91]
const mouth=[78,81,13,311,308,402,14,178]
const clamp=x=>Math.max(0,Math.min(1,x))
function smooth(x){ x=clamp(x);return x*x*(3-2*x) }

function geometry({pts,w:width,roll,yaw},w,h){
  const c=Math.cos(roll), s=Math.sin(roll), size=width*w
  function at(i,dx=0,dy=0){
    return [pts[i*2]*w+size*(dx*c-dy*s),pts[i*2+1]*h+size*(dy*c+dx*s)]
  }
  const eyeData=eyes.map(([i,,,j])=>{
    const [x,y]=at(i),[u,v]=at(j)
    return [(x+u)/2,(y+v)/2,.95*Math.hypot(x-u,y-v)]
  })
  return {at,c,s,size,yaw,eyeData,center:at(168)}
}

function measure(ctx,source,w,h,group){
  const height=Math.max(1,Math.round(h*160/w))
  if(ctx.canvas.height!==height)ctx.canvas.height=height
  ctx.drawImage(source,0,0,160,height)
  const pixels=ctx.getImageData(0,0,160,height).data
  return group.map(({at})=>{
    const rgb=[0,0,0]
    for(const id of [50,280,101,330,108,337,151]){
      const [x,y]=at(id)
      const k=4*(Math.round(clamp(y/h)*(height-1))*160+Math.round(clamp(x/w)*159))
      for(let j=0;j<3;j++)rgb[j]+=pixels[k+j]/(255*7)
    }
    return rgb
  })
}

// 각 다각형의 안쪽과 바깥쪽을 이어 정점 보간으로 경계를 부드럽게 한다.
function masks(g,rgb,emit){
  const {at}=g
  const polygon=ids=>ids.map(id=>at(id))
  const ellipse=(i,x,y,rx,ry)=>Array.from({length:16},(_,j)=>at(i,x+rx*Math.cos(j*Math.PI/8),y+ry*Math.sin(j*Math.PI/8)))
  function shape(channel,poly,inner,outer,invert=false){
    const x=poly.reduce((a,p)=>a+p[0],0)/poly.length
    const y=poly.reduce((a,p)=>a+p[1],0)/poly.length
    const ring=k=>poly.map(([u,v])=>[x+k*(u-x),y+k*(v-y)])
    const a=ring(inner),b=ring(outer)
    emit(channel,[x,y],a,b,invert,rgb)
  }
  const face=oval.map((id,i)=>at(id,0,-.065*Math.max(0,1-Math.min(i,36-i)/6)))
  shape('width',face,1.12,1.17)
  shape('rgb',face,1,1.15)
  shape('r',face,.76,1.01)
  for(const p of [...eyes,...brows])shape('r',polygon(p),1.05,1.52,true)
  for(const id of [98,327])shape('r',ellipse(id,0,0,.044,.031),.6,1.5,true)
  shape('r',polygon(lips),1,1.3,true)
  for(const p of eyes)shape('g',polygon(p),.73,1)
  shape('b',polygon(lips),.82,1.03)
  shape('b',polygon(mouth),.83,1.08,true)
  for(const id of [50,280])shape('a',ellipse(id,0,0,.165,.105),.06,1)
  for(const id of [145,374])shape('under',ellipse(id,0,.071,.17,.096),.53,1)
}

function grid(w,h){
  const nx=120,ny=Math.min(480,Math.ceil(nx*h/w)), stride=nx+1
  const base=new Float32Array(stride*(ny+1)*4), indices=new Uint16Array(nx*ny*6)
  for(let y=0,k=0;y<=ny;y++)for(let x=0;x<=nx;x++){
    const i=y*stride+x
    base[i*4]=base[i*4+2]=x/nx
    base[i*4+1]=base[i*4+3]=y/ny
    if(x<nx&&y<ny){
      indices[k++]=i;indices[k++]=i+1;indices[k++]=i+stride
      indices[k++]=i+stride;indices[k++]=i+1;indices[k++]=i+stride+1
    }
  }
  return {base,indices,nx,ny,vertices:base.slice()}
}

function warp({vertices,base,nx,ny},group,w,h,b){
  vertices.set(base)
  for(const g of group){
    const {c,s,size,yaw,eyeData,at,center:[cx,cy]}=g
    const strength=smooth(size/60)*(1-smooth((Math.abs(yaw)-.08)/.48))
    if(!strength)continue
    const [tx,ty]=at(152), height=((tx-cx)*s*-1+(ty-cy)*c)/size
    if(height<=0)continue
    const x0=Math.max(0,Math.floor((cx-size)*nx/w)),x1=Math.min(nx,(cx+size)*nx/w)
    const y0=Math.max(0,Math.floor((cy-size)*ny/h)),y1=Math.min(ny,(cy+size)*ny/h)
    for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
      const x=i*w/nx,y=j*h/ny
      const u=((x-cx)*c+(y-cy)*s)/size, v=((y-cy)*c-(x-cx)*s)/size/height
      const radius=.49-.23*smooth((v-.3)/.7)
      const d=Math.abs(u)/radius
      const push=-Math.sign(u)*.055*size*(b.jaw||0)*.01*smooth((v-.16)/.49)*
        smooth((1-v)/.31)*smooth(d)*smooth((1.6-d)/.6)
      let dx=c*push,dy=s*push
      for(const [ex,ey,r] of eyeData){
        const a=x-ex,f=y-ey,t=(a*a+f*f)/(r*r||1)
        if(t<1){
          const k=.0017*(b.eyes||0)*(1-t)*(1-t)
          dx+=k*a;dy+=k*f
        }
      }
      if(!dx&&!dy)continue
      let k=strength*smooth(Math.min(x,y,w-x,h-y)/(.14*size))
      for(const other of group)if(other!==g){
        const [ox,oy]=other.center
        k*=smooth((Math.hypot(x-ox,y-oy)/other.size-.72)/.15)
      }
      const n=4*(j*(nx+1)+i)
      vertices[n]+=dx*k/w
      vertices[n+1]+=dy*k/h
    }
  }
}

function pipeline(gl){
  const releases=[]
  function keep(value,del){releases.push(()=>del.call(gl,value));return value}
  function program(v,f){
    const p=keep(gl.createProgram(),gl.deleteProgram)
    for(const [kind,code] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
      const shader=gl.createShader(kind)
      gl.shaderSource(shader,code)
      gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
      gl.attachShader(p,shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(p)
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
    const uniforms={}
    for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
      const {name}=gl.getActiveUniform(p,i)
      uniforms[name]=gl.getUniformLocation(p,name)
    }
    return ()=>{gl.useProgram(p);return uniforms}
  }
  const paint=program(maskVertex,maskFrag),blur=program(vertex,bilateral),compose=program(vertex,finish)
  function buffer(){return keep(gl.createBuffer(),gl.deleteBuffer)}
  const quad=buffer(),mesh=buffer(),index=buffer(),regions=buffer()
  const scratch=new Float32Array(16000)
  gl.bindBuffer(gl.ARRAY_BUFFER,regions)
  gl.bufferData(gl.ARRAY_BUFFER,scratch.byteLength,gl.DYNAMIC_DRAW)
  gl.bindBuffer(gl.ARRAY_BUFFER,quad)
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,0,0,1,0,1,0,0,1,0,1,1,1,1,1]),gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.enableVertexAttribArray(1)
  function layout(buf,n=2){
    gl.bindBuffer(gl.ARRAY_BUFFER,buf)
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,(2+n)*4,0)
    gl.vertexAttribPointer(1,n,gl.FLOAT,false,(2+n)*4,8)
  }
  const textures=[],targets=[null]
  for(let i=0;i<6;i++){
    gl.activeTexture(gl.TEXTURE0+i)
    const tex=keep(gl.createTexture(),gl.deleteTexture)
    textures.push(tex)
    gl.bindTexture(gl.TEXTURE_2D,tex)
    for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR)
    for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE)
    if(i){
      const fb=keep(gl.createFramebuffer(),gl.deleteFramebuffer)
      targets.push(fb)
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0)
    }
  }
  let w,h,gridData,means=[],frame=0,previous
  const scaled=document.createElement('canvas')
  const small=document.createElement('canvas')
  small.width=160
  const ctx=small.getContext('2d',{willReadFrequently:true})
  function drawMasks(group){
    paint()
    layout(regions,4)
    for(const fb of targets.slice(3)){
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    let count=0,channel
    function flush(){
      if(!count)return
      gl.bindFramebuffer(gl.FRAMEBUFFER,targets[channel==='width'?5:channel.length>1?4:3])
      gl.colorMask(channel==='width'||channel==='r'||channel==='rgb',channel.includes('g'),channel.includes('b'),channel==='a'||channel==='under')
      gl.bufferSubData(gl.ARRAY_BUFFER,0,scratch,0,count)
      gl.drawArrays(gl.TRIANGLES,0,count/6)
      count=0
    }
    function emit(key,center,a,b,invert,rgb){
      if(channel!==key)flush()
      channel=key
      function point(p,t){
        scratch[count++]=p[0]/w
        scratch[count++]=p[1]/h
        for(let j=0;j<3;j++)scratch[count++]=key==='width'?faceWidth:key==='rgb'?rgb[j]:t
        scratch[count++]=t
      }
      const on=invert?0:1,off=1-on
      for(let i=0;i<a.length;i++){
        const j=(i+1)%a.length
        point(center,on);point(a[i],on);point(a[j],on)
        point(a[i],on);point(a[j],on);point(b[i],off)
        point(b[i],off);point(b[j],off);point(a[j],on)
      }
    }
    let faceWidth
    group.forEach((g,i)=>{
      faceWidth=g.size/w
      masks(g,means[i],emit)
    })
    flush()
    gl.colorMask(true,true,true,true)
  }
  function render(source,width,height,faces,b,color){
    const hw=Math.ceil(width/2),hh=Math.ceil(height/2)
    if(w!==width||h!==height){
      gl.canvas.width=w=width
      gl.canvas.height=h=height
      gridData=grid(w,h)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,gridData.indices,gl.STATIC_DRAW)
      layout(mesh)
      gl.bufferData(gl.ARRAY_BUFFER,gridData.base.byteLength,gl.DYNAMIC_DRAW)
      textures.forEach((_,i)=>{
        gl.activeTexture(gl.TEXTURE0+i)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,i?hw:w,i?hh:h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
      })
      frame=0
    }
    gl.activeTexture(gl.TEXTURE0)
    let input=source
    // 크롬에서 영상의 내부 버퍼가 표시 크기보다 클 때 직접 업로드가 실패한다.
    if(source.videoWidth||(source.naturalWidth||source.width)!==w||
       (source.videoHeight||source.naturalHeight||source.height)!==h){
      if(scaled.width!==w)scaled.width=w
      if(scaled.height!==h)scaled.height=h
      scaled.getContext('2d').drawImage(source,0,0,w,h)
      input=scaled
    }
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,input)
    const group=faces.map(f=>geometry(f,w,h))
    if(group.length!==means.length||previous!==source)frame=0
    if(!source.videoWidth||frame++%10===0)
      means=group.length?measure(ctx,input,w,h,group):[]
    previous=source
    gl.viewport(0,0,hw,hh)
    drawMasks(b||color?.auto?group:[])
    if(b&&group.length&&(b.skin||b.under)){
      const u=blur()
      layout(quad)
      gl.uniform1f(u.flip,1)
      gl.uniform1i(u.widths,5)
      for(let i=0;i<2;i++){
        gl.bindFramebuffer(gl.FRAMEBUFFER,targets[i+1])
        gl.uniform1i(u.src,i)
        gl.uniform2f(u.stepUV,i?0:1/w,i?1/h:0)
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.viewport(0,0,w,h)
    const u=compose()
    gl.uniform1f(u.flip,-1)
    gl.uniform1i(u.src,0)
    gl.uniform1i(u.low,2)
    gl.uniform1i(u.mask,3)
    gl.uniform1i(u.stats,4)
    gl.uniform4f(u.beauty,...['skin','tone','under','spark'].map(k=>(b?.[k]||0)/100))
    gl.uniform4f(u.makeup,(b?.lips||0)/100,(b?.blush||0)/100,0,0)
    gl.uniform4f(u.color,(color?.bright||0)/250,(color?.contrast||0)/100,(color?.sat||0)/70,(color?.warm||0)/420)
    gl.uniform1i(u.filterId,FILTERS.findIndex(f=>f.id===color?.filter))
    gl.uniform1f(u.amount,(color?.amount||0)/100)
    const avg=[0,1,2].map(j=>means.reduce((sum,m)=>sum+m[j],0)/(means.length||1))
    const y=avg[0]*.25+avg[1]*.65+avg[2]*.1
    gl.uniform3fv(u.correction,avg.map((x,i)=>color?.auto&&means.length?
      .108*clamp((.59-y)*3)+Math.max(-.022,Math.min(.022,(y-x+[.103,-.018,-.09][i])*.15)):0))
    if(group.length&&(b?.jaw||b?.eyes)){
      warp(gridData,group,w,h,b)
      layout(mesh)
      gl.bufferSubData(gl.ARRAY_BUFFER,0,gridData.vertices)
      gl.drawElements(gl.TRIANGLES,gridData.indices.length,gl.UNSIGNED_SHORT,0)
    }else{
      layout(quad)
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    }
    return gl.canvas
  }
  return {render,dispose(){releases.forEach(fn=>fn())}}
}

export function createBeauty(){
  const canvas=document.createElement('canvas'),fallback=document.createElement('canvas')
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false})
  let engine
  function init(){
    try {engine=gl&&pipeline(gl)} catch(e){console.warn(e)}
  }
  function lost(e){e.preventDefault();engine=null}
  canvas.addEventListener('webglcontextlost',lost)
  canvas.addEventListener('webglcontextrestored',init)
  init()
  return {
    get ok(){return !!engine&&!gl.isContextLost()},
    render(source,w,h,faces=[],beauty,color){
      if(engine&&!gl.isContextLost())return engine.render(source,w,h,faces,beauty,color)
      if(fallback.width!==w)fallback.width=w
      if(fallback.height!==h)fallback.height=h
      fallback.getContext('2d').drawImage(source,0,0,w,h)
      return fallback
    },
    dispose(){
      canvas.removeEventListener('webglcontextlost',lost)
      canvas.removeEventListener('webglcontextrestored',init)
      engine?.dispose()
      engine=null
      canvas.width=fallback.width=1
    }
  }
}
