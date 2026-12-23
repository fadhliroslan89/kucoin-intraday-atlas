'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const fmt=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
  const money=n=>Number.isFinite(n)?n>=1e9?'$'+fmt(n/1e9,2)+'B':n>=1e6?'$'+fmt(n/1e6,2)+'M':n>=1e3?'$'+fmt(n/1e3,0)+'K':'$'+fmt(n,0):'—';
  const price=n=>Number.isFinite(n)?n>=100?fmt(n,2):n>=1?fmt(n,4):n>=0.01?fmt(n,5):fmt(n,8):'—';
  const pc=n=>Number.isFinite(n)?`${n>0?'+':''}${fmt(n,2)}%`:'—';
  const time=t=>t?new Date(t).toLocaleTimeString('ms-MY',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kuala_Lumpur'}):'—';
  const cls=n=>n>0?'pos':n<0?'neg':'';
  const storageKey='intradayAtlasPaperJournalV1';
  let snapshot=null,selected=null,selectedInfo=null,bubbleSize='volume',bubblePeriod='24h',circles=[],records=[],lastPaint=0,quoteCache=new Map(),quoteFresh=false,quoteAt=0;
  const safeCoin=s=>/^[A-Z0-9]{2,22}-USDT$/.test(s||'');
  function readJournal(){try{const r=JSON.parse(localStorage.getItem(storageKey)||'[]');return Array.isArray(r)?r.filter(x=>x&&safeCoin(x.symbol)&&Number.isFinite(x.entry)&&x.entry>0&&Number.isFinite(x.capital)&&x.capital>0).slice(0,1000):[];}catch{return []}}
  records=readJournal();
  function save(){try{localStorage.setItem(storageKey,JSON.stringify(records));return true}catch{alert('Gagal simpan journal: storan browser penuh atau disekat. Eksport rekod dahulu.');return false}}
  const gateOkay=()=>snapshot?.gate?.status==='PAPER REVIEW'&&!snapshot?.stale;
  const currentBySymbol=s=>(!snapshot?.stale?snapshot?.coins?.find(c=>c.symbol===s):null)||(quoteFresh?quoteCache.get(s):null)||null;
  const journalQuote=s=>(quoteFresh&&Date.now()-quoteAt<=180000?quoteCache.get(s):null)||currentBySymbol(s);
  function showUpdated(){const s=snapshot;if(!s)return;$('lastSync').textContent=s.tickerAt?'Data '+time(s.tickerAt)+' MYT':'Menunggu API';}
  function gateUI(){
    const s=snapshot;if(!s)return;const g=s.gate||{status:'NO TRADE',reasons:['Belum ada data']};const paper=gateOkay();
    $('riskBar').classList.toggle('paper',paper);
    $('riskTitle').textContent=paper?'PAPER REVIEW — ANALISIS SAHAJA':'NO TRADE — ENTRY TIDAK DISARANKAN';
    $('riskDesc').textContent=(g.reasons||[]).join(' • ')+(paper?' • Tiada auto-order.':' • Scanner tidak mengeluarkan BUY.');
    $('metricPairs').textContent=s.allSpotUSDT||'—';
    $('metricScanned').textContent=`${s.scanDone||0}/${s.scanTotal||0}`;
    const b=s.breadth?.[bubblePeriod];
    $('metricBreadth').textContent=b?.percent===null||b?.percent===undefined?'—':b.percent+'%';
    $('breadthCaption').textContent=`Coin cair ${bubblePeriod.toUpperCase()} positif · ${b?.label||'menunggu data'}`;
    $('breadthCoverage').textContent=b?`${b.sample}/${b.total}`:'—';
    $('qualityCount').textContent=`${s.dataReady||0}/${s.selected||0}`;
    $('volumeConfirmed').textContent=String((s.coins||[]).filter(c=>c.volumeConfirmation?.status==='CONFIRMED').length);
    $('qualityAlert').textContent=s.stale?'DATA LAPUK':b?.quality==='READY'?'DATA TERSEDIA':'BELUM CUKUP';
    $('metricWatch').textContent=s.reviewed??'—';
    $('scanState').textContent=`Semakan ${s.scanDone}/${s.scanTotal} coin • ${s.scanning?'Menyediakan candle 1H/4H':'Kemas kini candle sekitar 10 minit sekali'} • ${s.stale?'DATA LAPUK':'Ticker '+time(s.tickerAt)+' MYT'}${s.lastError?' • Sebahagian data gagal dimuatkan':''}`;
  }

  function filtered(){if(!snapshot)return[];const minVol=Number($('volumeFilter').value),minScore=Number($('scoreFilter').value);return snapshot.coins.filter(c=>c.volume24>=minVol&&(minScore===0||c.score>=minScore)).sort((a,b)=>(b.score??0)-(a.score??0)||b.volume24-a.volume24)}
  function renderScanner(){
    const coins=filtered();
    $('coinRows').innerHTML=coins.length?coins.map(c=>`<tr data-coin="${esc(c.symbol)}" tabindex="0">
      <td><span class="sym">${esc(c.base)}</span><span class="small">${esc(c.symbol)}</span></td>
      <td class="${cls(c.change24)}">${pc(c.change24)}</td>
      <td class="${cls(c.momentum1h)}">${pc(c.momentum1h)}</td>
      <td class="${cls(c.momentum4h)}">${pc(c.momentum4h)}</td>
      <td>${money(c.volume24)}</td><td>${Number.isFinite(c.spread)?fmt(c.spread,4)+'%':'—'}</td>
      <td>${Number.isFinite(c.rvol1h)?fmt(c.rvol1h,2)+'×':'—'}</td>
      <td><span class="data-chip ${esc(c.volumeConfirmation?.status||'DATA')}">${esc(c.volumeConfirmation?.status||'DATA')}</span></td>
      <td><span class="data-chip ${esc(c.quality?.status||'PENDING')}">${esc(c.quality?.status||'PENDING')}</span></td>
      <td><b>${c.dataReady?c.score+'/100':'—'}</b></td>
      <td><span class="status-tag ${esc(c.status)}">${esc(c.status)}</span></td></tr>`).join(''):
      `<tr><td colspan="11" class="table-empty">Tiada coin memenuhi penapis sekarang. ${snapshot?.scanning?'Imbasan masih berjalan.':''} Cuba tukar skor minimum kepada Semua untuk memeriksa status DATA.</td></tr>`;
  }

  function renderDetail(){const c=selected&&currentBySymbol(selected);if(!c){$('coinDetail').innerHTML=`<span class="ring">◎</span><strong>Belum pilih coin</strong><p>Tekan bubble untuk lihat trend 1H/4H, spread, carta dan pelan risiko.</p>`;$('coinDetail').className='coin-placeholder';return;}$('coinDetail').className='coin-inside';const journalAllowed=gateOkay()&&c.status==='WATCH'&&c.quality?.status==='READY';$('coinDetail').innerHTML=`<div class="coin-heading"><div><strong>${esc(c.base)}</strong><div class="small">${esc(c.symbol)} · KUCOIN SPOT</div></div><span class="status-tag ${esc(c.status)}">${esc(c.status)}</span></div><p class="price-num">${price(c.price)} USDT</p><div class="coin-data"><div class="data-tile"><span>1H MOMENTUM</span><strong class="${cls(c.momentum1h)}">${pc(c.momentum1h)}</strong></div><div class="data-tile"><span>4H MOMENTUM</span><strong class="${cls(c.momentum4h)}">${pc(c.momentum4h)}</strong></div><div class="data-tile"><span>VOLUME 24H</span><strong>${money(c.volume24)}</strong></div><div class="data-tile"><span>SPREAD</span><strong>${Number.isFinite(c.spread)?fmt(c.spread,3)+'%':'—'}</strong></div><div class="data-tile"><span>TREND 1H / 4H</span><strong>${c.dataReady?(c.trend1h?'↑':'↓')+' / '+(c.trend4h?'↑':'↓'):'—'}</strong></div><div class="data-tile"><span>RSI 1H / RVOL 1H</span><strong>${Number.isFinite(c.rsi1h)?fmt(c.rsi1h,1):'—'} / ${Number.isFinite(c.rvol1h)?fmt(c.rvol1h,2)+'×':'—'}</strong></div></div><div class="detail-quality"><span class="data-chip ${esc(c.quality?.status||'PENDING')}">DATA ${esc(c.quality?.status||'PENDING')}</span><span class="data-chip ${esc(c.volumeConfirmation?.status||'DATA')}">VOLUME ${esc(c.volumeConfirmation?.status||'DATA')}</span><small>${esc(c.volumeConfirmation?.label||'Belum ada pengesahan')}</small></div><div class="chart-top">CARTA · CANDLE 1H YANG SUDAH TUTUP</div><canvas class="coin-chart" id="detailChart" aria-label="Carta harga 1 jam"></canvas><div class="detail-reason"><strong>${c.status==='WATCH'?'Calon kajian sahaja':'Status saringan'}:</strong> ${esc(c.reason||'Belum dianalisis')}<br/>${gateOkay()?'Risk Gate: PAPER REVIEW sahaja':'Risk Gate: NO TRADE'}. Skor tidak bermaksud peluang menang.</div><div class="detail-actions"><button id="paperEntry" class="main-btn" ${journalAllowed?'':'disabled'}>+ Paper Entry</button><a class="soft-btn" target="_blank" rel="noopener noreferrer" href="https://www.kucoin.com/trade/${encodeURIComponent(c.symbol)}">KuCoin Chart ↗</a></div>`;$('paperEntry').addEventListener('click',()=>openEntry(c));drawDetailChart();}
  async function loadCoinDetail(){if(!selected)return;try{const r=await fetch('/api/coin?symbol='+encodeURIComponent(selected),{cache:'no-store'});if(!r.ok)throw Error('Coin not ready');selectedInfo=await r.json();if(selectedInfo.symbol===selected)drawDetailChart();}catch{selectedInfo=null;drawDetailChart()}}
  function selectCoin(symbol){if(!safeCoin(symbol))return;selected=symbol;selectedInfo=null;renderDetail();loadCoinDetail();const p=new URL(window.location.href);p.searchParams.set('coin',symbol);history.replaceState(null,'',p);if(window.matchMedia('(max-width:980px)').matches)$('detailPanel').scrollIntoView({behavior:'smooth',block:'start'});}
  function drawDetailChart(){const canvas=$('detailChart');if(!canvas)return;const r=canvas.getBoundingClientRect();if(!r.width)return;const dpr=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);const rows=selectedInfo?.symbol===selected?selectedInfo.candles1h||[]:[];const values=rows.map(x=>x.close);const w=r.width,h=r.height;ctx.clearRect(0,0,w,h);ctx.strokeStyle='#183f48';ctx.lineWidth=1;for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(0,(i*h)/4);ctx.lineTo(w,(i*h)/4);ctx.stroke();}if(values.length<2){ctx.fillStyle='#8cafbb';ctx.font='12px sans-serif';ctx.textAlign='center';ctx.fillText('Sejarah 1H belum lengkap',w/2,h/2);return;}const mn=Math.min(...values),mx=Math.max(...values),range=mx-mn||1;ctx.strokeStyle=values.at(-1)>=values[0]?'#32deb3':'#ff7186';ctx.lineWidth=2;ctx.beginPath();values.forEach((v,i)=>{const x=6+(i/(values.length-1))*(w-12),y=8+((mx-v)/range)*(h-16);i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.stroke();}
  // Canvas bubble map: display top ticker candidates; visual size from 24h turnover or movement.
  function bubbleCandidates(){return (snapshot?.coins||[]).filter(c=>Number.isFinite(c.change24)&&Number.isFinite(c.volume24)).slice(0,30)}
  function bubbleValue(c){return bubblePeriod==='1h'?c.momentum1h:bubblePeriod==='4h'?c.momentum4h:c.change24}
  function bubbleLayout(w,h,coins){
    const mobile=w<540;const scale=mobile?.67:.95;
    const ranked=coins.map(c=>{const v=bubbleSize==='volume'?Math.log10(Math.max(c.volume24,1)):Math.sqrt(Math.abs(bubbleValue(c)||0));const base=bubbleSize==='volume'?Math.max(1,v-6):Math.min(4,v);return{c,r:Math.max(mobile?19:24,Math.min(mobile?39:60,(19+base*12)*scale))}}).sort((a,b)=>b.r-a.r);
    const placed=[];const cx=w/2,cy=h/2;for(const b of ranked){let assigned=false;for(let k=0;k<2500;k++){const theta=k*2.399963229728653;const rad=Math.sqrt(k)*7.3;const x=cx+Math.cos(theta)*rad,y=cy+Math.sin(theta)*rad;const safe=b.r+5;if(x<safe||x>w-safe||y<safe||y>h-safe)continue;if(placed.every(p=>Math.hypot(p.x-x,p.y-y)>=p.r+b.r+5)){placed.push({...b,x,y});assigned=true;break}}if(!assigned){const shrunk=b.r*.7;for(let k=0;k<1800;k++){const theta=k*2.399963229728653;const rad=Math.sqrt(k)*5.5;const x=cx+Math.cos(theta)*rad,y=cy+Math.sin(theta)*rad;const safe=shrunk+3;if(x<safe||x>w-safe||y<safe||y>h-safe)continue;if(placed.every(p=>Math.hypot(p.x-x,p.y-y)>=p.r+shrunk+4)){placed.push({...b,r:shrunk,x,y});break}}}}
    return placed;
  }
  function drawBubbles(){const canvas=$('bubbleCanvas');const box=canvas.getBoundingClientRect();if(!box.width)return;const dpr=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.round(box.width*dpr);canvas.height=Math.round(box.height*dpr);const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);const w=box.width,h=box.height;ctx.clearRect(0,0,w,h);const coins=bubbleCandidates();$('bubbleEmpty').classList.toggle('hidden',coins.length>0);if(!coins.length){circles=[];return;}circles=bubbleLayout(w,h-32,coins);
    circles.forEach(b=>{const c=b.c,value=bubbleValue(c),unknown=!Number.isFinite(value),up=value>=0,selectedBubble=selected===c.symbol;const g=ctx.createRadialGradient(b.x-b.r*.3,b.y-b.r*.45,b.r*.1,b.x,b.y,b.r);g.addColorStop(0,unknown?'#324c61':up?'#217869':'#8f344a');g.addColorStop(1,unknown?'#152a3c':up?'#0b403d':'#3b2234');ctx.fillStyle=g;ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,Math.PI*2);ctx.fill();ctx.lineWidth=selectedBubble?3:1.5;ctx.strokeStyle=selectedBubble?'#f5dfa0':(unknown?'#658da0':up?'#34dcaa':'#f47b8f');ctx.stroke();ctx.fillStyle='#e5fef8';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`800 ${Math.max(10,Math.min(15,b.r*.32))}px sans-serif`;ctx.fillText(c.base,b.x,b.y-5,Math.max(25,b.r*1.8));ctx.fillStyle=unknown?'#b6c4cf':up?'#86ffd5':'#ffc2ca';ctx.font=`700 ${Math.max(9,Math.min(13,b.r*.28))}px sans-serif`;ctx.fillText(pc(value),b.x,b.y+11,b.r*1.75)});
  }
  function canvasClick(ev){const canvas=$('bubbleCanvas');const r=canvas.getBoundingClientRect();const x=ev.clientX-r.left,y=ev.clientY-r.top;const chosen=circles.find(c=>Math.hypot(c.x-x,c.y-y)<=c.r);if(chosen)selectCoin(chosen.c.symbol)}
  // PAPER journal. No exchange credentials and no order submission.
  function openEntry(c){if(!gateOkay()||c.status!=='WATCH')return;selected=c.symbol;$('entryCoinLabel').textContent=c.symbol+' • PLAN PAPER';$('entryPrice').value=c.price;$('entryCapital').value=100;$('entryNotes').value='';$('entryDialog').showModal();}
  function addEntry(e){e.preventDefault();const c=currentBySymbol(selected);const entry=Number($('entryPrice').value),capital=Number($('entryCapital').value);if(!c||!gateOkay()||c.status!=='WATCH'||!Number.isFinite(entry)||entry<=0||!Number.isFinite(capital)||capital<1){alert('Entry tidak dibenarkan: semak harga/modal dan Risk Gate.');return;}
    records.unshift({id:Date.now()+'-'+Math.random().toString(36).slice(2,8),symbol:selected,entry,capital,openedAt:Date.now(),notes:$('entryNotes').value.slice(0,500),exit:null,lowSeen:entry,highSeen:entry,lastObservedAt:Date.now()});save();$('entryDialog').close();renderJournal();fetchOpenQuotes().then(renderJournal);document.querySelector('.journal-panel').scrollIntoView({behavior:'smooth'});
  }
  function pnl(trade,exitPrice){const fee=0.001;return trade.capital*(exitPrice/trade.entry)*(1-fee)-trade.capital*(1+fee)}
  function holdLabel(r){
    const dur=(r.closedAt||Date.now())-r.openedAt;
    const hrs=Math.max(0,dur/3600000);
    if(r.exit)return fmt(hrs,1)+'h · SELESAI';
    if(hrs>24)return fmt(hrs,1)+'h · >24H';
    if(hrs>=4)return fmt(hrs,1)+'h · 4–24H';
    return fmt(hrs,1)+'h · AWAL';
  }
  function renderJournal(){
    const closed=records.filter(r=>r.exit&&r.exit>0),opened=records.filter(r=>!r.exit);
    const closedNet=closed.reduce((s,r)=>s+pnl(r,r.exit),0),wins=closed.filter(r=>pnl(r,r.exit)>0).length;
    $('journalOpen').textContent=opened.length;
    $('journalWin').textContent=closed.length?fmt(wins/closed.length*100,1)+'%':'—';
    $('journalPnl').textContent=(closedNet>=0?'+':'')+fmt(closedNet,2)+' USDT';
    $('journalPnl').className=cls(closedNet);
    $('journalOver').textContent=opened.filter(r=>Date.now()-r.openedAt>24*3600e3).length;
    $('journalRows').innerHTML=records.length?records.slice(0,100).map(r=>{
      const live=journalQuote(r.symbol);const exit=r.exit||live?.bid||live?.price;
      const floating=exit?pnl(r,exit):null;
      const over=!r.exit&&Date.now()-r.openedAt>24*3600e3;
      const low=Number.isFinite(r.lowSeen)?r.lowSeen:null,high=Number.isFinite(r.highSeen)?r.highSeen:null;
      const adverse=low===null?null:(low/r.entry-1)*100;
      return `<tr><td><span class="sym">${esc(r.symbol)}</span><span class="small">Entry ${price(r.entry)}</span></td>
        <td>${new Date(r.openedAt).toLocaleString('ms-MY',{timeZone:'Asia/Kuala_Lumpur',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</td>
        <td>${fmt(r.capital,2)} USDT</td><td>${r.exit?price(r.exit):live?price(live.bid||live.price):'Data tiada'}</td>
        <td class="${cls(floating)}">${floating===null?'—':(floating>=0?'+':'')+fmt(floating,2)}</td>
        <td>${low===null?'—':price(low)+' / '+price(high)}<span class="small">Adverse: ${adverse===null?'—':pc(adverse)}</span></td>
        <td><span class="${over?'time-risk':''}">${holdLabel(r)}</span></td>
        <td>${r.exit?'CLOSED':over?'<span class="time-risk">SEMUKA EXIT</span>':'OPEN'}${!r.exit?'<span class="small">PNL anggaran</span>':''}</td>
        <td>${r.exit?'<span class="small">Direkod</span>':`<button class="table-action" data-close="${esc(r.id)}">Rekod Exit</button>`}</td></tr>`;
    }).join(''):`<tr><td colspan="9" class="table-empty">Belum ada paper trade. Posisi REAL tidak diimport atau ditarik daripada KuCoin.</td></tr>`;
  }

  function closeTrade(id){const r=records.find(x=>x.id===id&&!x.exit);if(!r)return;const live=currentBySymbol(r.symbol);const result=prompt('Masukkan harga exit sebenar untuk PAPER '+r.symbol+' (USDT).',String(live?.bid||live?.price||r.entry));if(result===null)return;const val=Number(result);if(!Number.isFinite(val)||val<=0){alert('Harga exit tidak sah');return;}r.exit=val;r.closedAt=Date.now();r.lowSeen=Math.min(Number.isFinite(r.lowSeen)?r.lowSeen:r.entry,val);r.highSeen=Math.max(Number.isFinite(r.highSeen)?r.highSeen:r.entry,val);save();renderJournal();}
  function exportJournal(){const data={app:'IntradayAtlas',schema:1,exportedAt:new Date().toISOString(),trades:records};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download='IntradayAtlas_Paper_Journal_'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}
  async function importJournal(e){const file=e.target.files?.[0];if(!file)return;try{if(file.size>2e6)throw Error('Fail terlalu besar');const data=JSON.parse(await file.text());if(data.app!=='IntradayAtlas'||data.schema!==1||!Array.isArray(data.trades))throw Error('Format backup bukan Intraday Atlas v1');const safe=data.trades.filter(r=>r&&safeCoin(r.symbol)&&Number.isFinite(r.entry)&&r.entry>0&&Number.isFinite(r.capital)&&r.capital>0&&Number.isFinite(r.openedAt)&&(!r.exit||(Number.isFinite(r.exit)&&r.exit>0))).slice(0,1000);if(!confirm(`Import ${safe.length} rekod? Ini akan menggantikan rekod semasa pada browser ini.`))return;records=safe;save();renderJournal();}catch(err){alert('Import gagal: '+err.message)}finally{e.target.value='';}}
  async function fetchOpenQuotes(){
    const symbols=[...new Set(records.filter(r=>!r.exit).map(r=>r.symbol))].filter(safeCoin).slice(0,30);
    if(!symbols.length){quoteCache.clear();quoteFresh=false;return;}
    try{
      const res=await fetch('/api/quotes?symbols='+encodeURIComponent(symbols.join(',')),{cache:'no-store'});
      if(!res.ok)throw Error('Quote HTTP '+res.status);
      const data=await res.json();
      if(data.stale || !data.tickerAt || Date.now()-data.tickerAt>180000)throw Error('Quote lapuk');
      quoteCache=new Map(data.quotes.map(q=>[q.symbol,q]));quoteFresh=true;quoteAt=Date.now();
      let changed=false;
      for(const r of records.filter(x=>!x.exit)){
        const quote=quoteCache.get(r.symbol);const q=quote?.bid>0?quote.bid:quote?.price;
        if(!Number.isFinite(q)||q<=0)continue;
        const low=Math.min(Number.isFinite(r.lowSeen)?r.lowSeen:r.entry,q);
        const high=Math.max(Number.isFinite(r.highSeen)?r.highSeen:r.entry,q);
        if(low!==r.lowSeen||high!==r.highSeen){r.lowSeen=low;r.highSeen=high;changed=true;}
        r.lastObservedAt=Date.now();
      }
      if(changed)save();
    }catch{quoteCache.clear();quoteFresh=false;}
  }
  async function fetchOverview(){try{const r=await fetch('/api/overview',{cache:'no-store',headers:{'Accept':'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);snapshot=await r.json();showUpdated();gateUI();renderScanner();renderDetail();drawBubbles();await fetchOpenQuotes();renderJournal();if(selected && (!selectedInfo||Date.now()-lastPaint>3*60e3)){lastPaint=Date.now();loadCoinDetail()}}catch(err){$('riskTitle').textContent='NO TRADE — SERVER OFFLINE / DATA LAPUK';$('riskDesc').textContent='Tidak dapat mengambil data KuCoin: '+err.message;$('lastSync').textContent='OFFLINE';$('scanState').textContent='Scanner tidak tersedia. Jangan gunakan bacaan lama sebagai isyarat.';snapshot=null;quoteCache.clear();quoteFresh=false;renderScanner();drawBubbles();renderJournal();}}
  document.querySelectorAll('[data-period]').forEach(b=>b.addEventListener('click',()=>{bubblePeriod=b.dataset.period;document.querySelectorAll('[data-period]').forEach(x=>x.classList.toggle('active',x===b));drawBubbles();gateUI()}));
  document.querySelectorAll('[data-size]').forEach(b=>b.addEventListener('click',()=>{bubbleSize=b.dataset.size;document.querySelectorAll('[data-size]').forEach(x=>x.classList.toggle('active',x===b));drawBubbles()}));
  $('bubbleCanvas').addEventListener('click',canvasClick);
  $('coinRows').addEventListener('click',e=>{const tr=e.target.closest('[data-coin]');if(tr)selectCoin(tr.dataset.coin)});
  $('coinRows').addEventListener('keydown',e=>{if(e.key==='Enter'){const tr=e.target.closest('[data-coin]');if(tr)selectCoin(tr.dataset.coin)}});
  $('journalRows').addEventListener('click',e=>{const b=e.target.closest('[data-close]');if(b)closeTrade(b.dataset.close)});
  $('volumeFilter').addEventListener('change',renderScanner);$('scoreFilter').addEventListener('change',renderScanner);
  $('refreshBtn').addEventListener('click',fetchOverview);$('entryForm').addEventListener('submit',addEntry);$('closeDialog').addEventListener('click',()=>$('entryDialog').close());$('cancelEntry').addEventListener('click',()=>$('entryDialog').close());$('exportBtn').addEventListener('click',exportJournal);$('importInput').addEventListener('change',importJournal);
  if('ResizeObserver' in window){new ResizeObserver(()=>{drawBubbles();drawDetailChart()}).observe($('bubbleCanvas'));}
  window.addEventListener('resize',()=>{drawBubbles();drawDetailChart()});
  const q=new URL(location.href).searchParams.get('coin');if(safeCoin(q))selected=q;
  renderJournal();fetchOverview();setInterval(fetchOverview,60_000);setInterval(renderJournal,60_000);
})();
