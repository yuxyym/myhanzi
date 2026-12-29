async function getJson(path) {
  const response = await fetch(window.showCantonese === false ? path + (path.includes('?') ? '&' : '?') + 'canto=0' : path);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Could not reach the dictionary service.');
  return data;
}

export function search(query) {
  return getJson('/api/search?q=' + encodeURIComponent(query) + '&limit=30');
}
export function getWord(text) {
  return getJson('/api/word/' + encodeURIComponent(text));
}
export function getChar(char, offset = 0, limit = 40) {
  return getJson('/api/char/' + encodeURIComponent(char) + '?vocab_limit=' + limit + '&vocab_offset=' + offset);
}
export function getMeta() {
  return getJson('/api/meta');
}
