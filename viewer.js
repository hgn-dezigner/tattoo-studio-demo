import * as THREE from 'three';
import {OrbitControls} from './OrbitControls.js';
import {DecalGeometry} from './DecalGeometry.js';

export const zoneLabels={forearm:'Предплечье',upperarm:'Плечо',chest:'Грудь',back:'Спина',thigh:'Бедро',calf:'Голень'};
const zones={
  forearm:{point:[-.385,1.04,0],normal:[0,0,1],size:.19},
  upperarm:{point:[-.29,1.27,0],normal:[0,0,1],size:.22},
  chest:{point:[.09,1.32,0],normal:[0,0,1],size:.19},
  back:{point:[0,1.29,0],normal:[0,0,-1],size:.32},
  thigh:{point:[-.1,.74,0],normal:[0,0,1],size:.24},
  calf:{point:[-.105,.34,0],normal:[0,0,-1],size:.2},
};

export class TattooViewer{
  constructor(container,{onReady,onError,onPlaced,onModeChange,onViewChange}={}){
    this.container=container;this.callbacks={onReady,onError,onPlaced,onModeChange,onViewChange};
    this.gender='male';this.zone='forearm';this.scale=1;this.rotation=0;this.placeMode=false;this.ready=false;this.drag=null;
    this.geometries={};this.texture=null;this.decal=null;this.visible=true;this.dirty=true;this.skinColor='#d4a47b';this.loadSequence=0;this.designSequence=0;
    this.scene=new THREE.Scene();
    this.camera=new THREE.PerspectiveCamera(33,1,.01,30);
    this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'low-power'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.75));
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.02;
    container.append(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-label','Перетаскивайте татуировку мышью или пальцем. Потяните за свободный участок, чтобы повернуть тело.');
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);
    this.controls.enableDamping=true;this.controls.dampingFactor=.085;this.controls.enablePan=true;
    this.controls.screenSpacePanning=true;
    this.controls.minDistance=.55;this.controls.maxDistance=5.8;this.controls.minPolarAngle=.25;this.controls.maxPolarAngle=Math.PI-.25;
    this.controls.addEventListener('change',()=>this.dirty=true);
    this.controls.addEventListener('start',()=>{this.cameraTween=null;this.callbacks.onViewChange?.(null)});
    this.scene.add(new THREE.HemisphereLight(0xfff0e2,0x26301f,1.6));
    const key=new THREE.DirectionalLight(0xffe6d8,2.5);key.position.set(-2,3,4);this.scene.add(key);
    const fill=new THREE.DirectionalLight(0xe4efd5,1.7);fill.position.set(3,2,-3);this.scene.add(fill);
    const back=new THREE.DirectionalLight(0xecdbc3,.7);back.position.set(-1,1,-3);this.scene.add(back);
    this.skinMaterial=new THREE.MeshStandardMaterial({color:this.skinColor,roughness:.72,metalness:.015});
    this.skinMaterial.onBeforeCompile=shader=>{
      shader.uniforms.uFemale={value:this.gender==='female'?1:0};this.skinShader=shader;
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vBodyPosition;');
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvBodyPosition=position;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vBodyPosition;\nuniform float uFemale;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        float py=vBodyPosition.y; float px=abs(vBodyPosition.x);
        bool lower=py<.997 && py>(uFemale>.5 ? .81 + .5*px : .786) && px<.255;
        if(lower) diffuseColor.rgb=vec3(.035,.044,.032);
      `);
    };
    this.mesh=new THREE.Mesh(new THREE.BufferGeometry(),this.skinMaterial);this.scene.add(this.mesh);
    this.mesh.name='Fitting mannequin';
    const ring=new THREE.Mesh(new THREE.RingGeometry(.19,.215,80),new THREE.MeshBasicMaterial({color:0x869773,transparent:true,opacity:.22,side:THREE.DoubleSide}));
    ring.rotation.x=-Math.PI/2;ring.position.y=.007;this.scene.add(ring);
    this.raycaster=new THREE.Raycaster();this.pointer=new THREE.Vector2();
    const canvas=this.renderer.domElement;
    canvas.addEventListener('pointerdown',e=>this.onPointerDown(e),true);
    canvas.addEventListener('pointermove',e=>this.onPointerMove(e),true);
    canvas.addEventListener('pointerup',e=>{
      if(this.drag?.id===e.pointerId){e.stopImmediatePropagation();this.finishDrag();return}
      this.onPointerUp(e);
    },true);
    canvas.addEventListener('pointercancel',e=>{if(this.drag?.id===e.pointerId)this.finishDrag(true)},true);
    canvas.addEventListener('lostpointercapture',e=>{if(this.drag?.id===e.pointerId)this.finishDrag()},true);
    window.addEventListener('blur',()=>this.finishDrag());
    window.addEventListener('keydown',e=>{if(e.key==='Escape'){this.finishDrag(true);this.setPlaceMode(false)}});
    this.renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();this.callbacks.onError?.('Графический контекст потерян. Обновите страницу, чтобы восстановить примерку.')});
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(container);
    // Keep dirty frames flowing across responsive/sticky layout transitions.
    // IntersectionObserver can lag behind a viewport resize and freeze a visible canvas.
    document.addEventListener('visibilitychange',()=>{this.dirty=true});
    this.wholeView(false);this.resize();this.animate();
  }
  async loadGender(gender){
    this.finishDrag();
    const seq=++this.loadSequence;this.ready=false;
    if(!this.metadata){const r=await fetch('./body-metadata.json');if(!r.ok)throw new Error('Не найдены параметры модели');this.metadata=await r.json()}
    if(!this.geometries[gender]){
      const response=await fetch(`./${gender}.bin`);if(!response.ok)throw new Error('Не удалось загрузить 3D-модель');
      const data=await response.arrayBuffer();const [count,indexCount]=new Uint32Array(data,0,2);
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(data,8,count*3),3));
      geometry.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(data,8+count*12,count*3),3));
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(data,8+count*24,indexCount),1));
      geometry.computeBoundingSphere();geometry.computeBoundingBox();this.geometries[gender]=geometry;
    }
    if(seq!==this.loadSequence)return;
    this.gender=gender;this.mesh.geometry=this.geometries[gender];
    const joints=this.metadata[gender].joints;
    const shoulder=new THREE.Vector3(...joints['joint-r-shoulder']);
    const elbow=new THREE.Vector3(...joints['joint-r-elbow']);
    const hand=new THREE.Vector3(...joints['joint-r-hand']);
    this.zoneSpecs={...zones,
      forearm:{...zones.forearm,point:elbow.clone().lerp(hand,.52).toArray()},
      upperarm:{...zones.upperarm,point:shoulder.clone().lerp(elbow,.48).toArray()},
      chest:{...zones.chest,point:[gender==='female'?.105:.085,gender==='female'?1.32:1.38,.05]},
      back:{...zones.back,point:[0,1.36,0]},
      thigh:{...zones.thigh,point:[-.14,.75,.03]},
      calf:{...zones.calf,point:[-.16,.32,0]},
    };
    if(this.skinShader)this.skinShader.uniforms.uFemale.value=gender==='female'?1:0;
    this.mesh.updateMatrixWorld(true);this.ready=true;this.selectZone(this.zone,false);this.dirty=true;this.callbacks.onReady?.();
  }
  resize(){const {width,height}=this.container.getBoundingClientRect();if(!width||!height)return;this.renderer.setSize(width,height);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();this.dirty=true}
  animate(){
    requestAnimationFrame(()=>this.animate());
    if(document.hidden)return;
    if(this.cameraTween){
      const t=Math.min((performance.now()-this.cameraTween.start)/650,1);const ease=1-Math.pow(1-t,3);
      this.camera.position.lerpVectors(this.cameraTween.from,this.cameraTween.to,ease);this.controls.target.lerpVectors(this.cameraTween.targetFrom,this.cameraTween.targetTo,ease);this.dirty=true;
      if(t===1)this.cameraTween=null;
    }
    if(!this.drag)this.controls.update();
    if(this.dirty){this.renderer.render(this.scene,this.camera);this.dirty=false}
  }
  tweenCamera(position,target,animate=true){
    if(animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)this.cameraTween={from:this.camera.position.clone(),to:position,targetFrom:this.controls.target.clone(),targetTo:target,start:performance.now()};
    else{this.cameraTween=null;this.camera.position.copy(position);this.controls.target.copy(target);this.controls.update()}
    this.dirty=true;
  }
  wholeView(animate=true){this.tweenCamera(new THREE.Vector3(0,.92,3.65),new THREE.Vector3(0,.92,0),animate);this.callbacks.onViewChange?.('front')}
  view(side){
    const dirs={front:[0,0,1],back:[0,0,-1],left:[1,0,0],right:[-1,0,0]};
    const target=this.controls.target.clone();const dist=this.camera.position.distanceTo(target);
    this.tweenCamera(target.clone().add(new THREE.Vector3(...dirs[side]).multiplyScalar(dist)),target);this.callbacks.onViewChange?.(side);
  }
  zoom(factor){const target=this.controls.target.clone();const delta=this.camera.position.clone().sub(target);delta.setLength(THREE.MathUtils.clamp(delta.length()*factor,.55,5.8));this.tweenCamera(target.clone().add(delta),target)}
  focusZone(){const p=this.anchor.point.clone();const n=this.anchor.normal.clone();const distance=this.zone==='back'?1.3:1.04;this.tweenCamera(p.clone().add(n.multiplyScalar(distance)).add(new THREE.Vector3(0,.02,0)),p);this.callbacks.onViewChange?.(zones[this.zone].normal[2]<0?'back':'front')}
  selectZone(zone,focus=true){
    this.finishDrag();this.zone=zone;
    const spec=this.zoneSpecs?.[zone]||zones[zone];const target=new THREE.Vector3(...spec.point);const dir=new THREE.Vector3(...spec.normal);
    this.raycaster.set(target.clone().addScaledVector(dir,1),dir.clone().negate());
    const hit=this.raycaster.intersectObject(this.mesh)[0];
    if(hit){this.anchor={point:hit.point.clone(),normal:(hit.normal||hit.face.normal).clone().transformDirection(this.mesh.matrixWorld)};this.updateDecal();if(focus)this.focusZone()}
  }
  setCameraPan(value){
    this.finishDrag();this.cameraPan=value;this.cameraTween=null;
    this.controls.mouseButtons.LEFT=value?THREE.MOUSE.PAN:THREE.MOUSE.ROTATE;
    this.controls.touches.ONE=value?THREE.TOUCH.PAN:THREE.TOUCH.ROTATE;
    this.setPlaceMode(false);
  }
  setPlaceMode(value){this.placeMode=value;this.controls.enabled=!value;this.renderer.domElement.style.cursor=value?'crosshair':'grab';this.callbacks.onModeChange?.(value)}
  pointRay(x,y){
    const r=this.renderer.domElement.getBoundingClientRect();this.pointer.set((x-r.left)/r.width*2-1,-(y-r.top)/r.height*2+1);
    this.raycaster.setFromCamera(this.pointer,this.camera);
  }
  isSkin(point){
    const y=point.y,x=Math.abs(point.x);
    return !(y<.997&&y>(this.gender==='female'?.81+.5*x:.786)&&x<.255);
  }
  tattooHit(x,y){
    if(!this.ready||!this.decal)return false;
    this.pointRay(x,y);const ink=this.raycaster.intersectObject(this.decal)[0];if(!ink)return false;
    const body=this.raycaster.intersectObject(this.mesh)[0];
    return !!body&&this.isSkin(body.point)&&Math.abs(ink.distance-body.distance)<.015;
  }
  onPointerDown(event){
    this.pointerStart={x:event.clientX,y:event.clientY};
    if(this.drag){event.stopImmediatePropagation();return}
    if(event.button!==0||event.shiftKey||event.ctrlKey||event.metaKey||this.cameraPan||this.placeMode||!this.tattooHit(event.clientX,event.clientY))return;
    const r=this.renderer.domElement.getBoundingClientRect();const projected=this.anchor.point.clone().project(this.camera);
    this.cameraTween=null;this.controls.enabled=false;
    this.drag={id:event.pointerId,start:this.anchor.point.clone(),normal:this.anchor.normal.clone(),dx:r.left+(projected.x+1)*r.width/2-event.clientX,dy:r.top+(1-projected.y)*r.height/2-event.clientY,moved:false};
    this.renderer.domElement.setPointerCapture(event.pointerId);this.renderer.domElement.style.cursor='grabbing';
    event.preventDefault();event.stopImmediatePropagation();
  }
  onPointerMove(event){
    if(this.drag?.id===event.pointerId){
      event.preventDefault();event.stopImmediatePropagation();
      this.pendingDrag={x:event.clientX+this.drag.dx,y:event.clientY+this.drag.dy};
      if(!this.dragFrame)this.dragFrame=requestAnimationFrame(()=>{this.dragFrame=null;this.moveDrag()});
    }else if(!this.drag&&event.pointerType!=='touch'&&!event.buttons){
      this.renderer.domElement.style.cursor=this.placeMode?'crosshair':this.tattooHit(event.clientX,event.clientY)?'move':'grab';
    }
  }
  moveDrag(){
    if(!this.drag||!this.pendingDrag)return;
    const {x,y}=this.pendingDrag;this.pendingDrag=null;this.pointRay(x,y);
    const hit=this.raycaster.intersectObject(this.mesh)[0];
    // Outside the silhouette or over clothing: retain the last valid position.
    if(!hit||!this.isSkin(hit.point))return;
    if(hit.point.distanceToSquared(this.anchor.point)<.000001)return;
    this.anchor={point:hit.point.clone(),normal:(hit.normal||hit.face.normal).clone().transformDirection(this.mesh.matrixWorld)};
    this.drag.moved=true;this.updateDecal();
  }
  finishDrag(cancel=false){
    if(!this.drag)return;
    if(!cancel)this.moveDrag();
    const drag=this.drag;this.drag=null;this.pendingDrag=null;
    cancelAnimationFrame(this.dragFrame);this.dragFrame=null;
    if(cancel){this.anchor={point:drag.start,normal:drag.normal};this.updateDecal()}
    const canvas=this.renderer.domElement;if(canvas.hasPointerCapture(drag.id))canvas.releasePointerCapture(drag.id);
    this.controls.enabled=!this.placeMode;canvas.style.cursor=this.placeMode?'crosshair':'grab';
    if(drag.moved&&!cancel)this.callbacks.onPlaced?.(true,'drag');
  }
  onPointerUp(event){
    if(!this.ready||!this.placeMode||!this.pointerStart)return;
    if(Math.hypot(event.clientX-this.pointerStart.x,event.clientY-this.pointerStart.y)>12)return;
    const r=this.renderer.domElement.getBoundingClientRect();this.pointer.set((event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);
    this.raycaster.setFromCamera(this.pointer,this.camera);const hit=this.raycaster.intersectObject(this.mesh)[0];
    if(!hit){this.callbacks.onPlaced?.(false,'Нажмите на поверхность модели');return}
    if(!this.isSkin(hit.point)){
      this.callbacks.onPlaced?.(false,'Выберите открытый участок кожи');return;
    }
    this.anchor={point:hit.point.clone(),normal:(hit.normal||hit.face.normal).clone().transformDirection(this.mesh.matrixWorld)};this.updateDecal();this.setPlaceMode(false);this.callbacks.onPlaced?.(true);
  }
  async setDesign(url){
    const seq=++this.designSequence;
    const image=new Image();image.src=url;await image.decode();
    if(seq!==this.designSequence)return;
    const canvas=document.createElement('canvas');canvas.width=768;canvas.height=768;const ctx=canvas.getContext('2d');
    const scale=Math.min(768/image.width,768/image.height);ctx.drawImage(image,(768-image.width*scale)/2,(768-image.height*scale)/2,image.width*scale,image.height*scale);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=Math.min(4,this.renderer.capabilities.getMaxAnisotropy());
    this.texture?.dispose();this.texture=texture;this.updateDecal();
  }
  setSkin(color){this.skinColor=color;this.skinMaterial.color.set(color);this.dirty=true}
  setTransform({scale=this.scale,rotation=this.rotation}={}){this.scale=scale;this.rotation=rotation;this.updateDecal()}
  updateDecal(){
    if(!this.ready||!this.anchor||!this.texture)return;
    const normal=this.anchor.normal.clone();let point=this.anchor.point.clone();
    const helper=new THREE.Object3D();helper.position.copy(point);helper.lookAt(point.clone().add(normal));helper.rotateZ(-this.rotation*Math.PI/180);
    const size=zones[this.zone].size*this.scale;
    // Clip only nearby, outward-facing triangles instead of allocating hundreds
    // of thousands of decal vertices for every slider movement on a phone.
    const source=this.mesh.geometry,p=source.attributes.position.array,n=source.attributes.normal.array,indices=source.index.array,near=[];
    const radius2=(Math.sqrt(size*size*.5+.11*.11*.25)+.025)**2;
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
      const dx=(p[a]+p[b]+p[c])/3-point.x,dy=(p[a+1]+p[b+1]+p[c+1])/3-point.y,dz=(p[a+2]+p[b+2]+p[c+2])/3-point.z;
      if(dx*dx+dy*dy+dz*dz>radius2)continue;
      if((n[a]+n[b]+n[c])*normal.x+(n[a+1]+n[b+1]+n[c+1])*normal.y+(n[a+2]+n[b+2]+n[c+2])*normal.z<=0)continue;
      near.push(indices[i],indices[i+1],indices[i+2]);
    }
    const patch=new THREE.BufferGeometry();patch.setAttribute('position',source.attributes.position);patch.setAttribute('normal',source.attributes.normal);patch.setIndex(near);
    const proxy=new THREE.Mesh(patch,this.skinMaterial);proxy.updateMatrixWorld(true);
    const geometry=new DecalGeometry(proxy,point,helper.rotation,new THREE.Vector3(size,size,.11));patch.dispose();
    if(this.decal){this.scene.remove(this.decal);this.decal.geometry.dispose();this.decal.material.dispose()}
    const material=new THREE.MeshBasicMaterial({map:this.texture,transparent:true,depthTest:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4,opacity:.88});
    const female=this.gender==='female';
    material.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vInkPosition;');
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvInkPosition=position;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vInkPosition;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        float py=vInkPosition.y; float px=abs(vInkPosition.x);
        if(py<.997 && py>${female?'.81 + .5*px':'.786'} && px<.255)discard;
      `);
    };
    this.decal=new THREE.Mesh(geometry,material);this.decal.renderOrder=2;this.scene.add(this.decal);this.dirty=true;
  }
  exportImage({name,zone}){
    this.renderer.render(this.scene,this.camera);
    const c=document.createElement('canvas');c.width=1200;c.height=1500;const ctx=c.getContext('2d');
    const bg=ctx.createRadialGradient(600,680,80,600,680,900);bg.addColorStop(0,'#343c2c');bg.addColorStop(1,'#141a11');ctx.fillStyle=bg;ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle='#d9e3b2';ctx.font='24px Arial';ctx.fillText('ТВОЯ ИДЕЯ. НА ТВОЁМ МЕСТЕ.',70,85);
    const source=this.renderer.domElement;const scale=Math.min(1080/source.width,1160/source.height);const w=source.width*scale,h=source.height*scale;ctx.drawImage(source,(1200-w)/2,150+(1160-h)/2,w,h);
    ctx.fillStyle='#eeeee3';ctx.font='42px Georgia';ctx.fillText(name.slice(0,40),70,1370);ctx.fillStyle='#b8c2aa';ctx.font='23px Arial';ctx.fillText(`${zone} · Предварительная 3D-примерка`,70,1420);
    return new Promise(resolve=>c.toBlob(resolve,'image/png'));
  }
}
