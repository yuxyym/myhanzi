import { getMeta } from './api.js';

export function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function param(name) {
  return (new URLSearchParams(location.search).get(name) || '').trim();
}

export function charLink(char) {
  return '/char?c=' + encodeURIComponent(char);
}
export function wordLink(text) {
  return '/word?w=' + encodeURIComponent(text);
}
export function entryLink(entry) {
  return [...entry.simplified].length === 1 ? charLink(entry.simplified) : wordLink(entry.simplified);
}

export function definitionList(definitions) {
  return `<ol class="list-group list-group-numbered list-group-flush">
    ${definitions.map((d) => `<li class="list-group-item">${esc(d)}</li>`).join('')}
  </ol>`;
}

export function entryCard(entry, { link = true } = {}) {
  const hanzi = `<span class="hanzi display-6" lang="zh-Hans">${esc(entry.simplified)}</span>`;
  const traditional =
    entry.traditional !== entry.simplified
      ? `<span class="trad fs-4 text-body-secondary" lang="zh-Hant" title="Traditional form">${esc(entry.traditional)}</span>`
      : '';
  return `
    <div class="card mb-3">
      <div class="card-body d-flex flex-wrap align-items-baseline gap-3">
        ${link ? `<a href="${entryLink(entry)}" class="link-body-emphasis link-underline-opacity-0">${hanzi}</a>` : hanzi}
        ${traditional}
        <span class="pinyin fs-5 text-primary">${esc(entry.pinyin)}</span>
      </div>
      ${definitionList(entry.definitions)}
    </div>`;
}

export function vocabList(items) {
  return items
    .map((entry) => {
      const traditional = entry.traditional !== entry.simplified ? ` <small class="text-body-secondary" lang="zh-Hant">${esc(entry.traditional)}</small>` : '';
      return `
        <a href="${entryLink(entry)}" class="list-group-item list-group-item-action">
          <div class="d-flex flex-wrap align-items-baseline gap-3">
            <span class="hanzi fs-5" lang="zh-Hans">${esc(entry.simplified)}${traditional}</span>
            <span class="pinyin text-primary">${esc(entry.pinyin)}</span>
          </div>
          <div class="small text-body-secondary">${esc(entry.definitions.slice(0, 3).join('; '))}</div>
        </a>`;
    })
    .join('');
}

export function showLoading(element) {
  element.innerHTML = '<div class="text-center text-body-secondary py-5"><span class="spinner-border spinner-border-sm me-2"></span>Loading…</div>';
}
export function showError(element, message) {
  element.innerHTML = `<div class="alert alert-danger" role="alert">${esc(message)}</div>`;
}

export async function showReleaseInfo() {
  try {
    const meta = await getMeta();
    const date = meta.release.date ? meta.release.date.slice(0, 10) : '';
    document.getElementById('release-info').textContent = ' · ' + meta.entries.toLocaleString() + ' entries' + (date ? ', release ' + date : '');
    if (meta.license && meta.license.url) document.getElementById('license-link').href = meta.license.url;
  } catch (err) {
  }
}
