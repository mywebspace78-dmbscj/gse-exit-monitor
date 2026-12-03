// Weekly benchmark-rate update for index.html (GSE Exit Monitor).
// Updates the five "Benchmark rates (%)" inputs and the "Defaults are ..." sentence under them:
//   2-, 5- and 10-year Treasury par yields  <- U.S. Treasury daily par yield curve (official CSV)
//   3- and 12-month CME Term SOFR           <- global-rates.com CME Term SOFR table
// If one source fails, the other is still updated and the job reports a failure at the end.
import fs from 'node:fs';

const FILE = process.env.PAGE_FILE || 'index.html';
const MOCK_TREASURY = process.env.MOCK_TREASURY; // testing only: path to a CSV file
const MOCK_SOFR = process.env.MOCK_SOFR;         // testing only: path to an HTML file
const UA = { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GSE-Exit-Monitor rate update)' } };
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const pretty = ({ y, m, d }) => `${MONTHS[m - 1]} ${d}, ${y}`;
const key = ({ y, m, d }) => y * 10000 + m * 100 + d;
const sane = v => Number.isFinite(v) && v > 0 && v < 20;
const problems = [];

async function getText(url, mock) {
  if (mock) return fs.readFileSync(mock, 'utf8');
  const res = await fetch(url, UA);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.text();
}

// ---- Treasury par yields ----
async function treasury() {
  const year = new Date().getUTCFullYear();
  for (const y of [year, year - 1]) {
    const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${y}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${y}&page&_format=csv`;
    const text = await getText(url, MOCK_TREASURY);
    const lines = text.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) continue;
    const head = lines[0].split(',').map(s => s.replace(/"/g, '').trim().toLowerCase());
    const col = name => head.findIndex(h => h === name);
    const iD = col('date'), i2 = col('2 yr'), i5 = col('5 yr'), i10 = col('10 yr');
    if ([iD, i2, i5, i10].some(i => i < 0)) throw new Error('Treasury CSV columns not found: ' + lines[0]);
    const rows = lines.slice(1).map(l => l.split(',').map(s => s.replace(/"/g, '').trim())).map(c => {
      const [mm, dd, yy] = c[iD].split('/').map(Number);
      return { date: { y: yy, m: mm, d: dd }, r2y: +c[i2], r5y: +c[i5], r10y: +c[i10] };
    }).filter(r => r.date.y && sane(r.r2y) && sane(r.r5y) && sane(r.r10y));
    if (!rows.length) continue;
    rows.sort((a, b) => key(b.date) - key(a.date));
    return rows[0];
  }
  throw new Error('No Treasury yield rows found');
}

// ---- CME Term SOFR (global-rates.com table: newest date column first) ----
async function termSofr() {
  const html = await getText('https://www.global-rates.com/en/interest-rates/cme-term-sofr/', MOCK_SOFR);
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const pick = label => {
    const m = text.match(new RegExp(`CME Term SOFR ${label}\\s+(\\d{1,2}\\.\\d{2,6})\\s*%`, 'i'));
    return m ? +m[1] : NaN;
  };
  const s3m = pick('3 months?'), s12m = pick('12 months?');
  const at = text.search(/CME Term SOFR 1 months?\s+\d/i);
  const dates = [...text.slice(0, at > 0 ? at : text.length).matchAll(/\b(\d{2})-(\d{2})-(\d{4})\b/g)]
    .map(m => ({ y: +m[3], m: +m[1], d: +m[2] })).filter(d => d.m >= 1 && d.m <= 12 && d.d >= 1 && d.d <= 31);
  if (!sane(s3m) || !sane(s12m) || Math.abs(s12m - s3m) > 3) throw new Error(`Term SOFR values not found or implausible (3m=${s3m}, 12m=${s12m})`);
  if (!dates.length) throw new Error('Term SOFR date not found');
  dates.sort((a, b) => key(b) - key(a));
  return { s3m, s12m, date: dates[0] };
}

let src = fs.readFileSync(FILE, 'utf8');
const setInput = (id, v) => {
  const re = new RegExp(`(id="${id}" value=")[^"]*(")`);
  if (!re.test(src)) throw new Error(`Input ${id} not found`);
  src = src.replace(re, `$1${v.toFixed(2)}$2`);
};
const sentenceRe = /Defaults are U\.S\. Treasury par yields[^<]*?you can edit them\./;
const old = src.match(sentenceRe);
if (!old) throw new Error('"Defaults are U.S. Treasury par yields ..." sentence not found');
const oldT = old[0].match(/10-year\) (?:for|and CME Term SOFR rates \(3- and 12-month\) for) ([A-Z][a-z]{2} \d{1,2}, \d{4})/);
const oldS = old[0].match(/12-month\) for ([A-Z][a-z]{2} \d{1,2}, \d{4})/);

let tDate = oldT ? oldT[1] : null, sDate = oldS ? oldS[1] : null;
try {
  const t = await treasury();
  setInput('r2y', t.r2y); setInput('r5y', t.r5y); setInput('r10y', t.r10y);
  tDate = pretty(t.date);
  console.log(`Treasury ${tDate}: 2y ${t.r2y}, 5y ${t.r5y}, 10y ${t.r10y}`);
} catch (e) { problems.push('Treasury: ' + e.message); }
try {
  const s = await termSofr();
  setInput('s3m', s.s3m); setInput('s12m', s.s12m);
  sDate = pretty(s.date);
  console.log(`Term SOFR ${sDate}: 3m ${s.s3m}, 12m ${s.s12m}`);
} catch (e) { problems.push('Term SOFR: ' + e.message); }

if (problems.length === 2) { console.log(problems.join('\n')); process.exit(1); }
const sentence = tDate && tDate === sDate
  ? `Defaults are U.S. Treasury par yields (2-, 5- and 10-year) and CME Term SOFR rates (3- and 12-month) for ${tDate}; you can edit them.`
  : `Defaults are U.S. Treasury par yields (2-, 5- and 10-year) for ${tDate} and CME Term SOFR rates (3- and 12-month) for ${sDate}; you can edit them.`;
src = src.replace(sentenceRe, sentence);
fs.writeFileSync(FILE, src);
console.log(sentence);
if (problems.length) {
  console.log('WARNING: ' + problems.join('\n'));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'partial=yes\n');
}
