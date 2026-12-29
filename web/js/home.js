import { search } from './api.js';
import { param, esc, charLink, entryCard, showLoading, showError, showReleaseInfo } from './ui.js';

const output = document.getElementById('content');
const query = param('q');

document.getElementById('q').value = query;
showReleaseInfo();

if (query) runSearch();
else showWelcome();

function showWelcome() {
  const examples = ['你好', 'nihao', 'xué xí', 'hello', '唔该', 'keoi dei']
    .map((text) => `<a class="btn btn-outline-secondary" href="/?q=${encodeURIComponent(text)}">${esc(text)}</a>`)
    .join('');
  output.innerHTML = `
    <div class="px-4 py-5 my-5 text-center">
      <h1 class="display-5 fw-bold">Chinese–English dictionary</h1>
      <div class="col-lg-6 mx-auto">
        <p class="lead mb-4">Search by hanzi, pinyin (with or without tones), jyutping (with or without tones), or English.</p>
        <div class="d-grid gap-2 d-sm-flex justify-content-sm-center">${examples}</div>
      </div>
    </div>`;
}

async function runSearch() {
  document.title = query + ' — myhanzi';
  showLoading(output);
  try {
    const data = await search(query);
    if (data.results.length === 0) return showNoResults();
    const plus = data.results.length >= 30 ? '+' : '';
    output.innerHTML = `
      <p class="small text-body-secondary">${data.results.length}${plus} result${data.results.length === 1 ? '' : 's'} for “${esc(query)}”</p>
      ${data.results.map((entry) => entryCard(entry)).join('')}`;
  } catch (err) {
    showError(output, err.message);
  }
}

function showNoResults() {
  const chars = [...new Set([...query].filter((c) => /\p{Script=Han}/u.test(c)))];
  const charButtons =
    chars.length > 1
      ? `<p>Look up the characters one by one:</p>
         <div class="d-flex justify-content-center gap-2 flex-wrap">
           ${chars.map((c) => `<a class="char-link btn btn-outline-secondary fs-4" lang="zh-Hans" href="${charLink(c)}">${esc(c)}</a>`).join('')}
         </div>`
      : '';
  output.innerHTML = `
    <div class="text-center text-body-secondary py-5">
      <h2 class="h4 text-body">No results for “${esc(query)}”</h2>
      <p>Check the spelling, or try pinyin without tone marks, or an English keyword.</p>
      ${charButtons}
    </div>`;
}
