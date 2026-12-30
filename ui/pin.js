const { core, window: { getCurrentWindow } } = window.__TAURI__;
const pin = getCurrentWindow();
const img = document.querySelector('img');
const status = document.querySelector('output');
let timeout;
function message(text) {
  clearTimeout(timeout);
  status.textContent = text;
  status.hidden = false;
  timeout = setTimeout(() => status.hidden = true, 1800);
}

img.onerror = () => message('Image unavailable');
img.src = core.convertFileSrc(window.__PIN_PATH__);
img.onmousedown = e => { if (e.button === 0) pin.startDragging(); };
img.oncontextmenu = async e => {
  e.preventDefault();
  try {
    await core.invoke('copy_text', { text: window.__PIN_PATH__ });
    message('Path copied');
  } catch {
    message('Couldn’t copy path');
  }
};
document.querySelector('button').onclick = () => pin.close();
document.onkeydown = e => { if (e.key === 'Escape') pin.close(); };
