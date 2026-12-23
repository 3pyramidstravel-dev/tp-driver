/* (24 Dec) Maintenance report — pick a car (or all) and a period → a print-ready report with the company logo,
   the car's data, every change in the period and where each part stands now. Print / PDF, copy as text, send on WhatsApp. */
(function (TP) {
  'use strict';
  const esc = TP.esc, km = n => Number(n).toLocaleString('en-US');
  const fmtDay = d => { const [y, m, dd] = String(d || '').split('-'); return y ? `${dd}/${m}/${y}` : '—'; };

  /** every change of one car between from..to (the history + the last change of each part, without doubles) */
  function changes(car, plan, from, to) {
    const name = k => (plan.find(p => p.k === k) || {}).n || k;
    const seen = new Set(), out = [];
    const add = (k, m) => {
      if (!m || !m.day || m.day < from || m.day > to) return;
      const key = k + '|' + m.day + '|' + (m.odo || '');
      if (seen.has(key)) return; seen.add(key);
      out.push({ k, n: m.n || name(k), day: m.day, odo: m.odo, by: m.by || '' });
    };
    Object.values(car.mlog || {}).forEach(m => add(m.k, m));
    Object.entries(car.maint || {}).forEach(([k, m]) => add(k, m));
    return out.sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : (a.odo || 0) - (b.odo || 0));
  }
  const leftTxt = r => r.left === null || r.left === undefined ? '—' : r.next ? (r.left < 0 ? `متأخر ${km(-r.left)} كم` : km(r.left) + ' كم') : (r.left < 0 ? `متأخر ${-r.left} يوم` : r.left + ' يوم');
  const stateOf = r => r.left === null || r.left === undefined ? 'mut' : r.left < 0 ? 'bad' : r.stage === 'due' ? 'bad' : r.stage === 'soon' || r.stage === 'check' ? 'warn' : 'ok';
  const stateTxt = { mut: 'مش متسجل', bad: 'متأخر', warn: 'قرب', ok: 'تمام' };

  function carBlock(o, car, from, to) {
    const v = o.vehicleOf(car.id) || {}, dr = o.driverOf(car.id), rows = changes(car, o.plan, from, to), st = o.maintOf(car);
    const info = [['السيارة', [v.model, v.modelEn].filter(Boolean).join(' · ') || car.model || '—'], ['رقم اللوحة', v.plate || '—'], ['اللون', v.color || '—'],
      ['العداد الحالي', car.odo ? km(car.odo) + ' كم' : '—'], ['تاريخ العداد', fmtDay(car.odoDay)], ['الكابتن', dr ? [dr.code, dr.name].filter(Boolean).join(' · ') : '—'],
      ['الترخيص ينتهي', fmtDay(v.licenseExpiry)], ['التأمين ينتهي', fmtDay(v.insuranceExpiry)]];
    return `<section class="car">
      <div class="info">${info.map(([l, x]) => `<div><span>${l}</span><b>${esc(x)}</b></div>`).join('')}</div>
      <h3>سجل الصيانة <small>${fmtDay(from)} — ${fmtDay(to)} · ${rows.length} عملية</small></h3>
      <table><thead><tr><th>#</th><th>التاريخ</th><th>القطعة / الخدمة</th><th>العداد (كم)</th><th>سجّلها</th></tr></thead><tbody>
      ${rows.length ? rows.map((r, i) => `<tr><td>${i + 1}</td><td>${fmtDay(r.day)}</td><td>${esc(r.n)}</td><td class="n">${r.odo !== undefined && r.odo !== null ? km(r.odo) : '—'}</td><td>${esc(r.by)}</td></tr>`).join('')
        : '<tr><td colspan="5" class="empty">مفيش صيانة متسجلة في الفترة دي</td></tr>'}
      </tbody></table>
      <h3>الحالة الحالية</h3>
      <table><thead><tr><th>القطعة</th><th>آخر تغيير</th><th>الميعاد الجاي</th><th>الباقي</th><th>الحالة</th></tr></thead><tbody>
      ${st.map(r => `<tr><td>${esc(r.n)}</td><td>${r.last ? fmtDay(r.last.day) + (r.last.odo !== undefined ? ' · ' + km(r.last.odo) + ' كم' : '') : '—'}</td><td>${r.next ? km(r.next) + ' كم' : r.nextDay ? fmtDay(r.nextDay) : '—'}</td><td class="n">${leftTxt(r)}</td><td><span class="st ${stateOf(r)}">${stateTxt[stateOf(r)]}</span></td></tr>`).join('')}
      </tbody></table></section>`;
  }

  function html(o, list, from, to) {
    const logo = new URL('../shared/logo.png', location.href).href, now = new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo' });
    return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير الصيانة — Three Pyramids Travel</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&display=swap" rel="stylesheet">
<style>
@page{size:A4;margin:14mm 12mm}
*{box-sizing:border-box}body{font-family:Cairo,Tahoma,sans-serif;color:#2a1214;margin:0;background:#f4eee6;font-size:13px}
.page{max-width:820px;margin:0 auto;background:#fff;padding:28px 30px}
header{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #6b1a22;padding-bottom:14px;margin-bottom:18px}
header img{height:64px}header h1{margin:0;font-size:22px;color:#6b1a22}header p{margin:2px 0 0;color:#8a6a4a;font-size:12px;letter-spacing:.5px}
.meta{text-align:left;font-size:12px;color:#5a4a3a;line-height:1.7}
.car{margin-bottom:26px;page-break-inside:avoid}.car+.car{page-break-before:always}
.info{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid #e2d3bd;border-radius:8px;overflow:hidden;margin-bottom:16px}
.info div{padding:8px 10px;border-left:1px solid #efe4d3;border-bottom:1px solid #efe4d3;background:#fcf8f2}
.info span{display:block;font-size:11px;color:#8a6a4a}.info b{font-size:13px}
h3{font-size:15px;color:#6b1a22;margin:14px 0 8px;border-right:4px solid #c9a24d;padding-right:8px}h3 small{color:#8a6a4a;font-weight:400;font-size:12px}
table{width:100%;border-collapse:collapse;margin-bottom:6px}
th{background:#6b1a22;color:#fff;font-weight:600;padding:8px;font-size:12px;text-align:right}
td{padding:7px 8px;border-bottom:1px solid #efe4d3}tbody tr:nth-child(even) td{background:#fcf8f2}
td.n{font-variant-numeric:tabular-nums;white-space:nowrap}td.empty{text-align:center;color:#8a6a4a;padding:16px}
.st{padding:2px 10px;border-radius:12px;font-size:11px;font-weight:600}.ok{background:#e3f1e6;color:#1f6b35}.warn{background:#fbefd8;color:#8a5a0b}.bad{background:#fbe1e1;color:#9b1c1c}.mut{background:#eee;color:#666}
footer{margin-top:22px;border-top:1px solid #e2d3bd;padding-top:10px;font-size:11px;color:#8a6a4a;display:flex;justify-content:space-between}
.bar{max-width:820px;margin:0 auto;padding:10px 0;text-align:center}.bar button{font:inherit;padding:8px 22px;border-radius:20px;border:0;background:#6b1a22;color:#fff;cursor:pointer}
@media print{body{background:#fff}.page{padding:0;max-width:none}.bar{display:none}th{-webkit-print-color-adjust:exact;print-color-adjust:exact}.st,.info div,tbody tr td{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@media(max-width:600px){.info{grid-template-columns:repeat(2,1fr)}.page{padding:16px}}
</style></head><body>
<div class="bar"><button onclick="print()">🖨️ طباعة / حفظ PDF</button></div>
<div class="page"><header><div><h1>تقرير صيانة السيارات</h1><p>FLEET MAINTENANCE REPORT</p></div><img src="${logo}" alt="Three Pyramids Travel"></header>
<div class="meta" style="margin:-8px 0 14px">الفترة: <b>${fmtDay(from)} — ${fmtDay(to)}</b> · عدد السيارات: <b>${list.length}</b> · تاريخ الإصدار: ${esc(now)}</div>
${list.map(c => carBlock(o, c, from, to)).join('')}
<footer><span>Three Pyramids Travel · ثري بيراميدز ترافيل — منذ 2011</span><span>01000899003 · www.3Pyramidstravel.com</span></footer></div></body></html>`;
  }

  function text(o, list, from, to) {
    return [`*تقرير صيانة — Three Pyramids Travel*`, `الفترة: ${fmtDay(from)} — ${fmtDay(to)}`, ''].concat(list.flatMap(car => {
      const v = o.vehicleOf(car.id) || {}, rows = changes(car, o.plan, from, to), st = o.maintOf(car).filter(r => r.left !== null && r.left !== undefined && (r.left < 0 || r.stage === 'soon' || r.stage === 'due'));
      return [`🚗 *${[v.model, v.plate].filter(Boolean).join(' — ') || car.model}* · العداد ${car.odo ? km(car.odo) + ' كم' : '—'}`]
        .concat(rows.length ? rows.map((r, i) => `${i + 1}. ${fmtDay(r.day)} — ${r.n}${r.odo !== undefined && r.odo !== null ? ' — ' + km(r.odo) + ' كم' : ''}`) : ['— مفيش صيانة في الفترة'])
        .concat(st.length ? ['⚠️ محتاج: ' + st.map(r => `${r.n} (${leftTxt(r)})`).join('، ')] : ['✅ كل القطع تمام'], ['']);
    })).join('\n');
  }

  TP.maintReport = {
    open(o) {
      const first = o.today.slice(0, 8) + '01';
      TP.openModal('📄 تقرير الصيانة', `<div class="form-grid">
        <label class="fld full">العربية<select class="input" id="mrCar"><option value="">كل العربيات (${o.cars.length})</option>${o.cars.map(c => { const v = o.vehicleOf(c.id) || {}; return `<option value="${esc(c.id)}">${esc([v.model || c.model, v.plate].filter(Boolean).join(' — '))}</option>`; }).join('')}</select></label>
        <label class="fld">من<input class="input" type="date" id="mrFrom" value="${esc(first)}"></label>
        <label class="fld">إلى<input class="input" type="date" id="mrTo" value="${esc(o.today)}"></label>
        <label class="fld full">رقم واتساب (للإرسال)<input class="input" id="mrWa" inputmode="tel" dir="ltr" placeholder="01xxxxxxxxx"></label></div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:12px">
          <button class="btn btn-primary" type="button" id="mrPrint">🖨️ عرض / طباعة</button>
          <button class="btn" type="button" id="mrCopy">📋 نسخ</button>
          <button class="btn" type="button" id="mrWaGo">📲 واتساب</button></div>`, null, { noSave: true });
      const pick = () => {
        const id = TP.$('#mrCar').value, from = TP.$('#mrFrom').value, to = TP.$('#mrTo').value;
        if (!from || !to || from > to) { TP.toast('اختار الفترة صح (من قبل إلى)', 'warn'); return null; }
        return { list: id ? o.cars.filter(c => c.id === id) : o.cars, from, to };
      };
      TP.$('#mrPrint').onclick = () => {
        const p = pick(); if (!p) return;
        const w = window.open('', '_blank'); if (!w) { TP.toast('اسمح بفتح النوافذ للموقع ده', 'warn'); return; }
        w.document.open(); w.document.write(html(o, p.list, p.from, p.to)); w.document.close();
        TP.audit('fleet.report', p.list.length === 1 ? p.list[0].id : 'كل العربيات', p.from + ' → ' + p.to);
      };
      TP.$('#mrCopy').onclick = async () => {
        const p = pick(); if (!p) return;
        try { await navigator.clipboard.writeText(text(o, p.list, p.from, p.to)); TP.toast('التقرير اتنسخ ✓'); } catch (e) { TP.toast('مقدرتش أنسخ — جرّب واتساب', 'warn'); }
      };
      TP.$('#mrWaGo').onclick = () => {
        const p = pick(); if (!p) return;
        let n = (TP.$('#mrWa').value || '').replace(/[^\d]/g, '');
        if (n.startsWith('0')) n = '20' + n.slice(1);
        if (n && !/^\d{11,15}$/.test(n)) { TP.toast('رقم الواتساب مش مظبوط', 'warn'); return; }
        window.open('https://wa.me/' + n + '?text=' + encodeURIComponent(text(o, p.list, p.from, p.to)), '_blank');
      };
    }
  };
})(window.TP = window.TP || {});
