function chunks(text) {
  const out = [''];
  for (const part of text.match(/[^\n。！？，；,.!?]*[\n。！？，；,.!?]*/gu).filter(Boolean)) {
    const chars = [...part];
    for (let i = 0; i < chars.length; i += 100) {
      const piece = chars.slice(i, i + 100).join('');
      if ([...out[out.length - 1] + piece].length > 100) out.push('');
      out[out.length - 1] += piece;
    }
  }
  return out;
}

async function callInChunks(path, text, params = {}) {
  const replies = [];
  for (const q of chunks(text)) {
    if (!q.trim()) continue;
    const res = await fetch(`${path}?${new URLSearchParams({ q, ...params, ...(window.showCantonese === false && { canto: 0 }) })}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'The request failed.');
    replies.push(data);
  }
  return replies;
}

function tool(run) {
  const input = document.getElementById('input');
  const status = document.getElementById('status');
  const copy = document.getElementById('copy');
  const buttons = document.querySelectorAll('.run');
  let result = '';
  buttons.forEach((button) => button.addEventListener('click', async () => {
    if (!input.value.trim()) { status.textContent = 'Enter some Chinese text first.'; return; }
    status.textContent = '';
    buttons.forEach((b) => { b.disabled = true; });
    try {
      result = await run(input.value, button);
      copy.disabled = false;
    } catch (err) {
      status.textContent = `Could not convert the text. ${err.message}`;
    }
    buttons.forEach((b) => { b.disabled = false; });
  }));
  copy.addEventListener('click', () => navigator.clipboard.writeText(result));
}