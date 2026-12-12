/* Training content shared by the driver app and Control Tower (lessons, checks, final test, phrases). */
(function (TP) {
  'use strict';
  const LESSONS = [
    { part: 'قبل المهمة', icon: '⏰', t: 'اتحرك بدري', b: 'تتحرك قبل وصول الطيارة بساعة وربع. الضيف عمره ما يستناك — إحنا اللي نستنى الضيف.' },
    { part: 'قبل المهمة', icon: '🔧', t: 'افحص عربيتك قبل ما تطلع', b: 'زيت · مية · هوا الكاوتش · الفرامل · النور. ولو في أي صوت أو لمبة غريبة بلّغ مديرك قبل الطلوع، مش بعد.' },
    { part: 'قبل المهمة', icon: '✨', t: 'العربية نضيفة من جوه وبره', b: 'ريحة حلوة، مفيش حاجة على الكراسي، مية متلجة للضيف، والتكييف شغال قبل ما يركب.' },
    { part: 'قبل المهمة', icon: '⛽', t: 'البنزين والعهدة', b: 'اتأكد إن رصيد كارت البنزين وعهدة المصاريف كفاية للمشوار. لو قلّوا اطلب من مديرك من التطبيق قبلها بوقت.' },
    { part: 'في المطار', icon: '👔', t: 'مظهرك هو أول حاجة الضيف بيشوفها', b: 'لبس نضيف ومكوي، ريحة حلوة، وابتسامة. انت وش ثري بيراميدز قدام الشركات العالمية.' },
    { part: 'في المطار', icon: '🪧', t: 'اليافطة باسم الضيف', b: 'تقف قدام الصالة باليافطة واضحة، وتصوّرها وتبعتها زي ما متعودين. التليفون في جيبك، مش في إيدك وانت مستني.' },
    { part: 'في المطار', icon: '🧳', t: 'الشنط والاستقبال', b: 'تسلّم بابتسامة وتقول Welcome to Egypt، وتشيل الشنط بنفسك، وتمشي قدام الضيف للعربية.' },
    { part: 'مع الضيف', icon: '🛡️', t: 'الأمان أولاً', b: 'حزام الأمان ليك وللضيف، سرعة هادية، ممنوع التليفون وانت سايق. وبحد أقصى 3 ضيوف في العربية.' },
    { part: 'مع الضيف', icon: '🤫', t: 'خصوصية الضيف', b: 'متسألش أسئلة شخصية، ومتتكلمش في التليفون بصوت عالي، وأي حاجة بتتقال في العربية تفضل في العربية.' },
    { part: 'مع الضيف', icon: '✈️', t: 'لو الطيارة اتأخرت أو جت بدري', b: 'التطبيق بيتابع الطيارة وبينبّهك. لو جالك تنبيه إنها جاية بدري اتحرك فوراً، ولو حصل أي تأخير منك بلّغ الإدارة على طول.' },
    { part: 'عربيتك', icon: '🚗', t: 'العربية أمانة معاك', b: 'كل كابتن ثابت على عربيته. سواقة هادية من غير فرامل مفاجئة ولا دوس عنيف = عربية تعيش أكتر وضيف مرتاح.' },
    { part: 'عربيتك', icon: '🔔', t: 'بلّغ عن أي عطل فوراً', b: 'من زرار SOS أو لمديرك. عطل صغير بيتصلح بسرعة، لكن لو اتساب بيكبر ويوقّف العربية في نص مشوار.' }
  ];
  // a check question after each part
  const CHECKS = {
    'قبل المهمة': { q: 'تتحرك للمطار قبل وصول الطيارة بقد إيه؟', o: ['ربع ساعة', 'ساعة وربع', 'لما الضيف يكلمني'], a: 1 },
    'في المطار': { q: 'وانت مستني الضيف قدام الصالة، التليفون يبقى فين؟', o: ['في إيدي أتفرج عليه', 'في جيبي واليافطة في إيدي', 'في العربية'], a: 1 },
    'مع الضيف': { q: 'أقصى عدد ضيوف في العربية الملاكي؟', o: ['3', '4', 'على حسب الشنط'], a: 0 },
    'عربيتك': { q: 'سمعت صوت غريب في العربية الصبح، تعمل إيه؟', o: ['أكمّل وأشوفه بعدين', 'أبلّغ مديرك قبل ما أطلع', 'أعلّي الراديو'], a: 1 }
  };
  const FINAL = [
    { q: 'الضيف وصل وانت لسه في الطريق — مين الغلطان؟', o: ['الضيف', 'الطيارة', 'أنا — لازم أكون هناك قبله'], a: 2 },
    { q: 'أول جملة تقولها للضيف؟', o: ['Welcome to Egypt', 'Hurry up', 'Where is your money?'], a: 0 },
    { q: 'مين يشيل شنط الضيف؟', o: ['الضيف', 'أنا', 'الشيال'], a: 1 },
    { q: 'الفحص اليومي للعربية بيكون إمتى؟', o: ['آخر الشهر', 'قبل ما أطلع كل يوم', 'لما تعطل'], a: 1 },
    { q: 'رصيد كارت البنزين قليل وعندك مشوار بكرة الصبح؟', o: ['أطلب من مديرك من النهارده', 'أستنى لبكرة', 'أدفع من جيبي وخلاص'], a: 0 },
    { q: 'الضيف بيتكلم في التليفون في العربية؟', o: ['أشاركه الكلام', 'أوطّي الراديو وما أتدخلش', 'أعلّي الراديو'], a: 1 },
    { q: 'جالك تنبيه إن الطيارة جاية بدري؟', o: ['أتحرك فوراً', 'أكمّل فطاري', 'أكلم الضيف أقوله يستنى'], a: 0 },
    { q: 'حزام الأمان؟', o: ['للضيف بس', 'ليا وللضيف', 'مش مهم في المدينة'], a: 1 },
    { q: 'مظهرك وانت مستني الضيف؟', o: ['أي لبس مريح', 'نضيف ومكوي وريحة حلوة', 'مش فارقة'], a: 1 },
    { q: '"Please fasten your seatbelt" معناها؟', o: ['من فضلك اربط الحزام', 'من فضلك انزل', 'العربية وصلت'], a: 0 }
  ];
  const PHRASES = [
    ['Welcome to Egypt', 'ويلكم تو إيجيبت', 'أهلاً بيك في مصر'],
    ['I am your driver from Three Pyramids', 'آي آم يور درايفر فروم ثري بيراميدز', 'أنا السواق بتاعك من ثري بيراميدز'],
    ['May I take your bag?', 'ماي آي تيك يور باج؟', 'ممكن أشيل شنطتك؟'],
    ['Please follow me', 'بليز فولو مي', 'اتفضل ورايا'],
    ['The car is this way', 'ذا كار إز ذيس واي', 'العربية من هنا'],
    ['Please fasten your seatbelt', 'بليز فاسن يور سيت بِلت', 'من فضلك اربط الحزام'],
    ['Is the temperature okay?', 'إز ذا تمبريتشر أوكي؟', 'التكييف مظبوط كده؟'],
    ['Would you like some water?', 'وود يو لايك سام ووتر؟', 'تحب شوية مية؟'],
    ['We will arrive in 30 minutes', 'وي ويل أرايف إن ثيرتي مينتس', 'هنوصل كمان نص ساعة'],
    ['The traffic is heavy today', 'ذا ترافيك إز هيڤي توداي', 'الزحمة جامدة النهارده'],
    ['Do you need to stop?', 'دو يو نيد تو ستوب؟', 'محتاج نقف في حتة؟'],
    ['We have arrived at your hotel', 'وي هاف أرايفد آت يور هوتيل', 'وصلنا الفندق'],
    ['Please check you have everything', 'بليز تشيك يو هاف إيڤري ثينج', 'اتأكد إن معاك كل حاجتك'],
    ['Have a nice day', 'هاف آ نايس داي', 'يومك سعيد'],
    ['See you tomorrow, same time', 'سي يو تومورو، سيم تايم', 'أشوفك بكرة نفس المعاد'],
    ['Sorry for the delay', 'سوري فور ذا ديلاي', 'آسف على التأخير'],
    ['Your flight is early, I am coming now', 'يور فلايت إز إيرلي، آي آم كامينج ناو', 'طيارتك جت بدري، أنا جاي حالاً']
  ];
  // No repeats: a phrase or question added twice by mistake is dropped (agreed 12 Dec)
  const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const uniq = (arr, key) => { const seen = new Set(); return arr.filter(x => { const k = norm(key(x)); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
  const P = uniq(PHRASES, p => p[0]);
  const qSeen = new Set(Object.values(CHECKS).map(q => norm(q.q)));
  const F = uniq(FINAL, q => q.q).filter(q => !qSeen.has(norm(q.q)));

  /* ---------- the phrase schedule (agreed 12 Dec) ----------
     A new phrase on Sunday and Wednesday only (Cairo days). While training is switched off from the
     Control Tower (public/training), the days don't count: everyone carries on from where he stopped.
     cfg = { on, offSince, pauses: [{ a, b }] } — missing doc = on. */
  const DAY = 86400000;
  const cairoDay = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const nextDay = d => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  const wd = d => new Date(d + 'T12:00:00Z').getUTCDay();
  const isOn = cfg => !cfg || cfg.on !== false;
  function paused(cfg, d) {
    if (!cfg) return false;
    const a = cairoDay;
    if (cfg.on === false && cfg.offSince && d >= a(cfg.offSince)) return true;
    return (cfg.pauses || []).some(p => p && p.a && p.b && d >= a(p.a) && d <= a(p.b));
  }
  function phraseCount(start, cfg, now) {
    if (!start) return 1;
    const today = cairoDay(now);
    // captains who started before the switch keep the phrases they already had (old rule: one every 2 days)
    const SWITCH = Date.UTC(2026, 11, 12, 22);
    let n = 1, from = start;
    if (start < SWITCH && now >= SWITCH) { n = Math.floor((SWITCH - start) / (2 * DAY)) + 1; from = SWITCH; }
    else if (start < SWITCH) return Math.min(P.length, Math.floor((now - start) / (2 * DAY)) + 1);
    let d = cairoDay(from === SWITCH ? SWITCH - DAY : from), guard = 0;
    while (d < today && guard++ < 2000) { d = nextDay(d); if ((wd(d) === 0 || wd(d) === 3) && !paused(cfg, d)) n++; }
    return Math.min(P.length, n);
  }
  // the next phrase day's name (الأحد / الأربعاء)
  const nextPhraseDay = now => { const w = wd(cairoDay(now)); return (w === 6 || w === 2) ? 'بكرة' : (w <= 2 ? 'يوم الأربعاء' : 'يوم الأحد'); };

  TP.trainingContent = { LESSONS, CHECKS, FINAL: F, PHRASES: P, phraseCount, nextPhraseDay, isOn, DAY };
})(window.TP = window.TP || {});
