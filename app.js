/**
 * Binance Futures BTC/USDT Live Price Tracker
 * 100% WebSocket — works from file:// with no local server needed.
 *
 * Streams used (combined):
 *   btcusdt@aggTrade   → live trade price (every trade)
 *   btcusdt@bookTicker → best bid / ask
 *   btcusdt@markPrice  → mark price, index price, funding rate
 *   btcusdt@ticker     → 24h high/low/volume/change
 *
 * REST fallback only for Open Interest (no WS equivalent).
 * REST is retried at 5s intervals so it doesn't block anything.
 */

const FAPI = 'https://fapi.binance.com';
const STREAMS = [
    'btcusdt@aggTrade',
    'btcusdt@bookTicker',
    'btcusdt@markPrice@1s',
    'btcusdt@ticker',
].join('/');
const WS_URL = `wss://fstream.binance.com/stream?streams=${STREAMS}`;

/* ── DOM refs ── */
const $price = document.getElementById('price');
const $change = document.getElementById('change');
const $changePct = document.getElementById('change-pct');
const $high = document.getElementById('high');
const $low = document.getElementById('low');
const $volume = document.getElementById('volume');
const $mark = document.getElementById('mark');
const $index = document.getElementById('index');
const $funding = document.getElementById('funding');
const $oi = document.getElementById('oi');
const $bid = document.getElementById('bid');
const $ask = document.getElementById('ask');
const $lastUpd = document.getElementById('last-update');
const $status = document.querySelector('.status');
const $statusTxt = document.getElementById('status-text');
const $refreshCt = document.getElementById('refresh-count');
const canvas = document.getElementById('chart');
const ctx = canvas.getContext('2d');

/* ── State ── */
let lastPrice = null;
let priceHistory = [];
let updateCount = 0;

/* ── Helpers ── */
function fmt(n, d = 2) {
    if (n == null || isNaN(+n)) return '—';
    return (+n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtK(n) {
    n = parseFloat(n);
    if (!isFinite(n)) return '—';
    if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K';
    return n.toFixed(2);
}
function dir(n) { return n >= 0 ? 'up' : 'down'; }

/* ── Status ── */
function setStatus(cls, txt) {
    $status.className = 'status ' + cls;
    $statusTxt.textContent = txt;
}

/* ── Price update ── */
function applyPrice(p) {
    if (isNaN(p)) return;
    const d = lastPrice == null ? '' : p > lastPrice ? 'up' : p < lastPrice ? 'down' : '';
    $price.className = 'price ' + d;
    $price.textContent = '$' + fmt(p);

    const now = Date.now();
    priceHistory.push({ t: now, p });
    priceHistory = priceHistory.filter(x => now - x.t <= 60000);

    lastPrice = p;
    updateCount++;
    $refreshCt.textContent = `Updates: ${updateCount}`;
    $lastUpd.textContent = new Date().toLocaleTimeString('en-US', { hour12: false });
    document.title = `$${fmt(p)} | BTC Futures Live`;
    drawChart();
}

/* ── WebSocket ── */
function connect() {
    setStatus('', 'Connecting…');
    const ws = new WebSocket(WS_URL);

    ws.onopen = () => setStatus('live', 'LIVE');

    ws.onmessage = ({ data }) => {
        const msg = JSON.parse(data).data;
        if (!msg) return;

        switch (msg.e) {
            case 'aggTrade':
                applyPrice(parseFloat(msg.p));
                break;

            case 'bookTicker':
                $bid.textContent = '$' + fmt(msg.b);
                $ask.textContent = '$' + fmt(msg.a);
                break;

            case 'markPriceUpdate':
                $mark.textContent = '$' + fmt(msg.p);
                $index.textContent = '$' + fmt(msg.i);
                const fr = parseFloat(msg.r) * 100;
                $funding.className = 'stat-value ' + dir(fr);
                $funding.textContent = (fr >= 0 ? '+' : '') + fr.toFixed(4) + '%';
                break;

            case '24hrTicker':
                $high.textContent = '$' + fmt(msg.h);
                $low.textContent = '$' + fmt(msg.l);
                $volume.textContent = fmtK(msg.v) + ' BTC';
                const chg = parseFloat(msg.p);
                const chgPct = parseFloat(msg.P);
                const cd = dir(chg);
                $change.className = 'change ' + cd;
                $changePct.className = 'change-pct ' + cd;
                $change.textContent = (chg >= 0 ? '+' : '') + fmt(chg);
                $changePct.textContent = (chg >= 0 ? '+' : '') + chgPct.toFixed(2) + '%';
                break;
        }
    };

    ws.onerror = () => setStatus('error', 'WS Error');
    ws.onclose = () => {
        setStatus('error', 'Reconnecting…');
        setTimeout(connect, 2500);
    };
}

/* ── Open Interest (REST, best-effort, CORS may block from file://) ── */
function fetchOI() {
    fetch(`${FAPI}/fapi/v1/openInterest?symbol=BTCUSDT`)
        .then(r => r.json())
        .then(d => { $oi.textContent = fmtK(parseFloat(d.openInterest)) + ' BTC'; })
        .catch(() => { /* silently skip if CORS blocks */ });
}
fetchOI();
setInterval(fetchOI, 5000);

/* ── Canvas chart ── */
function drawChart() {
    const W = canvas.offsetWidth || 700;
    const H = canvas.height;
    canvas.width = W;
    ctx.clearRect(0, 0, W, H);

    const pts = priceHistory;
    if (pts.length < 2) return;

    const prices = pts.map(x => x.p);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const range = maxP - minP || 1;
    const tMin = pts[0].t;
    const tMax = pts[pts.length - 1].t;
    const tRange = tMax - tMin || 1;

    const xOf = pt => ((pt.t - tMin) / tRange) * (W - 2) + 1;
    const yOf = p => H - 8 - ((p - minP) / range) * (H - 16);

    const isUp = pts[pts.length - 1].p >= pts[0].p;
    const color = isUp ? '#10b981' : '#ef4444';

    // Gradient fill
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, isUp ? 'rgba(16,185,129,0.28)' : 'rgba(239,68,68,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.beginPath();
    ctx.moveTo(xOf(pts[0]), yOf(pts[0].p));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(xOf(pts[i]), yOf(pts[i].p));
    ctx.lineTo(xOf(pts[pts.length - 1]), H);
    ctx.lineTo(xOf(pts[0]), H);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Line
    ctx.beginPath();
    ctx.moveTo(xOf(pts[0]), yOf(pts[0].p));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(xOf(pts[i]), yOf(pts[i].p));
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Live dot with glow ring
    const lx = xOf(pts[pts.length - 1]);
    const ly = yOf(pts[pts.length - 1].p);
    ctx.beginPath(); ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.beginPath(); ctx.arc(lx, ly, 7, 0, Math.PI * 2);
    ctx.strokeStyle = color + '55'; ctx.lineWidth = 2; ctx.stroke();

    // Price labels
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#546180';
    ctx.textAlign = 'right';
    ctx.fillText('$' + fmt(maxP), W - 4, 11);
    ctx.fillText('$' + fmt(minP), W - 4, H - 2);
}

new ResizeObserver(drawChart).observe(canvas);

/* ── Start ── */
connect();
