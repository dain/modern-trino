'use strict';

function drawWorkerMemory(data) {
  const figure = document.getElementById('worker-rss');
  const plot = figure.querySelector('.rss-plot');
  const cursor = plot.querySelector('.rss-cursor');
  const clock = figure.querySelector('.rss-clock');
  const labels = figure.querySelectorAll('.rss-legend b');
  const lines = plot.querySelectorAll('polyline');
  const settings = ['g1-100', 'g1-64', 'zgc'];
  const first = Number(plot.getAttribute('aria-valuemin'));
  const last = Number(plot.getAttribute('aria-valuemax'));
  const duration = last - first;
  const height = plot.querySelector('svg').viewBox.baseVal.height;
  let series;
  let second = last;

  function inspect(time) {
    second = Math.max(first, Math.min(last, time));
    const when = second === 0 ? 'Last query finished' :
      second < 0 ? -second + ' s before the last query finished' : second + ' s idle';
    cursor.style.left = 100 * (second - first) / duration + '%';
    const readings = series.map(({rssGiB, firstSecond}, index) => {
      const value = rssGiB[second - firstSecond];
      const marker = cursor.children[index];
      marker.hidden = value == null;
      if (value != null) marker.style.top = 100 * (1 - value / height) + '%';
      labels[index].textContent = value == null ? '—' : value.toFixed(1) + ' GiB';
      return labels[index].previousElementSibling.textContent + ' ' + (value == null ? 'not started' : labels[index].textContent);
    });
    clock.textContent = when;
    plot.setAttribute('aria-valuenow', second);
    plot.setAttribute('aria-valuetext', [when, ...readings].join(', '));
  }

  function showRun(run) {
    series = settings.map(key => data.runs.find(row => row.setting === key && row.run === Number(run)));
    series.forEach(({firstSecond, rssGiB}, index) => {
      const points = rssGiB.map((value, i) => (firstSecond - first + i) + ',' + (height - value).toFixed(1));
      lines[index].setAttribute('points', points.join(' '));
    });
    const zgc = series[2];
    const peak = Math.max(...zgc.rssGiB).toFixed(1);
    const atFinish = zgc.rssGiB[-zgc.firstSecond].toFixed(1);
    const idle = zgc.rssGiB.at(-1).toFixed(1);
    figure.querySelector('#rss-summary').textContent = 'With ZGC, RSS peaked at ' + peak + ' GiB. It was ' +
      atFinish + ' GiB when the last query finished and ' + idle + ' GiB after 45 seconds idle. With fixed G1, RSS stayed nearly flat.';
    inspect(second);
  }

  function point(event) {
    const box = plot.getBoundingClientRect();
    inspect(Math.round(first + duration * (event.clientX - box.left) / box.width));
  }
  plot.addEventListener('pointerdown', point);
  plot.addEventListener('pointermove', point);
  plot.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && document.activeElement !== plot) inspect(last);
  });
  plot.addEventListener('keydown', event => {
    const keys = {ArrowLeft: second - 1, ArrowRight: second + 1, ArrowDown: second - 1, ArrowUp: second + 1,
      Home: first, End: last, PageUp: second + 10, PageDown: second - 10};
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    inspect(keys[event.key]);
  });
  choice('rss-run', 'Memory measurement', {1: 'Run 1', 2: 'Run 2'}, '1', showRun);
  figure.hidden = false;
}

read('worker-rss').then(drawWorkerMemory).catch(() => {
  const figure = document.getElementById('worker-rss');
  figure.textContent = 'After 45 seconds idle, resident memory across the four ZGC workers fell from 202 to 121 GiB in one run and from 203 to 130 GiB in the other. Both fixed G1 heaps stayed nearly flat.';
  figure.removeAttribute('aria-labelledby');
  figure.hidden = false;
});

(function initCodeCopy() {
  const copyIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const checkIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

  async function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }

  for (const code of document.querySelectorAll('article pre > code')) {
    const pre = code.parentElement;
    if (pre.parentElement?.classList.contains('code-block')) continue;
    const box = document.createElement('div');
    box.className = 'code-block';
    pre.before(box);
    box.appendChild(pre);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-btn';
    btn.setAttribute('aria-label', 'Copy to clipboard');
    btn.title = 'Copy';
    btn.innerHTML = copyIcon;

    let timer = null;
    btn.addEventListener('click', async () => {
      try {
        await writeClipboard(code.textContent);
        btn.classList.add('copied');
        btn.setAttribute('aria-label', 'Copied');
        btn.title = 'Copied';
        btn.innerHTML = checkIcon;
        clearTimeout(timer);
        timer = setTimeout(() => {
          btn.classList.remove('copied');
          btn.setAttribute('aria-label', 'Copy to clipboard');
          btn.title = 'Copy';
          btn.innerHTML = copyIcon;
        }, 1800);
      } catch {}
    });
    box.appendChild(btn);
  }
})();
