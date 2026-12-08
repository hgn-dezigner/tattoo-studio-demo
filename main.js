import {designs,categories} from './designs.js';
import {TattooViewer,zoneLabels} from './viewer.js';
import {decodeUpload,cleanBackground,cropInk} from './processing.js';

const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
let activeDesign=designs[0],activeCategory='Все',viewer,uploadSource,uploadFilename,cleaned,toastTimer,processingFrame;
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4200)}
function setActive(parent,selector,value){$$(parent+' button').forEach(button=>{const active=button.dataset[selector]===value;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))})}
function rangePaint(input){const p=(Number(input.value)-Number(input.min))/(Number(input.max)-Number(input.min))*100;input.style.setProperty('--progress',p+'%')}
$$('input[type="range"]').forEach(input=>{rangePaint(input);input.addEventListener('input',()=>rangePaint(input))});

function renderCatalog(){
  $('#categories').replaceChildren(...categories.map(category=>{const button=document.createElement('button');button.type='button';button.textContent=category;button.classList.toggle('active',category===activeCategory);button.setAttribute('aria-pressed',String(category===activeCategory));button.addEventListener('click',()=>{activeCategory=category;renderCatalog()});return button}));
  const filtered=designs.filter(d=>activeCategory==='Все'||d.category===activeCategory);
  $('#design-grid').replaceChildren(...filtered.map(design=>{
    const b=document.createElement('button');b.type='button';b.className='design-card';b.classList.toggle('active',design.id===activeDesign.id);b.setAttribute('aria-pressed',String(design.id===activeDesign.id));b.setAttribute('aria-label',`${design.name} — ${design.category}`);b.title=design.name;
    const img=new Image();img.src=design.url;img.alt='';b.append(img);b.addEventListener('click',()=>selectDesign(design));return b;
  }));
}
async function selectDesign(design){
  activeDesign=design;$('#design-name').textContent=design.name;
  const preview=new Image();preview.src=design.url;preview.alt=design.name;$('#selected-preview').replaceChildren(preview);
  renderCatalog();
  try{await viewer?.setDesign(design.url)}catch(error){toast('Не удалось подготовить рисунок. Попробуйте выбрать другой эскиз.');console.error(error)}
}
renderCatalog();
const featureIds=['wild-branch','moth','snake','sun'];
$('#feature-designs').replaceChildren(...featureIds.map(id=>{
  const design=designs.find(d=>d.id===id);const b=document.createElement('button');b.type='button';b.className='feature-card';b.setAttribute('aria-label',`Примерить эскиз «${design.name}»`);
  b.innerHTML=`<div class="art"><img src="${design.url}" alt="${design.name}" loading="lazy"><span>Примерить на себе</span></div><div class="feature-caption"><strong>${design.name}</strong><small>${design.category}</small></div>`;
  b.addEventListener('click',()=>{switchTab('catalog');activeCategory='Все';selectDesign(design);$('#try-on').scrollIntoView({behavior:'smooth'})});return b;
}));

function modelError(message){
  const loading=$('#model-loading');loading.hidden=false;loading.replaceChildren();
  const label=document.createElement('p');label.textContent=message;label.style.cssText='max-width:280px;text-align:center;padding:15px';
  const reload=document.createElement('button');reload.className='button primary';reload.textContent='Попробовать снова';reload.addEventListener('click',()=>location.reload());loading.append(label,reload);$('#save-look').disabled=true;
}
async function init(){
  try{
    viewer=new TattooViewer($('#viewport'),{
      onReady:()=>{$('#model-loading').hidden=true;$('#save-look').disabled=false;$$('#gender button').forEach(b=>b.disabled=false)},
      onError:modelError,
      onPlaced:(ok,message)=>{if(ok){$$('#zones button').forEach(b=>{b.classList.remove('active');b.setAttribute('aria-pressed','false')});if(message!=='drag')toast('Эскиз на месте. Его можно перетаскивать по коже.')}else toast(message)},
      onModeChange:active=>{$('#place-mode').classList.toggle('active',active);$('#place-mode').setAttribute('aria-pressed',String(active));$('#place-mode').innerHTML=active?'<span aria-hidden="true">⌖</span> Отменить размещение':'<span aria-hidden="true">⌖</span> Перенести в другое место';$('#stage-hint').textContent=active?'Нажмите на открытый участок кожи':(viewer?.cameraPan?'Тяните модель вверх, вниз или в сторону':(matchMedia('(pointer:coarse)').matches?'За тату — двигать · Двумя пальцами — камера':'За тату — двигать · Правой кнопкой — камера'))},
      onViewChange:view=>setActive('#views','view',view),
    });
    await viewer.loadGender('male');await selectDesign(activeDesign);
    viewer.setPlaceMode(false);
  }catch(error){console.error(error);modelError('Не удалось открыть 3D-примерку. Проверьте, включено ли аппаратное ускорение, и попробуйте обновить страницу.')}
}
init();

$$('#gender button').forEach(b=>b.addEventListener('click',async()=>{
  if(!viewer||b.dataset.gender===viewer.gender)return;$$('#gender button').forEach(x=>x.disabled=true);$('#model-loading').hidden=false;
  try{await viewer.loadGender(b.dataset.gender);setActive('#gender','gender',b.dataset.gender);setActive('#zones','zone',viewer.zone);}catch(error){console.error(error);$$('#gender button').forEach(x=>x.disabled=false);$('#model-loading').hidden=true;toast('Модель не загрузилась. Проверьте соединение и повторите.');viewer.ready=true}
}));
$$('#zones button').forEach(b=>b.addEventListener('click',()=>{if(!viewer?.ready)return;viewer.setPlaceMode(false);viewer.selectZone(b.dataset.zone,true);setActive('#zones','zone',b.dataset.zone)}));
$$('#views button').forEach(b=>b.addEventListener('click',()=>viewer?.view(b.dataset.view)));
$('#zoom-in').addEventListener('click',()=>viewer?.zoom(.8));$('#zoom-out').addEventListener('click',()=>viewer?.zoom(1.25));$('#reset-view').addEventListener('click',()=>{viewer?.setPlaceMode(false);viewer?.wholeView()});
$$('#camera-modes button').forEach(b=>b.addEventListener('click',()=>{if(!viewer)return;viewer.setCameraPan(b.dataset.pan==='true');setActive('#camera-modes','pan',b.dataset.pan)}));
$('#place-mode').addEventListener('click',()=>{if(viewer?.ready)viewer.setPlaceMode(!viewer.placeMode)});
$$('#skin-tones button').forEach(b=>b.addEventListener('click',()=>{viewer?.setSkin(b.dataset.color);setActive('#skin-tones','color',b.dataset.color)}));
for(const id of ['size','rotation'])$('#'+id).addEventListener('input',()=>{
  const value=Number($('#'+id).value);$('#'+id+'-value').textContent=value+(id==='size'?'%':id==='rotation'?'°':'');
  cancelAnimationFrame(processingFrame);processingFrame=requestAnimationFrame(()=>viewer?.setTransform({scale:Number($('#size').value)/100,rotation:Number($('#rotation').value)}));
});
$('#reset-design').addEventListener('click',()=>{
  $('#size').value=100;$('#rotation').value=0;$('#size-value').textContent='100%';$('#rotation-value').textContent='0°';rangePaint($('#size'));rangePaint($('#rotation'));
  viewer?.setTransform({scale:1,rotation:0});viewer?.setSkin('#d4a47b');setActive('#skin-tones','color','#d4a47b');viewer?.selectZone('forearm',false);setActive('#zones','zone','forearm');viewer?.wholeView();viewer?.setPlaceMode(false);toast('Настройки сброшены. Эскиз сохранён.');
});

function switchTab(tab){for(const name of ['catalog','upload']){const active=name===tab;$('#'+name+'-tab').classList.toggle('active',active);$('#'+name+'-tab').setAttribute('aria-selected',String(active));$('#'+name+'-tab').tabIndex=active?0:-1;$('#'+name+'-panel').hidden=!active}}
for(const name of ['catalog','upload']){
  $('#'+name+'-tab').addEventListener('click',()=>switchTab(name));
  $('#'+name+'-tab').addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?'catalog':e.key==='End'?'upload':name==='catalog'?'upload':'catalog';switchTab(next);$('#'+next+'-tab').focus()}});
}
$('#upload-button').addEventListener('click',()=>$('#file-input').click());
$('#file-input').addEventListener('change',()=>{const file=$('#file-input').files[0];if(file)handleUpload(file);$('#file-input').value=''});
const drop=$('#upload-button');
for(const event of ['dragenter','dragover'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add('dragging')});
for(const event of ['dragleave','drop'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.remove('dragging')});
drop.addEventListener('drop',e=>{if(e.dataTransfer.files[0])handleUpload(e.dataTransfer.files[0])});
async function handleUpload(file){
  const button=$('#upload-button');button.disabled=true;
  try{
    const data=await decodeUpload(file);uploadSource=data;uploadFilename=file.name.replace(/\.[^.]+$/,'').slice(0,60)||'Мой эскиз';
    let transparent=false;for(let i=3;i<data.data.length;i+=4){if(data.data[i]<250){transparent=true;break}}
    $('#remove-bg').checked=!transparent;$('#threshold').value=35;$('#threshold-value').textContent='35%';rangePaint($('#threshold'));
    drawImageData($('#original-preview'),data);updateCleanPreview();$('#upload-dialog').showModal();
  }catch(error){toast(error.message||'Не удалось открыть картинку. Выберите другой файл.')}finally{button.disabled=false}
}
function drawImageData(canvas,data){canvas.width=data.width;canvas.height=data.height;canvas.getContext('2d').putImageData(data,0,0)}
function updateCleanPreview(){
  if(!uploadSource)return;$('#threshold').disabled=!$('#remove-bg').checked;
  cleaned=cleanBackground(uploadSource,Number($('#threshold').value),$('#remove-bg').checked);drawImageData($('#clean-preview'),cleaned);
  $('#upload-feedback').classList.remove('error');$('#upload-feedback').textContent='Проверь, что тонкие линии сохранились. Для прозрачного PNG очистку можно отключить.';
}
let cleanFrame;
$('#threshold').addEventListener('input',()=>{$('#threshold-value').textContent=$('#threshold').value+'%';cancelAnimationFrame(cleanFrame);cleanFrame=requestAnimationFrame(updateCleanPreview)});
$('#remove-bg').addEventListener('change',updateCleanPreview);
$('#close-upload').addEventListener('click',()=>$('#upload-dialog').close());
$('#upload-dialog').addEventListener('click',e=>{if(e.target===$('#upload-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close()}});
$('#reprocess').addEventListener('click',()=>{updateCleanPreview();$('#upload-dialog').showModal()});
$('#apply-upload').addEventListener('click',async()=>{
  try{updateCleanPreview();const url=cropInk(cleaned);await selectDesign({id:'custom',name:uploadFilename,category:'Свой эскиз',url});$('#reprocess').hidden=false;$('#upload-dialog').close();toast('Твой эскиз готов к примерке');$('#stage').scrollIntoView({behavior:'smooth',block:'center'})}
  catch(error){$('#upload-feedback').textContent=error.message;$('#upload-feedback').classList.add('error')}
});
$('#save-look').addEventListener('click',async()=>{
  if(!viewer?.ready)return;const button=$('#save-look');button.disabled=true;
  try{
    const zone=$$('#zones button.active').length?zoneLabels[viewer.zone]:'Свободное размещение';
    const blob=await viewer.exportImage({name:activeDesign.name,zone});if(!blob)throw new Error('Не удалось сохранить изображение');
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='tattoo-try-on.png';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);toast('Примерка сохранена как изображение');
  }catch(error){console.error(error);toast('Не удалось сохранить примерку. Попробуйте ещё раз.')}finally{button.disabled=false}
});
