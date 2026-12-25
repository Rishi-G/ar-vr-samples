// Add ?check to a sample's address to see how AR is doing on this phone, in one place to photograph.
if (new URLSearchParams(location.search).has('check')) {
  const box = document.createElement('pre'); box.style.cssText = 'position:absolute;left:10px;right:10px;top:54px;margin:0;padding:10px 12px;background:#000c;color:#fff;font:12px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-word;pointer-events:none;z-index:9'; document.getElementById('overlay').append(box);
  const errors = [], add = (m) => { errors.push(String(m).slice(0, 160)); if (errors.length > 4) errors.shift(); }; const ce = console.error; console.error = (...a) => { add(a.map((x) => x?.message ?? x).join(' ')); ce(...a); }; addEventListener('error', (e) => add(e.message)); addEventListener('unhandledrejection', (e) => add(e.reason?.message ?? e.reason));
  let model = '', turns = 0, n = 0, lastN = 0, lastT = performance.now(); navigator.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']).then((d) => { model = `${d.model} Android ${d.platformVersion}`; }).catch(() => {});
  const ua = navigator.userAgent, ios = ua.match(/OS (\d+[_\d]*) like Mac/), app = ua.match(/(CriOS|FxiOS|EdgiOS|SamsungBrowser|Chrome|Version)\/[\d.]+/)?.[0] ?? ''; addEventListener('deviceorientation', () => { turns++; });
  const support = {}; (async () => { for (const m of ['immersive-ar', 'immersive-vr']) support[m] = navigator.xr ? await navigator.xr.isSessionSupported(m).catch((e) => e.name) : 'no WebXR'; })();
  let gpu = ''; setInterval(() => {
    const s = window.sample, r = s?.stage?.renderer, now = performance.now(), f = r?.info.render.frame ?? 0, fps = Math.round(((f - lastN) / (now - lastT)) * 1000); lastN = f; lastT = now; n++;
    if (!gpu && r) { const g = r.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); gpu = e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; }
    const a = s?.arInfo?.() ?? {}; box.textContent = [`phone    ${ios ? `iPhone iOS ${ios[1].replace(/_/g, '.')}` : model || ua.slice(0, 60)}`, `browser  ${app}   screen ${innerWidth}x${innerHeight} @${devicePixelRatio}`, `graphics ${gpu}`, `AR ${support['immersive-ar']}   VR ${support['immersive-vr']}   camera ${Boolean(navigator.mediaDevices?.getUserMedia)}   turns ${turns}`, `pictures/s ${fps}   way ${a.way ?? '-'}   state ${a.state ?? '-'}`, `follows ${a.pose ?? '-'}   floor ${a.hits ?? '-'}   held ${a.anchor ?? '-'}   video ${a.video ?? '-'}`, ...(errors.length ? ['errors:', ...errors] : ['no errors'])].join('\n');
  }, 700);
}
