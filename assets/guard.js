// If 3D cannot start or stops, say so plainly instead of loading for ever.
window.no3d = function () {
  var box = document.getElementById('load'), hi = false; try { hi = localStorage.getItem('lang') === 'hi'; } catch (e) { /* storage blocked */ }
  if (!box) return; box.className = 'stopped';
  box.innerHTML = hi ? '<p>इस ब्राउज़र में 3D अभी नहीं चल रहा।</p><span>ब्राउज़र पूरा बंद करके दोबारा खोलिए, या यह पेज फ़ोन पर खोलिए।</span><a href="../">सभी नमूने</a>' : '<p>3D is not running in this browser right now.</p><span>Close the browser fully and open it again, or open this page on a phone.</span><a href="../">All samples</a>';
};
window.addEventListener('unhandledrejection', function () { if (!window.sample) window.no3d(); });
window.addEventListener('error', function (e) { if (!window.sample && e.error) window.no3d(); });
