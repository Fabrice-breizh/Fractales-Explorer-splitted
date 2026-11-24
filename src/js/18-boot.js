
// ── PWA Manifest (Blob URL to avoid encoding issues) ────────────
(function(){
  // Do not inject under file:// (unnecessary and causes warnings)
  if(location.protocol==='file:') return;
  try{
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="100" fill="#0b0e14"/><circle cx="220" cy="256" r="120" fill="none" stroke="#7c6cf8" stroke-width="28"/><circle cx="136" cy="256" r="62" fill="none" stroke="#7c6cf8" stroke-width="22"/><circle cx="84" cy="256" r="28" fill="#7c6cf8"/><circle cx="354" cy="200" r="22" fill="none" stroke="#7c6cf8" stroke-width="14"/><circle cx="380" cy="312" r="18" fill="none" stroke="#7c6cf8" stroke-width="12"/></svg>`;
    const m={name:'Fractal Explorer',short_name:ux('pwaShortName'),
      description:ux('pwaDescription',fractalCount()),
      start_url:'.',display:'standalone',
      background_color:'#0b0e14',theme_color:'#0f1117',
      icons:[{src:'data:image/svg+xml,'+encodeURIComponent(svg),
              sizes:'512x512',type:'image/svg+xml',purpose:'any maskable'}]};
    const b=new Blob([JSON.stringify(m)],{type:'application/manifest+json'});
    const l=document.createElement('link');
    l.rel='manifest';l.href=URL.createObjectURL(b);
    document.head.appendChild(l);
  }catch(e){}
})();

bootApp();
// Pre-submit the 2D shader compilation in the background while the home screen is shown.
(window.requestIdleCallback||(f=>setTimeout(f,300)))(()=>setTimeout(()=>warmGLPrograms([state.ftype,0]),600));

// ── Side panels that fade away (desktop, mouse) ───────────────────────
// The panels float over the image. They fade out as soon as the picture is
// being explored (drag, wheel, keyboard) or when the pointer has left them
// for a moment, and come back when the pointer reaches the edge of the screen
// (or their handle). A panel closed with its handle stays closed.
(function setupAutoColorToggle(){
  const chk=document.getElementById('autoColorChk');
  chk.checked=ColorAuto.enabled;
  chk.addEventListener('change',()=>{
    ColorAuto.enabled=chk.checked;
    try{localStorage.setItem(ColorAuto.KEY,chk.checked?'1':'0');}catch(e){}
    colorAutoUpdate();
  });
})();
