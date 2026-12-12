/* ==========================================================================
   تدريب الكباتن — each tourism captain's progress in the driver app's
   "التدريب" tab (agreed 19 Nov): lessons, final test, phrases learned.
   ========================================================================== */
(function (TP) {
  'use strict';
  const { esc } = TP;
  const st = { list: null, unsub: null, cfg: undefined, cfgUnsub: null };
  const S = TP.session;
  const C = () => TP.trainingContent;
  const PHRASES = (TP.trainingContent && TP.trainingContent.PHRASES.length) || 17;

  function sub() {
    if (!st.cfgUnsub) st.cfgUnsub = TP.fb.onDoc('public/training', d => { st.cfg = d || null; TP.rerender && TP.rerender(); }, () => { st.cfg = null; });
    if (st.unsub) return;
    st.unsub = TP.fb.onCol('training', {}, l => { st.list = l.sort((a, b) => (b.at || 0) - (a.at || 0)); TP.rerender && TP.rerender(); },
      e => { console.warn('training', e && e.code); st.list = []; TP.rerender && TP.rerender(); });
  }

  // "رسالة كريم لمحمد أيمن" — one idea + one encouragement a day (agreed 21 Nov)
  const AYMAN = [
    ['اعمل "كابتن الأسبوع": أحسن كابتن في الالتزام والتقييم ياخد شهادة تقدير ونور تعمل عنه بوست.', 'كل رحلة بتعدي من غير مشكلة هي شغلك انت يا أستاذ محمد. شكراً على تعبك.'],
    ['اتصل بكابتنين النهارده مش عشان شغل، بس تسأل عليهم. الكلمة الطيبة بتفرق.', 'الكباتن بيتعلموا منك قبل ما يتعلموا من أي تدريب.'],
    ['راجع مع كل كابتن سياحة فحص العربية الصبح لمدة أسبوع لحد ما يبقى عادة.', 'العربية السليمة = ضيف مبسوط = عميل بيكمل معانا. انت حامي ده كله.'],
    ['اعمل جدول بأكتر 3 مطارات/فنادق بنروحها، ووقت الطريق الحقيقي لكل واحد في الزحمة.', 'التنظيم اللي بتعمله هو اللي بيخلي اسم ثري بيراميدز يعلى.'],
    ['شجّع الكباتن يخلّصوا امتحان التدريب: اللي يعدّي 8 من 10 تهنّيه قدام الكل.', 'نجاح 2027 بيبدأ من الفريق اللي انت بتبنيه النهارده.'],
    ['اسأل كل كابتن: إيه أكتر حاجة بتضايقك في الشغل؟ واكتب الرد لأستاذ أحمد.', 'الكابتن اللي حاسس إن مديره سامعه بيشتغل بقلبه.'],
    ['جرّب "تأكيد قبل الميعاد بساعتين" يبقى مكالمة قصيرة منك لكل مشوار مطار مهم.', 'الالتزام اللي بتزرعه بيظهر في تقييم كل عميل.'],
    ['خلي كل كابتن يقول جملة الإنجليزي بتاعة اليومين قدامك، وشجّعه حتى لو نطقه مش مظبوط.', 'انت مش بس مدير تشغيل، انت قدوة للكباتن.'],
    ['حضّر "شنطة طوارئ" في كل عربية سياحة: مية، مناديل، شاحن، شمسية.', 'تفاصيلك الصغيرة هي اللي بتخلي الضيف يفتكرنا.'],
    ['بعد أي شكوى، اقعد مع الكابتن 5 دقايق: إيه اللي حصل، ونتعلم إيه، من غير لوم.', 'الهدوء بتاعك في المشاكل بيطمّن الفريق كله.'],
    ['اعمل مسابقة صغيرة: أنضف عربية في الأسبوع، والكابتن ياخد مكافأة رمزية.', 'شكراً إنك شايل الشغل على كتافك كل يوم.'],
    ['راجع مع الكباتن رسالة "صورة المندوب بالساين" للضيف: لازم تتبعت أول ما يوصل المطار.', 'العملاء بيشكروا في المتابعة، والمتابعة دي انت.'],
    ['حدد كابتن "خبير" يساعد الكباتن الجداد في أول أسبوع.', 'كل كابتن بيتطور هو نجاح ليك قبل أي حد.'],
    ['اسأل الكباتن عن أفكارهم لتحسين الخدمة، وأحسن فكرة تتنفذ باسم صاحبها.', 'الفريق اللي بيشارك في القرار بيحافظ عليه.']
  ];
  function aymanCard() {
    const i = Math.floor(TP.now() / 86400000) % AYMAN.length, a = AYMAN[i];
    return `<section class="card"><div class="card-head"><h3>💡 رسالة كريم لمحمد أيمن النهارده</h3></div>
      <p style="margin:6px 0">يا أستاذ محمد، ساعدني. هدفنا إحنا الاتنين نرفع قيمة الشركة ومستوى الكباتن، وانت أكتر واحد فاهم التدريب.</p>
      <p style="margin:6px 0"><b>فكرة:</b> ${esc(a[0])}</p><p class="small" style="margin:6px 0">💪 ${esc(a[1])}</p>
      <button class="btn btn-primary" type="button" data-kreply="${esc('✅ بخصوص فكرة النهارده (' + a[0] + '): ')}">✅ رد على كريم: نفّذت إيه؟</button></section>`;
  }


  function contentCard() {
    const C = TP.trainingContent; if (!C) return '';
    const L = C.LESSONS.map(l => `<li><b>${esc(l.part)} · ${esc(l.t)}</b><div class="small">${esc(l.b)}</div></li>`).join('');
    const Q = arr => arr.map(q => `<li>${esc(q.q)}<div class="small muted">${q.o.map((o, i) => (i === q.a ? '✅ ' : '◻️ ') + esc(o)).join(' · ')}</div></li>`).join('');
    return `<section class="card"><details><summary><b>📚 محتوى التدريب كامل (الدروس والأسئلة والجمل)</b></summary>
      <p class="small" style="margin:8px 0">ده نفس اللي الكباتن بيشوفوه في التطبيق. يا أستاذ محمد، انت اللي كنت بتدرّبهم، فراجعه معايا وقولي تعدّل إيه.</p>
      <h4>الدروس</h4><ol>${L}</ol>
      <h4>أسئلة بعد كل جزء</h4><ol>${Q(Object.values(C.CHECKS))}</ol>
      <h4>الاختبار النهائي (${C.FINAL.length} أسئلة)</h4><ol>${Q(C.FINAL)}</ol>
      <h4>جمل الإنجليزي (جملة كل أحد وأربعاء)</h4><ol>${C.PHRASES.map(p => `<li>${esc(p[0])} — ${esc(p[2])}</li>`).join('')}</ol>
      <button class="btn" type="button" data-kreply="اقتراح تعديل في التدريب: ">💬 اقترح تعديل لكريم</button></details></section>`;
  }

  // on/off (agreed 12 Dec): off hides the captains' "التدريب" tab, stops new phrases and Karim's
  // "مش ملتزم"; progress stays and the schedule pauses. Only settings permission sees the button.
  const isOn = () => C().isOn(st.cfg);
  function switchCard() {
    if (!(S && S.can && S.can('settings.edit'))) return '';
    const on = isOn();
    return `<section class="card"><div class="card-head"><h3>${on ? '🟢 التدريب شغال' : '⏸️ التدريب متوقف'}</h3>
      <button class="btn ${on ? '' : 'btn-primary'}" type="button" id="trSwitch">${on ? 'إيقاف التدريب' : 'تشغيل التدريب'}</button></div>
      <p class="small muted">${on ? 'لو وقفته: تبويب "التدريب" هيختفي من موبايلات كباتن السياحة، ومفيش جمل جديدة، وكريم مش هيعلّم حد "مش ملتزم". تقدّم كل كابتن بيفضل محفوظ.' : 'متوقف' + (st.cfg && st.cfg.offSince ? ' من ' + esc(TP.ago(st.cfg.offSince)) : '') + ' — لما تشغّله، كل كابتن هيكمّل من مكان ما وقف، والأيام اللي فاتت وهو متوقف مش بتتحسب.'}</p></section>`;
  }
  async function toggle() {
    const on = isOn(), now = TP.now(), c = st.cfg || {}, pauses = (c.pauses || []).slice(-50);
    const next = on ? { on: false, offSince: now, pauses } : { on: true, offSince: null, pauses: c.offSince ? pauses.concat({ a: c.offSince, b: now }) : pauses };
    if (!confirm(on ? 'توقف التدريب لكل كباتن السياحة؟' : 'تشغّل التدريب تاني؟')) return;
    try { await TP.fb.set('public/training', Object.assign(next, { at: now })); TP.toast(on ? 'التدريب اتوقف' : 'التدريب اشتغل'); }
    catch (e) { console.warn('training switch', e && e.code); TP.toast('مقدرتش أغيّر — محتاج صلاحية الإعدادات', 'warn'); }
  }

  function render(root) {
    sub();
    if (!st.list) { root.innerHTML = '<section class="card"><p class="muted">بيحمّل…</p></section>'; return; }
    const passed = st.list.filter(t => t.quiz && t.quiz.passed).length;
    root.innerHTML = switchCard() + aymanCard() + contentCard() + `<section class="card">
      <div class="card-head"><h3>تدريب كباتن السياحة</h3><span class="st ${passed === st.list.length && passed ? 'st-ok' : 'st-warn'}">${passed} معتمد من ${st.list.length}</span></div>
      <p class="small muted" style="margin-bottom:10px">كريم بيدرّب الكباتن من تبويب "التدريب" في تطبيق السواق، وبيديهم جملة إنجليزي جديدة كل أحد وأربعاء.</p>
      ${st.list.length ? st.list.map(t => {
        const q = t.quiz || {}, n = (t.learned || []).length;
        const late = isOn() && t.intro && ((C().phraseCount(t.start, st.cfg, TP.now()) - n) >= 2 || (!t.lessonsDone && TP.now() - (t.start || TP.now()) > 259200000));
        const stt = late ? ['⚠️ مش ملتزم — كريم نبّهه', 'st-danger'] : q.passed ? ['معتمد ✓', 'st-ok'] : t.lessonsDone ? ['خلص الدروس — مستني الاختبار', 'st-info'] : t.intro ? ['بيتدرب', 'st-warn'] : ['لسه مبدأش', 'st-danger'];
        return `<div class="gm"><div class="gm-h"><b>${esc((t.code ? t.code + ' · ' : '') + (t.name || '—'))}</b><span class="st ${stt[1]}">${stt[0]}</span></div>
          <p class="small" style="margin:6px 0">📝 الاختبار: ${q.tries ? `آخر درجة ${q.score}/10 · أحسن درجة ${q.best}/10 · ${q.tries} محاولة` : 'لسه'}
            · 🎙️ قال ${n} من ${PHRASES} جملة صح لكريم · آخر نشاط ${esc(t.at ? TP.ago(t.at) : '—')}</p></div>`;
      }).join('') : '<p class="muted">لسه مفيش كابتن فتح التدريب.</p>'}
    </section>`;
    const sw = root.querySelector('#trSwitch'); if (sw) sw.onclick = toggle;
    root.querySelectorAll('[data-kreply]').forEach(b => b.onclick = () => { try { sessionStorage.setItem('kDraft', b.dataset.kreply); } catch (e) {} location.hash = '#/karimchat'; });
    TP.hydrateIcons && TP.hydrateIcons(root);
  }

  TP.views = TP.views || {};
  TP.views.training = { render };
})(window.TP = window.TP || {});
