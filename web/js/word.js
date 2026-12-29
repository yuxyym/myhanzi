import { getWord } from './api.js';
import { param, esc, charLink, entryCard, showLoading, showError, showReleaseInfo, wordLink } from './ui.js';
import { charPanelHtml, activatePanel } from './panel.js';
import { loadComments } from './comments.js';

const MAX_PANELS = 12;
const output = document.getElementById('content');
const text = param('w');

showReleaseInfo();

if (!text) location.replace('/');
else if ([...text].length === 1) location.replace(charLink(text));
else loadWord();

async function loadWord() {
  document.title = text + ' — myhanzi';
  showLoading(output);
  try {
    const data = await getWord(text);

    const entries = data.entries.length
      ? data.entries.map((entry) => entryCard(entry, { link: false })).join('')
      : `<div class="text-center text-body-secondary py-4"><h2 class="h4 text-body">“${esc(text)}” isn’t a dictionary entry</h2><p>Here are its characters.</p></div>`;

    const seen = new Set();
    const distinct = data.characters.filter((c) => !seen.has(c.char) && seen.add(c.char));
    const panels = distinct.slice(0, MAX_PANELS).map((c) => charPanelHtml({ char: c.char, entries: c.entries, inWord: true })).join('');
    const more = distinct.length > MAX_PANELS ? `<p class="text-body-secondary">Showing the first ${MAX_PANELS} of ${distinct.length} distinct characters.</p>` : '';

    output.innerHTML = entries + (panels ? `<h2 class="h4 mt-4 mb-3">Characters</h2>${panels}${more}` : '');
    output.querySelectorAll('.char-panel').forEach((panel) => activatePanel(panel));

    loadComments(text, wordLink(text));
  } catch (err) {
    showError(output, err.message);
  }
}
