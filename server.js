'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {normalizeTicker,parseCandles,analyze,calculateGate,calculateBreadthByPeriod,volumeConfirmation,dataQuality}=require('./engine');

const PORT=Number(process.env.PORT || 3000);
const API_BASE='https://api.kucoin.com';
const MAX_CANDLE_COINS=30;
const PUBLIC=path.join(__dirname,'public');
const now=()=>Date.now();
const state={tickers:[],prices:new Map(),coins:new Map(),candles:new Map(),tickerAt:0,lastScanAt:0,scanning:false,scanTotal:0,scanDone:0,lastError:null,bootstrapAt:now()};
const symbolAllowed=s=>typeof s==='string'&&/^[A-Z0-9]{2,22}-USDT$/.test(s);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

async function getKuCoin(resource,attempt=0){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),9500);
  try {
    const res=await fetch(API_BASE+resource,{signal:controller.signal,headers:{'Accept':'application/json','User-Agent':'IntradayAtlas/1.1'}});
    if(!res.ok) throw new Error('KuCoin HTTP '+res.status);
    const json=await res.json();
    if(json.code!=='200000')throw new Error('KuCoin API '+String(json.code));
    return json.data;
  } catch(err){
    if(attempt<1){await sleep(1000);return getKuCoin(resource,attempt+1);}
    throw err;
  }finally{clearTimeout(timer);}
}

async function updateTicker(){
  try{
    const payload=await getKuCoin('/api/v1/market/allTickers');
    const ticker=Array.isArray(payload?.ticker)?payload.ticker:[];
    const cleaned=ticker.map(normalizeTicker).filter(Boolean);
    if(cleaned.length<20)throw new Error('KuCoin returned too few USDT tickers');
    state.tickers=cleaned;
    state.prices=new Map(cleaned.map(t=>[t.symbol,t]));
    state.tickerAt=now();
    state.lastError=null;
    for(const t of cleaned){const old=state.coins.get(t.symbol);if(old)state.coins.set(t.symbol,{...old,...t});}
    return cleaned;
  }catch(e){state.lastError=e.message;return null;}
}

async function candlesFor(symbol,type,seconds){
  const ending=Math.floor(now()/1000);
  const starting=ending-seconds*(type==='1hour'?65:85);
  const resource=`/api/v1/market/candles?symbol=${encodeURIComponent(symbol)}&type=${type}&startAt=${starting}&endAt=${ending}`;
  return parseCandles(await getKuCoin(resource),seconds);
}

async function scan(){
  if(state.scanning || !state.tickers.length)return;
  state.scanning=true;
  const top=state.tickers.filter(t=>t.volume24>=5_000_000 && t.spread!==null && t.spread<=0.35).sort((a,b)=>b.volume24-a.volume24).slice(0,MAX_CANDLE_COINS);
  // Ensure BTC is included for the market risk gate, even when outside top 30.
  const btc=state.prices.get('BTC-USDT');
  if(btc&&!top.some(t=>t.symbol==='BTC-USDT')){if(top.length===MAX_CANDLE_COINS)top.pop();top.unshift(btc);}
  state.scanTotal=top.length;
  state.scanDone=0;
  try{
    // Sequential + pacing to avoid 60 simultaneous kline requests on free servers.
    for(const t of top){
      try{
        const bars1h=await candlesFor(t.symbol,'1hour',3600);
        await sleep(220);
        const bars4h=await candlesFor(t.symbol,'4hour',14400);
        state.candles.set(t.symbol,{one:bars1h,four:bars4h,at:now()});
        state.coins.set(t.symbol,analyze(state.prices.get(t.symbol)||t,bars1h,bars4h));
      } catch(e) {
        const old=state.coins.get(t.symbol);
        if(old)state.coins.set(t.symbol,{...old,dataReady:false,status:'AVOID',scanError:true,reason:'Kline gagal: '+e.message,score:0});
        state.lastError=`${t.symbol}: ${e.message}`;
      }
      state.scanDone++;
      await sleep(420);
    }
    state.lastScanAt=now();
  }finally{state.scanning=false;}
}

function snapshot(){
  const serverNow=now();
  const gate=calculateGate(state.tickers,state.coins,state.tickerAt,serverNow);
  const breadth=calculateBreadthByPeriod(state.tickers,state.coins,state.tickerAt,serverNow);
  const top=state.tickers.filter(t=>t.volume24>=5_000_000)
    .sort((a,b)=>b.volume24-a.volume24).slice(0,MAX_CANDLE_COINS);
  const coins=top.map(t=>{
    const a=state.coins.get(t.symbol);
    const quality=dataQuality(t,a,state.tickerAt,serverNow);
    const ready=quality.status==='READY';
    const joined=ready?{...a,...t}:{...t,dataReady:false,score:0,status:'WAIT',reason:quality.label,
      momentum1h:null,momentum4h:null,rsi1h:null,rvol1h:null,trend1h:null,trend4h:null};
    const confirmation=volumeConfirmation(joined,quality.status);
    return {...joined,quality,volumeConfirmation:confirmation,
      status:ready?joined.status:'WAIT'};
  });
  const reviewed=coins.filter(c=>c.status==='WATCH').length;
  return {app:'KuCoin Intraday Atlas',version:'1.1.0',serverNow,tickerAt:state.tickerAt,
    lastScanAt:state.lastScanAt,stale:!state.tickerAt||serverNow-state.tickerAt>180000,
    scanning:state.scanning,scanDone:state.scanDone,scanTotal:state.scanTotal,
    allSpotUSDT:state.tickers.length,selected:coins.length,gate,breadth,
    dataReady:coins.filter(c=>c.quality.status==='READY').length,
    reviewed,lastError:state.lastError,coins};
}

function sendJson(res,data,status=200){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(data));
}
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
function staticFile(res,pathname){
  const requested=pathname==='/'?'index.html':pathname.replace(/^\/+/, '');
  const filepath=path.resolve(PUBLIC,requested);
  if(!filepath.startsWith(PUBLIC+path.sep) && filepath!==path.join(PUBLIC,'index.html'))return sendJson(res,{error:'Forbidden'},403);
  fs.readFile(filepath,(err,data)=>{
    if(err)return sendJson(res,{error:'Not found'},404);
    res.writeHead(200,{'Content-Type':types[path.extname(filepath)]||'application/octet-stream','Cache-Control':'public, max-age=180','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'"});res.end(data);
  });
}

const server=http.createServer((req,res)=>{
  if(req.method!=='GET')return sendJson(res,{error:'Method not allowed'},405);
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/health')return sendJson(res,{ok:true,serverNow:now(),upSeconds:Math.floor(process.uptime()),lastTickerAt:state.tickerAt,lastScanAt:state.lastScanAt,scanning:state.scanning,lastError:state.lastError});
  if(url.pathname==='/api/overview')return sendJson(res,snapshot());
  if(url.pathname==='/api/coin'){
    const s=url.searchParams.get('symbol')||'';
    if(!symbolAllowed(s))return sendJson(res,{error:'Invalid symbol'},400);
    const coin=state.coins.get(s)||state.prices.get(s);
    if(!coin)return sendJson(res,{error:'Coin not analyzed'},404);
    const candle=state.candles.get(s);
    const quality=dataQuality(state.prices.get(s),state.coins.get(s),state.tickerAt,now());
    return sendJson(res,{...coin,dataReady:quality.status==='READY',quality,
      volumeConfirmation:volumeConfirmation(coin,quality.status),
      status:quality.status==='READY'?coin.status:'WAIT',
      gate:calculateGate(state.tickers,state.coins,state.tickerAt),
      candles1h:quality.status==='READY'?candle?.one?.slice(-60)||[]:[],
      candles4h:quality.status==='READY'?candle?.four?.slice(-60)||[]:[]});
  }
  if(url.pathname==='/api/quotes'){
    const symbols=(url.searchParams.get('symbols')||'').split(',').filter(Boolean);
    if(symbols.length===0 || symbols.length>30 || !symbols.every(symbolAllowed))
      return sendJson(res,{error:'Invalid symbols (1–30 USDT pairs)'},400);
    const timestamp=now(),stale=!state.tickerAt||timestamp-state.tickerAt>180_000;
    return sendJson(res,{serverNow:timestamp,tickerAt:state.tickerAt,stale,
      quotes:symbols.map(symbol=>state.prices.get(symbol)).filter(Boolean)
        .map(t=>({symbol:t.symbol,price:t.price,bid:t.bid,ask:t.ask}))});
  }
  return staticFile(res,url.pathname);
});

if(require.main===module){
  server.listen(PORT,'0.0.0.0',()=>{
    console.log('KuCoin Intraday Atlas listening on :'+PORT);
    // Start server immediately; perform network IO in background.
    updateTicker().then(r=>{if(r)scan();});
    setInterval(updateTicker,60_000);
    setInterval(()=>{if(!state.scanning&&state.tickers.length)scan();},10*60_000);
  });
}
module.exports={server,snapshot,state};
