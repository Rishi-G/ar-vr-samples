// What to do next while a phone looks for a surface: a moving picture of the phone, one line of text and a button.
import { i18n, t } from './lang.js';

const TEXT = {
  search: { en: 'Point at the floor, a table or a bed. Slide the phone slowly left and right, about 30 cm.', hi: 'फ़ोन को फ़र्श, मेज़ या बिस्तर की ओर रखें। फ़ोन को धीरे-धीरे बाएँ-दाएँ सरकाएँ, करीब 30 सेमी।' },
  ready: { en: 'Move the ring to the right spot, then place it.', hi: 'गोले को सही जगह ले जाएँ, फिर रखें।' },
  ask: { en: 'This surface is hard to read. What are you pointing at?', hi: 'यह सतह ठीक से पहचान में नहीं आ रही। फ़ोन किसकी ओर है?' },
  lost: { en: 'The phone has lost its place. Point at the same spot again and hold still for a moment.', hi: 'फ़ोन अपनी जगह भूल गया है। उसी जगह की ओर दोबारा रखें और थोड़ी देर स्थिर रखें।' },
};
const PUT = { en: 'Place it here', hi: 'यहीं रखें' }, FLOOR = { en: 'The floor', hi: 'फ़र्श' }, TABLE = { en: 'A table or bed', hi: 'मेज़ या बिस्तर' };
/** Returns state(s): 'search', 'ready', 'ask', 'lost' or null. onPut runs when a button is pressed; it gets a height only if the person had to choose. */
export function arGuide(overlay, surface, onPut) {
  const box = document.createElement('div'); box.id = 'guide'; box.hidden = true;
  box.innerHTML = '<svg viewBox="0 0 200 120" width="170" height="102" aria-hidden="true"><path d="M20 104 58 66h84l38 38z M78 66 62 104 M122 66l16 38 M36 88h128" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2"/><g class="ph"><rect x="80" y="14" width="40" height="66" rx="7" fill="#0f1310" stroke="#fff" stroke-width="3.5"/><circle cx="100" cy="24" r="2.6" fill="#fff"/></g></svg><p role="status"></p><div class="put"><button class="main one"></button><button class="main two"></button><button class="main two"></button></div>';
  overlay.append(box); const text = box.querySelector('p'), [put, low, high] = box.querySelectorAll('button'); let now = null;
  put.addEventListener('click', () => onPut()); low.addEventListener('click', () => onPut(1.25)); high.addEventListener('click', () => onPut(0.55));
  // A press on a button must not count as a tap on the room behind it.
  overlay.addEventListener('beforexrselect', (e) => { if (e.target.closest?.('button, a, input, #guide')) e.preventDefault(); });
  const paint = () => { box.hidden = !now; box.className = now ?? ''; document.body.classList.toggle('ar-placing', Boolean(now) && now !== 'lost'); if (now) { text.textContent = t(TEXT[now]); put.textContent = t(PUT); low.textContent = t(FLOOR); high.textContent = t(TABLE); } };
  i18n.listeners.push(paint); return (s) => { if (s !== now) { now = s; paint(); } };
}
