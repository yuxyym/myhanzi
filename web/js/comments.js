export function loadComments(identifier, path) {
  if (!/\p{Script=Han}/u.test(identifier)) return;

  window.disqus_config = function () {
    this.page.url = location.origin + path;
    this.page.identifier = identifier;
  };
  const s = document.createElement('script');
  s.src = 'https://myhanzi.disqus.com/embed.js';
  s.setAttribute('data-timestamp', Date.now());
  document.head.appendChild(s);
}
