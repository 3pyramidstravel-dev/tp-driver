/* ==========================================================================
   التدريب — tourism captains only (agreed 19 Nov).
   Karim (the AI general manager) introduces himself, short lesson screens with
   a check question after each part, a 10-question final test (8+ = معتمد),
   and "جملة الأسبوع": a new English phrase on Sunday and Wednesday (agreed 12 Dec), read aloud by
   the phone's own English voice; the captain says it to Karim (speech check) to count it.
   The Control Tower can switch training off (public/training): the tab hides, the schedule pauses.
   Progress is one doc per captain: training/{personId}.
   ========================================================================== */
(function (TP) {
  'use strict';
  const esc = TP.esc;
  const S = TP.session;
  const PASS = 8;

  const C = TP.trainingContent;
  const { LESSONS, CHECKS, FINAL, PHRASES } = C;
  const DAY = 86400000;
  // on/off from the Control Tower (missing doc = on)
  let cfg = null, cfgSub = null;
  function cfgWatch() {
    if (cfgSub || !TP.fb || !TP.fb.onDoc) return;
    try { cfgSub = TP.fb.onDoc('public/training', d => { cfg = d || null; window.dispatchEvent(new Event('tp-train')); if (root) draw(); }, () => {}); } catch (e) { /* stays on */ }
  }
  const trainOn = () => C.isOn(cfg);
  const KARIM = () => `أهلاً يا كابتن ${(S.person.name || '').split(' ')[0]}. أنا كريم، المدير العام للذكاء الاصطناعي في ثري بيراميدز ترافيل. أنا برنامج ذكاء اصطناعي، وشغلتي إني أساعدك تبقى أحسن كابتن في الشركة. وأنا متابع كل رحلة ليك لحظة بلحظة من التطبيق، المواعيد والطريق والسرعة وتقييم الضيف، علشان أساعدك وأحميك. هنتعلم مع بعض شغل المطار، والحفاظ على عربيتك، وكل أحد وأربعاء جملة إنجليزي جديدة. خد وقتك، ويلا نبدأ.`;

  let doc = null, unsub = null, ui = { view: 'home', i: 0, ans: null, final: [], pick: null }, root = null;

  const pid = () => S.person && S.person.id;
  const path = () => 'training/' + pid();
  async function save(patch) {
    doc = Object.assign({}, doc || {}, patch);
    try { await TP.fb.set(path(), Object.assign({ name: S.person.name || '', code: S.person.code || '', at: TP.now() }, patch), true); }
    catch (e) { console.warn('training save', e && e.code); TP.toast('مقدرتش أحفظ — اتأكد من النت', 'warn'); }
  }
  function sub() {
    if (unsub || !pid()) return;
    unsub = TP.fb.onDoc(path(), d => { doc = d || {}; if (root) draw(); }, () => { doc = doc || {}; if (root) draw(); });
  }
  const parts = () => Array.from(new Set(LESSONS.map(l => l.part)));
  const phraseCount = () => C.phraseCount(doc && doc.start, cfg, TP.now());
  const learned = () => (doc && doc.learned) || [];

  function speak(text) {
    if (TP.gvoice) { TP.gvoice.speak(text, { lang: 'en', force: true }); return; }
    const ss = window.speechSynthesis; if (!ss) { TP.toast('الموبايل ده مفيهوش صوت إنجليزي'); return; }
    try {
      ss.cancel();
      const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = 0.8;
      const v = ss.getVoices().find(x => /^en/i.test(x.lang || '')); if (v) u.voice = v;
      ss.speak(u);
    } catch (e) { /* silent */ }
  }

  const css = `<style>
    .tr-hero{text-align:center;padding:18px 14px}
    .tr-hero .k{font-size:42px}
    .tr-big{font-size:20px;font-weight:800;margin:6px 0}
    .tr-ph{direction:ltr;text-align:center;font-size:22px;font-weight:800;margin:8px 0}
    .tr-pr{text-align:center;font-size:18px;color:var(--gold,#c9a24a);font-weight:700}
    .tr-mn{text-align:center;opacity:.8;margin-top:4px}
    .tr-opt{display:block;width:100%;text-align:right;margin:8px 0;padding:12px;border-radius:12px;border:1px solid rgba(201,162,74,.4);background:rgba(255,255,255,.04);color:inherit;font:inherit;font-size:16px}
    .tr-opt.ok{background:rgba(46,160,90,.25);border-color:#2ea05a}.tr-opt.no{background:rgba(200,60,60,.25);border-color:#c83c3c}
    .tr-row{display:flex;gap:8px;margin-top:12px}.tr-row .btn{flex:1}
    .tr-bar{height:6px;border-radius:4px;background:rgba(255,255,255,.12);overflow:hidden;margin:10px 0}.tr-bar i{display:block;height:100%;background:var(--gold,#c9a24a)}
    .tr-badge{display:inline-block;padding:4px 12px;border-radius:20px;background:#2ea05a;color:#fff;font-weight:800}
  </style>`;

  // behind = 2+ phrases not marked, or lessons not done 3 days after starting
  const behind = () => !!(trainOn() && doc && doc.intro && ((phraseCount() - learned().length) >= 2 || (!doc.lessonsDone && TP.now() - (doc.start || TP.now()) > 3 * DAY)));
  // Karim's daily word to the captains — one per day, in turn (agreed 19 Nov)
  const CHEER = [
    // دي شركتك
    'يا كابتن، ثري بيراميدز مش مجرد مكان شغل. دي شركتك، ونجاحها نجاحك.',
    'لما تحافظ على عربيتك كأنها بتاعتك، ده لأنها فعلاً جزء من بيتك التاني.',
    'كل عميل جديد بيدخل الشركة بييجي بسبب كابتن عمل شغله صح قبله. ابنِ شركتك بإيدك.',
    'الشركة دي اتبنت من 2011 بتعب ناس زيك. وانت النهارده بتكمّل البنا.',
    'لما الشركة تكبر، انت بتكبر معاها. دي شركتك قبل ما تكون شركتنا.',
    'متشتغلش علشان حد بيراقبك. اشتغل علشان دي شركتك واسمك عليها.',
    'كل ضيف بيقول "Thank you" في آخر المشوار، بيقولها لشركتك ولشغلك.',
    'إحنا مش مدير وسواق. إحنا فريق واحد في شركة واحدة، وهدف واحد.',
    // الأمانة
    'الأمانة هي رأس مال الكابتن. العربية أمانة، والعهدة أمانة، والضيف أمانة.',
    'الكابتن الأمين بيتشال على الراس، ودي أكتر حاجة بنعتز بيها فيك.',
    'كل جنيه في العهدة أمانة. والكابتن اللي بيحافظ على الأمانة الصغيرة، بتتسلّمله الأمانات الكبيرة.',
    'الضيف بيسلّمك نفسه وشنطه ووقته. دي أكبر أمانة ممكن حد يديهالك.',
    'الأمانة مش بس في الفلوس. الأمانة في المعاد، وفي الكلمة، وفي السواقة الهادية.',
    'ربنا بيبارك في الرزق الحلال والشغل اللي بيتعمل بأمانة.',
    'كابتن أمين واحد أحسن من ألف كابتن شاطر من غير أمانة.',
    'لو لقيت حاجة نسيها الضيف في العربية، رجّعها فوراً. دي أمانة، ودي سمعة شركتك.',
    // الثقة
    'الشركات العالمية بتثق فينا علشان بتثق فيك. وانت قدّ الثقة دي.',
    'الإدارة واثقة فيك، وده سبب إن عربيتك وضيوفك أمانة معاك.',
    'الثقة بتتبني في سنين وبتضيع في دقيقة. حافظ عليها في كل مشوار.',
    'لما المصنع يرجع يطلبنا تاني، ده معناه إنه وثق في كابتن زيك.',
    'ثقتك في نفسك بتبان في ابتسامتك وانت بتستقبل الضيف. ارفع راسك، انت محترف.',
    'إحنا مش بنبيع مشاوير. إحنا بنبيع ثقة، وانت اللي بتسلّمها للضيف.',
    'كل مرة بتوصل في معادك، بتزوّد ثقة العميل فينا خطوة.',
    'الضيف اللي جاي من آخر الدنيا مش عارف حد في مصر غيرك. خليه يحس إنه في إيد أمينة.',
    // 2027 والنجاح
    'إحنا شغالين بقوة السنة دي علشان 2027 تبقى سنة نجاح مبهر، وانت جزء أساسي من النجاح ده.',
    '2027 جاية بمصانع جديدة وضيوف أكتر. جهّز نفسك، علشان إحنا معتمدين عليك.',
    'السنة الجاية هنكبر، واللي بيتعب النهارده هو اللي هيكبر معانا بكرة.',
    'هدفنا إن ثري بيراميدز تبقى أول اسم بييجي في دماغ أي مصنع عالمي في مصر. وده بيبدأ منك.',
    'النجاح المبهر مش بييجي صدفة. بييجي من كابتن بيعمل الصح كل يوم، حتى لما محدش شايفه.',
    'كل يوم شغل صح النهارده، هو طوبة في نجاح السنة الجاية.',
    // الاحترافية والروح
    'الضيف ممكن ينسى العربية، لكن عمره ما هينسى الكابتن اللي استقبله بابتسامة.',
    'انت وش ثري بيراميدز قدام أكبر شركات العالم. خليه وش يشرّف.',
    'تعبك مش بيضيع يا كابتن. الإدارة شايفة كل مجهود بتعمله، وفخورة بيك.',
    'خطوة صغيرة كل يوم، جملة إنجليزي جديدة وعربية نضيفة ومعاد مظبوط، هي اللي بتعمل الفرق الكبير.',
    'الكابتن المحترف هادي في الزحمة، مبتسم في التعب، وملتزم في المعاد.',
    'لما الطيارة تتأخر وانت مستني بصبر، ده احتراف. والإدارة مقدّراه.',
    'السواقة الهادية مش ضعف. دي ثقة في نفسك واحترام للي راكب معاك.',
    'انت مش سواق وبس. انت سفير لمصر ولشركتك قدام ضيف جاي يشوف بلدنا لأول مرة.',
    'يوم صعب؟ افتكر إن في ناس كتير بتعتمد عليك، وإنك قدّها.',
    'كل كابتن عندنا ليه قيمة. وقيمتك بتزيد كل ما التزامك بيزيد.',
    'صحتك وسلامتك أهم حاجة عندنا. نام كويس، وسوق بأمان، وارجع لبيتك سليم.',
    'شكراً يا كابتن على كل صباح بدري وكل مشوار متأخر. انت السبب إن الشركة واقفة.'
  ];
  const cheer = () => CHEER[Math.floor(TP.now() / DAY) % CHEER.length];
  const WARN = 'يا كابتن، أنا لاحظت إنك مش ملتزم بالتدريب. لو فضل الوضع كده، هضطر أبلّغ مستر أحمد سمير ومدير التشغيل محمد أيمن إنك مش مهتم بالتدريب.';
  function home() {
    if (!doc.intro) return intro();
    const warn = behind() ? `<section class="glass card" style="border:1px solid #c83c3c"><b>⚠️ كريم:</b> ${esc(WARN)}
        <div class="tr-row"><button type="button" class="btn btn-ghost" data-warnsay>🔊 اسمع</button><button type="button" class="btn btn-primary" data-talk>💬 أنا معاك أي وقت… اضغط هنا وكلّمني</button></div></section>` : '';
    const n = phraseCount(), ph = PHRASES[n - 1], got = learned().includes(n - 1);
    const lessonsDone = !!doc.lessonsDone, q = doc.quiz || {};
    const word = `<section class="glass card"><b>💪 كريم:</b> ${esc(cheer())}
        <div class="tr-row"><button type="button" class="btn btn-ghost" data-cheer>🔊 اسمع</button><button type="button" class="btn btn-primary" data-talk>💬 أنا معاك أي وقت… اضغط هنا وكلّمني</button></div></section>`;
    return warn + word + `<section class="glass card">
        <div class="small muted">🗣️ كريم: ${got ? 'برافو عليك، استنى الجملة الجاية' : 'صباح الخير يا كابتن، جملة النهارده هتنفعك مع الضيوف 👇'}</div>
        <div class="small muted">جملة الأسبوع — رقم ${n} من ${PHRASES.length}</div>
        <div class="tr-ph">${esc(ph[0])}</div><div class="tr-pr">${esc(ph[1])}</div><div class="tr-mn">${esc(ph[2])}</div>
        <div class="tr-row"><button type="button" class="btn btn-ghost" data-say="${n - 1}">🔊 اسمع</button>
          ${got ? '<button type="button" class="btn btn-ghost" disabled>قلتها صح ✓</button>' : `<button type="button" class="btn btn-primary" data-sayk="${n - 1}">🎙️ Say it to Karim</button>`}</div>
        ${sayBox(n - 1)}
        <div class="small muted" style="margin-top:8px">قلت ${learned().length} جملة صح لكريم · ${n >= PHRASES.length ? 'خلصت كل الجمل 👏' : 'الجملة الجاية ' + C.nextPhraseDay(TP.now())}</div>
        ${learned().length >= 3 ? '<div class="tr-row"><button type="button" class="btn btn-ghost" data-go="review">📝 راجع الجمل اللي حفظتها</button></div>' : ''}
        ${n > 1 ? '<div class="tr-row"><button type="button" class="btn btn-ghost" data-go="list">📚 كل الجمل</button></div>' : ''}
      </section>
      <section class="glass card">
        <div class="tr-big">📚 تدريب الكابتن</div>
        ${q.passed ? `<p><span class="tr-badge">كابتن معتمد ✓</span> <span class="small muted">درجتك ${q.score}/10</span></p>` : ''}
        <p class="small muted">${lessonsDone ? 'خلصت الدروس ✓' : LESSONS.length + ' شاشة قصيرة + سؤال بعد كل جزء'}</p>
        <div class="tr-row"><button type="button" class="btn ${lessonsDone ? 'btn-ghost' : 'btn-primary'}" data-go="lesson">${lessonsDone ? 'راجع الدروس' : 'ابدأ التدريب'}</button>
          ${lessonsDone ? `<button type="button" class="btn ${q.passed ? 'btn-ghost' : 'btn-primary'}" data-go="final">${q.passed ? 'اختبار تاني' : 'الاختبار النهائي'}</button>` : ''}</div>
      </section>`;
  }
  function intro() {
    return `<section class="glass card tr-hero"><div class="k">👋</div>
      <div class="tr-big">أهلاً يا كابتن ${esc((S.person.name || '').split(' ')[0])}</div>
      <p>أنا <b>كريم</b>، المدير العام للذكاء الاصطناعي في ثري بيراميدز ترافيل.</p>
      <p class="small muted">أنا مش شخص حقيقي — أنا برنامج ذكاء اصطناعي، وشغلتي إني أساعدك تبقى أحسن كابتن في الشركة.</p>
      <div style="text-align:right;margin:12px 0">
        <p>📚 تدريب قصير على شغل المطار والحفاظ على عربيتك</p>
        <p>🗣️ كل أحد وأربعاء جملة إنجليزي جديدة تحتاجها مع الضيوف — تسمعها وتقولها لكريم</p>
        <p>✅ أسئلة بسيطة نتأكد بيها إننا فاهمين</p></div>
      <p class="small muted">خد وقتك، ومفيش حاجة صعبة. ولو في حاجة مش واضحة كلّم مديرك على طول.</p>
      <button type="button" class="btn btn-ghost" data-karim style="width:100%;margin-top:10px">🔊 اسمع كريم</button>
      <button type="button" class="btn btn-primary" data-intro style="width:100%;margin-top:10px">يلا نبدأ</button></section>`;
  }
  function lesson() {
    const L = LESSONS[ui.i], pct = Math.round((ui.i + 1) / LESSONS.length * 100);
    return `<section class="glass card"><div class="small muted">${esc(L.part)} · ${ui.i + 1} من ${LESSONS.length}</div>
      <div class="tr-bar"><i style="width:${pct}%"></i></div>
      <div class="tr-hero"><div class="k">${L.icon}</div><div class="tr-big">${esc(L.t)}</div><p>${esc(L.b)}</p></div>
      <div class="tr-row">${ui.i ? '<button type="button" class="btn btn-ghost" data-prev>السابق</button>' : '<button type="button" class="btn btn-ghost" data-go="home">رجوع</button>'}
        <button type="button" class="btn btn-primary" data-next>التالي</button></div></section>`;
  }
  function question(Q, done) {
    return `${Q.o.map((o, k) => {
      const cls = ui.ans === null ? '' : k === Q.a ? 'ok' : k === ui.ans ? 'no' : '';
      return `<button type="button" class="tr-opt ${cls}" data-ans="${k}" ${ui.ans !== null ? 'disabled' : ''}>${esc(o)}</button>`;
    }).join('')}
    ${ui.ans === null ? '' : `<p class="small" style="margin-top:6px">${ui.ans === Q.a ? '✓ برافو عليك' : '✗ الإجابة الصح متعلّمة بالأخضر'}</p><button type="button" class="btn btn-primary" data-cont style="width:100%;margin-top:8px">${done}</button>`}`;
  }
  function check() {
    const Q = CHECKS[LESSONS[ui.i].part];
    return `<section class="glass card"><div class="small muted">سؤال سريع ✋</div><div class="tr-big">${esc(Q.q)}</div>${question(Q, 'كمّل')}</section>`;
  }
  function final() {
    const Q = FINAL[ui.i];
    return `<section class="glass card"><div class="small muted">الاختبار النهائي · سؤال ${ui.i + 1} من ${FINAL.length}</div>
      <div class="tr-bar"><i style="width:${Math.round(ui.i / FINAL.length * 100)}%"></i></div>
      <div class="tr-big">${esc(Q.q)}</div>${question(Q, ui.i + 1 < FINAL.length ? 'السؤال اللي بعده' : 'النتيجة')}</section>`;
  }
  function result() {
    const score = ui.final.filter(Boolean).length, ok = score >= PASS;
    return `<section class="glass card tr-hero"><div class="k">${ok ? '🏆' : '💪'}</div>
      <div class="tr-big">${score} من ${FINAL.length}</div>
      ${ok ? '<p><span class="tr-badge">كابتن معتمد من ثري بيراميدز ✓</span></p><p>مبروك يا كابتن — الإدارة وصلها اعتمادك.</p>' : `<p>محتاج ${PASS} على الأقل. راجع الدروس وجرّب تاني — مفيش أي مشكلة.</p>`}
      <button type="button" class="btn btn-primary" data-go="home" style="width:100%;margin-top:10px">تمام</button></section>`;
  }
  function review() {
    const Q = ui.pick;
    return `<section class="glass card"><div class="small muted">📝 مراجعة — اختار المعنى الصح</div>
      <div class="tr-ph">${esc(PHRASES[Q.idx][0])}</div>
      <div class="tr-row" style="margin:0 0 6px"><button type="button" class="btn btn-ghost" data-say="${Q.idx}">🔊 اسمع</button></div>
      ${question(Q, 'سؤال تاني')}<button type="button" class="btn btn-ghost" data-go="home" style="width:100%;margin-top:8px">خلاص كده</button></section>`;
  }
  function list() {
    const n = phraseCount();
    return `<section class="glass card"><div class="tr-big">📚 الجمل لحد دلوقتي</div>
      ${PHRASES.slice(0, n).map((p, k) => `<div style="padding:10px 0;border-bottom:1px solid rgba(255,255,255,.08)">
        <div style="direction:ltr;font-weight:800">${esc(p[0])}</div><div class="small">${esc(p[1])} — <span class="muted">${esc(p[2])}</span></div>
        <button type="button" class="btn btn-ghost btn-sm" data-say="${k}" style="margin-top:4px">🔊 اسمع</button></div>`).join('')}
      <button type="button" class="btn btn-primary" data-go="home" style="width:100%;margin-top:10px">رجوع</button></section>`;
  }
  // a shuffled bag: a phrase doesn't come back until all the others had their turn (agreed 12 Dec)
  function nextFromBag() {
    const pool = learned(), key = 'trBag_' + pid();
    let bag = []; try { bag = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { bag = ui.bag || []; }
    bag = bag.filter(k => pool.includes(k));
    if (!bag.length) { bag = pool.slice().sort(() => Math.random() - .5); if (bag.length > 1 && bag[0] === ui.lastRev) bag.push(bag.shift()); }
    const idx = bag.shift(); ui.bag = bag; ui.lastRev = idx;
    try { localStorage.setItem(key, JSON.stringify(bag)); } catch (e) { /* in memory */ }
    return idx;
  }
  function newReview() {
    const idx = nextFromBag();
    const others = PHRASES.map((p, k) => k).filter(k => k !== idx).sort(() => Math.random() - .5).slice(0, 2);
    const opts = [idx].concat(others).sort(() => Math.random() - .5);
    ui.pick = { idx, o: opts.map(k => PHRASES[k][2]), a: opts.indexOf(idx) }; ui.ans = null;
  }

  /* ---------- "🎙️ Say it to Karim" (agreed 12 Dec) ----------
     The phone listens (its own speech service — needs internet and the mic). Right = counted;
     wrong = Karim shows what he heard, says the phrase again, and it stays open. No net / no mic = nothing counted. */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const words = t => String(t || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  function matches(heard, target) {
    const h = words(heard), t = words(target); if (!h.length || !t.length) return false;
    let hit = 0; const left = h.slice();
    t.forEach(w => { const i = left.indexOf(w); if (i >= 0) { hit++; left.splice(i, 1); } });
    return hit / t.length >= 0.8;
  }
  let rec = null;
  function sayBox(k) {
    const S2 = ui.say; if (!S2 || S2.k !== k) return '';
    if (S2.state === 'listen') return `<div class="glass card" style="margin-top:10px;text-align:center">🎙️ <b>قول الجملة دلوقتي بالإنجليزي…</b>
      <div class="tr-row"><button type="button" class="btn btn-primary" data-saydone>Done</button></div></div>`;
    if (S2.state === 'wrong') return `<div class="glass card" style="margin-top:10px;border:1px solid #c83c3c">
      <div class="small">كريم سمع: <span style="direction:ltr;display:inline-block">${esc(S2.heard || '—')}</span></div>
      <div class="small" style="margin-top:4px">الصح: <b style="direction:ltr;display:inline-block">${esc(PHRASES[k][0])}</b> — اسمعها وجرّب تاني 💪</div></div>`;
    if (S2.state === 'native') return `<div class="glass card" style="margin-top:10px;text-align:center">🎙️ <b>قول الجملة بالإنجليزي في الشاشة اللي فتحت…</b><div class="small muted" style="margin-top:4px">كريم بيسمعك</div></div>`;
    if (S2.state === 'fail') return `<div class="small" style="margin-top:8px;color:#c83c3c">${esc(S2.msg)}</div>`;
    return '';
  }
  /** (21 Dec) ask Android for the mic first — this shows the "Allow" box; then Karim listens */
  async function micOk() {
    try {
      if (navigator.permissions && navigator.permissions.query) { const q = await navigator.permissions.query({ name: 'microphone' }).catch(() => null); if (q && q.state === 'granted') return 'ok'; if (q && q.state === 'denied') return 'blocked'; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'ok';
      const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); try { TP.store.set('tp-mic-ok', true); } catch (e) { /* */ } return 'ok';
    } catch (e) { return e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'blocked' : 'nomic'; }
  }
  const MIC_STEPS = 'المايك مقفول للتطبيق. افتحه كده: ١) اضغط على القفل 🔒 جنب اللينك فوق (أو ⋮ ← معلومات الموقع) ٢) الأذونات ← الميكروفون ٣) اختار «سماح» ٤) ارجع واضغط Say it to Karim تاني. مفيش حاجة اتحسبت.';
  const SPEECH_STEPS = 'خدمة سماع الصوت مقفولة في الموبايل. افتح الإعدادات ← التطبيقات ← Google ← فعّله، وافتح تطبيق السائق من Chrome وجرّب تاني. مفيش حاجة اتحسبت.';
  // (21 Dec) company phones: the tracker app (v6+) opens Android's own speech box — it has the mic, no browser permission needed
  let natPend = null;
  window.addEventListener('tp-trk', () => {
    const t = window.TP_TRK, sy = t && t.say; if (!natPend || !sy || !(sy.at > natPend.at) || String(sy.k) !== String(natPend.k)) return;
    const k = natPend.k; natPend = null;
    if (sy.err === 'nospeech') { ui.say = { k, state: 'fail', msg: SPEECH_STEPS }; draw(); return; }
    const alts = String(sy.t || '').split(' | ').filter(Boolean);
    const hit = alts.find(x => matches(x, PHRASES[k][0]));
    if (hit) { if (!learned().includes(k)) save({ learned: learned().concat(k) }); ui.say = null; TP.toast('Excellent, Captain ✅'); speak('Excellent, Captain'); }
    else { ui.say = { k, state: alts.length ? 'wrong' : 'fail', heard: alts[0] || '', msg: 'مسمعتش حاجة — اضغط تاني وقول الجملة بصوت واضح.' }; if (alts.length) setTimeout(() => speak(PHRASES[k][0]), 300); }
    draw();
  });
  async function startSay(k) {
    const T = window.TP_TRK;
    if (/Android/i.test(navigator.userAgent) && T && T.ok && Number(T.ver) >= 6) {
      natPend = { k, at: TP.now() - 2000 };
      ui.say = { k, state: 'native' }; draw();
      location.href = 'tplisten://say?k=' + k;
      return;
    }
    const m = SR ? await micOk() : 'ok';
    if (m === 'blocked') { ui.say = { k, state: 'fail', msg: MIC_STEPS }; draw(); return; }
    if (m === 'nomic') { ui.say = { k, state: 'fail', msg: 'المايك مش شغال في الموبايل ده — جرّب تقفل أي تطبيق تاني بيستخدم المايك (مكالمة / واتساب) وجرّب تاني. مفيش حاجة اتحسبت.' }; draw(); return; }
    if (!SR) { ui.say = { k, state: 'fail', msg: 'الموبايل ده مش بيسمع صوت — جرّب من Chrome، ومفيش حاجة اتحسبت.' }; draw(); return; }
    if (!navigator.onLine) { ui.say = { k, state: 'fail', msg: 'مفيش نت — اتأكد من النت وجرّب تاني. مفيش حاجة اتحسبت.' }; draw(); return; }
    try { if (rec) rec.abort(); } catch (e) { /* old one */ }
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { /* none */ }
    let heard = '', ended = false;
    rec = new SR(); rec.lang = 'en-US'; rec.interimResults = true; rec.maxAlternatives = 3; rec.continuous = true;
    rec.onresult = e => { const all = []; for (let i = 0; i < e.results.length; i++) all.push(e.results[i][0].transcript); heard = all.join(' '); };
    rec.onerror = e => {
      ended = true; const c = e && e.error;
      ui.say = { k, state: 'fail', msg: c === 'service-not-allowed' ? SPEECH_STEPS : c === 'not-allowed' || c === 'audio-capture' ? MIC_STEPS : c === 'network' ? 'النت ضعيف — جرّب تاني. مفيش حاجة اتحسبت.' : 'مسمعتش حاجة — اضغط تاني وقول الجملة بصوت واضح.' };
      draw();
    };
    rec.onend = () => {
      if (ended) return; ended = true;
      if (matches(heard, PHRASES[k][0])) {
        if (!learned().includes(k)) save({ learned: learned().concat(k) });
        ui.say = null; TP.toast('Excellent, Captain ✅');
        speak('Excellent, Captain');
      } else {
        ui.say = { k, state: heard ? 'wrong' : 'fail', heard, msg: 'مسمعتش حاجة — اضغط تاني وقول الجملة بصوت واضح.' };
        if (heard) setTimeout(() => speak(PHRASES[k][0]), 300);
      }
      draw();
    };
    ui.say = { k, state: 'listen' }; draw();
    try { rec.start(); } catch (e) { ui.say = { k, state: 'fail', msg: 'المايك مش شغال — جرّب تاني. مفيش حاجة اتحسبت.' }; draw(); }
  }

  function draw() {
    if (!root) return;
    if (!doc) { root.innerHTML = '<section class="glass card"><p class="muted">بيحمّل…</p></section>'; return; }
    const V = { home, lesson, check, final, result, review, list }[ui.view] || home;
    root.innerHTML = css + V();
    bind();
  }
  function bind() {
    const on = (sel, fn) => TP.$$(sel, root).forEach(b => b.onclick = () => fn(b));
    on('[data-intro]', () => { save({ intro: true, start: (doc && doc.start) || TP.now() }); ui.view = 'home'; draw(); });
    root.querySelectorAll('[data-talk]').forEach(b => b.onclick = () => { const k = document.querySelector('.dv-nav [data-tab="karim"]'); if (k) k.click(); });
    on('[data-cheer]', () => { if (TP.voice) TP.voice.speak(cheer(), { force: true }); });
    on('[data-warnsay]', () => { if (TP.voice) TP.voice.speak(WARN, { force: true }); });
    on('[data-karim]', () => { if (TP.voice) TP.voice.speak(KARIM(), { force: true }); });
    on('[data-say]', b => speak(PHRASES[+b.dataset.say][0]));
    on('[data-sayk]', b => startSay(+b.dataset.sayk));
    on('[data-saydone]', () => { try { rec && rec.stop(); } catch (e) { /* ended */ } });
    on('[data-go]', b => {
      const g = b.dataset.go; ui.ans = null; ui.i = 0;
      if (g === 'final') ui.final = [];
      if (g === 'review') newReview();
      ui.view = g; draw(); window.scrollTo(0, 0);
    });
    on('[data-prev]', () => { ui.i = Math.max(0, ui.i - 1); draw(); });
    on('[data-next]', () => {
      const L = LESSONS[ui.i], nx = LESSONS[ui.i + 1];
      if (!nx || nx.part !== L.part) { ui.view = 'check'; ui.ans = null; } else ui.i++;
      draw(); window.scrollTo(0, 0);
    });
    on('[data-ans]', b => {
      ui.ans = +b.dataset.ans;
      if (ui.view === 'final') ui.final[ui.i] = ui.ans === FINAL[ui.i].a;
      draw();
    });
    on('[data-cont]', () => {
      if (ui.view === 'check') {
        ui.ans = null;
        if (ui.i + 1 >= LESSONS.length) { save({ lessonsDone: true }); ui.view = 'home'; ui.i = 0; }
        else { ui.i++; ui.view = 'lesson'; }
      } else if (ui.view === 'final') {
        ui.ans = null;
        if (ui.i + 1 < FINAL.length) ui.i++;
        else {
          const score = ui.final.filter(Boolean).length, passed = score >= PASS, prev = (doc && doc.quiz) || {};
          save({ quiz: { score, passed: passed || !!prev.passed, at: TP.now(), tries: (prev.tries || 0) + 1, best: Math.max(score, prev.best || 0) } });
          ui.view = 'result';
        }
      } else if (ui.view === 'review') newReview();
      draw(); window.scrollTo(0, 0);
    });
  }

  TP.dvTrain = {
    available: () => { cfgWatch(); return !!(S.person && S.person.driverKind === 'tourism') && trainOn(); },
    render(el) { root = el; sub(); draw(); },
    behind,
    newPhrase: () => !!(trainOn() && doc && doc.intro && !learned().includes(phraseCount() - 1))
  };
})(window.TP = window.TP || {});
