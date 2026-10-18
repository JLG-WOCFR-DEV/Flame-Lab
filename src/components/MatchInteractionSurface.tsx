import {useCallback, useEffect, useEffectEvent, useRef, type MutableRefObject, type PointerEvent} from 'react';
import type {VolumeFireViewportHandle} from './VolumeFireViewport';

/** Pointer cursor on a horizontal world plane; it never queues instant ignition. */
export function MatchInteractionSurface({volumeRef,height,minimum,maximum,radius,onHeightChange,onPointerAim}: {
  volumeRef: MutableRefObject<VolumeFireViewportHandle | null>;
  height:number; minimum:number; maximum:number; radius:number;
  onHeightChange(value:number):void;
  onPointerAim():void;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  const pointer = useRef<{x:number;y:number} | null>(null);
  const pan = useRef<{id:number;x:number;y:number} | null>(null);
  const clear = useCallback(() => {
    pointer.current=null; volumeRef.current?.setMatchSource(null);
  },[volumeRef]);
  const cancel = useCallback(() => {
    const surface=root.current,p=pan.current;pan.current=null;
    if(p&&surface?.hasPointerCapture(p.id)){
      try{surface.releasePointerCapture(p.id);}catch{/* The browser may already own cancellation. */}
    }
    if(surface)surface.style.pointerEvents='';
    clear();
  },[clear]);
  const aim = useCallback((x:number,y:number,nextHeight=height) => {
    const hit=volumeRef.current?.pickMatchPlane(x,y,nextHeight);
    volumeRef.current?.setMatchSource(hit?.point??null,radius);
  },[height,radius,volumeRef]);
  useEffect(() => {
    if(pointer.current)aim(pointer.current.x,pointer.current.y);
  },[aim]);
  const wheel = useEffectEvent((event:WheelEvent) => {
    if(event.altKey)return;
    event.preventDefault();event.stopPropagation();
    const next=Math.max(minimum,Math.min(maximum,height-Math.sign(event.deltaY)*.05));
    onHeightChange(next);pointer.current={x:event.clientX,y:event.clientY};
    aim(event.clientX,event.clientY,next);
  });
  useEffect(() => {
    const surface=root.current;
    const onWheel=(event:WheelEvent)=>wheel(event);
    const onBlur=()=>cancel();
    const modifier=(event:KeyboardEvent)=>{
      if(event.key!=='Alt')return;
      if(event.type==='keydown'){cancel();if(surface)surface.style.pointerEvents='none';}
      else if(surface)surface.style.pointerEvents='';
    };
    surface?.addEventListener('wheel',onWheel,{passive:false});
    window.addEventListener('blur',onBlur);
    window.addEventListener('keydown',modifier);window.addEventListener('keyup',modifier);
    return()=>{
      surface?.removeEventListener('wheel',onWheel);window.removeEventListener('blur',onBlur);
      window.removeEventListener('keydown',modifier);window.removeEventListener('keyup',modifier);
      cancel();
    };
  },[cancel]);
  const finish=(event:PointerEvent<HTMLDivElement>)=>{
    if(pan.current?.id!==event.pointerId)return;
    pan.current=null;
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return <div ref={root} className="viewport-interaction-surface" data-tool="match" aria-hidden="true"
    onPointerMove={event=>{
      const p=pan.current;
      if(p?.id===event.pointerId){volumeRef.current?.panCameraByViewportDelta(event.clientX-p.x,event.clientY-p.y,Math.max(1,event.currentTarget.clientHeight));p.x=event.clientX;p.y=event.clientY;return;}
      if(event.altKey){clear();return;}
      pointer.current={x:event.clientX,y:event.clientY};onPointerAim();aim(event.clientX,event.clientY);
    }}
    onPointerDown={event=>{
      event.preventDefault();event.stopPropagation();
      if(event.button===2){clear();pan.current={id:event.pointerId,x:event.clientX,y:event.clientY};try{event.currentTarget.setPointerCapture(event.pointerId);}catch{pan.current=null;}}
      else if(event.button===0){pointer.current={x:event.clientX,y:event.clientY};onPointerAim();aim(event.clientX,event.clientY);}
    }}
    onPointerUp={finish} onLostPointerCapture={finish}
    onPointerCancel={event=>{finish(event);clear();}}
    onPointerLeave={()=>{if(!pan.current)clear();}}
    onContextMenu={event=>event.preventDefault()} />;
}
