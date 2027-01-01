'use strict';

function ratio(other,modern) {
  if (!Number.isFinite(other) || !(modern>0)) return '—';
  const value=other/modern;
  return value>0 && value<.01 ? '&lt;0.01×' : number(value,2)+'×';
}

const sections=$('section-list');
const sectionToggle=$('section-toggle');
const narrow=matchMedia('(max-width:980px)');
function showSections(open) {
  sectionToggle.hidden=!narrow.matches;
  sectionToggle.setAttribute('aria-expanded',open);
  sections.hidden=narrow.matches && !open;
}
showSections(false);
narrow.addEventListener('change',()=>showSections(false));
sectionToggle.onclick=()=>showSections(sections.hidden);
sections.addEventListener('click',e=>{if (e.target.closest('a')) showSections(false);});
sections.addEventListener('keydown',e=>{
  if (narrow.matches && e.key==='Escape') {
    showSections(false);
    sectionToggle.focus();
  }
});

// SF10000 published wall medians are rounded to milliseconds before summing.
function queryValue(row,arm,metric) {
  if (metric==='wallMs' && row.medianWallMs) return row.medianWallMs[arm];
  if (arm==='modern' || arm==='stock') return median(row[arm].map(r=>r[metric]));
  return row.peerWallMs?.[arm];
}

// Totals and query counts use the same comparisons, including timeouts and wrong results.
function compareQueries(key,rows,arm,metric,iceberg) {
  return Object.entries(rows).map(([id,row])=>{
    const a=queryValue(row,'modern',metric);
    if (iceberg) {
      const result=iceberg.queries[id];
      const b=result.elapsedMs;
      const diff=result.strict ? a-b : null;
      const outcome=diff===null?'excluded':diff<0?'lower':diff>0?'higher':'tied';
      return {id,a,b,issue:result.reason,diff,outcome,result};
    }
    const b=queryValue(row,arm,metric);
    const issue=arm==='presto' && row.prestoRun && key==='tpcds' && id==='q21' ? 'Wrong row' :
      arm==='polars' && key==='clickbench' && id==='Q30' ? 'Wrong sum' :
      b===null && (arm==='clickhouseParquet'||arm==='datafusion') ? 'Timeout' : !Number.isFinite(b)?'Missing':'';
    const diff=issue || a===null ? null : a-b;
    const outcome=diff===null?'excluded':diff<0?'lower':diff>0?'higher':'tied';
    return {id,a,b,issue,diff,outcome};
  });
}

function elapsedChart(data,key,totals,rows,options={}) {
  const {shape,settings,exceptions={},scale,tenMode,geometric}=options;
  const ranked=[],excluded=[];
  for (const [engine,value] of Object.entries(totals)) {
    const reason=exceptions[engine] || (!Number.isFinite(value)?'No result':'');
    (reason?excluded:ranked).push({engine,value,reason});
  }
  ranked.sort((a,b)=>a.value-b.value);
  const max=scale || ranked.at(-1)?.value;
  const digits=shape || tenMode?1:2;
  function row({engine,value,reason}) {
    const name=escapeText(data.engines[engine]);
    const baseline=engine==='modern';
    const amount=Number.isFinite(value)?number(value,digits)+' s':'—';
    let href='',description='',count='—';
    if (rows && !baseline) {
      const pairs=compareQueries(key,rows,engine,'wallMs');
      const valid=pairs.filter(x=>x.diff!==null);
      const faster=valid.filter(x=>x.diff<0).length;
      if (valid.length) {
        const query=shape
          ? new URLSearchParams({...settings,'cluster-shape':shape,'cluster-against':engine})
          : new URLSearchParams({...settings,suite:key,against:engine});
        if (reason && valid.length<pairs.length) query.set(shape?'cluster-outcome':'outcome','excluded');
        href='?'+escapeText(query.toString())+(shape?'#cluster-queries':'#queries');
        description='Compare '+suiteNames[key]+' queries with '+name+'. Modern Trino was faster on '+faster+' of '+valid.length+' comparable queries.';
        count=faster+' / '+valid.length;
      }
    }
    if (tenMode) {
      const target=new URLSearchParams({'ten-cache':tenMode,'ten-suite':key,'ten-against':baseline?'stock':engine});
      href='?'+escapeText(target.toString())+'#ten-queries';
      const mean=number(geometric[engine],2)+' s';
      description=suiteNames[key]+', '+name+', geometric mean '+mean+'. Compare individual queries.';
      count=mean;
    }
    const tag=href?'a':'div';
    const link=href?' href="'+href+'" aria-label="'+description+' '+amount+'. '+
      (reason?escapeText(reason):ratio(value,totals.modern)+' Modern’s elapsed time')+'"':'';
    return '<'+tag+link+' class="bar'+(baseline?' modern':'')+(reason?' omitted':'')+'">'+
      '<span class="engine">'+name+'</span>'+
      (reason?'<span class="reason">'+escapeText(reason)+'</span>':'<div class="track"><i style="width:'+100*value/max+'%"></i></div>')+
      '<b>'+amount+'</b><span class="relative">'+(reason?'—':ratio(value,totals.modern))+'</span>'+
      '<span class="faster">'+count+'</span></'+tag+'>';
  }
  return '<div class="ranking"><div class="rank-head"><span>Engine</span><span>Sum of query medians</span>'+
    '<span>Elapsed</span><span>vs. Modern</span><span>'+(tenMode?'Geo. mean':'Modern faster')+'</span></div>'+
    '<div class="bars">'+ranked.map(row).join('')+excluded.map(row).join('')+
    (tenMode ? coverageRow(10000,tenMode,key) :
      shape==='4-64-cached' && !['same','dec29'].includes(settings.build) ? coverageRow(1000,'warm',key) : '')+'</div></div>';
}

function scaleLabel(key) {
  return key==='clickbench'?'100M rows':'SF100';
}

const machines = {r9g:'Graviton5',r8i:'Intel'};
let host = Object.hasOwn(machines,params.get('host')) ? params.get('host') : 'r9g';
const machineData = (doc,id=host) => id==='r9g' ? doc : doc.platforms[id];

function showSingle(data,key,rows) {
  const {machine,suites,totals} = machineData(data);
  const suite=suites[key];
  const {wallSeconds:wall, queryCpuSeconds:cpu, planningSeconds:plan}=totals;
  const summaryRow=(label,values,digits)=>'<tr><th>'+label+'</th>'+
    ['modern','stock'].map(k=>'<td>'+values[k].toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits})+' s</td>').join('')+
    '<td>'+ratio(values.stock,values.modern)+'</td></tr>';
  $('all-queries').innerHTML='<div class="spread"><h3>All '+totals.count+' queries</h3><span class="fine">'+escapeText(machine)+' / 32 vCPUs</span></div>'+
    '<table><thead><tr><th>Metric</th><th>Modern Trino</th><th>Trino 484</th><th>Ratio</th></tr></thead><tbody>'+
    summaryRow('Elapsed',wall,2)+summaryRow('Query CPU',cpu,1)+summaryRow('Planning',plan,3)+'</tbody></table>'+
    '<p class="fine">The geometric mean of the '+totals.count+' per-query speedups was '+number(totals.geomeanSpeedup,2)+'×.</p>';
  if ($('clickbench-link')) $('clickbench-link').hidden=key!=='clickbench';
  $('engine-context').textContent = host==='r9g'
    ? 'The Graviton5 runs used the same machine type. Some engines ran on different hosts.'
    : 'Intel uses the December 30 Modern build with the batch compiler off. ClickHouse on Iceberg ran ClickBench only.';
  $('single-scale').textContent=scaleLabel(key)+' / '+suite.count+' queries';
  const note=escapeText(suite.note).replace(/\b[qQ]\d+[ab]?\b/g,id=>{
    if (!rows?.[id] || !Object.hasOwn(rows[id].peerWallMs,suite.noteEngine)) return id;
    const query=new URLSearchParams({host,suite:key,against:suite.noteEngine,query:id});
    return '<a href="?'+escapeText(query.toString())+'#queries">'+id+'</a>';
  });
  $('single-result').innerHTML=elapsedChart(data,key,suite.wallSeconds,rows,{exceptions:suite.exceptions,settings:{host}})+
    '<p class="note">'+note+'</p>'+(suite.timingDetail?'<details><summary>Query timing details</summary><p>'+
      escapeText(suite.timingDetail)+'</p></details>':'');
}

function single(data) {
  $('snapshot').textContent='Data snapshot '+date(data.snapshot);
  $('external').innerHTML=Object.values(data.suites).map(s=>
    '<p><strong>'+escapeText(s.label)+'</strong> '+escapeText(s.reference)+' '+
    Object.entries(s.sources).filter(([,url])=>url.startsWith('https://raw.githubusercontent.com/ClickHouse/'))
      .map(([name,url])=>'<a href="'+escapeText(url)+'">'+escapeText(name)+'</a>').join(' / ')+'</p>').join('');
  $('single-chart').innerHTML='<div class="controls"><div id="host"></div></div><div id="all-queries" aria-live="polite"></div>'+
    '<div class="controls"><div id="single-suite"></div><span id="single-scale" class="fine"></span></div>'+
    '<div id="single-result" aria-live="polite"></div>';
  choice('single-suite','Single-node suite',suiteNames,Object.hasOwn(suiteNames,params.get('suite'))?params.get('suite'):'tpch',
    key=>updateSingle?updateSingle(key):showSingle(data,key));
  choice('host','Single-machine processor',machines,host,value=>{
    host=value;
    const key=$('single-suite').querySelector('[aria-pressed=true]').value;
    if (updateSingle) updateSingle(key);
    else showSingle(data,key);
  });
  const heapTimes=$('heap-times');
  if (heapTimes) {
    const {wallSeconds:{modern,stock},lowHeapSeconds}=data.totals;
    const times={modern:data.totals.earlierFixedHeapSeconds,stock,modern16:lowHeapSeconds};
    const engines={...data.engines,modern16:data.engines.modern};
    const flags={modern:'128 GiB fixed',stock:'128 GiB fixed',modern16:'4–16 GiB'};
    heapTimes.innerHTML='<div class="spread fine"><span>December 30 heap test on Graviton5</span><span>Ratio to 16 GiB</span></div>'+
      bars({engines},times,'s',{flags,baseline:'modern16',digits:2});
  }
  $('memory-chart').innerHTML='<div class="controls"><div id="memory-suite"></div></div><div id="memory-result" aria-live="polite"></div>';
  choice('memory-suite','Peak RSS suite',suiteNames,'tpch',key=>{
    const s=data.suites[key];
    $('memory-result').innerHTML='<div class="spread fine"><span>'+scaleLabel(key)+'. Modern Trino took '+number(s.lowHeapSeconds,2)+' s with a 16 GiB heap limit.</span><span>Ratio to 16 GiB</span></div>'+
      rankedBars(data,s.vmHwmGiB,'GiB',s.exceptions)+'<p class="note">'+escapeText(s.rssNote)+'</p>';
  });
}

function copyButton(button,getText) {
  const label=button.textContent;
  let timer;
  button.onclick=async()=>{
    const value=getText();
    let copied=false;
    try {
      await navigator.clipboard.writeText(value);
      copied=true;
    } catch {
      const area=document.createElement('textarea');
      area.value=value;
      area.setAttribute('aria-label',label);
      area.className='copy-area';
      button.after(area);
      area.focus({preventScroll:true});
      area.select();
      try { copied=document.execCommand('copy'); } catch {}
      if (copied) {
        area.remove();
        button.focus({preventScroll:true});
      } else {
        area.onblur=()=>area.remove();
      }
    }
    button.textContent=copied?'Copied':'Select and copy below';
    clearTimeout(timer);
    timer=setTimeout(()=>button.textContent=label,2000);
  };
}
for (const button of document.querySelectorAll('[data-copy]')) {
  const links=button.dataset.files.split(' ').map(name=>new URL(name.endsWith('.html')?name:'data/'+name+'.json',location.href).href);
  links.unshift(new URL('benchmarks.html#method',location.href).href);
  copyButton(button,()=>$(button.dataset.copy).innerText+'\n\n'+links.join('\n'));
}

function median(values) {
  if (!values?.length || !values.every(Number.isFinite)) return null;
  const a=values.slice().sort((x,y)=>x-y);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}
const metrics={
  wallMs:'Elapsed time',cpuMs:'Query CPU',peakBytes:'Peak reservation',planningMs:'Planning'
};

const tenths = new Intl.NumberFormat('en-US', {minimumFractionDigits:1, maximumFractionDigits:1});
const hundredths = new Intl.NumberFormat('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});

// Keep the decimal point fixed down each column. Sort and compare the original samples.
function formatQueryValue(value, scale, signed=false) {
  if (!Number.isFinite(value)) return '—';
  const hundredthPrecision = scale === 1000 || scale === 2**30;
  const display = value / scale;
  const sign = signed && display > 0 ? '+' : '';
  const step = hundredthPrecision ? 0.01 : 0.1;
  const format = hundredthPrecision ? hundredths : tenths;
  if (display !== 0 && Math.abs(display) < step / 2) {
    return display < 0 ? '&gt;-' + format.format(step) : '&lt;' + sign + format.format(step);
  }
  return sign + format.format(display);
}
function optionList(values) {
  return Object.entries(values).map(([key,name])=>'<option value="'+escapeText(key)+'">'+escapeText(name)+'</option>').join('');
}
function selectValue(node,value) {
  if (Array.from(node.options).some(opt=>opt.value===value)) node.value=value;
}

function revealQuery(button) {
  const row=button.closest('tr');
  const top=document.querySelector('header').offsetHeight+row.closest('table').tHead.offsetHeight;
  window.scrollBy(0,row.getBoundingClientRect().top-top);
}

function queryExplorer(data,section) {
  const ten=section==='ten-queries';
  const distributed=section!=='queries';
  const peakUnit=ten?'GiB':'MiB',peakScale=ten?2**30:2**20;
  const compactStats=matchMedia('(max-width:600px)');
  const prefix=ten?'ten-':distributed?'cluster-':'';
  const local=name=>$(prefix+name);
  const field=name=>prefix+name;
  const mount=$(section).querySelector('.explorer');
  const suiteChoices=distributed?{tpch:'TPC-H',tpcds:'TPC-DS'}:suiteNames;
  const selector=(title,id,options={})=>'<label><span>'+title+'</span><select id="'+field(id)+'">'+optionList(options)+'</select></label>';
  mount.innerHTML=
    '<div class="spread query-head"><div id="'+field('suite')+'"></div><div id="'+field('view')+'"></div></div>'+
    '<div class="query-filters">'+(distributed?selector(ten?'Storage':'Configuration','shape'):selector('Processor','processor',machines))+
    selector('Compare with','against')+selector('Metric','metric',metrics)+'</div>'+
    '<div class="spread query-summary"><div class="outcomes" id="'+field('outcomes')+'" role="group"></div>'+
    '<p class="sr-only" id="'+field('status')+'" role="status" aria-atomic="true"></p>'+
    '<button type="button" class="query-limit" aria-controls="'+field('query-results')+'"></button></div>'+
    '<div class="query-window" id="'+field('query-results')+'"></div>'+
    '<button type="button" class="query-limit" aria-controls="'+field('query-results')+'"></button>'+
    '<p class="note" id="'+field('measure-note')+'"></p>';
  const results=local('query-results'),compare=local('against'),metric=local('metric');
  const shape=local('shape');
  if (!distributed) local('processor').onchange=()=>{
    const id=local('processor').value;
    $('host').querySelector('button[value="'+id+'"]').click();
  };
  const engineName = key => key==='iceberg' ? clickHouseName : key==='stock' && state?.baseline ? state.baseline : data.engines[key];
  const suites=local('suite'),views=local('view');
  if (ten) compactStats.addEventListener('change',()=>{if (state && mode==='table') render();});
  const limit=20,limits=mount.querySelectorAll('.query-limit');
  let state,mode,open=params.get(field('query')),all=params.get(field('rows'))==='all';
  // Keep a copied URL on the comparison being used, even when reached by scrolling.
  function bookmark() {
    if (location.hash!=='#'+section) history.replaceState(null,'',location.pathname+location.search+'#'+section);
  }
  mount.addEventListener('click',e=>{if (e.target.closest('button')) bookmark();},true);
  mount.addEventListener('change',bookmark,true);
  let outcome=params.get(field('outcome')) || 'all';
  let order=params.get(field('order')) || 'long';
  let ascending=params.get(field('dir'))==='asc' || (!params.has(field('dir')) && order==='id');
  if (order==='gain' || order==='cost') {
    ascending=order==='gain';
    order='change';
  }
  const toggle=(node,options,active,onChange)=>{
    node.className='choice';
    node.setAttribute('role','group');
    node.setAttribute('aria-label',node===views?'Result display':'Query suite');
    node.innerHTML=Object.entries(options).map(([k,label])=>'<button type="button" value="'+k+'">'+label+'</button>').join('');
    node.onclick=e=>{
      if (e.target.matches('button')) onChange(e.target.value);
    };
    setButton(node,active);
  };
  function setButton(node,value) {
    for (const b of node.children) b.setAttribute('aria-pressed',b.value===value);
  }
  mode=params.get(field('view'))==='table' || order==='change'?'table':'bars';
  toggle(views,{bars:'Bars',table:'Table'},mode,value=>{
    mode=value;
    setButton(views,value);
    remember(field('view'),value);
    render();
  });
  toggle(suites,suiteChoices,'',key=>{
    if (distributed) return state.onSuite(key);
    const target=$('single-suite');
    if (key!==state.key) Array.from(target.children).find(b=>b.value===key).click();
  });
  function clearOpen() {
    if (open) remember(field('query'),null);
    open=null;
  }
  function chooseMetric() {
    const trino=compare.value==='stock';
    metric.disabled=!trino;
    metric.parentElement.hidden=!trino;
    if (!trino) metric.value='wallMs';
    else selectValue(metric,params.get(metric.id));
  }
  for (const node of [compare,metric]) node.onchange=()=>{
    remember(node.id,node.value);
    if (node===compare) chooseMetric();
    clearSelection();
    render();
  };
  function clickHouseResult(x,display) {
    if (!x.result) return x.issue?'<span class="exception">'+x.issue+'</span>':display(x.b);
    const value=x.b===null?'Did not finish':display(x.b);
    const reason=x.issue?'<small class="ch-reason">'+escapeText(x.issue)+'</small>':'';
    return value+reason;
  }

  function change(next) {
    if (state && (next.key!==state.key || next.rows!==state.rows)) clearSelection();
    state=next;
    setButton(suites,state.key);
    $(section).querySelector('.scale').textContent=state.scale;
    const selected=params.get(compare.id) || compare.value;
    if (!distributed) local('processor').value=host;
    if (state.iceberg) state.peers.push('iceberg');
    const engines=Object.fromEntries(state.peers.map(k=>[k,engineName(k)]));
    compare.innerHTML=optionList(engines);
    selectValue(compare,selected);
    if (params.has(compare.id) && selected!==compare.value) remember(compare.id,compare.value);
    chooseMetric();
    if (shape) {
      shape.innerHTML=optionList(state.options)+(state.earlierOptions
        ? '<optgroup label="Earlier experiments">'+optionList(state.earlierOptions)+'</optgroup>' : '');
      selectValue(shape,state.current);
      shape.onchange=()=>state.onShape(shape.value);
    }
    render();
  }

  function clearSelection() {
    clearOpen();
    if (outcome!=='all') remember(field('outcome'),null);
    outcome='all';
  }

  // Every group covers the full selection, including rows below the display limit.
  function breakdown(values,m) {
    const groups={all:values,lower:[],higher:[],tied:[],excluded:[]};
    for (const pair of values) groups[pair.outcome].push(pair);
    const labels={
      all:'queries',
      lower:m==='wallMs'?'faster':'lower',
      higher:m==='wallMs'?'slower':'higher',
      tied:'tied',excluded:'excluded'
    };
    const keys=Object.keys(groups).filter(k=>groups[k].length);
    if (!keys.includes(outcome) || keys.length===2) {
      if (outcome!=='all') remember(field('outcome'),null);
      outcome='all';
    }
    const title={wallMs:'Modern Trino',cpuMs:'Modern CPU time',planningMs:'Modern planning time',peakBytes:'Modern peak reservation'}[m];
    const delta=key=>{
      if (m==='peakBytes' || key==='excluded' || key==='tied' || (key==='all' && groups.excluded.length)) return '';
      const total=groups[key].reduce((sum,x)=>sum+x.diff,0);
      return ' <span>'+formatQueryValue(total,1000,true)+' s</span>';
    };
    const text=k=>groups[k].length+' '+labels[k];
    const group=local('outcomes');
    group.setAttribute('aria-label',title+' by query');
    if (keys.length===2) {
      const k=keys[1];
      const subject=title+' was';
      group.innerHTML=k==='excluded'?'No comparable results.':subject+' '+labels[k]+' on all '+text('all')+'.'+delta(k);
    } else {
      const showTime=m!=='peakBytes';
      const changeLabel={wallMs:'Time change',cpuMs:'CPU change',planningMs:'Planning change'};
      group.innerHTML='<span class="outcome-title">'+(showTime?'Modern Trino<span>'+changeLabel[m]+'</span>':title)+'</span>'+keys.map(k=>
        '<button type="button" value="'+k+'" aria-pressed="'+(k===outcome)+'" aria-controls="'+results.id+'">'+
        (k==='all'?'Overall':text(k))+(delta(k) || (showTime?'<span>—</span>':''))+'</button>').join('');
    }
    return groups[outcome];
  }
  local('outcomes').onclick=e=>{
    const button=e.target.closest('button');
    if (!button || button.value===outcome) return;
    outcome=button.value;
    remember(field('outcome'),outcome==='all'?null:outcome);
    clearOpen();
    render();
    local('outcomes').querySelector('[aria-pressed=true]').focus({preventScroll:true});
  };

  function header(key,label,css='',name='') {
    const paired=Object.hasOwn(metrics,key);
    const column=paired?'long':key;
    const active=order===column && (!paired || key===metric.value);
    const direction=active?(ascending?'ascending':'descending'):'';
    const next=active?!ascending:column==='id';
    const description=(name || label)+(column==='long'?' (larger of the two values)':'')+
      ', sort '+(next?'ascending':'descending');
    return '<th scope="col" class="'+css+'"'+(active?' aria-sort="'+direction+'"':'')+'>'+
      '<button type="button" data-sort="'+key+'" title="'+escapeText(description)+'" aria-label="'+escapeText(description)+'">'+
      '<span>'+label+'</span><i aria-hidden="true"></i></button></th>';
  }
  function saveOrder() {
    remember(field('order'),order);
    remember(field('dir'),ascending?'asc':'desc');
  }
  function sortBy(button) {
    const key=button.dataset.sort;
    const paired=Object.hasOwn(metrics,key);
    ascending=button.closest('th').hasAttribute('aria-sort')?!ascending:key==='id';
    order=paired?'long':key;
    if (paired) {
      if (metric.value!==key) clearSelection();
      metric.value=key;
      remember(metric.id,key);
    }
    saveOrder();
    clearOpen();
    render();
    if (results.getBoundingClientRect().top<document.querySelector('header').offsetHeight) results.scrollIntoView();
    results.querySelector('[aria-sort] button').focus({preventScroll:true});
  }
  for (const button of limits) button.onclick=()=>{
    const below=button.parentElement===mount;
    all=!all;
    remember(field('rows'),all?'all':null);
    if (!all) clearOpen();
    render();
    if (below && all) {
      results.querySelectorAll('[data-query]')[limit].focus({preventScroll:true});
    } else if (below) {
      mount.scrollIntoView();
      limits[0].focus({preventScroll:true});
    }
  };

  function statsTable(visible,selected) {
    const columns=[
      ['wallMs','Elapsed',distributed?'s':'ms',distributed?1000:1],
      ['cpuMs','CPU','s',1000],
      ['peakBytes','Peak',peakUnit,peakScale],
      ['planningMs','Plan','ms',1]
    ];
    const headings=columns.map(([key,name,unit])=>header(key,name+' <small>'+unit+'</small>',
      key===selected?'chosen':'',metrics[key]+' in '+unit)).join('');
    const [,,unit,scale]=columns.find(([key])=>key===selected);
    const body=visible.map(x=>{
      const row=state.rows[x.id];
      const cells=columns.map(([key,,,scale])=>{
        const line=engine=>{
          const val=queryValue(row,engine,key);
          const label=engine==='modern'?'Modern':escapeText(engineName('stock'));
          return '<span class="stat-'+engine+'"><span class="sr-only">'+label+' </span>'+
            formatQueryValue(val,scale)+'</span>';
        };
        return '<td'+(selected===key?' class="chosen"':'')+'>'+line('modern')+line('stock')+'</td>';
      }).join('');
      return '<tr><td>'+queryButton(x.id)+'</td>'+cells+'<td>'+formatQueryValue(x.diff,scale,true)+'</td><td>'+ratio(x.b,x.a)+'</td></tr>';
    }).join('');
    return '<table class="query-table stats-table"><caption class="sr-only">Median query metrics. Peak is the Trino query reservation.</caption>'+
      '<colgroup><col><col><col><col><col><col><col></colgroup><thead><tr><th colspan="7"><div class="stat-key"><span class="engines"><span>Modern Trino</span><span>'+escapeText(engineName('stock'))+'</span></span><span>'+metrics[selected]+', Ratio</span></div></th></tr>'+
      '<tr>'+header('id','Query')+headings+header('change','Change <small>'+unit+'</small>','','Change in '+unit)+
      header('ratio','Ratio')+'</tr></thead><tbody>'+body+'</tbody></table>';
  }
  function queryButton(id) {
    return '<button class="query-id" type="button" data-query="'+escapeText(id)+'" aria-expanded="false">'+escapeText(id)+'</button>';
  }

  function render() {
    const {key,rows}=state;
    const arm=compare.value, m=metric.value;
    const peer=engineName(arm),isPeak=m==='peakBytes';
    const seconds=distributed && (m==='cpuMs' || m==='wallMs');
    const unit=isPeak?peakUnit:seconds?'s':'ms',divisor=isPeak?peakScale:seconds?1000:1;
    const iceberg=arm==='iceberg' ? state.iceberg : null;
    const source=iceberg && state.fullRows ? state.fullRows : rows;
    const pairs=compareQueries(key,source,arm,m,iceberg);
    results.classList.toggle('ch-query',!!iceberg);
    const values=breakdown(pairs,m);
    const count=values.length;
    const note=local('measure-note');
    note.textContent=state.note+(arm!=='stock'?' Only elapsed time is comparable for this pair.':'')+
      (arm==='polars' && key==='clickbench'?' Polars returned an incorrect sum on Q30.':'')+
      (isPeak || (mode==='table' && arm==='stock')?' Peak is Trino’s query memory reservation. Process RSS is measured separately.':'');
    if (iceberg) {
      note.innerHTML='December 30 ClickHouse timings against December 31 Modern medians, matched by query ID. Ratios divide ClickHouse time by Modern time. They require matching checksums, verified worker reads and the requested cache state. '+
        '<a href="#clickhouse-'+(ten?'10000':'1000')+'">Coverage and setup</a>';
    }
    // At 10 TB the seven-column table wraps digits on phones. A query still opens all metrics.
    const bars=mode==='bars',stats=!bars && arm==='stock' && !(ten && compactStats.matches);
    const scores={
      long:x=>Math.max(x.a,x.b),modern:x=>x.a,peer:x=>x.b,change:x=>x.diff,
      ratio:x=>x.a>0?x.b/x.a:null
    };
    if (order!=='id' && (!Object.hasOwn(scores,order) || (bars && order==='change') ||
        (stats && (order==='modern' || order==='peer')) || (!bars && !stats && order==='long'))) {
      order=bars || stats?'long':'modern';
      ascending=false;
      saveOrder();
    }
    // Rank the full suite before limiting it. Invalid comparisons stay out of numeric rankings.
    values.sort((x,y)=>{
      const byId=x.id.localeCompare(y.id);
      if (order==='id') return ascending?byId:-byId;
      const a=x.diff===null?null:scores[order](x),b=y.diff===null?null:scores[order](y);
      if (a===null || b===null) return a===b?byId:a===null?1:-1;
      return (ascending?a-b:b-a) || byId;
    });
    // Keep short suites such as the 22 TPC-H queries together.
    const canLimit=count>limit+2;
    if (!all && canLimit && open && values.findIndex(x=>x.id===open)>=limit) {
      all=true;
      remember(field('rows'),'all');
    }
    const visible=canLimit && !all?values.slice(0,limit):values;
    for (const button of limits) {
      button.hidden=!canLimit;
      button.setAttribute('aria-expanded',all);
      button.textContent=all?'Show first '+limit:'Show all '+count+(button===limits[0]?'':' queries');
    }
    local('status').textContent=suiteNames[key]+', '+metrics[m]+' against '+peer+'. '+
      local('outcomes').innerText.replaceAll('\n',' ')+'. Showing '+visible.length+' of '+count+' queries.';
    const max=Math.max(1,...values.flatMap(x=>[x.a,x.issue?0:x.b]));
    const display=value=>formatQueryValue(value,divisor);
    const line=value=>'<i style="width:'+(Number.isFinite(value)?100*value/max:0)+'%"></i>';
    const suffix=bars?'':' ('+unit+')';
    const label=iceberg?'Elapsed time (s)':'Median '+(m==='cpuMs'?'CPU time':metrics[m].toLowerCase())+' ('+unit+')';
    const concise={wallMs:'Elapsed',cpuMs:'CPU',peakBytes:'Peak',planningMs:'Plan'}[m]+' ('+unit+')';
    results.innerHTML=stats ? statsTable(visible,m) :
      '<table class="query-table '+mode+'-view"><caption class="sr-only">'+suiteNames[key]+' '+metrics[m]+
      ' in '+unit+'. Ratio divides '+escapeText(peer)+' by Modern Trino.</caption><thead><tr>'+header('id','Query')+
      (bars?header('long','<span>'+label+'</span><span>'+concise+'</span>','pair',label):'')+header('modern','Modern'+suffix,'q-modern')+
      header('peer',(iceberg?'ClickHouse':escapeText(peer))+suffix,'q-peer',peer+suffix)+
      (!bars?header('change','Change ('+unit+')','q-delta'):'')+header('ratio','Ratio')+'</tr></thead><tbody>'+
      visible.map(x=>'<tr><td>'+queryButton(x.id)+'</td>'+
        (bars?'<td class="pair" aria-hidden="true">'+line(x.a)+line(x.issue?null:x.b)+'</td>':'')+
        '<td class="q-modern">'+display(x.a)+'</td><td>'+clickHouseResult(x,display)+'</td>'+
        (!bars?'<td>'+formatQueryValue(x.diff,divisor,true)+'</td>':'')+
        '<td>'+(x.issue?'—':ratio(x.b,x.a))+'</td></tr>').join('')+'</tbody></table>';
    if (open) {
      const button=Array.from(results.querySelectorAll('[data-query]')).find(b=>b.dataset.query===open);
      if (button) expand(button);
      else clearOpen();
    }
  }

  function expand(button) {
    const row=button.closest('tr');
    const iceberg=compare.value==='iceberg' ? state.iceberg : null;
    const item=(iceberg && state.fullRows ? state.fullRows : state.rows)[open];
    const detail=document.createElement('tr');
    detail.className='query-detail';
    button.setAttribute('aria-expanded','true');
    const arm=compare.value;
    const trino=arm==='stock';
    const peer=escapeText(engineName(arm));
    const comparison=compareQueries(state.key,{[open]:item},arm,'wallMs',iceberg)[0];
    const stats=Object.entries(metrics).map(([k,name])=>{
      const isPeak=k==='peakBytes';
      const seconds=ten && (k==='wallMs' || k==='cpuMs');
      const scale=isPeak?peakScale:seconds?1000:1;
      const unit=isPeak?peakUnit:seconds?'s':'ms';
      const value=key=>formatQueryValue(queryValue(item,key,k),scale);
      const other=trino?value('stock'):k!=='wallMs'?'—':clickHouseResult(comparison,v=>formatQueryValue(v,scale));
      return '<tr><th>'+name+' ('+unit+')</th><td>'+value('modern')+'</td><td>'+other+'</td></tr>';
    }).join('');
    let exchange='',check='';
    if (ten) {
      const traffic=engine=>formatQueryValue(queryValue(item,engine,'exchangeBytes'),2**30);
      exchange='<tr><th>Exchange (GiB)</th><td>'+traffic('modern')+'</td><td>'+(trino?traffic('stock'):'—')+'</td></tr>';
      const parity=state.checks[state.key+'/'+open];
      if (state.key==='tpch' && open==='q03') check='LIMIT 10 splits ties. Only the row counts are comparable.';
      else if (!trino && !iceberg && parity[arm]!=='same') check=peer+' matched the Trino 484 row count but differed on the checksum.';
      const fallback=item.modern.filter(p=>p.tasks!==p.v2Tasks);
      if (fallback.length) check+=' One task ran on the original engine in '+(fallback.length===2?'both passes.':'one pass.');
    }
    if (arm==='presto' && item.prestoRun) {
      check=comparison.issue ? 'One wrong row out of 100. Presto rounded 1.5014 to 1.50. Excluded from the win count. ' :
        item.prestoRun.checksum==='differs' ? 'The checksum differed because of decimal precision. ' : '';
      check+='Presto C++ passes in ms — '+item.prestoRun.passesMs.map(v=>number(v,1)).join(', ')+'.';
    }
    if (iceberg) {
      const r=comparison.result;
      const info=r.elapsedMs===null ? r.cause || r.reason :
        (r.checksum==='exact'?'Checksum matched':'Checksum differed')+'. Workers that read data: '+r.readers;
      check=escapeText(info)+'. '+(r.strict?'Included in the matched subset.':'Excluded from the matched subset.')+' '+check;
    }
    detail.innerHTML='<td colspan="'+row.cells.length+'"><div class="detail-content">'+
      '<div class="sql-head"><strong>'+suiteNames[state.key]+' '+escapeText(open)+' / '+state.scale+
      (distributed?' / '+escapeText(shape.selectedOptions[0].textContent):'')+'</strong>'+
      '<button type="button" class="copy-link">Copy link</button></div>'+
      '<table><thead><tr><th>'+(iceberg?'Per query':'Median per query')+'</th><th>Modern</th><th>'+peer+'</th></tr></thead><tbody>'+stats+exchange+
      '<tr><th>Timed passes</th><td>'+item.modern.length+'</td><td>'+(iceberg?(comparison.b===null?'—':1):trino?item.stock.length:(arm==='presto'?item.prestoRun?.passesMs.length:item[arm]?.length) ?? '—')+'</td></tr></tbody></table>'+
      (check?'<p class="fine">'+check+'</p>':'')+
      '<div class="sql-head"><strong>Trino SQL</strong><button type="button" class="copy-sql" disabled>Copy SQL</button></div><pre tabindex="0">Loading SQL…</pre></div></td>';
    row.after(detail);
    copyButton(detail.querySelector('.copy-link'),()=>{
      const query=new URLSearchParams(distributed?state.settings:{host,suite:state.key});
      if (distributed && !ten) query.set('cluster-shape',state.shape);
      query.set(compare.id,arm);
      if (metric.value!=='wallMs') query.set(metric.id,metric.value);
      if (mode!=='bars') query.set(field('view'),mode);
      if (outcome!=='all') query.set(field('outcome'),outcome);
      if (all) query.set(field('rows'),'all');
      query.set(field('order'),order);
      query.set(field('dir'),ascending?'asc':'desc');
      query.set(field('query'),button.dataset.query);
      return new URL('?'+query+'#'+section,location.href).href;
    });
    const pre=detail.querySelector('pre'),copy=detail.querySelector('.copy-sql');
    const key=state.key+'/'+open;
    read(ten?'sf10000-sql':distributed?'cluster-sql':'sql').then(sql=>{
      pre.textContent=sql[key] || 'SQL unavailable.';
      if (sql[key]) {
        copy.disabled=false;
        copyButton(copy,()=>pre.textContent);
      }
    }).catch(()=>pre.textContent='SQL unavailable.');
  }
  results.onclick=e=>{
    const sort=e.target.closest('[data-sort]');
    if (sort) return sortBy(sort);
    const button=e.target.closest('[data-query]');
    if (!button) return;
    const id=button.dataset.query;
    const previous=results.querySelector('.query-detail');
    if (previous) {
      results.querySelector('[aria-expanded=true]').setAttribute('aria-expanded','false');
      previous.remove();
    }
    open=id===open?null:id;
    remember(field('query'),open);
    if (open) {
      expand(button);
      revealQuery(button);
    }
    button.focus({preventScroll:true});
  };
  return change;
}

// Verify the samples before enabling links from the totals to individual queries.
function checkResults(rows,totals,count,cpu={}) {
  const entries=Object.values(rows);
  if (entries.length!==count || !count) throw Error('Query count differs from suite');
  function checkTotal(arm,metric,expected) {
    const values=entries.map(row=>arm==='modern' || arm==='stock'
      ? median(row[arm].map(sample=>sample[metric])) : row.peerWallMs?.[arm]);
    if (expected===null && values.some(v=>v===null)) return;
    const seconds=values.reduce((sum,v)=>sum+v,0)/1000;
    // Timings in the source reports round to tenths of a second.
    if (!Number.isFinite(expected) || !values.every(Number.isFinite) || Math.abs(seconds-expected)>.051) {
      throw Error('Query measurements differ from suite totals for '+arm);
    }
  }
  for (const [arm,total] of Object.entries(totals)) checkTotal(arm,'wallMs',total);
  for (const [arm,total] of Object.entries(cpu)) checkTotal(arm,'cpuMs',total);
}

let updateSingle;
async function singleQueries(data) {
  const [measurements,times]=await Promise.all([read('single-runs'),read('queries')]);
  if (measurements.snapshot!==data.snapshot || times.snapshot!==data.snapshot) throw Error('Single-node snapshot mismatch');
  for (const id of Object.keys(machines)) {
    for (const [key,suite] of Object.entries(machineData(data,id).suites)) {
      const rows=machineData(measurements,id).suites[key];
      for (const [query,row] of Object.entries(rows)) row.peerWallMs=machineData(times,id).suites[key][query];
      checkResults(rows,suite.wallSeconds,suite.count,suite.queryCpuSeconds);
    }
  }
  const change=queryExplorer(data,'queries');
  updateSingle=key=>{
    const rows=machineData(measurements).suites[key];
    const peers=Object.keys(data.engines).filter(k=>k!=='modern' && Object.hasOwn(Object.values(rows)[0].peerWallMs,k));
    showSingle(data,key,rows);
    const note='Ratios divide the comparison value by Modern.';
    if (params.has('suite') || params.has('single-suite')) remember('suite',key);
    change({key,rows,peers,note,scale:scaleLabel(key)});
  };
  updateSingle($('single-suite').querySelector('[aria-pressed=true]').value);
}

const clusterSuites={tpch:'TPC-H',tpcds:'TPC-DS'};
function clusterName(row) {
  return row.workers+' × '+row.type.replace('r9gd.','').replace('xlarge','xl');
}

function clusters(data,cluster) {
  const historyPanel=$('earlier-experiments');
  const experiment=$('experiment');
  const heaps={latest:'Tuned heap',fixed:'Equal heaps'};
  const labels={...heaps,dec29:'Worker count',same:'Same Modern build'};
  const archived=value=>value==='dec29' || value==='same';
  const configurations=value=>archived(value)?cluster.previousShapes:cluster.shapes;
  const baseline=(row,prior)=>prior?'Earlier Trino':row.baseline;
  const configFor=r=>configurations(r.build).find(row=>row.workers===r.workers && row.type===r.workerType);
  const id=(row,storage=row.storage)=>[row.workers,row.vcpus,storage].join('-');
  const optionId=r=>id(r)+'-'+r.build;
  let change,runs;
  let current=params.get('cluster-shape') || '4-64-cached';
  let key=params.get('workload')==='tpch'?'tpch':'tpcds';
  let cpus=params.get('cpu')==='32' || current.includes('-32-')?32:64;
  let build=params.get('build');
  if (!archived(build)) {
    if (cpus===32 || /^8-|^1-64-s3/.test(current)) build='dec29';
    else build=build==='fixed'?'fixed':'latest';
  }
  let heap=build==='fixed'?'fixed':'latest';
  if (archived(build)) {
    historyPanel.open=true;
    if (location.hash==='#clusters') history.replaceState(null,'',location.pathname+location.search+'#earlier-experiments');
  }

  function renderCharts(target,key,build,cpus) {
    const same=build==='same',fixed=build==='fixed';
    const shapes=configurations(build).filter(row=>row.vcpus===cpus && (!fixed || row.fixed) && (!same || row.comparison?.[key]));
    shapes.sort((a,b)=>(a.workers===1)-(b.workers===1));
    const sets=runs?.sets.filter(r=>r.suite===key && r.vcpus===cpus && r.build===build) || [];
    const times=row=>({...row[fixed?'fixed':'cached'][key],...(same?row.comparison[key]:{})});
    const max=Math.max(...shapes.flatMap(row=>Object.values(times(row)).filter(Number.isFinite)));
    const context=archived(build)?cpus+' worker vCPUs':labels[build];
    target.innerHTML='<div class="fine">'+suiteNames[key]+' at SF1000 / '+data.suites[key].count+' queries / warm NVMe / '+context+'</div>'+
      shapes.map(row=>{
        const values=times(row);
        const separate=row.type.endsWith('.2xlarge');
        const trino={modern:values.modern,stock:values.stock};
        const peers=Object.entries(values).filter(([k,v])=>!Object.hasOwn(trino,k)&&Number.isFinite(v));
        const shape=id(row,'cached');
        const rows=sets.find(r=>id(r)===shape)?.queries;
        const settings={workload:key,cpu:cpus,build};
        const engines={...data.engines,stock:baseline(row,same)};
        const geo=!same && row[fixed?'fixedGeomeanSpeedup':'geomeanSpeedup']?.[key];
        const heap=archived(build)?'':row.workers===1?'80% heap, ':fixed?'100 GiB each, ':'64 GiB Modern, ';
        return '<div class="cluster"><div class="spread"><h3>'+row.workers+' × '+escapeText(row.type)+'</h3>'+
          (geo?'<span class="geo">'+heap+'Geo. mean vs. 484 '+number(geo,2)+'×</span>':'')+'</div>'+
          elapsedChart({engines},key,separate?trino:values,rows,{shape,settings,scale:max})+
          (row.workers===1 && !same?'<p class="fine">Trino 484 spent much of this run waiting for its own <a href="#loopback">HTTP exchange</a>.</p>':'')+
          (separate&&peers.length?'<p class="fine">Separate clusters, unmatched hosts. '+peers.sort((a,b)=>a[1]-b[1]).map(([k,v])=>escapeText(data.engines[k])+' '+number(v)+' s').join(', ')+'.</p>':'')+'</div>';
      }).join('');
    return shapes.map(row=>'<p><strong>'+escapeText(clusterName(row))+'</strong> '+
      (same?'Dec 28':escapeText(row.measured))+', '+escapeText(same?'Trino ('+cluster.comparisonStockDate+')':row.baseline)+'. '+
      escapeText(same?row.comparison.note:row.notes[key])+'</p>').join('');
  }

  function showQueries() {
    if (!change) return;
    const choices=runs.sets.filter(r=>r.suite===key && (historyPanel.open || !archived(r.build)));
    // Keep the two four-worker NVMe comparisons together, in chart order.
    const order=r=>[4,8,1].indexOf(r.workers);
    choices.sort((a,b)=>b.vcpus-a.vcpus || order(a)-order(b) ||
      a.storage.localeCompare(b.storage) || (a.build==='fixed')-(b.build==='fixed'));
    const matching=choices.filter(r=>r.vcpus===cpus && r.build===build);
    const active=matching.find(r=>id(r)===current) || matching[0];
    if (!active) throw Error('Missing cluster configuration');
    current=id(active);
    if (params.has('cluster-shape') && params.get('cluster-shape')!==current) remember('cluster-shape',current);
    const options={},earlierOptions={};
    for (const r of choices) {
      const storage=r.storage==='s3'?'S3':'NVMe';
      const layout=r.workers+(r.workers===1?' worker':' workers')+', '+storage;
      if (archived(r.build)) {
        earlierOptions[optionId(r)]=r.workers+' × '+(r.vcpus/r.workers)+' vCPUs, '+storage+(r.build==='same'?', same build':'');
      } else {
        options[optionId(r)]=layout+(r.modernHeapGiB?', '+r.modernHeapGiB+' GiB':'');
      }
    }
    const first=Object.values(active.queries)[0];
    const peers=['stock',...Object.keys(first.peerWallMs || {})];
    const description=archived(build)?'Earlier experiment. '+labels[build]+', '+cpus+' worker vCPUs. ':
      active.workers===1?'Both Trino builds used about 400 GiB of heap. ':
      'Modern used '+active.modernHeapGiB+' GiB per worker and Trino 484 used 100 GiB. ';
    const note=description+
      (active.storage==='s3'?'File cache off. ':'')+
      (active.paired?'Both Trino builds shared hosts. ':'Trino builds ran on separate hosts. ')+
      (active.workerType.endsWith('.2xlarge')?'Host IPC varied. ':'')+
      (active.build==='dec29' && active.storage==='cached' && active.workers>1 && key==='tpcds'?'One q64 task ran on the original engine in one pass. ':'')+
      (peers.includes('presto')?'Presto C++ ran separately. Its q21 timing counts toward TPC-DS total time only. ':peers.length>1?'StarRocks and Doris ran on separate clusters. ':'')+'Ratios divide the comparison value by Modern.';
    const iceberg=active.workers===4 && build==='latest' && runs.commit===clickHouseCluster?.modern ?
      clickHouseSuite(1000,active.storage==='s3'?'s3':'warm',key) : null;
    change({key,rows:active.queries,iceberg,peers,options,earlierOptions:historyPanel.open?earlierOptions:null,current:optionId(active),shape:current,note,
      baseline:baseline(configFor(active),active.build==='same'),
      scale:'SF'+runs.scaleFactor,settings:{workload:key,cpu:cpus,build},
      onSuite:value=>{if (value!==key) select(value,build,cpus);},
      onShape:value=>{
        const next=choices.find(r=>optionId(r)===value);
        current=id(next);
        remember('cluster-shape',current);
        select(key,next.build,next.vcpus);
      }});
  }

  function show() {
    if (build==='same' && key!=='tpcds') build='dec29';
    if (build!=='dec29') cpus=64;
    if (archived(build)) experiment.value=[key,build,cpus].join('-');
    else heap=build;
    for (const [name,selected] of [['workload',key],['build',heap]]) {
      for (const button of $(name).children) button.setAttribute('aria-pressed',button.value===selected);
    }
    let details=renderCharts($('cluster-chart'),key,heap,64);
    $('host-notes').hidden=!historyPanel.open;
    if (historyPanel.open) {
      const [suite,archive,count]=experiment.value.split('-');
      const same=archive==='same';
      $('experiment-note').textContent=same
        ? 'Modern used the same build on one, four and eight workers. The baseline was an earlier upstream Trino build.'
        : 'The baseline was Trino 484. Modern used a different build on one worker than on multiple workers.';
      $('host-notes').textContent=same?cluster.previousCaveat:count==='32'?cluster.caveat32:cluster.previousCaveat64;
      details+='<h3>Earlier experiments</h3>'+renderCharts($('earlier-chart'),suite,archive,Number(count));
    }
    $('run-info').innerHTML=details;
    showQueries();
  }
  function select(suite,variant,count) {
    key=suite;
    build=variant;
    cpus=count;
    show();
    remember('workload',key);
    remember('build',build);
    remember('cpu',String(cpus));
    if (location.hash==='#clusters' || location.hash==='#earlier-experiments') {
      const anchor=archived(build)?'#earlier-experiments':'#clusters';
      history.replaceState(null,'',location.pathname+location.search+anchor);
    }
  }
  // Keep the main comparison on the current release even for links into the archive.
  let ready=false;
  choice('workload','Cluster suite',clusterSuites,key,value=>{if (ready) select(value,heap,64);});
  choice('build','Heap comparison',heaps,heap,value=>{if (ready) select(key,value,64);});
  ready=true;
  experiment.onchange=()=>{
    const [suite,variant,count]=experiment.value.split('-');
    select(suite,variant,Number(count));
  };
  historyPanel.ontoggle=()=>{
    if (historyPanel.open && !archived(build)) {
      const [,variant,count]=experiment.value.split('-');
      select(key,variant,Number(count));
    } else if (!historyPanel.open && archived(build)) {
      select(key,heap,64);
    } else show();
  };
  show();
  const q=cluster.queue;
  $('drain').innerHTML='<p>On one r9gd.16xlarge, TPC-DS went from '+q.initial+' to '+q.prior+' s after changes to metadata, cache lookups and filtering. The worker still ran out of splits while the coordinator waited to hear it had room for more.</p>'+
    '<p>Reporting a drained queue promptly brought the default 256-split run to '+q.default+' s. Raising the limit to 2,048 on the previous build had taken '+q.raised+' s. These are single timed passes across hosts. On the same machine, the change took Stock from '+q.stockBefore+' to '+q.stockAfter+' s.</p><p>'+escapeText(q.throttled)+'</p>';
  return protect('distributed-explorer',async()=>{
    const measurements=await read('cluster-runs');
    if (measurements.snapshot!==cluster.snapshot) throw Error('Cluster snapshot mismatch');
    for (const set of measurements.sets) {
      const row=configFor(set);
      const storage=set.build==='fixed'?'fixed':set.storage;
      const totals={...row[storage][set.suite]};
      if (set.build==='same') Object.assign(totals,row.comparison[set.suite]);
      const metric=storage==='cached'?'queryCpuSeconds':storage+'QueryCpuSeconds';
      const cpu=set.build==='same'?undefined:row[metric]?.[set.suite];
      checkResults(set.queries,totals,data.suites[set.suite].count,cpu);
    }
    runs=measurements;
    change=queryExplorer(data,'cluster-queries');
    show();
  });
}

async function tenTerabytes() {
  const [summary,runs]=await Promise.all([read('sf10000'),read('sf10000-runs')]);
  const modes={warm:'Warm NVMe',fill:'First pass',s3:'Cold S3'};
  const suites=Object.keys(clusterSuites);
  const common={};
  if (runs.snapshot!==summary.snapshot || runs.scaleFactor!==10000) throw Error('10 TB snapshot mismatch');
  for (const [mode,sets] of Object.entries(summary.modes)) {
    common[mode]={};
    for (const key of suites) {
      const suite=sets[key],queries=runs.modes[mode][key];
      const arms=Object.keys(suite.wallSeconds);
      const rows=Object.entries(queries).filter(([,row])=>arms.every(arm=>Number.isFinite(row.medianWallMs[arm])));
      if (Object.keys(queries).length!==suite.count || rows.length!==suite.commonCount) throw Error('10 TB coverage mismatch');
      for (const arm of arms) {
        const ms=rows.map(([,row])=>row.medianWallMs[arm]);
        if (Math.abs(ms.reduce((a,b)=>a+b,0)-suite.wallSeconds[arm]*1000)>.001) throw Error('10 TB total mismatch');
      }
      common[mode][key]=Object.fromEntries(rows);
    }
  }
  const change=queryExplorer(summary,'ten-queries');
  let suite=params.get('ten-suite')==='tpch'?'tpch':'tpcds';
  const note={
    warm:'StarRocks and Doris preloaded columns. Trino still fetched some ranges from S3.',
    fill:'All four engines started with empty local caches and wrote data from S3 to NVMe as they ran.',
    s3:'One pass per engine with table data caches off and metadata caches on.'
  };
  function queries(mode) {
    const totals=summary.modes[mode][suite];
    const peers=Object.keys(totals.wallSeconds).filter(k=>k!=='modern');
    const iceberg=runs.commit===clickHouseCluster?.modern ? clickHouseSuite(10000,mode,suite) : null;
    change({key:suite,rows:common[mode][suite],fullRows:runs.modes[mode][suite],iceberg,peers,options:modes,current:mode,scale:'SF10000',checks:runs.checks,
      note:'Only the '+totals.commonCount+' queries completed by all four ranked engines. Ratios divide the comparison value by Modern.',
      settings:{'ten-cache':mode,'ten-suite':suite},
      onSuite:key=>{
        if (suite===key) return;
        suite=key;
        remember('ten-suite',key);
        queries(mode);
      },
      onShape:value=>$('ten-cache').querySelector('button[value="'+value+'"]').click()
    });
  }
  function show(mode) {
    const sets=summary.modes[mode];
    $('ten-cold').hidden=mode!=='s3';
    $('ten-rankings').innerHTML='<p class="note">'+note[mode]+' Totals cover queries finished by Modern, Trino 484, StarRocks and Doris.</p>'+
      suites.map(key=>{
        const result=sets[key];
        return '<div class="spread"><h3>'+suiteNames[key]+'</h3><span class="fine">'+
          result.commonCount+' of '+result.count+' queries</span></div>'+
          elapsedChart(summary,key,result.wallSeconds,null,{tenMode:mode,geometric:result.geometricMeanSeconds});
      }).join('')+
      '<p>'+suites.map(k=>{
        const full=sets[k].modernFull;
        return 'All '+full.count+' '+suiteNames[k]+' queries took <strong>'+number(full.wallSeconds)+' s</strong> on Modern (geometric mean '+number(full.geometricMeanSeconds,2)+' s).';
      }).join(' ')+'</p>'+
      '<p class="note">Modern had the lowest total and geometric mean among the four ranked engines in both suites.'+
        ' <a href="#ten-exclusions">Excluded queries</a>, <a href="#ten-method">Checksum differences</a></p>';
    const q18=runs.modes[mode].tpch.q18.modern;
    if ($('ten-spill')) $('ten-spill').innerHTML='<table><caption>TPC-H q18 on Modern Trino, '+modes[mode]+', across eight workers</caption>'+
      '<thead><tr><th scope="col">Pass</th><th scope="col">Elapsed</th><th scope="col">Peak reserved</th><th scope="col">NVMe spill</th></tr></thead><tbody>'+
      q18.map((r,i)=>'<tr><th scope="row">'+(i+1)+'</th><td>'+number(r.wallMs/1000)+' s</td><td>'+number(r.peakBytes/2**30)+' GiB</td><td>'+number(r.spilledBytes/2**30)+' GiB</td></tr>').join('')+'</tbody></table>';
    const engines=Object.keys(sets.tpch.wallSeconds);
    const finished=sets.tpch.finished;
    $('ten-finished').innerHTML=finished?
      '<table><caption>Cold S3, all TPC-H queries each engine finished. These sums cover different query sets.</caption>'+
      '<thead><tr><th scope="col">Engine</th><th scope="col">Finished</th><th scope="col">Elapsed</th></tr></thead><tbody>'+
      engines.map(engine=>'<tr><th scope="row">'+escapeText(summary.engines[engine])+'</th><td>'+
        finished[engine].count+' of '+sets.tpch.count+'</td><td>'+number(finished[engine].wallSeconds)+' s</td></tr>').join('')+
      '</tbody></table>':'';
    const lost=suites.flatMap(key=>Object.keys(sets[key].excluded).map(id=>{
      const times=runs.modes[mode][key][id].medianWallMs;
      return '<tr><th scope="row">'+suiteNames[key]+' '+escapeText(id)+'</th>'+engines.map(k=>'<td>'+
        (times[k]===null?'Limit':number(times[k]/1000,2)+' s')+'</td>').join('')+'</tr>';
    }));
    $('ten-missing').innerHTML='<table><caption>'+modes[mode]+'. Limit indicates a memory failure.</caption><thead><tr><th scope="col">Query</th>'+
      engines.map(k=>'<th scope="col">'+escapeText(summary.engines[k])+'</th>').join('')+'</tr></thead><tbody>'+lost.join('')+'</tbody></table>';
    $('ten-cost').innerHTML='<table><caption>'+modes[mode]+'. Full passes, including failed queries.</caption>'+
      '<thead><tr><th scope="col">Measure</th><th scope="col">Modern</th><th scope="col">Trino 484</th><th scope="col">Modern share</th></tr></thead><tbody>'+
      suites.map(key=>['cpuSeconds','exchangeBytes'].map(metric=>{
        const cpu=metric==='cpuSeconds', unit=cpu?' s':' GiB';
        const values=['modern','stock'].map(engine=>{
          const passes=sets[key].passes[engine];
          return passes.reduce((sum,p)=>sum+p[metric],0)/passes.length/(cpu?1:2**30);
        });
        return '<tr><th scope="row">'+suiteNames[key]+(cpu?' CPU':' exchange')+'</th>'+
          values.map(v=>'<td>'+Math.round(v).toLocaleString('en-US')+unit+'</td>').join('')+
          '<td>'+number(100*values[0]/values[1])+'%</td></tr>';
      }).join('')).join('')+'</tbody></table>';
    queries(mode);
  }
  choice('ten-cache','10 TB file cache',modes,'warm',show);
}

function storage(data,cluster,cold) {
  if (cold.snapshot!==(cluster.cacheSnapshot || cluster.snapshot)) throw Error('Storage snapshot mismatch');
  $('storage-chart').innerHTML='<div class="controls"><div id="lake"></div></div><div id="cache-table" aria-live="polite"></div>';
  choice('lake','Cache comparison suite',clusterSuites,'tpcds',key=>{
    const rows=Object.values(cold.suites[key]);
    const sum=(engine,field)=>rows.reduce((total,row)=>total+row[engine][field],0)/1000;
    const engines=Object.keys(rows[0]).map(engine=>({engine,empty:sum(engine,'emptyMs'),warm:sum(engine,'warmMs')}))
      .sort((a,b)=>a.warm-b.warm);
    const max=Math.max(...engines.flatMap(x=>[x.empty,x.warm]));
    const cell=v=>'<td><span class="cache-track"><i style="width:'+v*100/max+'%"></i></span>'+number(v)+' s</td>';
    $('cache-table').innerHTML='<table><thead><tr><th>Engine</th><th>Empty cache</th><th>Warm cache</th><th>Time saved</th></tr></thead><tbody>'+
      engines.map(({engine,empty,warm})=>'<tr><th>'+escapeText(data.engines[engine])+'</th>'+cell(empty)+cell(warm)+'<td>'+number(100*(1-warm/empty))+'%</td></tr>').join('')+'</tbody></table>';
  });
  const shapes=cluster.shapes.filter(row=>row.s3);
  const link=(row,key,query)=>{
    const params=new URLSearchParams({workload:key,cpu:row.vcpus,'cluster-shape':row.workers+'-'+row.vcpus+'-s3'});
    if (query) params.set('cluster-query',query);
    return '<a href="?'+escapeText(params.toString())+'#cluster-queries">'+
      escapeText(query || clusterName(row))+'</a>';
  };
  $('direct-results').innerHTML='<table><caption>SF1000 with the file cache off †</caption>'+
    '<thead><tr><th>Suite and workers</th><th>Modern</th><th>Trino 484</th><th>484 / Modern</th><th>Presto C++</th><th>ClickHouse</th></tr></thead><tbody>'+
    Object.entries(clusterSuites).map(([key,name])=>shapes.map(row=>{
      const {modern,stock}=row.s3[key];
      const coverage=row.workers===4 ? coverageLink(1000,'s3',key) : '';
      return '<tr><th scope="row">'+name+' '+link(row,key)+'</th><td>'+number(modern)+' s</td><td>'+number(stock)+' s</td>'+
        '<td>'+ratio(stock,modern)+'</td><td>'+number(row.s3[key].presto)+' s</td><td>'+(coverage || '—')+'</td></tr>';
    }).join('')).join('')+'</tbody></table>';
  const slower=$('slower-queries');
  if (slower) slower.innerHTML=shapes.flatMap(row=>Object.entries(row.s3Regressions).flatMap(([key,queries])=>
    queries.map(q=>'<li><strong>'+escapeText(clusterName(row))+'</strong> '+suiteNames[key]+' '+link(row,key,q)+'</li>'))).join('');

}

function fusionTest(data) {
  const metrics={
    wallMs:['Elapsed','ms',1,1],
    cpuMs:['CPU','s',1000,2],
    inputBytes:['Input','GB',1e9,2],
    stages:['Stages','',1,0]
  };
  $('fusion-results').innerHTML='<div id="fusion"></div><div id="fusion-table" aria-live="polite"></div>';
  const choices=Object.fromEntries(Object.entries(metrics).map(([key,[name]])=>[key,name]));
  choice('fusion','Scan fusion metric',choices,'wallMs',key=>{
    const [label,unit,scale,digits]=metrics[key];
    const cell=value=>'<td>'+value.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits})+'</td>';
    const rows=Object.entries(data.queries).map(([id,samples])=>{
      const value=arm=>{
        const result=median(samples[arm].map(r=>r[key]));
        if (result===null) throw Error('Incomplete fusion measurements');
        return result/scale;
      };
      const off=value('off'),on=value('on');
      return '<tr><th scope="row">'+escapeText(id)+'</th>'+cell(off)+cell(on)+'<td>'+ratio(off,on)+'</td></tr>';
    });
    $('fusion-table').innerHTML='<table><caption>'+label+(unit?' ('+unit+')':'')+' with scan fusion off and on</caption>'+
      '<thead><tr><th>Query</th><th>Off</th><th>On</th><th>Off / On</th></tr></thead><tbody>'+rows.join('')+'</tbody></table>';
  });
}

function layouts(data) {
  $('profiles').innerHTML='<div class="controls"><div id="profile"></div></div><div id="lab"></div>';
  choice('profile','Parquet profile',Object.fromEntries(data.profiles.map(p=>[p.name,p.name+' / '+p.storage])),'A',name=>{
    const profile = data.profiles.find(r=>r.name===name);
    const delta = (a,b) => (a>b?'+':'')+number(100*(a/b-1))+'%';
    const ref = profile.results[0];
    $('lab').innerHTML = !ref?'<p>No complete run for this profile.</p>':'<table><caption>Wall seconds and file size relative to the original files</caption><thead><tr><th>Layout</th><th>TPC-H</th><th>ClickBench</th><th>Size</th></tr></thead><tbody>'+
      profile.results.map(r=>'<tr><th>'+escapeText(r.layout)+'</th>'+['tpchMs','clickbenchMs'].map(k=>'<td>'+number(r[k]/1000,2)+(r===ref?'':'<br><small>'+delta(r[k],ref[k])+'</small>')+'</td>').join('')+'<td>'+number(r.sizePercentOfOriginal)+'%</td></tr>').join('')+'</tbody></table>'+
      '<p>'+escapeText(profile.description)+'</p>';
  });
}


function focusSection() {
  const target=$(location.hash.slice(1));
  if (!target) return;
  const parent=target.closest('details');
  if (parent) parent.open=true;
  const expanded=target.querySelector('.query-id[aria-expanded=true]');
  if (expanded) revealQuery(expanded);
  else target.scrollIntoView();
  markCurrent();
}
async function benchmarks() {
  // Older overview links used the section anchor for the per-suite RSS chart.
  if (location.hash==='#memory' && params.has('memory-suite') && $('rss')) {
    history.replaceState(null,'',location.pathname+location.search+'#rss');
  }
  const data=await read('sf100');
  clickHouseCluster=await read('clickhouse-cluster').catch(()=>null);
  single(data);
  await Promise.all([
    protect('single-explorer',()=>singleQueries(data)),
    protect('cluster-chart',async()=>clusters(data,await read('sf1000'))),
    $('ten-rankings') && protect('ten-rankings',tenTerabytes),
    protect('storage-chart',async()=>storage(data,await read('sf1000'),await read('cache'))),
    protect('fusion-results',async()=>fusionTest(await read('scan-fusion'))),
    protect('profiles',async()=>layouts(await read('parquet')))
  ]);
  if (params.has('fusion') && location.hash==='#layouts') $('fusion-test').open=true;
  if (params.has('profile') && location.hash==='#layouts') $('layout-test').open=true;
  focusSection();
  markCurrent();
}
// Clicking the same fragment again must also reopen a collapsed note.
document.addEventListener('click',event=>{
  const link=event.target.closest('a[href^="#clickhouse-"]');
  if (link) $(link.hash.slice(1)).open=true;
});
addEventListener('hashchange',focusSection);
benchmarks().catch(error=>{
  console.error(error);
  for (const id of ['single-chart','single-explorer','memory-chart','cluster-chart','distributed-explorer','storage-chart','profiles']) {
    $(id).innerHTML='<p class="caution">Data unavailable. <a href="#raw">Check the downloads</a>.</p>';
  }
});
