'use strict';

const $ = id => document.getElementById(id);
const page = document.body.dataset.page;
const suiteNames = {tpch:'TPC-H', tpcds:'TPC-DS', clickbench:'ClickBench'};
const params = new URLSearchParams(location.search);
const escapeText = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"','&quot;');
const number = (value, digits = 1) => value.toFixed(digits);
const date = value => new Date(value + 'T00:00Z').toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric', timeZone:'UTC'});
const setThemeLabel = () => $('theme').setAttribute('aria-label', document.documentElement.dataset.theme === 'dark' ? 'Use light theme' : 'Use dark theme');
setThemeLabel();
$('theme').onclick = () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('trino-v2-theme', root.dataset.theme); } catch {}
  setThemeLabel();
};

function menu(open) {
  $('menu').classList.toggle('open', open);
  $('toggle').setAttribute('aria-expanded',open);
  if (open) $('menu').querySelector('a').focus();
}
const compactHeader = matchMedia('(max-width: 760px)');
function placeMenu() {
  const tools = document.querySelector('.mast .tools');
  const focused = document.activeElement;
  const inNav = $('menu').contains(focused) || focused === $('toggle');
  menu(false);
  if (compactHeader.matches) tools.after($('menu'));
  else tools.before($('menu'));
  if (inNav) {
    if (compactHeader.matches) $('toggle').focus();
    else (focused === $('toggle') ? $('menu').querySelector('a') : focused).focus();
  }
}
compactHeader.addEventListener('change',placeMenu);
if (compactHeader.matches) placeMenu();
document.addEventListener('focusin',e => {
  if ($('menu').classList.contains('open') && !e.target.closest('#toggle, #menu')) menu(false);
});
$('toggle').onclick = () => menu(!$('menu').classList.contains('open'));
document.addEventListener('click',e => { if (!e.target.closest('#toggle')) menu(false); });
document.addEventListener('keydown',e => {
  if (e.key === 'Escape' && $('menu').classList.contains('open')) {
    menu(false);
    $('toggle').focus();
  }
});
const links = Array.from(document.querySelectorAll('aside a'));
function markCurrent() {
  const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  const active = bottom ? links.at(-1) : links.filter(a => $(a.hash.slice(1)).getBoundingClientRect().top < 170).pop() || links[0];
  for (const a of links) {
    if (a === active) a.setAttribute('aria-current','location');
    else a.removeAttribute('aria-current');
  }
}
addEventListener('scroll', markCurrent, {passive:true});
markCurrent();

function remember(key,value) {
  if (value) params.set(key,value);
  else params.delete(key);
  history.replaceState(null,'',location.pathname + (params.size ? '?' + params : '') + location.hash);
}
function choice(id,label,options,initial,change) {
  const node = $(id);
  node.className = 'choice';
  node.setAttribute('role','group');
  node.setAttribute('aria-label',label);
  const current = Object.hasOwn(options,params.get(id)) ? params.get(id) : initial;
  node.replaceChildren(...Object.entries(options).map(([key,name]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = key;
    button.textContent = name;
    button.setAttribute('aria-pressed',current === key);
    button.onclick = () => {
      for (const peer of node.children) peer.setAttribute('aria-pressed',peer === button);
      remember(id,key);
      change(key);
    };
    return button;
  }));
  change(current);
}

const cache = new Map();
function read(name) {
  if (!cache.has(name)) cache.set(name, fetch('data/' + name + '.json',{cache:'no-cache'}).then(response => {
    if (!response.ok) throw Error('Missing data');
    return response.json();
  }));
  return cache.get(name);
}
function protect(id,task) {
  return task().catch(error => {
    console.error(error);
    $(id).innerHTML = '<p class="caution">This dataset is unavailable. Reload the page or <a href="benchmarks.html#raw">check the downloads</a>.</p>';
  });
}
function overview(data,four) {
  const output = $('comparison-result');
  let machine, workload;
  function show() {
    if (!machine || !workload) return;
    const distributed = machine==='cluster';
    const suite = data.suites[workload];
    const wall = distributed ? four?.cached?.[workload] : suite.wallSeconds;
    const cpu = distributed ? four?.queryCpuSeconds?.[workload] : suite.queryCpuSeconds;
    const pair = values => ['modern','stock'].every(key=>Number.isFinite(values?.[key]) && values[key]>0);
    const name = suiteNames[workload]+' at '+(distributed?'SF1000':'SF100');
    const link = $('run-link');
    const scope = distributed ? 'workload='+workload+'&cpu=64&build=latest' : 'suite='+workload;
    const results = 'benchmarks.html?'+scope;
    $('benchmark-link').href = results+(distributed?'#clusters':'');
    link.href = results+(distributed?'&cluster-shape=4-64-cached&cluster-against=stock#cluster-queries':'&against=stock#queries');
    link.textContent = 'View by query';
    if (!pair(wall)) {
      output.textContent = 'No complete comparison for '+name+'.';
      $('run-context').textContent = '';
      return;
    }
    const ratio = wall.stock/wall.modern;
    const headline = ratio.toFixed(2)==='1.00' ? 'About even' : ratio>1 ? number(ratio,2)+'× faster' : number(1/ratio,2)+'× as long';
    const metric = (title,values,digits) => {
      const scale = Math.max(values.stock,values.modern);
      return '<div class="measure"><h3>'+title+'</h3>'+
        ['modern','stock'].sort((a,b)=>values[a]-values[b]).map(engine=>
          '<div class="measurement '+engine+'"><div><span>'+escapeText(data.engines[engine])+'</span><b>'+
          values[engine].toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits})+' s</b></div>'+
          '<div class="track"><i style="width:'+100*values[engine]/scale+'%"></i></div></div>').join('')+'</div>';
    };
    output.innerHTML='<div class="comparison-title"><h2>'+headline+'</h2><strong>'+name+'</strong></div>'+
      '<div class="measures">'+metric('Elapsed time',wall,distributed?1:2)+(pair(cpu)?metric('Query CPU time',cpu,0):'')+'</div>';
    const settings = distributed
      ? four.vcpus+' worker vCPUs per cluster. Worker heaps were 64 GiB for Modern and 100 GiB for Trino 484.'
      : '32 vCPUs on r9g.8xlarge, files in memory.';
    $('run-context').textContent = suite.count+' queries, '+settings+' Adaptive replanning off.';
  }
  choice('machine','Deployment',{single:'One machine',cluster:'Four workers'},'single',value=>{machine=value;show();});
  choice('workload','Benchmark suite',{tpch:'TPC-H',tpcds:'TPC-DS'},'tpcds',value=>{workload=value;show();});
}

// The Iceberg run has partial coverage. Keep it out of the ranked totals.
let clickHouseCluster;
const clickHouseName='ClickHouse 26.12 (Iceberg)';
function clickHouseSuite(scale,mode,key) {
  return clickHouseCluster?.suites[scale+'/'+mode+'/'+key];
}
function coverageLink(scale,mode,key) {
  const suite=clickHouseSuite(scale,mode,key);
  if (!suite && mode!=='fill') return '';
  const status=suite ? suite.finished+' / '+suite.eligible+' finished' : 'Not measured';
  const prefix=page==='index'?'benchmarks.html?'+(scale===1000?'workload='+key:'ten-cache='+mode+'&amp;ten-suite='+key):'';
  const label=clickHouseName+', '+suiteNames[key]+', '+status+'. See coverage and setup.';
  return '<a class="coverage-link" href="'+prefix+'#clickhouse-'+scale+'" aria-label="'+label+'">'+status+'</a>';
}

function coverageRow(scale,mode,key) {
  const link=coverageLink(scale,mode,key);
  if (!link) return '';
  const extra=page==='benchmarks'?'<span class="relative">—</span><span class="faster">—</span>':'';
  return '<div class="bar coverage-row"><span class="engine">ClickHouse</span>'+link+'<b>—</b>'+extra+'</div>';
}

function barDigits(values,unit) {
  return unit==='GiB' || (unit==='s' && Object.values(values).some(v=>Number.isFinite(v) && v<10)) ? 2 : 1;
}

function rankedBars(data,values,unit,exceptions={},maxSeconds,coverage='') {
  const ranked = {};
  const excluded = [];
  for (const [engine,value] of Object.entries(values)) {
    const reason = exceptions[engine];
    if (reason || !Number.isFinite(value)) {
      const amount = Number.isFinite(value) ? number(value,barDigits(values,unit))+' '+unit : '—';
      excluded.push('<div class="unranked"><span>'+escapeText(data.engines[engine])+'</span><small>'+
        escapeText(reason || 'No result')+'</small><b>'+amount+'</b></div>');
    } else {
      ranked[engine] = value;
    }
  }
  const flags = unit==='GiB' ? {modern:'4–16 GiB heap',modern128:'128 GiB heap',stock:'128 GiB heap'} : {};
  return bars(data,ranked,unit,{maxSeconds,flags,coverage})+excluded.join('');
}

function suiteChart(data,key,values,{scale,href,rss=false,exceptions,maxSeconds,coverage=''}) {
  return '<div><h3><a href="'+escapeText(href)+'">'+suiteNames[key]+'</a> <small>'+scale+'</small></h3>'+
    rankedBars(data,values,rss?'GiB':'s',exceptions,maxSeconds,coverage)+'</div>';
}

function engineComparison(data) {
  const names = {...data.engines,clickhouse:'ClickHouse'};
  const totals = data.totals;
  const direct = Object.keys(suiteNames).filter(key=>{
    const {clickhouse,clickhouseParquet} = data.suites[key].wallSeconds;
    return Number.isFinite(clickhouseParquet) && (!Number.isFinite(clickhouse) || clickhouseParquet<clickhouse);
  });
  const path = direct.length ? 'direct Parquet on '+direct.map(k=>suiteNames[k]).join(' and ')+
    (direct.length<Object.keys(suiteNames).length?', Iceberg elsewhere':'') : 'Iceberg on every suite';
  $('time-settings').textContent = 'Modern Trino and '+data.engines.stock+' each used a fixed 128 GiB heap. ClickHouse used its fastest complete run for each suite ('+path+').';
  if (totals) {
    $('rss-context').append(' It finished all '+totals.count+' queries in '+number(totals.lowHeapSeconds,2)+
      ' s with a peak RSS of '+number(totals.peakRssGiB,2)+' GiB. Spilling was disabled.');
  }
  choice('metric','Single-machine comparison',{time:'Elapsed time',rss:'Peak RSS'},'time',metric=>{
    const rss = metric==='rss';
    $('time-context').setAttribute('aria-hidden',rss);
    $('rss-context').setAttribute('aria-hidden',!rss);
    $('engine-comparison').innerHTML = Object.keys(suiteNames).map(key=>{
      const suite = data.suites[key];
      const {clickhouseParquet,...values} = rss ? suite.vmHwmGiB : suite.wallSeconds;
      if (!rss && direct.includes(key)) values.clickhouse = clickhouseParquet;
      const scale = key==='clickbench'?'100M rows':'SF100';
      const href = rss ? 'benchmarks.html?memory-suite='+key+'#rss'
        : 'benchmarks.html?single-suite='+key+'&suite='+key+'#single';
      return suiteChart({engines:names},key,values,{scale,href,rss,exceptions:suite.exceptions});
    }).join('');
    $('result-note').textContent = [rss?data.memoryNote:'',data.comparisonNote].filter(Boolean).join(' ');
  });
}

function clusterComparison(data,four) {
  const charts = $('cluster-comparison');
  if (!four) {
    charts.innerHTML='<p class="note">No four-worker results available.</p>';
    return;
  }
  charts.innerHTML = ['tpch','tpcds'].map(key=>{
    const href = 'benchmarks.html?workload='+key+'&cpu=64&build=latest#clusters';
    return suiteChart(data,key,four.cached[key],{scale:'SF1000, '+data.suites[key].count+' queries',href,coverage:coverageRow(1000,'warm',key)});
  }).join('');
  $('cluster-note').textContent = four.comparisonNote || '';
}

function bars(data,values,unit='s',{flags={},baseline='modern',digits=barDigits(values,unit),maxSeconds,coverage=''}={}) {
  const entries = Object.entries(values).filter(([,v])=>Number.isFinite(v)).sort((a,b)=>a[1]-b[1]);
  if (!entries.length) return '<p>No complete results for this selection.</p>';
  const max = maxSeconds ?? entries.at(-1)[1];
  return '<div class="bars">'+entries.map(([k,v])=>'<div class="bar '+(k===baseline?'modern':'')+'"><span>'+
    escapeText(data.engines[k])+(flags[k]?'<small>'+flags[k]+'</small>':'')+'</span><div class="track"><i style="width:'+100*v/max+'%"></i></div><b>'+
    number(v,digits)+' '+unit+'</b>'+
    (page==='benchmarks'?'<span class="relative">'+ratio(v,values[baseline])+'</span>':'')+'</div>').join('')+coverage+'</div>';
}

async function startOverview() {
  const data=await read('sf100');
  const total=data.totals;
  if (total && $('single-total')) {
    $('single-total').textContent='Across all three suites, the median times for '+total.count+' queries added up to '+
      number(total.wallSeconds.modern,2)+' seconds on Modern Trino and '+number(total.wallSeconds.stock,2)+' seconds on '+data.engines.stock+'. Modern was '+number(total.wallSeconds.stock/total.wallSeconds.modern,2)+'× faster overall.';
  }
  engineComparison(data);
  clickHouseCluster=await read('clickhouse-cluster').catch(()=>null);
  const cluster=await read('sf1000').catch(()=>null);
  const four=cluster?.shapes.find(row=>row.workers===4 && row.vcpus===64);
  overview(data,four);
  clusterComparison(data,four);
  if ($('ten-comparison')) await protect('ten-comparison',async()=>{
    const ten=await read('sf10000');
    const modes={warm:'Warm NVMe',s3:'Cold S3'};
    const maxSeconds=Math.max(...Object.keys(modes).flatMap(mode=>
      Object.values(ten.modes[mode]).flatMap(suite=>Object.values(suite.wallSeconds))));
    $('ten-comparison').innerHTML=Object.entries(modes).flatMap(([mode,label])=>
      Object.entries(ten.modes[mode]).map(([key,suite])=>suiteChart(ten,key,suite.wallSeconds,{
        maxSeconds,
        scale:label+', '+suite.commonCount+' of '+suite.count+' queries',
        coverage:coverageRow(10000,mode,key),
        href:'benchmarks.html?ten-cache='+mode+'&ten-suite='+key+'#ten-queries'
      }))).join('');
  });
  $(location.hash.slice(1))?.scrollIntoView();
}
if (page==='index') {
  startOverview().catch(error=>{
    console.error(error);
    for (const id of ['comparison-result','engine-comparison','cluster-comparison']) {
      $(id).innerHTML='<p class="caution">Data unavailable. <a href="benchmarks.html#raw">Check the downloads</a>.</p>';
    }
  });
}
