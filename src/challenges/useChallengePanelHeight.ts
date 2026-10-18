import {useEffect,useRef} from 'react';
/** Size against the real viewport, including the wrapped mobile app bar. */
export function useChallengePanelHeight(){
 const ref=useRef<HTMLDetailsElement|null>(null);
 useEffect(()=>{
  const details=ref.current,viewport=details?.closest('.viewport-shell'),summary=details?.querySelector('summary');if(!details||!viewport||!summary)return;
  const measure=()=>{if(!details.isConnected)return;const bottom=viewport.getBoundingClientRect().bottom,anchor=summary.getBoundingClientRect().bottom;
   const value=`${Math.max(0,Math.min(440,bottom-anchor-18))}px`;if(details.style.getPropertyValue('--challenge-panel-height')!==value)details.style.setProperty('--challenge-panel-height',value);
  };
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(viewport);observer?.observe(summary);
  details.addEventListener('toggle',measure);window.addEventListener('resize',measure);measure();
  return()=>{observer?.disconnect();details.removeEventListener('toggle',measure);window.removeEventListener('resize',measure);};
 },[]);return ref;
}
