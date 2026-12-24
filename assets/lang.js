// ---------- Language (English / Hindi) ----------
export const i18n = { lang: 'en', listeners: [] };
try { if (localStorage.getItem('lang') === 'hi') i18n.lang = 'hi'; } catch { /* storage blocked */ }
export const t = (entry) => (typeof entry === 'string' ? entry : entry[i18n.lang]);
export function setLang(lang) {
  i18n.lang = lang;
  try { localStorage.setItem('lang', lang); } catch { /* storage blocked */ }
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-hi]').forEach((el) => {
    el.dataset.en ??= el.textContent;
    el.textContent = el.dataset[lang];
  });
  i18n.listeners.forEach((fn) => fn());
}
export function initLang(button) {
  const paint = () => {
    button.textContent = i18n.lang === 'en' ? 'हिन्दी' : 'English';
    button.lang = i18n.lang === 'en' ? 'hi' : 'en';
  };
  button.addEventListener('click', () => { setLang(i18n.lang === 'en' ? 'hi' : 'en'); paint(); });
  setLang(i18n.lang);
  paint();
}
