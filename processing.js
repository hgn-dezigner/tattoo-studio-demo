export async function decodeUpload(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('Выберите PNG, JPG или WebP. Этот формат пока не поддерживается.');
  if(file.size>12*1024*1024)throw new Error('Картинка больше 12 МБ. Уменьшите файл и попробуйте ещё раз.');
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    if(image.width*image.height>40000000)throw new Error('Слишком большое разрешение. Уменьшите изображение до 40 мегапикселей.');
    const scale=Math.min(1,1400/Math.max(image.width,image.height));
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(image.width*scale));c.height=Math.max(1,Math.round(image.height*scale));
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,c.width,c.height);return ctx.getImageData(0,0,c.width,c.height);
  }finally{URL.revokeObjectURL(url)}
}

export function cleanBackground(source,strength=35,enabled=true){
  const out=new ImageData(new Uint8ClampedArray(source.data),source.width,source.height);
  if(!enabled)return out;
  // Unmix white paper from each pixel. This keeps antialiased lines and coloured ink
  // instead of turning every non-white pixel into a jagged opaque cutout.
  const white=255-strength*.85;
  for(let i=0;i<out.data.length;i+=4){
    const originalAlpha=source.data[i+3]/255;if(!originalAlpha)continue;
    const min=Math.min(source.data[i],source.data[i+1],source.data[i+2]);
    const a=Math.max(0,Math.min(1,(white-min)/white));
    out.data[i+3]=Math.round(255*originalAlpha*a);
    if(a>.001)for(let k=0;k<3;k++)out.data[i+k]=Math.max(0,Math.min(255,255-(255-source.data[i+k])/a));
  }
  return out;
}

export function cropInk(data){
  let minX=data.width,minY=data.height,maxX=-1,maxY=-1,count=0;
  for(let y=0;y<data.height;y++)for(let x=0;x<data.width;x++){
    if(data.data[(y*data.width+x)*4+3]>16){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);count++}
  }
  if(count<12)throw new Error('Рисунок почти исчез. Уменьшите силу очистки или отключите её.');
  const source=document.createElement('canvas');source.width=data.width;source.height=data.height;source.getContext('2d').putImageData(data,0,0);
  const w=maxX-minX+1,h=maxY-minY+1,pad=Math.max(4,Math.round(Math.max(w,h)*.04));const result=document.createElement('canvas');result.width=w+2*pad;result.height=h+2*pad;result.getContext('2d').drawImage(source,minX,minY,w,h,pad,pad,w,h);return result.toDataURL('image/png');
}
