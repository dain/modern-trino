'use strict';

// Fragments stay in the browser. The same links double as no-script fallbacks.
function followLegacyLink() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches('.legacy p')) {
    const url = new URL(target.firstElementChild.href);
    url.search = location.search;
    location.replace(url);
  }
}
followLegacyLink();
addEventListener('hashchange', followLegacyLink);

const chapters = document.querySelector('.reading details');
const narrow = matchMedia('(max-width: 980px)');
function sizeIndex() {
  chapters.open = !narrow.matches;
  chapters.querySelector('summary').inert = !narrow.matches;
}
sizeIndex();
narrow.addEventListener('change', sizeIndex);
chapters.addEventListener('click', event => {
  if (narrow.matches && event.target.closest('a')) chapters.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && narrow.matches && chapters.open) {
    chapters.open = false;
    chapters.querySelector('summary').focus();
  }
});
// Keep the active heading in view within a long chapter list.
const chapterList = chapters.querySelector('nav');
new MutationObserver(() => {
  const item = chapterList.querySelector('[aria-current]');
  if (!item || !chapters.open || narrow.matches || chapterList.matches(':focus-within')) return;
  const box = item.getBoundingClientRect();
  const area = chapterList.getBoundingClientRect();
  if (box.top < area.top || box.bottom > area.bottom) {
    chapterList.scrollTop += box.top - area.top - area.height / 3;
  }
}).observe(chapterList, {attributes: true, subtree: true, attributeFilter: ['aria-current']});

for (const controls of document.querySelectorAll('.presets')) {
  const panels = controls.nextElementSibling.querySelectorAll('.preset');
  const buttons = [...controls.children];
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => {
      buttons.forEach((peer, i) => {
        peer.setAttribute('aria-pressed', i === index);
        panels[i].hidden = i !== index;
      });
    });
  });
  panels.forEach((panel, i) => { panel.hidden = buttons[i].getAttribute('aria-pressed') !== 'true'; });
  controls.hidden = false;
}

const threshold = document.getElementById('threshold');
if (threshold) {
  const [, inputs, matches, stored] = [...document.querySelectorAll('.lanes > div')]
    .map(row => [...row.querySelectorAll('span')]);
  function compare() {
    const positions = [];
    inputs.forEach((input, i) => {
      const match = input.textContent !== 'null' && Number(input.textContent) < threshold.valueAsNumber;
      if (match) positions.push(i);
      matches[i].textContent = match ? '1' : '0';
      matches[i].classList.toggle('hit', match);
    });
    stored.forEach((cell, i) => {
      cell.textContent = positions[i] ?? 0;
      cell.classList.toggle('hit', i < positions.length);
    });
    $('limit').value = threshold.value;
    $('positions').textContent = '[' + positions.join(', ') + ']';
    $('advance').textContent = positions.length;
  }
  threshold.parentElement.hidden = false;
  threshold.addEventListener('input', compare);
  compare();
}
