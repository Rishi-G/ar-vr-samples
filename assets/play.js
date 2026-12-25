// While someone walks, drives or does the drill, the menus step aside. One Back button brings them all back.
/**
 * pause(): the person opened the menus. go(): they carry on where they were.
 * rest(): called whenever playing starts, stops or pauses.
 * Returns { start(), menu(), stop(), open }. Needs #back and #resume in the page's button row.
 */
export function playMode({ overlay, pause, go, rest }) {
  const body = document.body, dock = overlay.querySelector('.dock'), back = document.getElementById('back'), resume = document.getElementById('resume');
  const set = (c) => { body.classList.toggle('play', c === 'play'); body.classList.toggle('menu', c === 'menu'); ui.open = c === 'menu'; if (rest) requestAnimationFrame(rest); };
  // The phone's own back key does the same as the button, instead of leaving the page.
  const mark = () => { if (!history.state?.play) history.pushState({ play: 1 }, ''); };
  let quiet = false;
  const ui = {
    open: false,
    start() { set('play'); mark(); },
    menu() { if (!body.classList.contains('play')) return; set('menu'); pause?.(); resume.focus({ preventScroll: true }); },
    // keep: leave the browser history alone, for example while AR is starting
    stop(keep = false) { set(null); if (!keep && history.state?.play) { quiet = true; history.back(); } },
  };
  addEventListener('popstate', () => { if (quiet) { quiet = false; return; } ui.menu(); });
  back.addEventListener('click', () => { if (history.state?.play) history.back(); else ui.menu(); });
  resume.addEventListener('click', () => { ui.start(); go?.(); });
  addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.repeat) return; if (ui.open) resume.click(); else if (body.classList.contains('play')) back.click(); });
  // Everything that sits above the button row asks how tall the row is, so nothing can lie on top of it.
  new ResizeObserver(() => document.documentElement.style.setProperty('--dock', `${dock.offsetHeight}px`)).observe(dock);
  if (matchMedia('(pointer: coarse)').matches) overlay.addEventListener('contextmenu', (e) => e.preventDefault());
  return ui;
}

/** The walking stick: waits at the lower left on a phone, and moves to wherever the thumb lands. Returns a function that puts it back. */
export function thumbStick(el, walker) {
  const touch = matchMedia('(pointer: coarse)').matches, knob = el.firstElementChild;
  const at = (x, y, dx = 0, dy = 0) => { el.style.left = `${x}px`; el.style.top = `${y}px`; knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`; };
  const rest = () => { el.hidden = !(touch && walker.enabled); el.classList.add('rest'); at(94, innerHeight - 156); };
  walker.onStick = (s) => { if (!s) { rest(); return; } el.hidden = false; el.classList.remove('rest'); at(s.x, s.y, s.dx, s.dy); };
  addEventListener('resize', rest); return rest;
}
