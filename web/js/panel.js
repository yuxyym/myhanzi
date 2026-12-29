import { esc, charLink, definitionList, vocabList, jyut, mainReading } from './ui.js';
import { getChar } from './api.js';
import { startWriter } from './writer.js';

export function charPanelHtml({ char, entries, inWord = false }) {
  const readings = entries.length
    ? entries
        .map(
          (entry) => `
            <div class="reading card mb-2">
              <div class="pinyin card-header fs-5 fw-semibold text-primary">${mainReading(entry)}${jyut(entry)}</div>
              ${definitionList(entry.definitions)}
            </div>`,
        )
        .join('')
    : '<p class="text-body-secondary">No single-character dictionary entry for this character.</p>';

  const simplified = [...new Set(entries.map((e) => e.simplified))].filter((c) => c !== char);
  const traditional = [...new Set(entries.map((e) => e.traditional))].filter((c) => c !== char);
  const forms = [];
  if (simplified.length) forms.push(`Simplified <span class="fs-5 text-body" lang="zh-Hans">${simplified.map(esc).join(', ')}</span>`);
  if (traditional.length) forms.push(`Traditional <span class="fs-5 text-body" lang="zh-Hant">${traditional.map(esc).join(', ')}</span>`);

  const heading = inWord
    ? `<h3 class="display-4 mb-1" lang="zh-Hans">${esc(char)} <a class="open-link fs-6 fw-normal link-secondary link-underline-opacity-0 link-underline-opacity-100-hover" href="${charLink(char)}">Open page ›</a></h3>`
    : `<h1 class="display-1 mb-1" lang="zh-Hans">${esc(char)}</h1>`;

  return `
    <article class="char-panel card mb-4" data-char="${esc(char)}">
      <div class="card-body">
        <div class="row g-4">
          <div class="col-md-5 col-lg-4">
            <div class="writer-box ratio ratio-1x1 border rounded bg-body"><div class="writer-target"></div></div>
            <div class="mt-2"><span class="stroke-count badge text-bg-secondary"></span></div>
            <div class="writer-controls d-flex flex-wrap gap-2 my-2">
              <button type="button" class="btn btn-primary btn-sm" data-action="animate">▶ Animate</button>
              <button type="button" class="btn btn-outline-secondary btn-sm" data-action="practice">✎ Practice</button>
              <button type="button" class="btn btn-outline-secondary btn-sm" data-action="outline" aria-pressed="true">Outline</button>
              <button type="button" class="btn btn-outline-secondary btn-sm" data-action="reset">Reset</button>
            </div>
            <div class="writer-status small text-body-secondary" role="status"></div>
          </div>
          <div class="col-md-7 col-lg-8">
            ${heading}
            ${forms.length ? `<p class="text-body-secondary">${forms.join(' · ')}</p>` : ''}
            ${readings}
          </div>
        </div>
        <hr>
        <div class="vocab"><p class="placeholder-glow mb-0"><span class="placeholder col-4"></span></p></div>
      </div>
    </article>`;
}

export function fillVocab(panel, vocabulary) {
  const box = panel.querySelector('.vocab');
  if (vocabulary.total === 0) {
    box.innerHTML = '<h3 class="h6">Related vocabulary</h3><p class="text-body-secondary mb-0">No multi-character words found.</p>';
    return;
  }
  let shown = vocabulary.items.length;
  box.innerHTML = `
    <h3 class="h6">Related vocabulary <span class="badge text-bg-secondary">${vocabulary.total}</span></h3>
    <div class="vocab-list list-group">${vocabList(vocabulary.items)}</div>
    ${shown < vocabulary.total ? '<button type="button" class="vocab-more btn btn-outline-secondary btn-sm mt-2">Show more</button>' : ''}`;

  const moreButton = box.querySelector('.vocab-more');
  if (!moreButton) return;
  moreButton.addEventListener('click', async () => {
    moreButton.disabled = true;
    try {
      const data = await getChar(panel.dataset.char, shown);
      box.querySelector('.vocab-list').insertAdjacentHTML('beforeend', vocabList(data.vocabulary.items));
      shown += data.vocabulary.items.length;
      if (shown >= vocabulary.total || data.vocabulary.items.length === 0) moreButton.remove();
      else moreButton.disabled = false;
    } catch (err) {
      moreButton.disabled = false;
      moreButton.textContent = 'Retry';
    }
  });
}

export async function activatePanel(panel, vocabulary = null) {
  startWriter(panel, panel.dataset.char);
  try {
    const data = vocabulary ? { vocabulary } : await getChar(panel.dataset.char, 0, 8);
    fillVocab(panel, data.vocabulary);
  } catch (err) {
    panel.querySelector('.vocab').innerHTML = '<p class="text-body-secondary mb-0">Couldn’t load related vocabulary.</p>';
  }
}
