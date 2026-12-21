const STROKE_DATA_BASE = 'https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0';

function loadStrokeData(char, onLoad, onError) {
  fetch(STROKE_DATA_BASE + '/' + encodeURIComponent(char) + '.json')
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error('not found'))))
    .then(onLoad)
    .catch(onError);
}

export function startWriter(panel, char) {
  const box = panel.querySelector('.writer-box');
  const target = panel.querySelector('.writer-target');
  const status = panel.querySelector('.writer-status');
  const strokeCount = panel.querySelector('.stroke-count');
  const controls = panel.querySelector('.writer-controls');
  const practiceButton = controls.querySelector('[data-action="practice"]');
  const outlineButton = controls.querySelector('[data-action="outline"]');

  let writer = null;
  let practicing = false;
  let outlineVisible = true;

  const say = (text) => (status.textContent = text);

  function stopPractice() {
    practicing = false;
    practiceButton.textContent = '✎ Practice';
  }

  controls.hidden = true;
  if (!window.HanziWriter) {
    box.hidden = true;
    say('The stroke-order library failed to load.');
    return;
  }

  target.style.touchAction = 'none';

  window.HanziWriter.loadCharacterData(char, { charDataLoader: loadStrokeData }).then(
    (data) => {
      strokeCount.textContent = data.strokes.length + (data.strokes.length === 1 ? ' stroke' : ' strokes');
      const size = box.clientWidth;
      writer = window.HanziWriter.create(target, char, {
        width: size,
        height: size,
        padding: 16,
        charDataLoader: loadStrokeData,
        showOutline: true,
        strokeColor: getComputedStyle(document.body).color,
        drawingColor: getComputedStyle(document.body).color,
        outlineColor: '#ced4da',
        highlightColor: '#0d6efd',
        strokeAnimationSpeed: 1.2,
        delayBetweenStrokes: 180,
        showHintAfterMisses: 2,
      });
      controls.hidden = false;
      say('Press Animate to watch the strokes, or Practice to draw them yourself.');
    },
    () => {
      box.hidden = true;
      say('Stroke-order data isn’t available for this character.');
    },
  );

  controls.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || !writer) return;
    const action = button.dataset.action;

    if (action === 'animate') {
      writer.cancelQuiz();
      stopPractice();
      say('Animating…');
      writer.animateCharacter({ onComplete: () => say('Done. Press Animate to replay.') });
    }

    if (action === 'practice') {
      if (practicing) {
        writer.cancelQuiz();
        writer.showCharacter();
        stopPractice();
        say('Practice stopped.');
        return;
      }
      practicing = true;
      practiceButton.textContent = '✕ Stop practice';
      say('Draw the first stroke.');
      writer.quiz({
        onCorrectStroke: (info) => say(info.strokesRemaining ? 'Correct! ' + info.strokesRemaining + ' to go.' : 'Correct!'),
        onMistake: (info) => say('Not quite (' + info.mistakesOnStroke + (info.mistakesOnStroke === 1 ? ' miss' : ' misses') + ' on this stroke). Try again.'),
        onComplete: (info) => {
          stopPractice();
          say(info.totalMistakes === 0 ? 'Perfect, no mistakes!' : 'Finished with ' + info.totalMistakes + (info.totalMistakes === 1 ? ' mistake' : ' mistakes') + '. Press Practice to try again.');
        },
      });
    }

    if (action === 'outline') {
      outlineVisible = !outlineVisible;
      if (outlineVisible) writer.showOutline();
      else writer.hideOutline();
      outlineButton.setAttribute('aria-pressed', String(outlineVisible));
      outlineButton.classList.toggle('active', !outlineVisible);
    }

    if (action === 'reset') {
      writer.cancelQuiz();
      writer.showCharacter();
      stopPractice();
      say('Reset.');
    }
  });
}
