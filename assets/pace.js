// Keeps the graphics chip calm: no more than about 60 pictures a second, none for a page nobody is watching.
export function run(renderer, { draw, slower, resting = () => false, idle = 150 }) {
  let last = performance.now(), avg = 0.016, slow = 0, touched = last;
  for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) addEventListener(e, () => { touched = performance.now(); }, { passive: true });
  renderer.setAnimationLoop((now, frame) => {
    const d = (now - last) / 1000;
    if (!frame) {
      if (d < 0.0105) return;
      if (resting() && now - touched > idle * 1000) { last = now; return; }        // the last picture stays on screen
      if (!document.hidden && d < 0.2) { avg += (d - avg) * 0.05; slow = avg > 0.0225 ? slow + 1 : 0; if (slow > 60) { slow = 0; avg = 0.016; slower(); } }
    }
    last = now; draw(Math.min(Math.max(d, 0), 0.1), now, frame);
  });
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); renderer.setAnimationLoop(null); window.no3d?.(); });
}
