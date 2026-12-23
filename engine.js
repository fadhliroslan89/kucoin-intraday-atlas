'use strict';

const STABLES = new Set(['USDC','USDE','DAI','FDUSD','TUSD','USDD','PYUSD','EURC','USD1','USDP','GUSD','RLUSD','USDG','USDS','USDE','USDD','USTC','USDT0','USDE','USDE','USDF','USDE','USDE','EURI','EURCV','PAXG','XAUT','WBTC','WETH','STETH','WBETH','BFUSD','USDF','USYC','USDY','USTB','USDM','USDGO']);
const LEVERAGE = /(?:3L|3S|2L|2S|5L|5S|UP|DOWN)$/i;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const finite = x => Number.isFinite(Number(x)) ? Number(x) : null;
const pct = (now, before) => Number.isFinite(now) && Number.isFinite(before) && before > 0 ? (now / before - 1) * 100 : null;
const round = (n, dp=2) => Number.isFinite(n) ? Number(n.toFixed(dp)) : null;

function normalizeTicker(row) {
  if (!row || typeof row.symbol !== 'string' || !/^[A-Z0-9]+-USDT$/.test(row.symbol)) return null;
  const base = row.symbol.split('-')[0];
  if (STABLES.has(base) || LEVERAGE.test(base) || base.startsWith('USDT')) return null;
  const price = finite(row.last);
  const bid = finite(row.buy);
  const ask = finite(row.sell);
  const volume24 = finite(row.volValue);
  const changeRate = finite(row.changeRate);
  if (!price || price <= 0 || !volume24 || volume24 <= 0 || changeRate === null) return null;
  const spread = bid && ask && bid > 0 && ask >= bid ? ((ask - bid) / ((ask + bid)/2))*100 : null;
  return {symbol:row.symbol,base,price,volume24,change24:round(changeRate*100),spread:round(spread,4),bid,ask};
}

function parseCandles(rows, seconds, nowMs=Date.now()) {
  if (!Array.isArray(rows)) return [];
  const maxClosed = Math.floor(nowMs/1000) - 3;
  const parsed = rows.map(r => {
    if (!Array.isArray(r) || r.length < 7) return null;
    const time=finite(r[0]),open=finite(r[1]),close=finite(r[2]),high=finite(r[3]),low=finite(r[4]),vol=finite(r[5]);
    if (![time,open,close,high,low,vol].every(Number.isFinite) || open<=0 || close<=0 || low<=0 || high<low || vol<0 || time+seconds>maxClosed) return null;
    return {time,open,close,high,low,volume:vol};
  }).filter(Boolean).sort((a,b)=>a.time-b.time);
  return parsed.filter((r,i) => i === 0 || r.time!==parsed[i-1].time);
}

function ema(values, period) {
  if (!Array.isArray(values) || values.length < period) return null;
  let result = values.slice(0, period).reduce((sum,v)=>sum+v,0)/period;
  const alpha=2/(period+1);
  for (let i=period;i<values.length;i++) result=(values[i]*alpha)+(result*(1-alpha));
  return result;
}
function rsi(values, period=14) {
  if (values.length<period+1) return null;
  let gains=0,losses=0;
  for(let i=1;i<=period;i++){const d=values[i]-values[i-1];gains+=Math.max(d,0);losses+=Math.max(-d,0);}
  let ag=gains/period,al=losses/period;
  for(let i=period+1;i<values.length;i++) {const d=values[i]-values[i-1];ag=(ag*(period-1)+Math.max(d,0))/period;al=(al*(period-1)+Math.max(-d,0))/period;}
  if(al===0) return ag===0?50:100;
  return 100-(100/(1+ag/al));
}

function analyze(ticker, candles1h, candles4h, nowMs=Date.now()) {
  // Require enough complete 4-hour history (~8.3 days) to avoid just-listed assets.
  const sufficient = candles1h.length>=35 && candles4h.length>=50;
  if (!sufficient) return { ...ticker, dataReady:false, reason:'Sejarah candle belum cukup (coin baru atau data tidak lengkap)', score:0, status:'AVOID', updatedAt:nowMs };
  const cl1=candles1h.map(c=>c.close),cl4=candles4h.map(c=>c.close);
  const ema1fast=ema(cl1,9),ema1slow=ema(cl1,21),ema4fast=ema(cl4,9),ema4slow=ema(cl4,21);
  const momentum1h=pct(cl1.at(-1),cl1.at(-2)),momentum4h=pct(cl4.at(-1),cl4.at(-2));
  const rsi1h=rsi(cl1);
  const prevVolume=candles1h.slice(-21,-1).reduce((sum,b)=>sum+b.volume,0)/20;
  const rvol1h=prevVolume>0?candles1h.at(-1).volume/prevVolume:null;
  const trend1h=ema1fast>ema1slow,trend4h=ema4fast>ema4slow;
  const fresh1h=nowMs-candles1h.at(-1).time*1000<2.5*3600*1000;
  const fresh4h=nowMs-candles4h.at(-1).time*1000<8.5*3600*1000;
  const liquid=ticker.volume24>=10_000_000 && ticker.spread!==null && ticker.spread<=0.15;
  let score=0;
  if(ticker.volume24>=10_000_000) score+=18;
  else if(ticker.volume24>=5_000_000) score+=10;
  if(ticker.spread!==null && ticker.spread<=0.15) score+=12;
  if(trend4h)score+=18;
  if(trend1h)score+=14;
  if(momentum4h!==null && momentum4h>0)score+=10;
  if(momentum1h!==null && momentum1h>0)score+=10;
  if(rsi1h!==null && rsi1h>=45 && rsi1h<=68)score+=10;
  if(rvol1h!==null && rvol1h>=1.5)score+=8;
  else if(rvol1h!==null && rvol1h>=1.2)score+=4;
  if(ticker.change24>12)score=Math.max(0,score-15); // do not chase outsized 24h jumps
  if(!fresh1h || !fresh4h)score=0;
  const potentiallyGood = fresh1h && fresh4h && liquid && trend4h && trend1h && momentum1h>0 && momentum4h>0 && rsi1h>=45 && rsi1h<=68 && rvol1h>=1.2 && ticker.change24<12 && score>=70;
  return {...ticker,dataReady:true,score:Math.round(score),status:potentiallyGood?'WATCH':(score>=55?'MONITOR':'AVOID'),reason:!fresh1h||!fresh4h?'Data candle lapuk':!liquid?'Kecairan/spread tidak lulus':ticker.change24>=12?'Kenaikan 24h terlalu tinggi — risiko chase':!trend4h?'Trend 4H lemah':!trend1h?'Trend 1H lemah':rvol1h===null||rvol1h<1.2?'Volume relatif 1H belum meningkat':potentiallyGood?'Calon untuk kajian (BUKAN signal beli)':'Belum lengkap syarat',momentum1h:round(momentum1h),momentum4h:round(momentum4h),rsi1h:round(rsi1h,1),rvol1h:round(rvol1h,2),trend1h,trend4h,updatedAt:nowMs};
}

// Breadth uses the same liquid basket for all periods. For 1H/4H, only
// analyzed, fresh, closed-candle data counts. Null means INSUFFICIENT, never 0%.
function calculateBreadthByPeriod(tickers, coinsBySymbol, tickerAt, now=Date.now()) {
  const basket=tickers.filter(t=>t.volume24>=5_000_000 && t.spread!==null && t.spread<=0.35)
    .sort((a,b)=>b.volume24-a.volume24).slice(0,20);
  const staleTicker=!tickerAt || now-tickerAt>180_000;
  const result={};
  for(const period of ['1h','4h','24h']){
    const field=period==='24h'?'change24':period==='1h'?'momentum1h':'momentum4h';
    const observations=basket.map(t=>period==='24h'?t:coinsBySymbol.get(t.symbol))
      .filter(c=>{
        if(staleTicker) return false;
        if(period==='24h') return Number.isFinite(c[field]);
        return c?.dataReady===true && c.updatedAt && now-c.updatedAt<=30*60_000 && Number.isFinite(c[field]);
      });
    const count=observations.length;
    const minimum=period==='24h'?15:Math.max(10,Math.ceil(basket.length*0.7));
    const ready=basket.length>=15 && count>=minimum;
    const positive=observations.filter(c=>c[field]>0).length;
    result[period]={period,percent:ready?round(positive/count*100,0):null,positive,
      sample:count,total:basket.length,required:minimum,quality:ready?'READY':staleTicker?'STALE':'INSUFFICIENT',
      label:period==='24h'?'Rolling 24H':'Candle '+period.toUpperCase()+' ditutup'};
  }
  return result;
}

function volumeConfirmation(coin, quality='READY'){
  if(quality!=='READY' || !Number.isFinite(coin?.rvol1h))return {status:'DATA',label:'Data volume belum lengkap'};
  const aligned=coin.trend1h===true && coin.trend4h===true && coin.momentum1h>0 && coin.momentum4h>0;
  if(coin.rvol1h>=1.2 && aligned) return {status:'CONFIRMED',label:'RVOL dan trend selari (bukan isyarat BUY)'};
  if(coin.rvol1h>=1.2) return {status:'MIXED',label:'Volume naik tetapi arah trend tidak selari'};
  return {status:'WEAK',label:'RVOL di bawah 1.20×'};
}

function dataQuality(ticker, analyzed, tickerAt, now=Date.now()){
  if(!tickerAt || now-tickerAt>180_000)return {status:'STALE',label:'Ticker KuCoin sudah lapuk'};
  if(!ticker || !Number.isFinite(ticker.price) || !Number.isFinite(ticker.volume24)) return {status:'MISSING',label:'Ticker tidak lengkap'};
  if(ticker.spread===null)return {status:'MISSING',label:'Bid/ask tidak sah'};
  if(!analyzed)return {status:'PENDING',label:'Coin belum dianalisis dengan candle'};
  if(!analyzed.dataReady)return {status:analyzed.scanError?'ERROR':'INSUFFICIENT',label:analyzed.reason||'Sejarah candle tidak mencukupi'};
  if(!analyzed.updatedAt || now-analyzed.updatedAt>30*60_000)return {status:'STALE',label:'Analisis candle lapuk'};
  if(!Number.isFinite(analyzed.momentum1h)||!Number.isFinite(analyzed.momentum4h)||!Number.isFinite(analyzed.rvol1h))
    return {status:'MISSING',label:'Indikator analisis tidak lengkap'};
  if(analyzed.reason==='Data candle lapuk')return {status:'STALE',label:'Candle 1H/4H lapuk'};
  return {status:'READY',label:'Ticker dan candle memadai'};
}

function calculateGate(tickers, coinsBySymbol, lastTickerAt, now=Date.now()) {
  const stale=!lastTickerAt || now-lastTickerAt>180_000;
  const sorted = tickers.filter(t=>t.volume24>=5_000_000 && t.spread!==null).sort((a,b)=>b.volume24-a.volume24).slice(0,20);
  const breadth=sorted.length?sorted.filter(t=>t.change24>0).length/sorted.length:null;
  const btc=sorted.find(t=>t.symbol==='BTC-USDT') || tickers.find(t=>t.symbol==='BTC-USDT');
  const btcTrend=coinsBySymbol.get('BTC-USDT');
  const reasons=[];
  if(stale)reasons.push('Data ticker tidak segar');
  if(sorted.length<15)reasons.push('Sampel coin cair tidak mencukupi');
  if(!btc)reasons.push('Data Bitcoin tiada');
  else if(btc.change24<=-3)reasons.push('Bitcoin jatuh ≥3% dalam 24 jam');
  if(!btcTrend?.dataReady || now-btcTrend.updatedAt>30*60*1000)reasons.push('Trend BTC 4H belum disahkan');
  else if(btcTrend.momentum4h<=-2 || !btcTrend.trend4h)reasons.push('Trend BTC 4H lemah');
  if(breadth!==null && breadth<0.4)reasons.push('Majoriti coin cair dalam tekanan jualan');
  return {status:reasons.length?'NO TRADE':'PAPER REVIEW',reasons:reasons.length?reasons:['Data pasaran memadai; analisis untuk PAPER sahaja'],breadth:breadth===null?null:round(breadth*100,0),breadthSample:sorted.length,btc24:btc?.change24??null,btc4h:btcTrend?.momentum4h??null,verifiedAt:now};
}
module.exports={normalizeTicker,parseCandles,ema,rsi,analyze,calculateGate,calculateBreadthByPeriod,volumeConfirmation,dataQuality,round};
