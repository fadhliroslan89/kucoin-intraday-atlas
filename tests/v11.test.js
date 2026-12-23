'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {calculateBreadthByPeriod,volumeConfirmation,dataQuality}=require('../engine');
const {server,state,snapshot}=require('../server');
const now=Date.now();
const make=(s,i,change=1)=>({symbol:s+'-USDT',base:s,price:100,bid:99.99,ask:100,volume24:25e6-i*1e5,spread:.01,change24:change});
const basket='BTC ETH SOL XRP LTC ADA DOT AVAX LINK DOGE NEAR UNI SUI ETC ATOM BCH TRX XLM HBAR ICP'.split(' ').map((s,i)=>make(s,i));
const analysis=(t,i)=>({...t,dataReady:true,updatedAt:now,momentum1h:i%2?-.5:.5,momentum4h:i%2?-.2:.4,rvol1h:1.5,trend1h:true,trend4h:true});
test('1H breadth uses completed candle metric, not 24h change',()=>{
 const analyzed=new Map(basket.map((t,i)=>[t.symbol,analysis(t,i)]));
 const b=calculateBreadthByPeriod(basket,analyzed,now,now);
 assert.equal(b['24h'].percent,100);
 assert.equal(b['1h'].percent,50);
 assert.equal(b['4h'].percent,50);
 assert.equal(b['1h'].sample,20);
});
test('Missing 1H history returns null, never false zero percent',()=>{
 const analyzed=new Map(basket.slice(0,5).map((t,i)=>[t.symbol,analysis(t,i)]));
 const b=calculateBreadthByPeriod(basket,analyzed,now,now);
 assert.equal(b['1h'].percent,null);
 assert.equal(b['1h'].quality,'INSUFFICIENT');
 assert.equal(b['24h'].percent,100);
});
test('Stale ticker invalidates every breadth timeframe',()=>{
 const a=new Map(basket.map((t,i)=>[t.symbol,analysis(t,i)]));
 const b=calculateBreadthByPeriod(basket,a,now-240000,now);
 assert.equal(b['1h'].quality,'STALE'); assert.equal(b['4h'].percent,null);assert.equal(b['24h'].percent,null);
});
test('Stale candle is excluded from 1H/4H coverage',()=>{
 const a=new Map(basket.map((t,i)=>[t.symbol,{...analysis(t,i),updatedAt:now-33*60_000}]));
 const b=calculateBreadthByPeriod(basket,a,now,now);
 assert.equal(b['1h'].sample,0);assert.equal(b['1h'].percent,null);
});
test('Volume confirmation requires aligned 1H and 4H; never emits BUY',()=>{
 const ok={rvol1h:1.45,trend1h:true,trend4h:true,momentum1h:.4,momentum4h:.3};
 assert.equal(volumeConfirmation(ok).status,'CONFIRMED');
 assert.equal(volumeConfirmation({...ok,momentum4h:-1}).status,'MIXED');
 assert.equal(volumeConfirmation({...ok,rvol1h:.6}).status,'WEAK');
 assert.equal(volumeConfirmation(ok,'STALE').status,'DATA');
});
test('Quality rejects old data, bad bid ask, and missing indicators',()=>{
 const t=basket[0],a=analysis(t,0);
 assert.equal(dataQuality(t,a,now,now).status,'READY');
 assert.equal(dataQuality(t,a,now-999999,now).status,'STALE');
 assert.equal(dataQuality({...t,spread:null},a,now,now).status,'MISSING');
 assert.equal(dataQuality(t,null,now,now).status,'PENDING');
 assert.equal(dataQuality(t,{...a,rvol1h:null},now,now).status,'MISSING');
});
test('Snapshot retains NO TRADE when no ready market data',()=>{
 const res=snapshot();assert.equal(res.gate.status,'NO TRADE');
 assert.equal(res.breadth['1h'].percent,null);
 assert.equal(res.version,'1.1.0');
});
test('Public quotes endpoint validates symbol & never exposes secrets',async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 const previous=state.prices;
 const tickerTime=state.tickerAt;
 try{
  state.prices=new Map([['BTC-USDT',basket[0]]]);state.tickerAt=Date.now();
  const base='http://127.0.0.1:'+port;
  const ok=await fetch(base+'/api/quotes?symbols=BTC-USDT').then(r=>r.json());
  assert.equal(ok.quotes.length,1);assert.equal(ok.quotes[0].price,100);
  assert.equal(ok.quotes[0].apiKey,undefined);
  const bad=await fetch(base+'/api/quotes?symbols=BAD%0A-USDT');assert.equal(bad.status,400);
  const extra=await fetch(base+'/api/quotes?symbols='+Array(31).fill('BTC-USDT').join(','));assert.equal(extra.status,400);
 }finally{state.prices=previous;state.tickerAt=tickerTime;await new Promise(r=>server.close(r));}
});
