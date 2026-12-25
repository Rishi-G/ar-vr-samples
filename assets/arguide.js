// What to do next while a phone looks for the floor: a moving picture of the phone, one line of text and a button.
import { i18n, t } from './lang.js';

const SEARCH = { floor: { en: 'Point at the floor and move the phone slowly from side to side.', hi: 'फ़ोन को फ़र्श की ओर रखें और धीरे-धीरे दाएँ-बाएँ घुमाएँ।' }, table: { en: 'Point at a table or the floor and move the phone slowly from side to side.', hi: 'फ़ोन को मेज़ या फ़र्श की ओर रखें और धीरे-धीरे दाएँ-बाएँ घुमाएँ।' } };
const READY = { en: 'Move the ring to the right spot, then place it.', hi: 'गोले को सही जगह ले जाएँ, फिर रखें।' }, PUT = { en: 'Place it here', hi: 'यहीं रखें' };
/** Returns state(s): 'search', 'ready' or null. onPut runs when the button is pressed. */
export function arGuide(overlay, surface, onPut) {
  const box = document.createElement('div'); box.id = 'guide'; box.hidden = true;
  box.innerHTML = '<svg viewBox="0 0 200 120" width="170" height="102" aria-hidden="true"><path d="M20 104 58 66h84l38 38z M78 66 62 104 M122 66l16 38 M36 88h128" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2"/><g class="ph"><rect x="80" y="14" width="40" height="66" rx="7" fill="#0f1310" stroke="#fff" stroke-width="3.5"/><circle cx="100" cy="24" r="2.6" fill="#fff"/></g></svg><p role="status"></p><button class="main"></button>';
  overlay.append(box); const [text, put] = [box.querySelector('p'), box.querySelector('button')]; let now = null; put.addEventListener('beforexrselect', (e) => e.preventDefault()); put.addEventListener('click', onPut);
  const paint = () => { box.hidden = !now; box.className = now ?? ''; document.body.classList.toggle('ar-placing', Boolean(now)); if (now) { text.textContent = t(now === 'ready' ? READY : SEARCH[surface]); put.textContent = t(PUT); } };
  i18n.listeners.push(paint); return (s) => { if (s !== now) { now = s; paint(); } };
}
