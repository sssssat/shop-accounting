'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays, monthRange, reorderRow, REORDER_ORDER, skuSeries, skuTotals, thaiDate, thaiMonthShort, thisMonth, today, type ItemSale, type ReorderStatus } from '@/lib/accounting';
import { fetchItemSales, fetchProducts } from '@/lib/data';
import type { Notify } from './App';
import { Button, Card, Chip, Field, Modal, PageHead, Select, Stat } from './ui';

const RANGES = [
  [30, '30 วัน'],
  [60, '60 วัน'],
  [90, '90 วัน'],
  [365, '1 ปี'],
] as const;

const STATUS: Record<ReorderStatus, { text: string; cls: string }> = {
  urgent: { text: 'สั่งด่วน', cls: 'bg-[#FEE2E2] text-danger' },
  soon: { text: 'ควรสั่ง', cls: 'bg-[#FEF9C3] text-[#854D0E]' },
  ok: { text: 'พอ', cls: 'bg-[#DCFCE7] text-[#166534]' },
  over: { text: 'ของเกิน', cls: 'bg-[#E5E7EB] text-dim' },
  nostock: { text: 'ไม่มีข้อมูลสต็อก', cls: 'bg-[#E5E7EB] text-dim' },
};

const fullDate = (iso: string) => `${thaiDate(iso)} ${Number(iso.slice(0, 4)) + 543}`;
const PAGE_SIZE = 20;
const COVER_OPTIONS = ['7 วัน', '15 วัน', '30 วัน'];
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });

export function ProductStats({ notify }: { notify: Notify }) {
  const [preset, setPreset] = useState<number>(30);
  const [custom, setCustom] = useState(false);
  const [customFrom, setCustomFrom] = useState(() => addDays(today(), -29));
  const [customTo, setCustomTo] = useState(today);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [monthly, setMonthly] = useState<ItemSale[] | null>(null);
  const [mode, setMode] = useState<'day' | 'month'>('day');
  const [sales, setSales] = useState<ItemSale[] | null>(null);
  const [products, setProducts] = useState<Awaited<ReturnType<typeof fetchProducts>>>(new Map());
  const [picked, setPicked] = useState<string | null>(null);
  const [cover, setCover] = useState('7 วัน');
  const [buffer, setBuffer] = useState('20');
  const [statusFilter, setStatusFilter] = useState<ReorderStatus | 'all'>('all');
  const [tableSku, setTableSku] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  const to = custom ? customTo : today();
  const from = custom ? customFrom : addDays(to, -(preset - 1));
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  // ช่วงกำหนดเองต้องเรียงถูกและไม่เกิน 1 ปี ไม่งั้นไม่โหลด
  const rangeError = days < 1 ? 'วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด' : days > 366 ? 'เลือกได้ไม่เกิน 1 ปี' : null;

  // รายเดือนดู 12 เดือนล่าสุดเสมอ ไม่ขึ้นกับช่วงที่เลือก (ช่วงสั้นๆ ทำให้ได้แท่งเดือนไม่ครบ) โหลดเมื่อสลับมาดูครั้งแรก
  const monthsFrom = (() => {
    const [y, m] = thisMonth().split('-').map(Number);
    return m === 12 ? `${y}-01-01` : `${y - 1}-${String(m + 1).padStart(2, '0')}-01`;
  })();
  useEffect(() => {
    if (mode !== 'month' || monthly) return;
    fetchItemSales(monthsFrom, today())
      .then(setMonthly)
      .catch((e) => notify(e.message, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (rangeError) return;
    setSales(null);
    Promise.all([fetchItemSales(from, to), fetchProducts()])
      .then(([s, st]) => {
        setSales(s);
        setProducts(st);
      })
      .catch((e) => notify(e.message, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const rows = useMemo(() => {
    const params = { coverDays: parseInt(cover, 10) || 7, bufferPct: Math.max(0, Number(buffer) || 0) };
    // เรียงตามชื่อ ก->ฮ (หาสินค้าด่วนใช้ชิปกรองสถานะ)
    return skuTotals(sales ?? [], days)
      .map((t) => reorderRow(t, products.get(t.key)?.qty, params))
      .sort((a, b) => a.name.localeCompare(b.name, 'th'));
  }, [sales, products, days, cover, buffer]);
  const count = (st: ReorderStatus) => rows.filter((r) => r.status === st).length;
  const shown = rows.filter((r) => (statusFilter === 'all' || r.status === statusFilter) && (!tableSku || r.key === tableSku));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const pageNo = Math.min(page, pages - 1);
  const pageRows = shown.slice(pageNo * PAGE_SIZE, (pageNo + 1) * PAGE_SIZE);
  const tableSkuName = rows.find((r) => r.key === tableSku)?.name;
  const toOrder = rows.filter((r) => r.suggest > 0);

  const current = rows.find((r) => r.key === picked) ?? rows[0];
  const series = useMemo(() => {
    if (!current) return [];
    if (mode === 'day') return sales ? skuSeries(sales, current.key, from, to, 'day') : [];
    return monthly ? skuSeries(monthly, current.key, monthsFrom, today(), 'month') : [];
  }, [sales, monthly, current, from, to, mode, monthsFrom]);
  const peak = Math.max(0, ...series.map((s) => s.qty));
  // เดือนปัจจุบันยังไม่ครบ จึงไม่นับในค่าเฉลี่ย และเริ่มนับจากเดือนแรกที่มียอดขาย
  const fullMonths = series.slice(0, -1);
  const firstSold = fullMonths.findIndex((m) => m.qty > 0);
  const monthAvg = firstSold < 0 ? 0 : fullMonths.slice(firstSold).reduce((t, m) => t + m.qty, 0) / (fullMonths.length - firstSold);
  const thisMonthQty = series.length ? series[series.length - 1].qty : 0;
  const label = (l: string) => (mode === 'day' ? thaiDate(l) : thaiMonthShort(l));

  return (
    <>
      <PageHead title="สถิติสินค้า" sub="จำนวนชิ้นที่ขายสุทธิ (หักของคืน ไม่รวมบิลยกเลิก) ใช้ประกอบการสั่งสินค้า" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full gap-2 overflow-x-auto [scrollbar-width:none] sm:w-auto sm:flex-wrap [&>*]:shrink-0 [&>*]:whitespace-nowrap">
          {RANGES.map(([d, text]) => (
            <Chip
              key={d}
              active={!custom && preset === d}
              onClick={() => {
                setCustom(false);
                setPreset(d);
              }}
            >
              ย้อนหลัง {text}
            </Chip>
          ))}
          <Chip active={custom} onClick={() => setPickerOpen(true)}>
            {custom ? `${fullDate(customFrom)} - ${fullDate(customTo)}` : 'เลือกช่วงวันที่'}
          </Chip>
        </div>
        {rows.length > 0 && <SkuPicker names={rows} current={current?.name} onPick={setPicked} />}
      </div>
      {pickerOpen && (
        <RangeDialog
          onClose={() => setPickerOpen(false)}
          onApply={(f, t) => {
            setCustomFrom(f);
            setCustomTo(t);
            setCustom(true);
            setPickerOpen(false);
          }}
        />
      )}
      {rangeError ? null : !sales ? (
        <div className="py-12 text-center text-dim">กำลังโหลด…</div>
      ) : rows.length === 0 ? (
        <div className="py-12 text-center text-dim">ช่วงนี้ยังไม่มียอดขาย</div>
      ) : (
        <>
          {current && (
            <Card className="flex flex-col gap-4 p-4 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">{current.name}</h2>
                <div className="flex gap-2">
                  <Chip active={mode === 'day'} onClick={() => setMode('day')}>
                    รายวัน
                  </Chip>
                  <Chip active={mode === 'month'} onClick={() => setMode('month')}>
                    รายเดือน
                  </Chip>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {mode === 'day' ? (
                  <>
                    <Stat label={`ขายรวม ${days} วัน`} value={`${num(current.qty)} ชิ้น`} />
                    <Stat label="เฉลี่ยต่อวัน" value={num(current.perDay)} />
                    <Stat label="เฉลี่ยต่อเดือน" value={num(current.perDay * 30)} />
                    <Stat label="ขายสูงสุด" value={`${num(peak)} ชิ้น/วัน`} />
                  </>
                ) : (
                  <>
                    <Stat label="ขายรวม 12 เดือน" value={`${num(series.reduce((t, m) => t + m.qty, 0))} ชิ้น`} />
                    <Stat label="เฉลี่ยต่อเดือน" value={num(monthAvg)} />
                    <Stat label="เดือนนี้ (ถึงวันนี้)" value={`${num(thisMonthQty)} ชิ้น`} />
                    <Stat label="เดือนที่ขายสูงสุด" value={`${num(peak)} ชิ้น`} />
                  </>
                )}
              </div>
              {mode === 'month' && <p className="text-sm text-dim">12 เดือนล่าสุด ไม่ขึ้นกับช่วงที่เลือกด้านบน แท่งสีอ่อนคือเดือนนี้ที่ยังไม่ครบ</p>}
              <div className="h-[260px] w-full">
                <ResponsiveContainer>
                  <BarChart data={series} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#F0F1F3" />
                    <XAxis dataKey="label" tickFormatter={label} tick={{ fontSize: 12, fill: '#5F6673' }} minTickGap={24} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#5F6673' }} />
                    <Tooltip cursor={{ fill: '#F0F1F3' }} labelFormatter={(l) => label(String(l))} formatter={(v) => [`${v} ชิ้น`, 'ขายได้']} />
                    <Bar dataKey="qty" fill="#C2410C" radius={[4, 4, 0, 0]} maxBarSize={48}>
                      {mode === 'month' && series.map((m, i) => <Cell key={m.label} fill={i === series.length - 1 ? '#FDBA74' : '#C2410C'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}
          <Card className="flex flex-col gap-4 p-4 sm:p-7">
            <div>
              <h2 className="text-lg font-semibold">ตัวช่วยวางแผนสั่งสินค้า</h2>
              <p className="mt-1 text-sm text-dim">คำนวณจากยอดขายเฉลี่ยต่อวันในช่วงที่เลือกด้านบน เทียบกับสต็อกที่เหลือ</p>
            </div>
            <section className="flex flex-col gap-1 text-xs text-dim">
              <h2 className="text-xs font-semibold">สูตรที่ใช้คำนวณ</h2>
              <ul className="flex flex-col gap-0.5">
                <li>เฉลี่ย/วัน = ขายรวม ÷ จำนวนวันของช่วงที่เลือก</li>
                <li>พอขายอีก (วัน) = คงเหลือ ÷ เฉลี่ย/วัน ปัดลง</li>
                <li>สั่งด่วน = คงเหลือน้อยกว่ายอดขายเฉลี่ย 1 วัน</li>
                <li>ควรสั่ง = คงเหลือน้อยกว่า เฉลี่ย/วัน × จำนวนวันที่อยากให้มีของพอขาย</li>
                <li>แนะนำสั่ง = เฉลี่ย/วัน × วันที่อยากให้พอขาย × (1 + เผื่อ%) − คงเหลือ ปัดขึ้น ถ้าติดลบเป็น 0</li>
              </ul>
            </section>
            <div className="flex flex-wrap gap-3">
              <div className="w-full sm:w-[220px]">
                <Select label="อยากให้มีของพอขาย" options={COVER_OPTIONS} value={cover} onChange={(e) => setCover(e.target.value)} />
              </div>
              <div className="w-full sm:w-[220px]">
                <Field label="เผื่อยอดขายพุ่ง (%)" inputMode="numeric" value={buffer} onChange={(e) => setBuffer(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Stat label="สินค้าที่ควรสั่ง" value={`${toOrder.length} รายการ`} accent={toOrder.length > 0} />
              <Stat label="สั่งด่วน" value={`${count('urgent')} รายการ`} accent={count('urgent') > 0} />
              <Stat label="จำนวนที่แนะนำรวม" value={`${toOrder.reduce((s, r) => s + r.suggest, 0).toLocaleString('en-US')} ชิ้น`} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex w-full gap-2 overflow-x-auto [scrollbar-width:none] sm:w-auto sm:flex-wrap [&>*]:shrink-0 [&>*]:whitespace-nowrap">
                <Chip
                  active={statusFilter === 'all'}
                  onClick={() => {
                    setStatusFilter('all');
                    setPage(0);
                  }}
                >
                  ทั้งหมด ({rows.length})
                </Chip>
                {REORDER_ORDER.map((st) => (
                  <Chip
                    key={st}
                    active={statusFilter === st}
                    onClick={() => {
                      setStatusFilter(st);
                      setPage(0);
                    }}
                  >
                    {STATUS[st].text} ({count(st)})
                  </Chip>
                ))}
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                {tableSkuName && (
                  <Chip
                    active
                    onClick={() => {
                      setTableSku(null);
                      setPage(0);
                    }}
                  >
                    {tableSkuName} ✕
                  </Chip>
                )}
                <SkuPicker
                  names={rows}
                  current={tableSkuName}
                  onPick={(k) => {
                    setTableSku(k);
                    setPage(0);
                  }}
                />
              </div>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
              {pageRows.map((r) => {
                const image = products.get(r.key)?.image;
                return (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setPicked(r.key)}
                    aria-pressed={current?.key === r.key}
                    className={`flex flex-col overflow-hidden rounded-[14px] border text-left ${current?.key === r.key ? 'border-primary ring-1 ring-primary' : 'border-border'}`}
                  >
                    <span className="relative flex h-28 w-full items-center justify-center bg-line text-xs text-dim">
                      {image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={image} alt="" loading="lazy" className="h-full w-full object-contain" />
                      ) : (
                        'ไม่มีรูป'
                      )}
                      <span className={`absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS[r.status].cls}`}>{STATUS[r.status].text}</span>
                    </span>
                    <span className="flex w-full flex-1 flex-col gap-2 p-3">
                      <span className="flex-1 font-semibold">{r.name}</span>
                      <span className="grid grid-cols-[1fr_auto] gap-x-2 text-[13px]">
                        <span className="text-dim">คงเหลือ</span>
                        <span className="text-right">{r.stock === undefined ? '-' : num(r.stock)}</span>
                        <span className="text-dim">เฉลี่ย/วัน</span>
                        <span className="text-right">{num(r.perDay)}</span>
                        <span className="text-dim">พอขายอีก</span>
                        <span className="text-right">{r.left === null ? '-' : `${r.left} วัน`}</span>
                        <span className="text-dim">ขายรวม</span>
                        <span className="text-right">{num(r.qty)}</span>
                      </span>
                      <span className={`rounded-[10px] p-2 text-center ${r.suggest > 0 ? 'bg-primary-soft font-semibold text-primary-dark' : 'bg-line text-sm text-dim'}`}>
                        {r.suggest > 0 ? `สั่ง ${r.suggest} ชิ้น` : r.status === 'nostock' ? '-' : 'ยังไม่ต้องสั่ง'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            {shown.length === 0 && <div className="py-8 text-center text-dim">ไม่มีสินค้าที่ตรงเงื่อนไข</div>}
            {shown.length > PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm text-dim">
                  แสดง {pageNo * PAGE_SIZE + 1}-{Math.min((pageNo + 1) * PAGE_SIZE, shown.length)} จาก {shown.length} รายการ
                </span>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" disabled={pageNo === 0} onClick={() => setPage(pageNo - 1)}>
                    ก่อนหน้า
                  </Button>
                  <span className="min-w-[72px] text-center text-sm">
                    หน้า {pageNo + 1} / {pages}
                  </span>
                  <Button variant="ghost" disabled={pageNo >= pages - 1} onClick={() => setPage(pageNo + 1)}>
                    ถัดไป
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}

/** ช่องค้นหาแบบ dropdown: ไม่พิมพ์ = รายชื่อทั้งหมดเรียง ก->ฮ พิมพ์แล้วกรองตามคำ */
function SkuPicker({ names, current, onPick }: { names: { key: string; name: string }[]; current?: string; onPick: (key: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const options = useMemo(() => {
    const norm = (x: string) => x.normalize('NFC').toLowerCase();
    const terms = norm(q).split(/\s+/).filter(Boolean);
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'th');
    if (!terms.length) return [...names].sort(byName);
    // ทุกคำที่พิมพ์ต้องอยู่ในชื่อ เรียงตามความตรง: ขึ้นต้นด้วยคำแรก > ขึ้นต้นคำใดคำหนึ่ง > มีอยู่ตรงกลาง
    const rank = (name: string) => {
      const n = norm(name);
      if (!terms.every((t) => n.includes(t))) return -1;
      if (n.startsWith(terms[0])) return 0;
      return n.split(/\s+/).some((w) => w.startsWith(terms[0])) ? 1 : 2;
    };
    return names
      .map((n) => ({ ...n, r: rank(n.name) }))
      .filter((n) => n.r >= 0)
      .sort((a, b) => a.r - b.r || byName(a, b));
  }, [names, q]);

  function pick(key: string) {
    onPick(key);
    setQ('');
    setOpen(false);
  }

  return (
    <div className="relative w-full sm:w-[320px]">
      <input
        role="combobox"
        aria-expanded={open}
        aria-label="ค้นหาสินค้า"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && options[0]) pick(options[0].key);
          if (e.key === 'Escape') setOpen(false);
        }}
        className="h-[46px] w-full rounded-[10px] border border-[#D1D5DB] bg-surface pl-4 pr-11 outline-none focus:border-primary"
      />
      <svg aria-hidden viewBox="0 0 20 20" className={`pointer-events-none absolute right-3.5 top-[15px] h-4 w-4 fill-none stroke-dim stroke-2 transition-transform ${open ? 'rotate-180' : ''}`}>
        <path d="M4 7l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {open && (
        <ul role="listbox" className="absolute left-0 right-0 top-[50px] z-20 max-h-72 overflow-y-auto rounded-[10px] border border-border bg-surface py-1 shadow-lg">
          {options.length === 0 && <li className="px-4 py-3 text-dim">ไม่พบสินค้า</li>}
          {options.map((o) => (
            <li key={o.key} role="option" aria-selected={o.name === current} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o.key)} className="min-h-11 cursor-pointer px-4 py-2.5 hover:bg-primary-soft">
              {o.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** กล่องเลือกช่วงเวลา หน้าตาเหมือนกล่องส่งออก Excel: เลือกเดือน หรือช่วงวันที่ */
function RangeDialog({ onClose, onApply }: { onClose: () => void; onApply: (from: string, to: string) => void }) {
  const [mode, setMode] = useState<'month' | 'range'>('month');
  const [month, setMonth] = useState(thisMonth());
  const [from, setFrom] = useState(`${thisMonth()}-01`);
  const [to, setTo] = useState(today());
  const [error, setError] = useState('');

  function apply() {
    const r = mode === 'month' ? monthRange(month) : { from, to };
    const end = r.to > today() ? today() : r.to; // ไม่นับวันในอนาคต
    const days = Math.round((Date.parse(end) - Date.parse(r.from)) / 86400000) + 1;
    if (!r.from || !r.to || days < 1) return setError('วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด');
    if (days > 366) return setError('เลือกได้ไม่เกิน 1 ปี');
    onApply(r.from, end);
  }

  return (
    <Modal title="เลือกช่วงเวลา" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <Chip active={mode === 'month'} onClick={() => setMode('month')}>
            เลือกเดือน
          </Chip>
          <Chip active={mode === 'range'} onClick={() => setMode('range')}>
            ช่วงวันที่
          </Chip>
        </div>
        {mode === 'month' ? (
          <Field label="เดือน" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
            <Field label="ตั้งแต่วันที่" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Field label="ถึงวันที่" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        )}
        {error && <p className="text-sm font-medium text-danger">{error}</p>}
        <Button onClick={apply}>ตกลง</Button>
      </div>
    </Modal>
  );
}
