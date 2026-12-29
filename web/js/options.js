// Adds the Options menu to the navbar. The setting is remembered in this browser.
(() => {
  let on = true;
  try { on = localStorage.getItem('cantonese') !== 'off'; } catch {}
  window.showCantonese = on;

  const menu = document.createElement('div');
  menu.className = 'dropdown';
  menu.innerHTML = `
    <button class="btn btn-outline-secondary dropdown-toggle" type="button" data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false">Options</button>
    <div class="dropdown-menu dropdown-menu-end px-3">
      <div class="form-check form-switch text-nowrap mb-0">
        <input class="form-check-input" type="checkbox" role="switch" id="opt-canto">
        <label class="form-check-label" for="opt-canto">Show Cantonese</label>
      </div>
    </div>`;
  document.querySelector('.navbar .container').append(menu);

  const box = menu.querySelector('input');
  box.checked = on;
  box.addEventListener('change', () => {
    window.showCantonese = box.checked;
    try { localStorage.setItem('cantonese', box.checked ? 'on' : 'off'); } catch {}
    // Tool pages apply it on the next button press, so typed text is kept.
    if (!location.pathname.startsWith('/tools/')) location.reload();
  });
})();
