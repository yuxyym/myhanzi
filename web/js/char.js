import { getChar } from './api.js';
import { param, showLoading, showError, showReleaseInfo, charLink } from './ui.js';
import { charPanelHtml, activatePanel } from './panel.js';
import { loadComments } from './comments.js';

const output = document.getElementById('content');
const char = param('c');

showReleaseInfo();

if ([...char].length !== 1) location.replace('/');
else loadChar();

async function loadChar() {
  document.title = char + ' — myhanzi';
  showLoading(output);
  try {
    const data = await getChar(char, 0, 20);
    output.innerHTML = charPanelHtml({ char, entries: data.entries });
    activatePanel(output.querySelector('.char-panel'), data.vocabulary);

    loadComments(char, charLink(char));
  } catch (err) {
    showError(output, err.message);
  }
}
