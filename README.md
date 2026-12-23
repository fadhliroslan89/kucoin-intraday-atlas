# KUCOIN INTRADAY ATLAS v1.0

**Website baharu** untuk kajian momentum & volume KuCoin Spot USDT, diinspirasikan dari segi **paparan bubble** oleh https://cryptobubbles.net/en . Bukan salinan kod atau API Crypto Bubbles.

## Fungsi
- Bubble map: pilih perubahan harga **1H / 4H / 24H**; saiz mengikut `Volume 24j` atau kekuatan momentum tempoh dipilih. Jika data candle belum siap, bubble untuk timeframe itu neutral.
- KuCoin public REST API `allTickers`: senarai spot USDT, harga, bid/ask, spread, quote volume 24 jam dan perubahan 24 jam.
- Untuk **maksimum 30 coin paling cair**, candle **1H dan 4H yang sudah tutup**, EMA 9/21, RSI(14), RVOL 1H (volume candle lengkap berbanding 20 candle sebelumnya), momentum dan skor pemerhatian.
- Market Risk Gate: **NO TRADE** jika data lapuk, breadth lemah, Bitcoin lemah atau data BTC 4H belum disahkan.
- Label WATCH, MONITOR, AVOID; **tiada label BUY**, tiada webhook trading dan tiada sambungan order kepada KuCoin.
- Paper journal dengan fee simulasi 0.1% beli + 0.1% jual, import/eksport JSON. **Storan browser sahaja**; tidak sync antara peranti.
- PWA minimal: Chrome Android → Add to Home screen.

## Cara jalan di MacBook
1. Install Node.js 20+.
2. Extract ZIP dan buka Terminal dalam folder `kucoin-intraday-atlas-v1`.
3. Jalankan `npm start`. Tiada keperluan `npm install` kerana tiada dependency luar.
4. Buka `http://localhost:3000`.
5. Ujian: `npm test`.

## Deploy ke Render (tanpa mengganggu scanner lama)
1. Cipta repository GitHub **baharu** (contoh `kucoin-intraday-atlas`). Jangan upload ke repo lama `signals`.
2. Upload semua kandungan folder ini ke root repo baharu.
3. Render → New → Web Service → sambungkan repository baharu.
4. Runtime `Node`, Branch `main`, Build Command `npm install`, Start Command `npm start`. Root Directory kosong.
5. Pilih compute mengikut bajet. Render Free boleh tidur; ketika tidur scanner/Telegram tidak berjalan. **Projek ini tidak menghantar Telegram**.
6. Render menghasilkan domain baharu `...onrender.com`. Jangan guna URL `signals-ax4g` lama.
7. Lihat status `GET /api/health` dan `GET /api/overview`.

## Definisi data dan had
- Semua **ticker** spot USDT ditapis untuk volume/spread, tetapi hanya 30 paling cair menerima imbasan candle lebih mendalam. Ini pilihan untuk menjimatkan permintaan dan memori.
- Volume adalah **volume dagangan KuCoin pada pair USDT**, bukan volume keseluruhan pasaran seperti platform agregator.
- Bubble boleh tukar 1H/4H/24H. Perubahan 1H/4H daripada **candle tertutup**; 24H daripada ticker KuCoin. Volume yang mengubah saiz bubble sentiasa volume dagangan 24H.
- Semua penanda atas dasar kajian — tidak boleh dianggap strategi terbukti atau arahan beli. Tidak menjamin keuntungan; stop-loss tidak dikendalikan oleh website.
- Status server `ok=true` di `/api/health` hanya bukti server menjawab, bukan pasaran atau strategi sihat.
- Skor dan ambang hanyalah hipotesis dan **belum melalui backtest walk-forward**.
- Candle 4H memerlukan ≥50 candle lengkap, menyebabkan coin baru disenaraikan tidak layak.
- Jangan guna dengan wang sebenar sebelum pengujian paper trading, validasi P&L selepas kos, drawdown dan prestasi semasa pasaran jatuh.
- Browser localStorage pada domain baharu bukan storan Render lama. Eksport jurnal sebelum membersihkan data browser.
- Jangan simpan API key exchange dalam repo atau browser. Aplikasi ini tidak memerlukan API key.

## Struktur
`server.js` — Node HTTP server & cache, `engine.js` — pengiraan indikator dan risk gate, `public/` — responsif UI & PWA, `tests/` — ujian Node.

## API rujukan
- KuCoin Get All Tickers: https://www.kucoin.com/docs-new/rest/spot-trading/market-data/get-all-tickers
- KuCoin Get Klines: https://www.kucoin.com/docs-new/rest/spot-trading/market-data/get-klines

## Keselamatan
Tiada kod trading automatik. Market gate tidak mencegah kerugian sebenar pada akaun exchange kerana tiada akses akaun. Kecairan, spread dan candle boleh berubah pantas. Penggunaan adalah untuk penyelidikan/paper trading sahaja.
