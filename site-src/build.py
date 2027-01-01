#!/usr/bin/env python3
"""Build the multi-page Athlete 360 website (English + Arabic) from template.html.

template.html is website v3.4 (the old one-page site). This script keeps its look,
live graphics and booking form, and splits it into pages with a new header,
footer and new content. Run:  python3 site-src/build.py OUTDIR
Pages go to OUTDIR/<page>/index.html and OUTDIR/ar/<page>/index.html.
"""
import os, re, sys, html

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = open(os.path.join(HERE, 'template.html'), encoding='utf-8').read()
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..')
BASE = 'https://mostafaels07.github.io/athletic360/'  # change when the site moves to its own domain

# ---------------------------------------------------------------- template parts
head_end = SRC.index('</head>')
HEAD = SRC[:head_end]
body_start = SRC.index('<body>') + len('<body>')
SYMBOLS = re.search(r'<svg width="0" height="0".*?</svg>', SRC, re.S).group(0)
HERO = re.search(r'<header class="band hero" id="top">.*?</header>', SRC, re.S).group(0)
def section(i):
    return re.search(r'<section class="[^"]*" id="%s".*?</section>' % i, SRC, re.S).group(0)
SEC = {i: section(i) for i in ['partner', 'method', 'measure', 'rank', 'passport', 'growth', 'days', 'packages', 'register', 'faq']}
WA = re.search(r'<a class="wa" id="waBtn".*?</a>', SRC, re.S).group(0)
SCRIPTS = SRC[SRC.index('<script>\n{'):SRC.rindex('</body>')]

def sub1(s, old, new):
    if old not in s:
        raise SystemExit('build: text not found: ' + old[:80])
    return s.replace(old, new, 1)

# ---------------------------------------------------------------- pages
PAGES = [
    # key, nav label en, ar, title en, ar, description en, ar
    ('', 'Home', 'الرئيسية', 'Sports performance testing in Egypt', 'قياس الأداء الرياضي في مصر',
     'Lab-grade testing of speed, power, agility, balance and growth on Italian TecnoBody systems. Book a test, then see every result in your digital performance passport.',
     'قياسات علمية للسرعة والقوة والرشاقة والتوازن والنمو بأجهزة TecnoBody الإيطالية. احجز قياسك وتابع كل نتائجك في جواز الأداء الرقمي.'),
    ('athletes', 'Athletes', 'الرياضيون', 'For athletes', 'للرياضيين',
     'What you are tested on, how your numbers compare with athletes your age, and how retests show real progress.',
     'ماذا نقيس، وكيف تقارن أرقامك بمن هم في عمرك، وكيف تثبت إعادة القياس تقدمك الحقيقي.'),
    ('parents', 'Parents', 'أولياء الأمور', 'For parents', 'لأولياء الأمور',
     'Safe, age-appropriate testing for children from about 8 years, read by growth and not only by birthday. You see who has access and can end it.',
     'قياسات آمنة ومناسبة للعمر للأطفال من حوالي ٨ سنوات، تُقرأ حسب النمو لا تاريخ الميلاد فقط. وترى من لديه صلاحية وتقدر تنهيها.'),
    ('professionals', 'Coaches and physios', 'المدربون وأخصائيو العلاج', 'For coaches and physios', 'للمدربين وأخصائيي العلاج الطبيعي',
     'See your athletes\' lab-verified results when they share them with you, set goals and add training notes in one place.',
     'شاهد نتائج لاعبيك الموثّقة من المعمل عندما يشاركونها معك، وحدد الأهداف وأضف ملاحظات التدريب في مكان واحد.'),
    ('organisations', 'Organisations', 'الأندية والمدارس', 'For clubs, academies and schools', 'للأندية والأكاديميات والمدارس',
     'Squad testing days at your ground with our mobile lab, a team view of every athlete, and clear reports for families.',
     'أيام قياس للفريق في ملعبكم بالمعمل المتنقل، ومتابعة كل لاعب في لوحة الفريق، وتقارير واضحة للأسر.'),
    ('age-groups', 'Age groups', 'الفئات العمرية', 'Age groups', 'الفئات العمرية',
     'Five age groups, from Spark (8 to 12) to Legend (55+). Each has its own tests, its own focus, and its own rankings.',
     'خمس فئات عمرية، من شرارة (٨ إلى ١٢) إلى أسطورة (+٥٥). لكل فئة اختباراتها وتركيزها وترتيبها الخاص.'),
    ('tests', 'Tests', 'الاختبارات', 'What we measure', 'ماذا نقيس',
     'Every test in a full assessment: what it measures, the device used, and why it matters for your sport.',
     'كل اختبار في التقييم الكامل: ماذا يقيس، والجهاز المستخدم، ولماذا يهم في رياضتك.'),
    ('sample-report', 'Sample report', 'نموذج التقرير', 'Sample performance passport', 'نموذج جواز الأداء',
     'The performance passport every athlete receives, shown on a fictional athlete: scores, ranking for age, growth and progress over time.',
     'جواز الأداء الذي يستلمه كل رياضي، معروض على رياضي افتراضي: الدرجات والترتيب حسب العمر والنمو والتقدم عبر الوقت.'),
    ('prices', 'Prices', 'الأسعار', 'Packages and prices', 'الباقات والأسعار',
     'Start with a baseline assessment, then track progress every 4 and 12 weeks. Teams get a price for squad testing on request.',
     'ابدأ بتقييم أساسي، ثم تابع التقدم كل ٤ و١٢ أسبوعاً. وللفرق سعر خاص لقياس الفريق عند الطلب.'),
    ('locations', 'Testing days and branches', 'أيام القياس والفروع', 'Testing days and branches', 'أيام القياس والفروع',
     'Our branches, upcoming open testing days, and the mobile lab that comes to your club or academy.',
     'فروعنا، وأيام القياس المفتوحة القادمة، والمعمل المتنقل الذي يأتي إلى ناديك أو أكاديميتك.'),
    ('book', 'Book a test', 'احجز قياسك', 'Book a test', 'احجز قياسك',
     'Book your performance test in a few minutes: choose a package, a branch or testing day, and a slot. Pay at the lab.',
     'احجز قياس الأداء في دقائق: اختر الباقة والفرع أو يوم القياس والموعد. والدفع في المعمل.'),
    ('faq', 'FAQ', 'أسئلة شائعة', 'Questions and answers', 'أسئلة وأجوبة',
     'Test day, preparation, ages, safety, results, sharing, prices and booking: answers to the questions people ask most.',
     'يوم القياس، الاستعداد، الأعمار، الأمان، النتائج، المشاركة، الأسعار والحجز: إجابات أكثر الأسئلة.'),
    ('about', 'About', 'من نحن', 'About Athlete 360°', 'عن Athlete 360°',
     'Athlete 360° is a sports performance testing company in Egypt, with TecnoBody (Italy) as technology partner and OnCourt as data partner.',
     'Athlete 360° شركة مصرية لقياس الأداء الرياضي، شريكها التكنولوجي TecnoBody الإيطالية وشريك البيانات OnCourt.'),
    ('privacy', 'Privacy', 'الخصوصية', 'Privacy', 'الخصوصية', 'How Athlete 360° handles personal data.', 'كيف تتعامل Athlete 360° مع البيانات الشخصية.'),
    ('terms', 'Terms', 'الشروط', 'Terms of use', 'شروط الاستخدام', 'Terms of use of the Athlete 360° website and platform.', 'شروط استخدام موقع ومنصة Athlete 360°.'),
    ('delete-account', 'Delete my account', 'امسح حسابي', 'Delete your account', 'امسح حسابك', 'How to delete your Athlete 360° account: the steps, what is deleted, what is kept and for how long.', 'كيف تمسح حسابك في Athlete 360°: الخطوات، وما الذي يُمسح، وما الذي يبقى ولأي مدة.'),
]
PG = {p[0]: p for p in PAGES}

def T(en, ar):
    """Bilingual inline text: English in the element, Arabic in data-ar (the page script swaps it)."""
    return en, ar

def el(tag, en, ar, attrs=''):
    return '<%s%s data-ar="%s">%s</%s>' % (tag, (' ' + attrs) if attrs else '', html.escape(ar, quote=True), en, tag)

class Ctx:
    def __init__(self, key, lang):
        self.key, self.lang = key, lang
        depth = (1 if lang == 'ar' else 0) + (1 if key else 0)
        self.P = '../' * depth or './'
    def u(self, key, lang=None):
        lang = lang or self.lang
        path = ('ar/' if lang == 'ar' else '') + (key + '/' if key else '')
        return (self.P if self.P != './' else '') + path if (self.P != './' or path) else './'
    @property
    def platform(self):
        return (self.P if self.P != './' else '') + 'platform/'

# ---------------------------------------------------------------- shared chrome
# The name, always in English letters. A new logo: change symbol a3wm in template.html and the viewBox here.
NAME = '<svg class="lw" viewBox="0 0 1065 106.6" aria-hidden="true"><use href="#a3wm"/></svg>'

def nav(c):
    links = [('athletes', 'Athletes', 'الرياضيون'), ('parents', 'Parents', 'أولياء الأمور'),
             ('organisations', 'Organisations', 'الأندية والمدارس'), ('tests', 'Tests', 'الاختبارات'), ('prices', 'Prices', 'الأسعار')]
    other = 'en' if c.lang == 'ar' else 'ar'
    return ('<nav><div class="in">\n'
            ' <a class="logo" href="%s" aria-label="Athlete 360°">%s</a>\n'
            ' <div class="links">%s</div>\n'
            ' <button class="mot" id="motBtn" type="button" aria-pressed="false" aria-label="Pause motion"></button>\n'
            ' <a class="lang" id="langBtn" href="%s" hreflang="%s" lang="%s">%s</a>\n'
            ' <a class="btn gh nsign" href="%s" data-ar="دخول">Sign in</a>\n'
            ' <a class="btn nbook" href="%s" data-ar="احجز قياسك">Book a test</a>\n'
            ' <button class="menu-btn" id="menuBtn" type="button" aria-expanded="false" aria-controls="menu"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><span data-ar="القائمة">Menu</span></button>\n'
            '</div></nav>\n' + menu(c)) % (
        c.u(''), NAME, ''.join('<a href="%s"%s data-ar="%s">%s</a>' % (c.u(k), ' aria-current="page"' if k == c.key else '', ar, en) for k, en, ar in links),
        c.u(c.key, other), other, other, 'English' if c.lang == 'ar' else 'العربية', c.platform, c.u('book'))

MENU = [('', 'Home', 'الرئيسية'), ('athletes', 'Athletes', 'الرياضيون'), ('parents', 'Parents', 'أولياء الأمور'), ('professionals', 'Coaches and physios', 'المدربون وأخصائيو العلاج'),
        ('organisations', 'Clubs, academies and schools', 'الأندية والأكاديميات والمدارس'), ('age-groups', 'Age groups', 'الفئات العمرية'), ('tests', 'Tests', 'الاختبارات'), ('sample-report', 'Sample report', 'نموذج التقرير'),
        ('prices', 'Prices', 'الأسعار'), ('locations', 'Testing days and branches', 'أيام القياس والفروع'), ('faq', 'FAQ', 'أسئلة شائعة'), ('about', 'About', 'من نحن')]

def menu(c):
    items = ''.join('<a href="%s"%s data-ar="%s">%s</a>' % (c.u(k), ' aria-current="page"' if k == c.key else '', ar, en) for k, en, ar in MENU)
    return ('<div class="menu" id="menu" hidden><div class="in"><div class="mlinks">%s</div>'
            '<div class="cta"><a class="btn" href="%s" data-ar="احجز قياسك">Book a test</a><a class="btn gh" href="%s" data-ar="دخول">Sign in</a></div></div></div>\n') % (items, c.u('book'), c.platform)

def footer(c):
    col1 = [('athletes', 'Athletes', 'الرياضيون'), ('parents', 'Parents', 'أولياء الأمور'), ('professionals', 'Coaches and physios', 'المدربون وأخصائيو العلاج'),
            ('organisations', 'Clubs, academies and schools', 'الأندية والأكاديميات والمدارس'), ('age-groups', 'Age groups', 'الفئات العمرية'), ('tests', 'Tests', 'الاختبارات'),
            ('sample-report', 'Sample report', 'نموذج التقرير'), ('prices', 'Prices', 'الأسعار')]
    col2 = [('locations', 'Testing days and branches', 'أيام القياس والفروع'), ('book', 'Book a test', 'احجز قياسك'), ('faq', 'FAQ', 'أسئلة شائعة'),
            ('about', 'About', 'من نحن'), ('privacy', 'Privacy', 'الخصوصية'), ('terms', 'Terms', 'الشروط'), ('delete-account', 'Delete my account', 'امسح حسابي')]
    li = lambda arr: ''.join('<li><a href="%s" data-ar="%s">%s</a></li>' % (c.u(k), ar, en) for k, en, ar in arr)
    return ('<footer class="band"><div class="in fgrid fgrid5">\n'
            ' <div><a class="logo" href="%s" aria-label="Athlete 360°">%s</a>\n'
            '  <p class="note" style="margin-top:12px" data-ar="تقاريرنا لا تشخّص الإصابات ولا تتنبأ بمستقبل الرياضي. الاختبارات القصوى بعد التحقق من الأهلية فقط.">Our reports do not diagnose injury or predict an athlete\'s future. Maximal tests only after eligibility checks.</p>\n'
            '  <p class="note" id="lic"></p>\n'
            '  <p class="note" id="aiNote" hidden data-ar="بعض الصور والفيديوهات والرسوم في هذا الموقع مولّدة بالذكاء الاصطناعي، ولا تُظهر رياضيينا أو فروعنا.">Some photos, videos and artwork on this site are AI-generated. They do not show our athletes or our branches.</p></div>\n'
            ' <div><h4 data-ar="لمن">Who it\'s for</h4><ul>%s</ul></div>\n'
            ' <div><h4 data-ar="المساعدة">Help</h4><ul>%s<li><a href="%s" data-ar="دخول">Sign in</a></li></ul></div>\n'
            ' <div><h4 data-ar="تواصل">Contact</h4><ul><li data-k="phone"></li><li data-k="email"></li><li data-k="address"></li></ul></div>\n'
            ' <div><h4 data-ar="تابعنا">Follow</h4><ul><li>Instagram</li><li>TikTok</li><li>Facebook</li><li>YouTube</li></ul></div>\n'
            '</div></footer>\n') % (c.u(''), NAME, li(col1), li(col2), c.platform)

def mbar(c):
    return ('<div class="mbar%s"><a class="btn" href="%s" data-ar="احجز قياسك">Book a test</a><a class="btn gh" href="%s" data-ar="دخول">Sign in</a></div>\n'
            % (' off' if c.key == 'book' else '', c.u('book'), c.platform))

def phero(c, kicker_en, kicker_ar, h_en, h_ar, lead_en, lead_ar, buttons=''):
    return ('<header class="band phero" id="top"><svg class="pmark" viewBox="0 0 80 100" aria-hidden="true"><use href="#a3mono"/></svg><div class="in">\n'
            ' <p class="crumbs"><a href="%s" data-ar="الرئيسية">Home</a> / <span data-ar="%s">%s</span></p>\n'
            ' <h1 data-ar="%s">%s</h1>\n'
            ' <p class="lead" data-ar="%s">%s</p>\n'
            ' %s\n'
            '</div></header>\n') % (c.u(''), kicker_ar, kicker_en, html.escape(h_ar, quote=True), h_en, html.escape(lead_ar, quote=True), lead_en,
                                    ('<div class="cta">' + buttons + '</div>') if buttons else '')

def btn(href, en, ar, gh=False):
    return '<a class="btn%s" href="%s" data-ar="%s">%s</a>' % (' gh' if gh else '', href, ar, en)

def tiles(items, cls='grid3'):
    return '<div class="%s">%s</div>' % (cls, ''.join(
        '<div class="tile"><h3 data-ar="%s">%s</h3><p data-ar="%s">%s</p></div>' % (html.escape(a1, quote=True), e1, html.escape(a2, quote=True), e2)
        for e1, a1, e2, a2 in items))

def steps(items):
    return '<ol class="nlist">%s</ol>' % ''.join(
        '<li><div><b data-ar="%s">%s</b><span data-ar="%s">%s</span></div></li>' % (html.escape(a1, quote=True), e1, html.escape(a2, quote=True), e2)
        for e1, a1, e2, a2 in items)

def band(inner, cls='band', style=''):
    return '<section class="%s"%s><div class="in">\n%s\n</div></section>\n' % (cls, (' style="%s"' % style) if style else '', inner)

def h2(en, ar):
    return el('h2', en, ar)

def lead(en, ar):
    return el('p', en, ar, 'class="lead"')

def cta_band(c, h_en, h_ar, p_en, p_ar, primary=None, secondary=None):
    primary = primary or (c.u('book'), 'Book a test', 'احجز قياسك')
    secondary = secondary or ('https://wa.me/', 'Ask on WhatsApp', 'اسأل على واتساب')
    sec = ('<a class="btn gh wa-link" href="#" target="_blank" rel="noopener" data-ar="%s">%s</a>' % (secondary[2], secondary[1])) if secondary[0] == 'https://wa.me/' else btn(secondary[0], secondary[1], secondary[2], True)
    return band('<div class="ctab">%s%s<div class="cta">%s%s</div></div>' % (h2(h_en, h_ar), el('p', p_en, p_ar, 'class="lead"'), btn(primary[0], primary[1], primary[2]), sec), 'band cta-band')

def fix_links(s, c):
    s = s.replace('href="#register"', 'href="%s"' % c.u('book'))
    s = s.replace('href="#passport"', 'href="%s"' % c.u('sample-report'))
    return s

def aud_section(c):
    return band(h2('Built for everyone around the athlete', 'لكل من حول الرياضي') + '\n <div class="aud" id="aud"></div>', 'band', 'background:var(--p1)')

# ---------------------------------------------------------------- age groups
# name en, name ar, ages, ages ar, tagline en, ar, focus en, ar, tests en, ar
GROUPS = [
    ('Spark', 'شرارة', '8–12', '٨–١٢', 'Where it starts', 'البداية',
     'Coordination, balance and speed, built through short, game-like stations. No maximal lifting.',
     'التوافق والتوازن والسرعة، من خلال محطات قصيرة تشبه اللعب. بدون أي رفع بأقصى مجهود.',
     'Sprint gates, jumps, balance, reaction lights, height and growth baseline.',
     'بوابات السرعة، القفز، التوازن، أضواء الاستجابة، الطول وبداية متابعة النمو.'),
    ('Surge', 'انطلاقة', '13–17', '١٣–١٧', 'The growth-spurt years', 'سنوات طفرة النمو',
     'Speed and power climb fast, and so does injury risk. We track where each athlete is in their growth spurt so coaches know when to push and when to protect.',
     'السرعة والقوة ترتفعان بسرعة، ومعهما خطر الإصابة. نتابع موقع كل رياضي من طفرة النمو ليعرف المدرب متى يضغط ومتى يحمي.',
     'Full speed and change-of-direction, force-plate jumps, left-right balance, percent of predicted adult height.',
     'السرعة وتغيير الاتجاه كاملة، القفز على منصة القوة، الفرق بين اليمين واليسار، نسبة الطول المتوقع عند البلوغ.'),
    ('Prime', 'ذروة', '18–39', '١٨–٣٩', 'Peak performance', 'قمة الأداء',
     'The full assessment for competing athletes and serious trainers: power, speed, strength and asymmetry, plus return-to-play retests after injury.',
     'التقييم الكامل للاعبي البطولات والمتدربين الجادين: القدرة والسرعة والقوة والفرق بين الجانبين، وإعادة القياس للعودة بعد الإصابة.',
     'Every test in the full assessment, 30+ tests and indicators.',
     'كل اختبارات التقييم الكامل، أكثر من ٣٠ اختباراً ومؤشراً.'),
    ('Titan', 'عمالقة', '40–54', '٤٠–٥٤', 'Keep the engine running', 'حافظ على المحرك',
     'Power is the first thing to fade after 40. We measure it, with strength, mobility and balance, so you can hold on to it and play your sport for longer.',
     'القدرة الانفجارية أول ما يقل بعد الأربعين. نقيسها مع القوة والمرونة والتوازن لتحافظ عليها وتستمر في رياضتك لفترة أطول.',
     'Jump power, strength per kilogram, joint ranges, balance, reaction.',
     'قدرة القفز، القوة لكل كيلوجرام، مدى حركة المفاصل، التوازن، الاستجابة.'),
    ('Legend', 'أسطورة', '55+', '+٥٥', 'Strong for life', 'قوي مدى الحياة',
     'Leg strength, balance and mobility, measured and tracked so you stay strong, steady and active. Tests are chosen after your safety check.',
     'قوة الرجلين والتوازن والمرونة، نقيسها ونتابعها لتبقى قوياً وثابتاً ونشيطاً. الاختبارات تُختار بعد فحص الأمان.',
     'Balance and sway, leg strength, mobility, reaction, walking speed over short distances.',
     'التوازن والتمايل، قوة الرجلين، المرونة، الاستجابة، سرعة المشي لمسافات قصيرة.'),
]

def groups_strip(c, full=False):
    cards = ''
    for i, g in enumerate(GROUPS):
        en, ar, ages, ages_ar, tg, tga, fo, foa, te, tea = g
        extra = ''
        if full:
            extra = ('<p class="gfo" data-ar="%s">%s</p><p class="gte"><b data-ar="ماذا نقيس">What we test</b> <span data-ar="%s">%s</span></p>'
                     % (html.escape(foa, quote=True), fo, html.escape(tea, quote=True), te))
        ages_ar = ages  # numbers stay in Western digits on both languages, like the rest of the site
        inner = ('<span class="gage num" data-ar="%s">%s</span><b class="gname" data-ar="%s">%s</b><span class="gtag" data-ar="%s">%s</span>%s'
                 % (ages_ar, ages, ar, en, tga, tg, extra))
        if full:
            cards += '<article class="gcard" id="%s" style="--g:%d">%s</article>' % (en.lower(), i, inner)
        else:
            cards += '<a class="gcard" href="%s#%s" style="--g:%d">%s</a>' % (c.u('age-groups'), en.lower(), i, inner)
    return '<div class="ggrid%s">%s</div>' % (' full' if full else '', cards)

def age_groups(c):
    return (phero(c, 'Age groups', 'الفئات العمرية', 'Five groups. <em>One passport.</em>', 'خمس فئات. <em>جواز واحد.</em>',
                  'Every athlete belongs to one of five age groups. Each has its own tests and its own focus, and your results are ranked against people in your group and of your sex. When you move up a group, your passport comes with you.',
                  'كل رياضي ينتمي لواحدة من خمس فئات عمرية. لكل فئة اختباراتها وتركيزها، ونتائجك تُرتَّب مقارنة بمن هم في فئتك ومن نفس الجنس. وعندما تنتقل لفئة أعلى، يأتي جوازك معك.',
                  btn(c.u('book'), 'Book a test', 'احجز قياسك'))
            + band(groups_strip(c, True))
            + band(h2('How groups work', 'كيف تعمل الفئات') + tiles([
                ('Set by age on test day', 'حسب العمر يوم القياس', 'Your group is your age on the day of the test, so a birthday between tests can move you up.', 'فئتك هي عمرك يوم القياس، فعيد ميلادك بين قياسين قد ينقلك لفئة أعلى.'),
                ('Growth counts for Spark and Surge', 'النمو مهم في شرارة وانطلاقة', 'Under 18, we also read growth, so an early or late developer is not judged on birthday alone.', 'تحت ١٨ نقرأ النمو أيضاً، فلا يُحكم على من ينمو مبكراً أو متأخراً بتاريخ ميلاده فقط.'),
                ('Under 18 with a parent', 'تحت ١٨ مع ولي الأمر', 'Spark and Surge athletes are booked by a parent or guardian, who holds the account.', 'رياضيو شرارة وانطلاقة يحجز لهم ولي الأمر، والحساب معه.')]), 'band', 'background:var(--p1)')
            + cta_band(c, 'Find your group', 'اعرف فئتك', 'Book a test. We place you in your group and rank every result within it.', 'احجز قياسك. نضعك في فئتك ونرتب كل نتيجة داخلها.'))

# ---------------------------------------------------------------- page bodies
def home(c):
    lab = re.search(r'<div class="lab".*?</svg><span[^>]*>Top speed m/s</span></div>\s*</div>\s*</div>', HERO, re.S).group(0)
    hero = ('<header class="band hero" id="top"><div class="hmedia" id="heroMedia" aria-hidden="true" data-slot="W01 W02"></div><div class="in"><div class="hgrid">\n<div>'
            + el('div', 'Sports performance laboratory, Egypt', 'مختبر قياس الأداء الرياضي، مصر', 'class="tag"')
            + el('h1', 'The measure of an <em>athlete</em>', 'للبطولة <em>مقياس</em>')
            + lead('Speed, power, balance and growth, measured on Italian TecnoBody systems, the technology chosen by AS Roma and Atalanta. Every result is kept in one passport.',
                   'السرعة والقدرة والتوازن والنمو، نقيسها بأجهزة TecnoBody الإيطالية، التكنولوجيا التي اختارها روما وأتالانتا. وكل نتيجة محفوظة في جواز واحد.')
            + '<div class="cta">' + btn(c.u('book'), 'Book a test', 'احجز قياسك') + btn(c.u('sample-report'), 'See a sample report', 'شاهد نموذج التقرير', True) + '</div></div>\n'
            + '<div><div class="dial" role="img" aria-label="%s"><i class="d-case"></i><i class="d-ring"></i><i class="d-face"></i><svg id="dialSvg" viewBox="0 0 800 800" aria-hidden="true"></svg><i class="d-glass"></i></div>' % ('قرص قياس يوقّت سباق ٢٠ متراً' if c.lang == 'ar' else 'A measuring dial timing a 20 metre sprint')
            + el('p', 'One turn of the dial is 20 metres. Demonstration figures.', 'دورة كاملة للعقرب تساوي ٢٠ متراً. أرقام توضيحية.', 'class="dcap"')
            + '</div></div></div><div class="tick" aria-hidden="true"><div id="tick"></div></div></header>\n')
    craft = band('<div>' + h2('Finals are decided in hundredths. So is progress.', 'النهائيات تحسمها أجزاء من الثانية. والتقدم أيضاً.')
                 + lead('Most of what an athlete gains is too small for the eye to see. Light gates, force plates and motion sensors catch it, and the same protocol every time tells a real gain from a lucky day.',
                        'أغلب ما يكسبه الرياضي أصغر من أن تراه العين. بوابات الضوء ومنصات القوة وحساسات الحركة تلتقطه، ونفس البروتوكول في كل مرة يميّز التقدم الحقيقي من يوم محظوظ.')
                 + '</div>' + lab, 'band craft')
    explore = band(h2('Explore', 'اكتشف') + lead('Each part of the service has its own page.', 'لكل جزء من الخدمة صفحة خاصة.') + '<div class="xgrid">' + ''.join(
        '<a class="xcard" href="%s"><span class="xk" data-ar="%s">%s</span><b data-ar="%s">%s</b><span class="xd" data-ar="%s">%s</span><span class="xa" aria-hidden="true">&rarr;</span></a>' % (c.u(k), ka, ke, ta, te, da, de)
        for k, ke, ka, te, ta, de, da in [
            ('tests', 'Tests', 'الاختبارات', 'What we measure', 'ماذا نقيس', '30+ tests in one 60 to 90 minute session, each on a calibrated device.', 'أكثر من ٣٠ اختباراً في جلسة واحدة من ٦٠ إلى ٩٠ دقيقة، كل اختبار على جهاز معايَر.'),
            ('sample-report', 'Sample report', 'نموذج التقرير', 'Your performance passport', 'جواز الأداء', 'See the report every athlete receives, with rank for age and growth.', 'شاهد التقرير الذي يستلمه كل رياضي، مع الترتيب حسب العمر والنمو.'),
            ('prices', 'Prices', 'الأسعار', 'Packages', 'الباقات', 'Baseline, 12-week tracking, elite, and squad testing for teams.', 'تقييم أساسي، ومتابعة ١٢ أسبوعاً، والنخبة، وقياس الفرق.'),
            ('locations', 'Where', 'أين', 'Testing days and branches', 'أيام القياس والفروع', 'Branches, open testing days and the mobile lab.', 'الفروع وأيام القياس المفتوحة والمعمل المتنقل.'),
            ('parents', 'Parents', 'أولياء الأمور', 'Growth, not just birthday', 'النمو لا تاريخ الميلاد فقط', 'Safe, age-appropriate testing, and you see who has access and can end it.', 'قياسات آمنة ومناسبة للعمر، وترى من لديه صلاحية وتقدر تنهيها.'),
            ('professionals', 'Coaches and physios', 'المدربون والأخصائيون', 'Your athletes\' data', 'بيانات لاعبيك', 'See shared results, set goals and add notes. Free account.', 'شاهد النتائج المشاركة وحدد الأهداف وأضف الملاحظات. حساب مجاني.'),
        ]) + '</div>')
    faq = sub1(SEC['faq'], '<div id="faqs"></div>', '<div id="faqs"></div>\n <p style="margin-top:18px"><a class="btn gh" href="%s" data-ar="كل الأسئلة">All questions</a></p>' % c.u('faq'))
    return (hero + craft + SEC['partner'] + SEC['method'] + band(h2('Five age groups', 'خمس فئات عمرية') + lead('From your first test at 8 to staying strong after 55. Tap a group to see what it tests.', 'من أول قياس في عمر ٨ إلى البقاء قوياً بعد ٥٥. اضغط على الفئة لترى ماذا نقيس فيها.') + groups_strip(c), 'band', 'background:var(--p1)') + explore + aud_section(c) + SEC['days'] + faq
            + cta_band(c, 'Ready for your first number?', 'جاهز لأول رقم؟', 'Book a test in a few minutes and pay at the lab. Questions first? Ask us on WhatsApp.', 'احجز قياسك في دقائق والدفع في المعمل. عندك سؤال؟ كلمنا على واتساب.'))

def athletes(c):
    return (phero(c, 'Athletes', 'الرياضيون', 'Know your numbers. <em>Beat them.</em>', 'اعرف أرقامك. <em>واكسرها.</em>',
                  'One 60 to 90 minute session measures speed, power, agility, balance, mobility and reaction. Every number is ranked against athletes of your age and sex, and retests show what really improved.',
                  'جلسة واحدة من ٦٠ إلى ٩٠ دقيقة تقيس السرعة والقوة والرشاقة والتوازن والمرونة والاستجابة. كل رقم يُرتَّب مقارنة برياضيين من نفس العمر والجنس، وإعادة القياس توضح ما تحسن فعلاً.',
                  btn(c.u('book'), 'Book a test', 'احجز قياسك') + btn(c.u('sample-report'), 'See a sample report', 'شاهد نموذج التقرير', True))
            + SEC['method']
            + band(h2('What you get', 'ماذا تحصل عليه') + tiles([
                ('Your passport', 'جوازك', 'Every lab-verified result in one place, with your rank for age and sex and your change since last time.', 'كل نتائجك الموثّقة من المعمل في مكان واحد، مع ترتيبك حسب العمر والجنس والتغيّر منذ آخر قياس.'),
                ('Clear priorities', 'أولويات واضحة', 'What improved, what dropped, and what to work on first, in plain words.', 'ما تحسن، وما تراجع، وما يجب العمل عليه أولاً، بكلام واضح.'),
                ('You choose who sees it', 'أنت تختار من يراه', 'Share selected results with your coach or physio for as long as you want, and end access at any time.', 'شارك نتائج مختارة مع مدربك أو أخصائي العلاج للمدة التي تريدها، وأنهِ الصلاحية في أي وقت.')]), 'band', 'background:var(--p1)')
            + SEC['measure'].replace('style="background:var(--p1)"', '') + SEC['rank']
            + cta_band(c, 'Get your real number', 'احصل على رقمك الحقيقي', 'Book a slot at a branch or an open testing day. You pay at the lab.', 'احجز موعداً في الفرع أو في يوم قياس مفتوح. والدفع في المعمل.'))

def parents(c):
    return (phero(c, 'Parents', 'أولياء الأمور', 'See how your child <em>really</em> develops', 'اعرف كيف يتطور طفلك <em>فعلاً</em>',
                  'Age-appropriate tests from about 8 years old, a growth check that shows where your child is in their growth spurt, and a plain-language report. You hold the account, see who has access and can end it.',
                  'اختبارات مناسبة للعمر من حوالي ٨ سنوات، وفحص نمو يوضح أين طفلك من طفرة النمو، وتقرير بكلام بسيط. والحساب معك، وترى من لديه صلاحية وتقدر تنهيها.',
                  btn(c.u('book'), 'Book for my child', 'احجز لطفلي') + btn(c.u('sample-report'), 'See a sample report', 'شاهد نموذج التقرير', True))
            + band(h2('Safe, simple, and yours', 'آمن وبسيط وتحت تحكمك') + tiles([
                ('A safety check first', 'فحص أمان أولاً', 'A short safety check when you book, and the official PAR-Q+ form on paper at check-in, which you sign for under-18s.', 'فحص أمان قصير عند الحجز، ونموذج PAR-Q+ الرسمي ورقياً عند الحضور، وتوقّعه أنت لمن هم أقل من ١٨.'),
                ('Tests chosen for the age', 'اختبارات حسب العمر', 'Coordination and balance for beginners, speed and power for competitive players. Maximal tests only after eligibility checks.', 'التوافق والتوازن للمبتدئين، والسرعة والقوة للاعبي البطولات. والاختبارات القصوى بعد التحقق من الأهلية فقط.'),
                ('You hold the account', 'الحساب معك', 'Your child\'s passport sits in your account. A coach or school sees results only after you or our lab team gives them access, and you can end it at any time.', 'جواز طفلك في حسابك. المدرب أو المدرسة يرى النتائج فقط بعد أن تعطيه أنت أو فريق المعمل صلاحية، وتقدر تنهيها في أي وقت.')]))
            + SEC['growth']
            + band(h2('On test day', 'يوم القياس') + steps([
                ('Arrive 15 minutes early with your child', 'احضر قبل الموعد بـ١٥ دقيقة مع طفلك', 'Training clothes, running shoes, water. No big meal in the 3 hours before.', 'ملابس تدريب وحذاء جري ومياه. ولا وجبة كبيرة قبلها بـ٣ ساعات.'),
                ('Sign the PAR-Q+ at check-in', 'وقّع نموذج PAR-Q+ عند الحضور', 'Our tester reviews it before any maximal test.', 'المختبِر يراجعه قبل أي اختبار بأقصى مجهود.'),
                ('Warm-up, then 60 to 90 minutes of stations', 'إحماء ثم محطات من ٦٠ إلى ٩٠ دقيقة', 'Sprint gates, jumps, throws, balance, mobility and reaction lights.', 'بوابات السرعة والقفز والرمي والتوازن والمرونة وأضواء الاستجابة.'),
                ('Results in your account within days', 'النتائج في حسابك خلال أيام', 'Sign in with your phone to read the passport and decide who else sees it.', 'ادخل برقم موبايلك لتقرأ الجواز وتقرر من يراه غيرك.')]), 'band', 'background:var(--p1)')
            + SEC['passport'].replace('href="#register"', 'href="%s"' % c.u('book'))
            + cta_band(c, 'Book your child\'s first test', 'احجز أول قياس لطفلك', 'Book in a few minutes. You can add brothers and sisters to the same account.', 'احجز في دقائق. وتقدر تضيف الإخوة لنفس الحساب.', (c.u('book'), 'Book for my child', 'احجز لطفلي')))

def professionals(c):
    return (phero(c, 'Coaches and physios', 'المدربون وأخصائيو العلاج', 'Your athletes\' data, <em>without chasing it</em>', 'بيانات لاعبيك <em>بدون مطاردة</em>',
                  'When an athlete shares their passport with you, you see their lab-verified results in one place. Set goals, add training notes and follow every retest. The account is free.',
                  'عندما يشارك الرياضي جوازه معك، ترى نتائجه الموثّقة من المعمل في مكان واحد. حدد الأهداف وأضف ملاحظات التدريب وتابع كل إعادة قياس. والحساب مجاني.',
                  btn(c.platform, 'Create a free account', 'أنشئ حساباً مجانياً') + btn(c.u('sample-report'), 'See a sample report', 'شاهد نموذج التقرير', True))
            + band(h2('How sharing works', 'كيف تعمل المشاركة') + steps([
                ('Create your free professional account', 'أنشئ حسابك المهني المجاني', 'Sign in with your phone number and a one-time code.', 'ادخل برقم موبايلك وكود لمرة واحدة.'),
                ('Ask your athletes to share, or send a request', 'اطلب من لاعبيك المشاركة أو أرسل طلباً', 'Request the kinds of results you need, for a set number of weeks. You never see anything before you are given access.', 'اطلب أنواع النتائج التي تحتاجها لعدد محدد من الأسابيع. ولا ترى شيئاً قبل أن تأخذ الصلاحية.'),
                ('The athlete, parent or our lab team approves', 'الرياضي أو ولي الأمر أو فريق المعمل يوافق', 'They pick exactly which results you see and for how long. The family can end access at any time.', 'يختارون بالضبط ما تراه ولأي مدة، ويقدرون إنهاء الصلاحية في أي وقت.'),
                ('Follow, set goals and add notes', 'تابع وحدد الأهداف وأضف الملاحظات', 'New tests appear when the athlete allows it. Your goals and notes show on their passport.', 'الاختبارات الجديدة تظهر لو سمح الرياضي. وأهدافك وملاحظاتك تظهر في جوازه.')]))
            + band(h2('What you can and cannot see', 'ما تراه وما لا تراه') + tiles([
                ('You see', 'ترى', 'Only the results the athlete shared with you, each marked lab-verified or self-reported, and later tests if they allowed it.', 'فقط النتائج التي شاركها الرياضي معك، وكل نتيجة موضح إن كانت موثّقة من المعمل أو مسجلة ذاتياً، والاختبارات اللاحقة لو سمح.'),
                ('You add', 'تضيف', 'Goals, training notes and progress updates, if the athlete gave you that permission.', 'أهدافاً وملاحظات تدريب وتحديثات تقدّم، لو أعطاك الرياضي هذه الصلاحية.'),
                ('You never see', 'لا ترى أبداً', 'Anything not shared, notes written by other professionals, or results after access ends.', 'أي شيء لم يُشارَك، ولا ملاحظات أخصائيين آخرين، ولا النتائج بعد انتهاء الصلاحية.')], 'grid3'), 'band', 'background:var(--p1)')
            + band(h2('Physios and rehab', 'العلاج الطبيعي والتأهيل') + lead('Open a care episode for a patient, keep your clinical notes hidden from the athlete and other professionals (our lab team can read them), and release a short summary to the athlete when you choose. Retests on the same protocol show return-to-play progress.',
                                                                        'افتح ملف علاج للمريض، واحتفظ بملاحظاتك السريرية مخفية عن الرياضي وباقي الأخصائيين (فريق معملنا يقدر يقرأها)، وأرسل ملخصاً قصيراً للرياضي متى اخترت. وإعادة القياس بنفس البروتوكول توضح التقدم نحو العودة للملعب.'))
            + cta_band(c, 'Bring your athletes on board', 'انضم مع لاعبيك', 'Create a free account, then invite your athletes or send them a request.', 'أنشئ حساباً مجانياً، ثم ادعُ لاعبيك أو أرسل لهم طلباً.', (c.platform, 'Create a free account', 'أنشئ حساباً مجانياً')))

def org_form():
    f = lambda i, en, ar, inp, w=False, req=True: '<div class="f%s" data-f="%s"><label for="%s" data-ar="%s">%s</label>%s<span class="em" data-ar="مطلوب">Required</span></div>' % (
        ' w' if w else '', i, i, ar + (' *' if req else ''), en + (' *' if req else ''), inp)
    sel = lambda i, opts: '<select id="%s"><option value="" data-ar="اختر">Choose</option>%s</select>' % (i, ''.join('<option value="%s" data-ar="%s">%s</option>' % (v, ar, en) for v, en, ar in opts))
    return ('<div class="fbox" id="req"><form id="orgForm" novalidate><div class="fg">'
            + f('oName', 'Organisation name', 'اسم الجهة', '<input id="oName" autocomplete="organization">')
            + f('oType', 'Type', 'النوع', sel('oType', [('club', 'Club', 'نادٍ'), ('academy', 'Academy', 'أكاديمية'), ('school', 'School', 'مدرسة'), ('federation', 'Federation or team', 'اتحاد أو منتخب'), ('other', 'Other', 'أخرى')]))
            + f('oContact', 'Your name', 'اسمك', '<input id="oContact" autocomplete="name">')
            + f('oPhone', 'Mobile (WhatsApp)', 'موبايل (واتساب)', '<input id="oPhone" type="tel" autocomplete="tel" inputmode="tel" placeholder="01x xxxx xxxx">')
            + f('oSize', 'Number of athletes', 'عدد اللاعبين', '<input id="oSize" type="number" inputmode="numeric" min="1" max="2000">')
            + f('oAges', 'Ages', 'الأعمار', '<input id="oAges" placeholder="U12-U16">', False, False)
            + f('oWhere', 'Where', 'المكان', sel('oWhere', [('ground', 'At our ground (mobile lab)', 'في ملعبنا (المعمل المتنقل)'), ('branch', 'At an Athlete 360° branch', 'في فرع Athlete 360°'), ('either', 'Either', 'أيهما')]))
            + f('oDates', 'Preferred dates', 'التواريخ المفضلة', '<input id="oDates">', False, False)
            + f('oNotes', 'Anything else', 'أي تفاصيل أخرى', '<textarea id="oNotes"></textarea>', True, False)
            + '</div><div class="fnav"><span></span><button type="submit" class="btn" data-ar="أرسل الطلب">Send request</button></div></form>'
            + '<div id="orgDone" hidden></div></div>')

def organisations(c):
    return (phero(c, 'Clubs, academies and schools', 'الأندية والأكاديميات والمدارس', 'Test the whole squad. <em>See every athlete.</em>', 'قِس الفريق كله. <em>وتابع كل لاعب.</em>',
                  'Our mobile lab brings timing gates, force plates and the rest of the stations to your ground. Your staff follow every athlete in one team view, and families get their own reports.',
                  'المعمل المتنقل يجلب بوابات التوقيت ومنصات القوة وباقي المحطات إلى ملعبكم. جهازكم الفني يتابع كل لاعب في لوحة الفريق، والأسر تستلم تقاريرها.',
                  '<a class="btn" href="#request" data-ar="اطلب يوم قياس">Request a testing day</a>' + btn(c.u('sample-report'), 'See a sample report', 'شاهد نموذج التقرير', True))
            + band(h2('What you get', 'ماذا تحصلون عليه') + tiles([
                ('Testing days at your ground', 'أيام قياس في ملعبكم', 'The mobile lab tests a squad in a day, on the same protocol as our branches, so results compare.', 'المعمل المتنقل يقيس الفريق في يوم واحد بنفس بروتوكول فروعنا، فتكون النتائج قابلة للمقارنة.'),
                ('A team view', 'لوحة الفريق', 'Teams, coverage and every athlete\'s shared results in one place. Move players between teams as they progress.', 'الفرق ونسبة التغطية ونتائج كل لاعب المشاركة في مكان واحد. وانقل اللاعبين بين الفرق مع تطورهم.'),
                ('Reports for families', 'تقارير للأسر', 'Each family gets the passport in their own account. Your coaches see what families approve.', 'كل أسرة تستلم الجواز في حسابها. ومدربوكم يرون ما توافق عليه الأسرة.'),
                ('Invites, not paperwork', 'دعوات بدل الأوراق', 'Invite athletes and parents by code. They confirm the link to your organisation themselves.', 'ادعُ اللاعبين وأولياء الأمور بكود، وهم يؤكدون الارتباط بجهتكم بأنفسهم.'),
                ('Retest calendar', 'جدول إعادة القياس', 'Selected retests every 4 weeks and a full assessment every 12, booked as testing days.', 'إعادة اختبارات مختارة كل ٤ أسابيع وتقييم كامل كل ١٢ أسبوعاً، تُحجز كأيام قياس.'),
                ('Coach workshops', 'ورش للمدربين', 'We walk your staff through reading the results and turning them into training.', 'نشرح لجهازكم الفني كيف يقرأ النتائج ويحوّلها إلى تدريب.')]))
            + band(h2('How it works', 'كيف تتم') + steps([
                ('Send the request below', 'أرسل الطلب بالأسفل', 'Squad size, ages, where and when.', 'عدد اللاعبين والأعمار والمكان والموعد.'),
                ('We call you', 'نتصل بكم', 'We agree dates, price and the stations that fit your ground.', 'نتفق على المواعيد والسعر والمحطات المناسبة لملعبكم.'),
                ('Athletes and parents get invites', 'اللاعبون وأولياء الأمور يستلمون الدعوات', 'They join with their phone number and complete the safety check before the day.', 'ينضمون برقم الموبايل ويكملون فحص الأمان قبل اليوم.'),
                ('Testing day, then results', 'يوم القياس ثم النتائج', 'Results reach each passport within days and your team view as families approve.', 'النتائج تصل لكل جواز خلال أيام، وللوحة فريقكم حسب موافقة الأسر.')]), 'band', 'background:var(--p1)')
            + '<section class="band reg" id="request"><div class="in rgrid">\n<div>' + h2('Request a testing day', 'اطلب يوم قياس')
            + lead('Tell us about your squad. We reply on WhatsApp, usually within one working day.', 'أخبرنا عن فريقكم. نرد على واتساب، عادة خلال يوم عمل.')
            + '<p class="sample" data-ar="معاينة: الطلب يُحفظ في هذا المتصفح، ويمكنك إرساله لنا على واتساب.">Preview: the request is saved in this browser, and you can send it to us on WhatsApp.</p></div>\n'
            + org_form() + '\n</div></section>\n')

def tests(c):
    m = SEC['measure'].replace('style="background:var(--p1)"', '')
    return (phero(c, 'Tests', 'الاختبارات', 'What we <em>measure</em>', 'ماذا <em>نقيس</em>',
                  'A full assessment has 30+ tests and indicators in one 60 to 90 minute session. Each runs on a calibrated device and the same protocol every time, so a change you see is real progress.',
                  'التقييم الكامل فيه أكثر من ٣٠ اختباراً ومؤشراً في جلسة واحدة من ٦٠ إلى ٩٠ دقيقة. كل اختبار على جهاز معايَر وبنفس البروتوكول كل مرة، فيكون التغيّر الذي تراه تقدماً حقيقياً.',
                  btn(c.u('book'), 'Book a test', 'احجز قياسك'))
            + m
            + band(h2('Why each one matters', 'لماذا يهم كل اختبار') + tiles([
                ('Speed', 'السرعة', 'Acceleration over 5 and 10 m decides first steps to the ball; top speed decides breakaways.', 'التسارع في أول ٥ و١٠ أمتار يحسم الوصول للكرة، والسرعة القصوى تحسم الانطلاقات.'),
                ('Change of direction', 'تغيير الاتجاه', 'How fast you stop and turn, on each side. Big left-right gaps are worth training.', 'سرعة التوقف والدوران على كل جانب. والفرق الكبير بين اليمين واليسار يستحق التدريب.'),
                ('Jump and power', 'القفز والقدرة', 'Force-plate jumps show how much power the legs produce and how fast.', 'القفز على منصة القوة يوضح قدرة الرجلين وسرعة إنتاجها.'),
                ('Strength', 'القوة', 'Measured in newtons per kilogram so athletes of different sizes compare fairly.', 'تُقاس بالنيوتن لكل كيلوجرام لتكون المقارنة عادلة بين الأحجام المختلفة.'),
                ('Balance', 'التوازن', 'Sway on one leg and both legs, a base for every sport and for staying injury-free.', 'التمايل على رجل واحدة وعلى الرجلين، أساس لكل رياضة وللوقاية من الإصابات.'),
                ('Mobility', 'المرونة', 'Joint ranges in degrees, left and right, to spot restrictions early.', 'مدى حركة المفاصل بالدرجات يميناً ويساراً، لاكتشاف أي تقييد مبكراً.'),
                ('Reaction', 'الاستجابة', 'Lights that respond to touch measure how fast you read and react.', 'أضواء تستجيب للمس تقيس سرعة القراءة ورد الفعل.'),
                ('Growth', 'النمو', 'Height and percent of predicted adult height place young athletes in their growth spurt.', 'الطول ونسبة الطول المتوقع عند البلوغ تحدد موقع الرياضي الصغير من طفرة النمو.'),
                ('Throw', 'الرمي', 'Medicine-ball throws measure upper-body power for racket and throwing sports.', 'رمي الكرة الطبية يقيس قدرة الجزء العلوي لرياضات المضرب والرمي.')]), 'band', 'background:var(--p1)')
            + SEC['rank']
            + cta_band(c, 'Find out where you stand', 'اعرف موقعك', 'Every test in one session. Results in your passport within days.', 'كل الاختبارات في جلسة واحدة. والنتائج في جوازك خلال أيام.'))

def sample_report(c):
    return (phero(c, 'Sample report', 'نموذج التقرير', 'The performance <em>passport</em>', 'جواز <em>الأداء</em>',
                  'This is what every athlete receives after testing, shown on a fictional athlete. Switch between baseline, current and target, read growth, and see how a result ranks for age.',
                  'هذا ما يستلمه كل رياضي بعد القياس، معروضاً على رياضي افتراضي. بدّل بين القياس الأول والحالي والهدف، واقرأ النمو، وشاهد ترتيب النتيجة حسب العمر.',
                  btn(c.platform, 'Open the interactive sample', 'افتح النموذج التفاعلي') + btn(c.u('book'), 'Book a test', 'احجز قياسك', True))
            + SEC['passport'] + SEC['growth'] + SEC['rank']
            + band(h2('In your account', 'في حسابك') + tiles([
                ('Every test, over time', 'كل اختبار عبر الوقت', 'Each result keeps its history, so you see progress from your first test on.', 'كل نتيجة تحتفظ بتاريخها، فترى تقدمك من أول قياس.'),
                ('Lab-verified marks', 'علامة التوثيق', 'Results measured by our testers carry a lab-verified mark; anything you add yourself is labelled as yours.', 'النتائج التي يقيسها مختبِرونا عليها علامة التوثيق، وأي شيء تضيفه أنت يظهر باسمك.'),
                ('Sharing you control', 'مشاركة تحت تحكمك', 'Share selected results with a coach, club or physio, and end access at any time.', 'شارك نتائج مختارة مع مدرب أو نادٍ أو أخصائي، وأنهِ الصلاحية في أي وقت.')]), 'band', 'background:var(--p1)')
            + cta_band(c, 'Get your own passport', 'احصل على جوازك', 'Book a test. Your passport opens with your first results.', 'احجز قياسك. وجوازك يبدأ مع أول نتائجك.'))

def prices(c):
    pk = sub1(SEC['packages'], 'Prices announced at launch.</p>', 'Prices announced at launch.</p>\n <p class="own" data-ar="الدفع في المعمل يوم القياس. لا دفع أونلاين.">Pay at the lab on test day. Nothing to pay online.</p>')
    return (phero(c, 'Prices', 'الأسعار', 'Packages and <em>prices</em>', 'الباقات <em>والأسعار</em>',
                  'Start with one full assessment, or track progress over 12 weeks. Clubs, academies and schools get a price for squad testing on request.',
                  'ابدأ بتقييم كامل واحد، أو تابع تقدمك على مدار ١٢ أسبوعاً. وللأندية والأكاديميات والمدارس سعر لقياس الفريق عند الطلب.')
            + pk
            + band(h2('What every package includes', 'ما تشمله كل باقة') + tiles([
                ('Lab-verified results', 'نتائج موثّقة', 'Measured by our testers on calibrated TecnoBody equipment.', 'يقيسها مختبِرونا على أجهزة TecnoBody معايَرة.'),
                ('Your digital passport', 'جوازك الرقمي', 'Results within days, ranked for age and sex, kept for every retest.', 'النتائج خلال أيام، مرتبة حسب العمر والجنس، ومحفوظة مع كل إعادة قياس.'),
                ('Sharing and privacy', 'المشاركة والخصوصية', 'Our lab team sees your results. You see who else does, and can end their access. We never sell data.', 'فريق معملنا يرى نتائجك. وترى من غيره يراها وتقدر تنهي صلاحيته. ولا نبيع البيانات أبداً.')]), 'band', 'background:var(--p1)')
            + cta_band(c, 'Testing a whole team?', 'تقيس فريقاً كاملاً؟', 'Ask for a squad price with the mobile lab at your ground.', 'اطلب سعر الفريق مع المعمل المتنقل في ملعبكم.', (c.u('organisations') + '#request', 'Request a quote', 'اطلب عرض سعر'), (c.u('book'), 'Book for myself', 'احجز لنفسي')))

def locations(c):
    days = sub1(SEC['days'], '<p class="sample"', '<p style="margin-top:22px"><a class="btn gh" href="%s" data-ar="احجز موعداً في الفرع">Book a slot at a branch</a></p>\n <p class="sample"' % c.u('book'))
    return (phero(c, 'Testing days and branches', 'أيام القياس والفروع', 'Where to <em>test</em>', 'أين <em>تقيس</em>',
                  'Book a slot at a branch, join an open testing day, or bring the mobile lab to your club or academy.',
                  'احجز موعداً في أحد الفروع، أو انضم ليوم قياس مفتوح، أو اطلب المعمل المتنقل في ناديك أو أكاديميتك.')
            + band(h2('Branches', 'الفروع') + '<div class="grid3" id="branches"></div><p class="sample" data-ar="أسماء فروع توضيحية. العناوين والمواعيد والخريطة تُضاف قبل الافتتاح.">Sample branch names. Addresses, opening hours and map pins are added before launch.</p>')
            + days
            + band(h2('The mobile lab', 'المعمل المتنقل') + lead('Timing gates, force plates, jump and reaction stations set up at your ground, on the same protocol as our branches.', 'بوابات توقيت ومنصات قوة ومحطات قفز واستجابة تُركَّب في ملعبكم، بنفس بروتوكول فروعنا.')
                   + '<p>' + btn(c.u('organisations') + '#request', 'Request a testing day', 'اطلب يوم قياس') + '</p>', 'band', 'background:var(--p1)'))

def book(c):
    reg = SEC['register']
    reg = sub1(reg, '<h2 data-ar="سجّل الآن">Register</h2>', '<h2 data-ar="احجز قياسك">Book a test</h2>')
    reg = sub1(reg, 'data-ar="خمس دقائق. نراجع بياناتك ونتواصل معك على واتساب لتأكيد موعد القياس.">Five minutes. We review your details and confirm your test slot on WhatsApp.</p>',
               'data-ar="خمس دقائق. نراجع بياناتك ونؤكد موعدك على واتساب. والدفع في المعمل.">Five minutes. We review your details and confirm your slot on WhatsApp. You pay at the lab.</p>\n'
               '  <p class="own" data-ar="حجزت قبل كده؟ <a href=\'%s\'>ادخل لحسابك</a> لترى مواعيدك ونتائجك.">Booked before? <a href="%s">Sign in</a> to see your bookings and results.</p>\n'
               '  <p class="own" data-ar="لفريق كامل؟ <a href=\'%s\'>اطلب يوم قياس</a>.">A whole team? <a href="%s">Request a testing day</a>.</p>' % (c.platform, c.platform, c.u('organisations') + '#request', c.u('organisations') + '#request'))
    return '<div class="booktop"></div>' + reg + SEC['faq']

def faq(c):
    return (phero(c, 'FAQ', 'أسئلة شائعة', 'Questions and <em>answers</em>', 'أسئلة <em>وأجوبة</em>',
                  'Test day, preparation, safety, results, sharing, prices and booking.', 'يوم القياس والاستعداد والأمان والنتائج والمشاركة والأسعار والحجز.')
            + SEC['faq'].replace('<h2 data-ar="أسئلة شائعة">Questions</h2>', '')
            + cta_band(c, 'Still have a question?', 'عندك سؤال تاني؟', 'Message us on WhatsApp and a tester replies.', 'راسلنا على واتساب ويرد عليك أحد المختبِرين.', (c.u('book'), 'Book a test', 'احجز قياسك')))

def about(c):
    return (phero(c, 'About', 'من نحن', 'About <em>Athlete 360°</em>', 'عن <em>Athlete 360°</em>',
                  'Athlete 360° is an Egyptian sports performance testing company. We measure athletes on lab-grade equipment, explain the results in plain words, and give every athlete one passport that follows them through their career.',
                  'Athlete 360° شركة مصرية لقياس الأداء الرياضي. نقيس الرياضيين بأجهزة معملية، ونشرح النتائج بكلام بسيط، ونعطي كل رياضي جوازاً واحداً يرافقه طوال مسيرته.')
            + SEC['partner'] + SEC['method']
            + band(h2('Our testers', 'فريق القياس') + lead('Our lead testers are trained by TecnoBody on every device we use. Their names and profiles appear here before launch.',
                                                       'مختبِرونا مدربون من TecnoBody على كل جهاز نستخدمه. أسماؤهم وملفاتهم تظهر هنا قبل الافتتاح.'), 'band', 'background:var(--p1)')
            + cta_band(c, 'Talk to us', 'تواصل معنا', 'Questions about testing, partnerships or the platform? Message us on WhatsApp.', 'أسئلة عن القياس أو الشراكات أو المنصة؟ راسلنا على واتساب.'))

def legal(c, which):
    title = PG[which]
    return (phero(c, title[1], title[2], title[3], title[4],
                  'The full text is being prepared and will be published here before launch.', 'النص الكامل قيد الإعداد وسيُنشر هنا قبل الافتتاح.')
            + band(lead('Questions in the meantime? Contact us using the details below.', 'لأي سؤال حتى ذلك الحين، تواصل معنا عبر البيانات بالأسفل.')))

def delete_account(c):
    # The address that Google Play asks for. Keep it in step with platform/supabase/migrations/..._delete_account.sql.
    here = (c.platform + '#/delete-account', 'Delete my account', 'امسح حسابي')
    return (phero(c, 'Delete my account', 'امسح حسابي', 'Delete your <em>account</em>', 'امسح <em>حسابك</em>',
                  'You can delete your Athlete 360° account yourself, at any time, in the app or from this page. It is deleted at once.',
                  'تقدر تمسح حسابك في Athlete 360° بنفسك وفي أي وقت، من التطبيق أو من هذه الصفحة. والمسح يتم فوراً.', btn(*here))
            + band(h2('How to do it', 'الخطوات') + steps([
                ('Sign in', 'ادخل لحسابك', 'Tap the button above, or open the app. You sign in with your mobile number and a code, so that nobody else can delete your account.', 'اضغط الزر بالأعلى أو افتح التطبيق. الدخول برقم موبايلك وكود، حتى لا يستطيع غيرك مسح حسابك.'),
                ('Choose Delete my account', 'اختر امسح حسابي', 'In the app it is at the bottom of the Account page. The button above takes you straight there.', 'في التطبيق تجده في آخر صفحة الحساب. والزر بالأعلى يأخذك إليه مباشرة.'),
                ('Read what goes and what stays', 'اقرأ ما سيُمسح وما سيبقى', 'The list is made for your account. To keep your reports, save them as PDF on the same page first.', 'القائمة خاصة بحسابك. وللاحتفاظ بتقاريرك، احفظها PDF من نفس الصفحة أولاً.'),
                ('Type DELETE', 'اكتب كلمة امسح', 'Then tap Delete my account. Everything on the list is gone at once and you are signed out.', 'ثم اضغط امسح حسابي. كل ما في القائمة يُمسح فوراً وتخرج من الحساب.')]))
            + band(h2('What is deleted', 'ما الذي يُمسح') + tiles([
                ('Your account', 'حسابك', 'Your name, mobile number, sign-in, settings, notifications, and the phones that receive them.', 'اسمك ورقم موبايلك وتسجيل الدخول والإعدادات والإشعارات والأجهزة التي تستقبلها.'),
                ('Your passport', 'جوازك', 'All results, reports, goals, notes, bookings and consents in it. For a parent, also the passports of the children that only they control.', 'كل ما فيه من نتائج وتقارير وأهداف وملاحظات وحجوزات وموافقات. ولولي الأمر، أيضاً جوازات الأطفال التي يتحكم فيها وحده.'),
                ('What you shared', 'ما شاركته', 'Coaches, clubs, schools and physios no longer see anything. Coming sessions are cancelled.', 'المدربون والأندية والمدارس وأخصائيو العلاج لا يرون أي شيء بعدها. والجلسات القادمة تُلغى.')]), 'band', 'background:var(--p1)')
            + band(h2('What is kept, and for how long', 'ما الذي يبقى، ولأي مدة') + lead('Copies in our backups are gone within 30 days. After that, only this stays:', 'النسخ الموجودة في نسخنا الاحتياطية تختفي خلال ٣٠ يوماً. وبعدها لا يبقى إلا هذا:') + tiles([
                ('A passport someone else controls too', 'جواز يتحكم فيه شخص آخر أيضاً', 'When another parent or guardian also controls your child\'s passport, it stays with them.', 'عندما يتحكم ولي أمر آخر أيضاً في جواز طفلك، يبقى الجواز معه.'),
                ('What you wrote for others', 'ما كتبته لغيرك', 'Results and notes that a coach, physio or tester wrote in someone else\'s passport belong to that person. They stay, without your name.', 'النتائج والملاحظات التي كتبها مدرب أو أخصائي أو مختبِر في جواز شخص آخر ملك لهذا الشخص. تبقى عنده بدون اسمك.'),
                ('Numbers in a study', 'أرقام في دراسة', 'Measurements already collected in a study you joined stay there under a code. The link to you is deleted.', 'القياسات التي جُمعت بالفعل في دراسة شاركت فيها تبقى تحت كود. والرابط بينها وبينك يُمسح.')]))
            + band(h2('Or keep the account', 'أو احتفظ بالحساب') + lead('In the app you can also end one person\'s access, withdraw a consent, cancel a session or switch off notifications, and keep the rest.', 'من التطبيق تقدر أيضاً تنهي صلاحية شخص، أو تسحب موافقة، أو تلغي جلسة، أو توقف الإشعارات، وتحتفظ بالباقي.'), 'band', 'background:var(--p1)')
            + cta_band(c, 'No longer have that mobile number?', 'رقم الموبايل لم يعد معك؟', 'Message us on WhatsApp. We check that the account is yours, then delete it.', 'راسلنا على واتساب. نتأكد أن الحساب حسابك ثم نمسحه.', here))

BODY = {'': home, 'athletes': athletes, 'parents': parents, 'professionals': professionals, 'organisations': organisations,
        'tests': tests, 'sample-report': sample_report, 'prices': prices, 'locations': locations, 'book': book, 'faq': faq,
        'about': about, 'age-groups': age_groups, 'privacy': lambda c: legal(c, 'privacy'), 'terms': lambda c: legal(c, 'terms'), 'delete-account': delete_account}

# ---------------------------------------------------------------- extra CSS
CSS = '''
/* ===== multi-page site (v4) ===== */
.links a[aria-current]{color:var(--ink);font-weight:600}
a.lang{display:inline-flex;align-items:center;text-decoration:none}
nav .nsign{background:transparent}
@media(max-width:700px){nav .nsign,nav .nbook{display:none}}
.phero{padding-top:clamp(32px,5vw,72px);padding-bottom:clamp(36px,5vw,72px);background:radial-gradient(120% 80% at 80% 0%,#14160f 0%,var(--bg) 60%)}
.phero h1{font-size:clamp(40px,6vw,80px);max-width:16ch}
[dir=rtl] .phero h1{font-size:clamp(34px,5vw,64px)}
.crumbs{font-size:14px;color:var(--mu);margin:0 0 14px}.crumbs a{color:var(--mu)}
.grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:28px}
@media(max-width:900px){.grid3{grid-template-columns:minmax(0,1fr)}}
.tile{background:var(--p1);border:1px solid var(--ln);border-radius:20px;padding:24px}
.band[style*="--p1"] .tile{background:var(--bg)}
.tile h3{color:var(--ac);font-size:22px}.tile p{color:var(--mu);margin:0}
.nlist{counter-reset:n;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:28px 0 0;padding:0;list-style:none}
@media(max-width:900px){.nlist{grid-template-columns:minmax(0,1fr)}}
.nlist li{counter-increment:n;display:grid;grid-template-columns:44px minmax(0,1fr);gap:14px;background:var(--bg);border:1px solid var(--ln);border-radius:18px;padding:20px}
.band:not([style]) .nlist li{background:var(--p1)}
.nlist li::before{content:counter(n);font:italic 800 40px/1 'Barlow Condensed',sans-serif;color:var(--ac)}
.nlist b{display:block;font-size:18px;margin-bottom:4px}.nlist span{color:var(--mu)}
.own{color:var(--ink);font-size:16px;max-width:60ch}.own a{color:var(--sp)}
.cta-band{background:var(--ac);color:#fff}
.cta-band h2{color:#fff}.cta-band .lead{color:#fff;opacity:.92}
.cta-band .btn{background:#0b0c0f}.cta-band .btn:hover{background:#1c1f26}
.cta-band .btn.gh{background:transparent;border-color:#fff;color:#fff}
.fgrid5{grid-template-columns:minmax(0,1.4fr) repeat(4,minmax(0,1fr))}
@media(max-width:900px){.fgrid5{grid-template-columns:repeat(2,minmax(0,1fr))}.fgrid5>div:first-child{grid-column:1/-1}}
.mbar{position:fixed;inset-block-end:18px;inset-inline-start:16px;inset-inline-end:86px;z-index:30;display:none;gap:8px}
.mbar .btn{flex:1;min-height:52px;padding:0 12px;box-shadow:0 8px 24px rgba(0,0,0,.45)}
.mbar .btn.gh{background:rgba(11,12,15,.92);flex:.7}
@media(max-width:700px){.mbar{display:flex}.mbar.off{display:none}body{padding-bottom:86px}.wa{inset-block-end:18px}.wa span{display:none}.wa{padding:0 14px}}
#req .fbox,#req{align-self:start}
#orgDone h3{color:var(--ac)}
.booktop{height:0}
.ggrid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-top:28px}
.ggrid.full{grid-template-columns:minmax(0,1fr);gap:16px;margin-top:0}
@media(max-width:1000px){.ggrid:not(.full){grid-template-columns:repeat(2,minmax(0,1fr))}.ggrid:not(.full) .gcard:last-child{grid-column:1/-1}}
.gcard{position:relative;display:flex;flex-direction:column;gap:4px;padding:22px;border-radius:20px;text-decoration:none;color:var(--ink);overflow:hidden;
 background:linear-gradient(160deg,color-mix(in srgb,var(--ac) calc(10% + var(--g)*14%),var(--p2)) 0%,var(--p2) 70%);border:1px solid var(--ln);transition:transform .15s,border-color .15s}
a.gcard:hover{transform:translateY(-3px);border-color:var(--ac)}
.gage{font:italic 800 clamp(34px,3.4vw,46px)/1 'Barlow Condensed',sans-serif;color:var(--ac);direction:ltr;text-align:start}
.gcard:nth-child(n+4) .gage{color:#fff}
.gname{font:italic 800 clamp(30px,3vw,40px)/1 'Barlow Condensed','Cairo',sans-serif;text-transform:uppercase;letter-spacing:.01em}
[dir=rtl] .gname{font-style:normal;font-family:'Cairo',sans-serif;font-size:28px}
.gtag{color:var(--mu);font-size:15px}
.ggrid.full .gcard{display:grid;grid-template-columns:minmax(0,180px) minmax(0,220px) minmax(0,1fr);column-gap:28px;align-items:start;padding:28px}
.ggrid.full .gage{grid-row:1/3}.ggrid.full .gname{grid-column:2}.ggrid.full .gtag{grid-column:2}
.ggrid.full .gfo{grid-column:3;grid-row:1;margin:0;font-size:17px}.ggrid.full .gte{grid-column:3;grid-row:2;margin:10px 0 0;color:var(--mu);font-size:15px}
.gte b{color:var(--ink);margin-inline-end:6px}
@media(max-width:800px){.ggrid.full .gcard{grid-template-columns:minmax(0,1fr)}.ggrid.full .gage,.ggrid.full .gname,.ggrid.full .gtag,.ggrid.full .gfo,.ggrid.full .gte{grid-column:1;grid-row:auto}.ggrid.full .gfo{margin-top:12px}}
.menu-btn{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 14px;border-radius:999px;border:1.5px solid var(--ln);background:none;color:var(--ink);font:600 15px var(--b);cursor:pointer}
@media(max-width:480px){.menu-btn span{display:none}.menu-btn{padding:0 10px}}
.menu{position:fixed;inset:64px 0 0;z-index:40;background:var(--bg);overflow:auto;padding:24px max(5vw,16px) 120px;border-top:1px solid var(--ln)}
.mlinks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 32px}
@media(max-width:700px){.mlinks{grid-template-columns:minmax(0,1fr)}}
.mlinks a{font:italic 800 clamp(28px,4vw,44px)/1.15 'Barlow Condensed','Cairo',sans-serif;text-transform:uppercase;text-decoration:none;padding:10px 0;border-bottom:1px solid var(--ln)}
[dir=rtl] .mlinks a{font-style:normal;font-family:'Cairo',sans-serif;font-size:clamp(24px,3.4vw,36px)}
.mlinks a:hover,.mlinks a[aria-current]{color:var(--ac)}
body.mopen{overflow:hidden}
.xgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:28px}
@media(max-width:900px){.xgrid{grid-template-columns:minmax(0,1fr)}}
.xcard{position:relative;display:flex;flex-direction:column;gap:6px;background:var(--p1);border:1px solid var(--ln);border-radius:20px;padding:24px 24px 56px;text-decoration:none;transition:border-color .15s,transform .15s}
.xcard:hover{border-color:var(--ac);transform:translateY(-2px)}
.xk{font-size:13px;color:var(--ac);font-weight:700;text-transform:uppercase;letter-spacing:.04em}
[dir=rtl] .xk{letter-spacing:0}
.xcard b{font:italic 800 30px/1.05 'Barlow Condensed','Cairo',sans-serif;text-transform:uppercase}
[dir=rtl] .xcard b{font-style:normal;font-family:'Cairo',sans-serif;font-size:24px}
.xd{color:var(--mu)}
.xa{position:absolute;inset-block-end:18px;inset-inline-end:22px;font-size:24px;color:var(--ac)}
[dir=rtl] .xa{transform:scaleX(-1)}
.reg .own{color:#0b0c0f}.reg .own a{color:#c4261a;font-weight:600}
.phero{position:relative;overflow:hidden}.phero .in{position:relative}
.pmark{position:absolute;right:5vw;top:50%;transform:translateY(-50%);width:min(30vw,400px);height:auto;color:#fff;opacity:.08}
[dir=rtl] .pmark{right:auto;left:5vw}
@media(max-width:900px){.pmark{display:none}}
'''

LOOK = open(os.path.join(HERE, 'look.css'), encoding='utf-8').read()
DIAL_JS = '<script>' + open(os.path.join(HERE, 'dial.js'), encoding='utf-8').read() + '</script>\n'

ORG_JS = r'''
<script>
{
 const f=document.getElementById('orgForm');
 if(f){
  const ar=()=>document.documentElement.lang==='ar',PHONE=/^(\+?20|0)?1[0125]\d{8}$/;
  const req=['oName','oType','oContact','oPhone','oSize','oWhere'];
  const KEY='lab-org-draft';
  try{const d=JSON.parse(localStorage.getItem(KEY)||'{}');for(const k in d){const e=document.getElementById(k);if(e)e.value=d[k]}}catch(e){}
  const save=()=>{const d={};f.querySelectorAll('input,select,textarea').forEach(e=>d[e.id]=e.value);try{localStorage.setItem(KEY,JSON.stringify(d))}catch(e){}};
  f.addEventListener('input',save);f.addEventListener('change',save);
  f.addEventListener('submit',e=>{
   e.preventDefault();let first=null;
   f.querySelectorAll('[data-f]').forEach(w=>w.classList.remove('err'));
   const bad=id=>{const w=f.querySelector('[data-f="'+id+'"]');w.classList.add('err');first=first||w};
   req.forEach(id=>{if(!document.getElementById(id).value.trim())bad(id)});
   const p=document.getElementById('oPhone').value.replace(/[\s-]/g,'');if(p&&!PHONE.test(p))bad('oPhone');
   const n=+document.getElementById('oSize').value;if(document.getElementById('oSize').value&&(n<1||n>2000))bad('oSize');
   if(first){first.scrollIntoView({block:'center'});const i=first.querySelector('input,select,textarea');if(i)i.focus({preventScroll:true});return}
   const v=id=>document.getElementById(id),txt=id=>{const e=v(id);return e.tagName==='SELECT'?e.options[e.selectedIndex].text:e.value.trim()};
   const rec={at:new Date().toString(),name:txt('oName'),type:v('oType').value,contact:txt('oContact'),phone:p,size:n,ages:txt('oAges'),where:v('oWhere').value,dates:txt('oDates'),notes:txt('oNotes')};
   try{const a=JSON.parse(localStorage.getItem('lab-org-requests')||'[]');a.push(rec);localStorage.setItem('lab-org-requests',JSON.stringify(a));localStorage.removeItem(KEY)}catch(e){}
   const msg=(ar()?'طلب يوم قياس\n':'Testing day request\n')+[[ar()?'الجهة':'Organisation',txt('oName')+' ('+txt('oType')+')'],[ar()?'الاسم':'Name',txt('oContact')],[ar()?'موبايل':'Mobile',p],[ar()?'عدد اللاعبين':'Athletes',String(n)],[ar()?'الأعمار':'Ages',txt('oAges')],[ar()?'المكان':'Where',txt('oWhere')],[ar()?'التواريخ':'Dates',txt('oDates')],[ar()?'تفاصيل':'Notes',txt('oNotes')]].filter(r=>r[1]).map(r=>r[0]+': '+r[1]).join('\n');
   const num=String((window.SITE&&SITE.wa)||'').replace(/\D/g,'');
   const d=document.getElementById('orgDone'),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   d.innerHTML='<h3>'+(ar()?'تم استلام طلبك':'Request saved')+'</h3><p>'+(ar()?'أرسل التفاصيل على واتساب ليصلنا الطلب الآن، وسنتصل بك لتحديد الموعد والسعر.':'Send the details on WhatsApp so the request reaches us now. We will call you about dates and price.')+'</p><p><a class="btn" target="_blank" rel="noopener" href="https://wa.me/'+num+'?text='+encodeURIComponent(msg)+'">'+(ar()?'أرسل على واتساب':'Send on WhatsApp')+'</a></p><p class="sample">'+esc(rec.name)+' · '+esc(rec.size)+'</p>';
   d.hidden=false;f.hidden=true;f.reset();d.scrollIntoView({block:'center'});
  });
 }
 const mb=document.getElementById('menuBtn'),mn=document.getElementById('menu');
 if(mb&&mn){const set=o=>{mn.hidden=!o;mb.setAttribute('aria-expanded',String(o));document.body.classList.toggle('mopen',o)};
  mb.addEventListener('click',()=>set(mn.hidden));addEventListener('keydown',e=>{if(e.key==='Escape'&&!mn.hidden){set(false);mb.focus()}});
  mn.addEventListener('click',e=>{if(e.target.closest('a'))set(false)})}
 const b=document.getElementById('branches');
 if(b&&window.SITE){const ar=document.documentElement.lang==='ar';b.innerHTML=SITE.branches.map(x=>'<div class="tile"><h3>'+(ar?x.ar:x.en)+'</h3><p>'+(x.v==='mobile'?(ar?'نأتي إليكم بكل المحطات.':'We bring every station to you.'):(ar?'العنوان والمواعيد والخريطة قريباً.':'Address, hours and map coming soon.'))+'</p></div>').join('')}
 document.querySelectorAll('.wa-link').forEach(a=>{const n=String((window.SITE&&SITE.wa)||'').replace(/\D/g,'');a.href='https://wa.me/'+n+'?text='+encodeURIComponent(document.documentElement.lang==='ar'?'مرحباً، عندي سؤال عن قياس الأداء':'Hi, I have a question about performance testing')});
}
</script>
'''

# ---------------------------------------------------------------- JS patches
FAQ_NEW = r"""const FAQ=[[{en:'What happens on test day?',ar:'ماذا يحدث يوم القياس؟'},{en:'A warm-up, then stations: sprint gates, force-plate jumps, throws, balance, joint ranges and reaction lights. It takes 60 to 90 minutes. Before any maximal test you fill in the official PAR-Q+ form on paper.',ar:'إحماء ثم محطات: بوابات السرعة، القفز على منصة القوة، الرمي، التوازن، مدى حركة المفاصل، والأضواء. من ٦٠ إلى ٩٠ دقيقة. وقبل أي اختبار بأقصى مجهود تملأ نموذج '+PQ+' الرسمي ورقياً.'}],
 [{en:'How do I see my results?',ar:'إزاي أشوف نتائجي؟'},{en:'Sign in with your phone number and a one-time code. Your results appear in your passport within days of the test, each one ranked against athletes of your age and sex.',ar:'ادخل برقم موبايلك وكود لمرة واحدة. نتائجك تظهر في جوازك خلال أيام من القياس، وكل نتيجة مرتبة مقارنة برياضيين من نفس العمر والجنس.'}],
 [{en:'Who sees my data?',ar:'مين يشوف بياناتي؟'},{en:'You, and for under-18s your parent or guardian. The Athlete 360° lab team that tests you sees your whole passport, including notes that coaches and physios write in it. A coach, club or physio sees only the items that you or our lab team give them access to, until a set date. You are told every time and can end access at any time. You can ask us to show, correct or delete your data, or withdraw consent, at any time. We never sell data.',ar:'أنت، وولي الأمر لمن هم أقل من ١٨. فريق معمل Athlete 360° الذي يقيسك يرى جوازك كاملاً، بما فيه ملاحظات المدربين وأخصائيي العلاج. المدرب أو النادي أو أخصائي العلاج يرى فقط العناصر التي تعطيه أنت أو فريق المعمل صلاحية عليها وحتى تاريخ محدد. ونبلغك في كل مرة، وتقدر تنهي الصلاحية في أي وقت. ومن حقك تطلب الاطلاع على بياناتك أو تصحيحها أو حذفها أو سحب موافقتك في أي وقت. ولا نبيع البيانات أبداً.'}],
 [{en:'How should I prepare?',ar:'كيف أستعد؟'},{en:'No big meal in the 3 hours before and no hard training in the 24 hours before. Wear training clothes and running shoes, and bring water. If anything about your health changes after you book, tell us before you come.',ar:'لا وجبة كبيرة قبل القياس بـ٣ ساعات، ولا تمرين شاق قبله بـ٢٤ ساعة. البس ملابس تدريب وحذاء جري وأحضر مياه. لو تغيّر أي شيء في صحتك بعد الحجز، أخبرنا قبل الحضور.'}],
 [{en:'What do I pay, and when?',ar:'أدفع كام ومتى؟'},{en:'Nothing online. You book a slot here and pay at the lab on test day. Prices are announced at launch.',ar:'لا شيء أونلاين. تحجز موعدك هنا وتدفع في المعمل يوم القياس. الأسعار تُعلن عند الافتتاح.'}],
 [{en:'Can you test our whole team at our ground?',ar:'ممكن تقيسوا الفريق كله في ملعبنا؟'},{en:'Yes. Our mobile lab brings timing gates, force plates and the other stations to your club, academy or school. Request a testing day and we call you about dates, squad size and price.',ar:'نعم. المعمل المتنقل يجلب بوابات التوقيت ومنصات القوة وباقي المحطات إلى ناديك أو أكاديميتك أو مدرستك. اطلب يوم قياس ونتصل بك لتحديد المواعيد وعدد اللاعبين والسعر.'}],
 [{en:'Can my child\'s coach see the results?',ar:'هل يقدر مدرب طفلي يشوف النتائج؟'},{en:'Only with access. The coach asks, and you or our lab team choose which results they see and for how long. You are told every time and can end access at any time.',ar:'فقط بصلاحية. المدرب يطلبها، وأنت أو فريق المعمل تختارون أي نتائج يراها ولأي مدة. ونبلغك في كل مرة، وتقدر تنهي الصلاحية في أي وقت.'}],
 [{en:'Can I cancel or change my slot?',ar:'أقدر ألغي أو أغيّر موعدي؟'},{en:'Yes. Sign in and cancel or rebook from your bookings, or message us on WhatsApp. Tell us as early as you can so someone else can take the place.',ar:'نعم. ادخل لحسابك وألغِ أو أعد الحجز من مواعيدك، أو راسلنا على واتساب. أخبرنا مبكراً قدر الإمكان ليستفيد غيرك من المكان.'}],
"""

def patch_js(js):
    js = sub1(js, "const $=s=>document.querySelector(s),", "const _st=()=>document.createElement('div'),$=s=>document.querySelector(s)||_st(),")
    js = sub1(js, "$('#langBtn').addEventListener('click',()=>{lang=lang==='en'?'ar':'en';try{localStorage.setItem('lab-lang',lang)}catch(e){}applyLang()});",
              "$('#langBtn').addEventListener('click',()=>{try{localStorage.setItem('lab-lang',lang==='en'?'ar':'en')}catch(e){}});")
    # renderAll: one failing part (a section not on this page) must not stop the rest
    m = re.search(r"function renderAll\(\)\{(.*?)liveScan\(\);", js, re.S)
    calls = re.findall(r"(\w+)\(([^()]*(?:\([^()]*\))?[^()]*)\);", m.group(1) + 'liveScan();')
    body = ''.join('try{%s(%s)}catch(e){}' % (f, a) for f, a in calls)
    js = js.replace(m.group(0), 'function renderAll(){' + body, 1)
    js = sub1(js, "function countTo(el,to,{dec=0,pre='',suf='',dur=1400,from=0}={}){", "function countTo(el,to,{dec=0,pre='',suf='',dur=1400,from=0}={}){if(!el)return;")
    js = sub1(js, "const bar=el.querySelector('.track i');", "const bar=el.querySelector('.track i');if(!bar)return;")
    js = sub1(js, "$('#langBtn').textContent=lang==='ar'?'English':'العربية';", "")
    js = sub1(js, "try{lang=localStorage.getItem('lab-lang')||'en';restore(", "lang=(window.SITE&&SITE.lang)||'en';try{restore(")
    js = sub1(js, "applyLang();newRun();", "applyLang();try{newRun()}catch(e){}")
    js = sub1(js, "setInterval(()=>tickEvents(),1000);", "setInterval(()=>{try{tickEvents()}catch(e){}},1000);")
    js = sub1(js, "mountHero();\nconst loop", "try{mountHero()}catch(e){}\nconst HASHERO=!!document.querySelector('.hero');\nconst loop")
    js = sub1(js, "const loop=n=>{if(!still){heroFrame(n);liveTick(n);if(HERO.draw)HERO.draw(n)}requestAnimationFrame(loop)};",
              "const loop=n=>{requestAnimationFrame(loop);if(!still){if(HASHERO)try{heroFrame(n);if(HERO.draw)HERO.draw(n)}catch(e){}try{liveTick(n)}catch(e){}}};")
    js = sub1(js, "if(still)heroFrame(0,1);", "if(still&&HASHERO)try{heroFrame(0,1)}catch(e){}")
    js = sub1(js, "['passport','growth','rank'].forEach(i=>io.observe(document.getElementById(i)));",
              "['passport','growth','rank'].forEach(i=>{const e=document.getElementById(i);if(e)io.observe(e)});")
    js = sub1(js, "io2.observe(document.getElementById('register'));",
              "{const r=document.getElementById('register')||document.getElementById('request');if(r)io2.observe(r)}")
    # links out of the page
    js = sub1(js, "<a class=\"btn gh\" href=\"#register\" data-role=\"'+a.r+'\">'", "<a class=\"btn gh\" href=\"'+SITE.aud[a.r]+'\">'")
    js = sub1(js, "<a class=\"btn\" href=\"#register\" data-pk=\"'+p.k+'\">'", "<a class=\"btn\" href=\"'+(p.k==='team'?SITE.org:SITE.book)+'\" data-pk=\"'+p.k+'\">'")
    js = sub1(js, "if(a){S.v.package=a.dataset.pk}", "if(a){S.v.package=a.dataset.pk;snap()}")
    js = sub1(js, "renderForm();snap();$('#register').scrollIntoView({block:'start',behavior:RM?'auto':'smooth'})});",
              "renderForm();snap();if(document.getElementById('register'))$('#register').scrollIntoView({block:'start',behavior:RM?'auto':'smooth'});else location.href=SITE.book});")
    js = sub1(js, "FAQ.map(f=>", "FAQ.slice(0,SITE.faqMax||99).map(f=>")
    # audience cards
    js = sub1(js, "c:{en:'Register',ar:'سجّل'}}", "c:{en:'For athletes',ar:'للرياضيين'}}")
    js = sub1(js, "c:{en:'Register my child',ar:'سجّل ابني أو بنتي'}}", "c:{en:'For parents',ar:'لأولياء الأمور'}}")
    js = sub1(js, "t:{en:'Coaches',ar:'المدرب'},d:{en:'Objective data to tailor training and track the response, without replacing the coach.',ar:'بيانات موضوعية تساعد في تخصيص التدريب ومتابعة الاستجابة له دون استبدال دور المدرب.'},c:{en:'Register a player',ar:'سجّل لاعباً'}}",
              "t:{en:'Coaches and physios',ar:'المدربون والأخصائيون'},d:{en:'See your athletes\\' results when they share them, set goals and add training notes in one place.',ar:'شاهد نتائج لاعبيك عندما يشاركونها معك، وحدد الأهداف وأضف ملاحظات التدريب في مكان واحد.'},c:{en:'For coaches and physios',ar:'للمدربين والأخصائيين'}}")
    js = sub1(js, "c:{en:'Request a squad pilot',ar:'اطلب تجربة لفريقك'}}", "c:{en:'Request a testing day',ar:'اطلب يوم قياس'}}")
    # method steps
    js = sub1(js, "['reg',{en:'Register',ar:'سجّل'},{en:'Profile, sport, a short safety check and consent. Parents sign for under-18s.',ar:'البيانات والرياضة وفحص أمان قصير والموافقة. ولي الأمر يوقّع لمن هم أقل من ١٨.'}]",
              "['reg',{en:'Book',ar:'احجز'},{en:'Pick a package, a branch or testing day, and a slot. A short safety check and consent; parents book for under-18s.',ar:'اختر الباقة والفرع أو يوم القياس والموعد. فحص أمان قصير وموافقة، وولي الأمر يحجز لمن هم أقل من ١٨.'}]")
    js = sub1(js, "['rep',{en:'Report',ar:'تقرير'},{en:'Your digital passport within days: what improved, what dropped, and what to work on first.',ar:'جوازك الرقمي خلال أيام: ما تحسن، ما تراجع، وما يجب العمل عليه أولاً.'}]",
              "['rep',{en:'Open your passport',ar:'افتح جوازك'},{en:'Sign in to see your results within days: what improved, what dropped, what to work on first. You choose who else sees them.',ar:'ادخل لترى نتائجك خلال أيام: ما تحسن، وما تراجع، وما تعمل عليه أولاً. وأنت تختار من يراها غيرك.'}]")
    # FAQ: new order and new answers (the 5 remaining old ones follow)
    i = js.index('const FAQ=[')
    old = js[i:js.index('];', i) + 2]
    rest = re.findall(r"\[\{en:'(What ages do you test\?|Is this a medical exam\?|Is the safety check the same as the PAR-Q\+\?|How often should I retest\?)'.*?\}\]", old, re.S)
    keep = [re.search(r"\[\{en:'%s'.*?\}\](?=,\n|\];)" % re.escape(q), old, re.S).group(0) for q in rest]
    js = js.replace(old, FAQ_NEW + ' ' + ',\n '.join(keep) + '];', 1)
    return js

def site_js(c):
    other = {'athlete': c.u('athletes'), 'parent': c.u('parents'), 'coach': c.u('professionals'), 'team': c.u('organisations')}
    import json
    s = {'lang': c.lang, 'book': c.u('book'), 'org': c.u('organisations') + '#request', 'aud': other,
         'faqMax': 6 if c.key == '' else (4 if c.key == 'book' else 99), 'page': c.key or 'home'}
    return '<script>var SITE=%s;</script>\n' % json.dumps(s, ensure_ascii=False)

JS = patch_js(SCRIPTS)
# branches and WhatsApp number come from the page's CONFIG; expose them to the small page script
JS = sub1(JS, "/* ---- render all ---- */", "SITE.branches=CONFIG.branches;SITE.wa=CONFIG.whatsapp||CONFIG.phone;\n/* ---- render all ---- */")

def head(c):
    p = PG[c.key]
    title = ('Athlete 360° · ' + (p[3] if c.lang == 'en' else p[4]))
    desc = p[5] if c.lang == 'en' else p[6]
    h = HEAD
    h = sub1(h, '<html lang="en" dir="ltr">', '<html lang="%s" dir="%s">' % (c.lang, 'rtl' if c.lang == 'ar' else 'ltr'))
    h = re.sub(r'<title>.*?</title>', '<title>%s</title>\n<meta name="description" content="%s">\n<meta property="og:title" content="%s">\n<meta property="og:description" content="%s">' % (
        html.escape(title), html.escape(desc, quote=True), html.escape(title, quote=True), html.escape(desc, quote=True)), h, count=1)
    path = lambda lg: BASE + ('ar/' if lg == 'ar' else '') + (c.key + '/' if c.key else '')
    h = h.replace('<meta name="robots" content="noindex">', '<meta name="robots" content="noindex">\n<link rel="alternate" hreflang="en" href="%s">\n<link rel="alternate" hreflang="ar" href="%s">\n<link rel="alternate" hreflang="x-default" href="%s">' % (path('en'), path('ar'), path('en')), 1)
    pre = c.P if c.P != './' else ''
    h = sub1(h, 'href="fonts/fonts.css"', 'href="%sfonts/fonts.css"' % pre)
    h = h.replace('href="apple-touch-icon.png"', 'href="%sapple-touch-icon.png"' % pre).replace('content="thumb.png"', 'content="%sthumb.png"' % (BASE))
    h = re.sub(r'<meta name="claude:search" content="[^"]*">', '', h)
    h = sub1(h, '</style>', CSS + LOOK + '</style>')
    return h

def iso(t):
    # keep Latin names whole inside Arabic text (Unicode isolates), as the old page did
    for w in ('PAR-Q+', 'Athlete 360°', 'TecnoBody', 'OnCourt'):
        t = re.sub(r'(?<!\u2066)' + re.escape(w) + r'(?!\u2069)', '\u2066' + w + '\u2069', t)
    return t

def build_page(key, lang):
    c = Ctx(key, lang)
    body = BODY[key](c)
    body = fix_links(body, c)
    # localise the bilingual markup for the first paint (the script also does it, but search engines read this)
    page = (head(c) + '</head>\n<body class="pg-%s">\n' % (key or 'home') + SYMBOLS + '\n' + nav(c) + '\n<main>\n' + body + '</main>\n' + footer(c) + '\n' + WA + '\n' + mbar(c)
            + site_js(c) + (JS.replace('/* ---- render all ---- */', DIAL_JS[8:-10] + '/* ---- render all ---- */', 1) if key == '' else JS) + ORG_JS + '</body>\n</html>\n')
    page = re.sub(r'data-ar="([^"]*)"', lambda m: 'data-ar="%s"' % iso(m.group(1)), page)
    d = os.path.join(OUT, 'ar' if lang == 'ar' else '', key)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, 'index.html'), 'w', encoding='utf-8') as fh:
        fh.write(page)

def prerender_ar(page):
    """Put the Arabic text in the HTML itself (keeping English in data-en) so the Arabic page reads in Arabic without script."""
    i = page.index('<body')
    j = page.index('<script>var SITE')
    part = page[i:j]
    def rep(m):
        tag, attrs, en, close = m.group(1), m.group(2), m.group(4), m.group(5)
        ar = html.unescape(m.group(3))
        return '<%s%s data-ar="%s" data-en="%s">%s</%s>' % (tag, attrs, m.group(3), html.escape(en, quote=True), ar, close)
    part = re.sub(r'<(\w+)([^<>]*?) data-ar="([^"]*)"([^<>]*)>(?P<inner>(?:(?!</?\1[\s>]).)*?)</\1>',
                  lambda m: '<%s%s%s data-ar="%s" data-en="%s">%s</%s>' % (m.group(1), m.group(2), m.group(4), m.group(3), html.escape(m.group('inner'), quote=True), html.unescape(m.group(3)), m.group(1)),
                  part, flags=re.S)
    return page[:i] + part + page[j:]

if __name__ == '__main__':
    for lang in ('en', 'ar'):
        for p in PAGES:
            build_page(p[0], lang)
    print('built %d pages into %s' % (2 * len(PAGES), os.path.abspath(OUT)))
