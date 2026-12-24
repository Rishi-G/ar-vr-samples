import { initLang } from './lang.js';

initLang(document.getElementById('lang'));

// The same view of the city at six hours of the day; the slider fades from one to the next.
const shots = [...document.querySelectorAll('#day img')], time = document.getElementById('time'), clock = document.getElementById('clock'), HOURS = [6.6, 10.5, 16.8, 18.35, 19, 21];
const paint = () => {
  const v = Number(time.value), i = Math.min(4, Math.floor(v)), f = v - i, h = HOURS[i] + (HOURS[i + 1] - HOURS[i]) * f;
  shots.forEach((el, k) => { el.style.opacity = k === i ? 1 : k === i + 1 ? f : 0; if (Math.abs(k - v) < 1.6) el.loading = 'eager'; });
  clock.textContent = `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; time.setAttribute('aria-valuetext', clock.textContent);
};
time.addEventListener('input', paint); paint();
