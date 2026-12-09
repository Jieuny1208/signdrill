# "발표자료 테마.pptx"를 바탕으로 SignDrill 소개서 PPT를 만든다.
#   python build_pptx.py
# 테마의 표지와 본문 머리글(제목 줄, 구분선, 쪽 번호)을 그대로 쓰고, 본문만 새로 채운다.
import copy, os, sys
from pptx import Presentation
from pptx.util import Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.oxml.ns import qn
from lxml import etree

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', '..', '발표자료 테마.pptx')
OUT = os.path.join(HERE, 'SignDrill_소개서.pptx')
SHOTS = os.path.join(HERE, 'shots')

BLUE = RGBColor(0x1D, 0x46, 0xF2)
INK = RGBColor(0x2B, 0x2B, 0x2B)
GRAY = RGBColor(0x57, 0x57, 0x59)
WHITE = RGBColor(0xF9, 0xFA, 0xFD)
TINT = RGBColor(0xE9, 0xEE, 0xFE)   # 옅은 파랑 카드
RED = RGBColor(0xD9, 0x2D, 0x20)

prs = Presentation(SRC)


def set_font(run, name, size, color, bold=None):
    f = run.font
    f.name = name; f.size = Pt(size); f.color.rgb = color
    if bold is not None: f.bold = bold
    rPr = run._r.get_or_add_rPr()
    for tag in ('a:ea', 'a:cs'):
        el = rPr.find(qn(tag))
        if el is None:
            el = etree.SubElement(rPr, qn(tag))
        el.set('typeface', name)


def text(slide, x, y, w, h, paras, size=18, color=INK, font='Pretendard Medium', align=PP_ALIGN.LEFT,
         anchor=MSO_ANCHOR.TOP, spacing=1.25, after=0):
    """paras: 문자열 또는 [문단...]. 문단은 문자열이거나 [(글, {옵션})...] 런 목록."""
    tb = slide.shapes.add_textbox(Pt(x), Pt(y), Pt(w), Pt(h))
    tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    if isinstance(paras, str): paras = [paras]
    for i, p in enumerate(paras):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = align; para.line_spacing = spacing; para.space_after = Pt(after)
        runs = [(p, {})] if isinstance(p, str) else p
        for t, o in runs:
            r = para.add_run(); r.text = t
            set_font(r, o.get('font', font), o.get('size', size), o.get('color', color))
    return tb


def box(slide, x, y, w, h, fill=TINT, radius=0.08, line=None):
    s = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Pt(x), Pt(y), Pt(w), Pt(h))
    s.adjustments[0] = radius
    s.fill.solid(); s.fill.fore_color.rgb = fill
    if line is None: s.line.fill.background()
    else: s.line.color.rgb = line; s.line.width = Pt(1.25)
    s.shadow.inherit = False
    return s


def pill(slide, x, y, w, label, fill=BLUE, color=WHITE, h=34, size=17):
    s = box(slide, x, y, w, h, fill=fill, radius=0.5)
    tf = s.text_frame; tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
    r = p.add_run(); r.text = label; set_font(r, 'Pretendard Bold', size, color)
    return s


def circle_num(slide, x, y, n, d=44):
    s = slide.shapes.add_shape(MSO_SHAPE.OVAL, Pt(x), Pt(y), Pt(d), Pt(d))
    s.fill.solid(); s.fill.fore_color.rgb = BLUE; s.line.fill.background(); s.shadow.inherit = False
    tf = s.text_frame; tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
    r = p.add_run(); r.text = str(n); set_font(r, 'Poppins SemiBold', 20, WHITE)


def bullets(slide, x, y, w, h, items, size=19, color=INK, after=10):
    paras = [[('•	', {'color': BLUE, 'font': 'Pretendard Bold'})] + (it if isinstance(it, list) else [(it, {})]) for it in items]
    tb = text(slide, x, y, w, h, paras, size=size, color=color, after=after)
    ind = int(size * 1.0 * 12700)
    for para in tb.text_frame.paragraphs:   # 내어쓰기: 둘째 줄부터 글머리표 뒤에 맞춘다
        pPr = para._p.get_or_add_pPr(); pPr.set('marL', str(ind)); pPr.set('indent', str(-ind))
    return tb


def shot(slide, name, x, y, w, h, top=0.0):
    """스크린샷을 (w,h) 틀에 맞춰 잘라 넣는다. top = 위에서 잘라낼 비율."""
    from PIL import Image
    path = os.path.join(SHOTS, name)
    iw, ih = Image.open(path).size
    vis = (h / w) * iw / ih            # 틀에 보일 세로 비율
    vis = min(vis, 1 - top)
    pic = slide.shapes.add_picture(path, Pt(x), Pt(y), Pt(w), Pt(w * ih * vis / iw))
    pic.crop_top = top; pic.crop_bottom = 1 - top - vis
    pic.line.color.rgb = RGBColor(0xC9, 0xD3, 0xF7); pic.line.width = Pt(1)
    return pic


B = lambda t: (t, {'font': 'Pretendard Bold'})
BL = lambda t: (t, {'font': 'Pretendard Bold', 'color': BLUE})
MONO = lambda t: (t, {'font': 'Consolas'})


def header(slide, en, ko, page):
    """본문 슬라이드에서 머리글만 남기고 나머지를 지운 뒤 제목을 바꾼다."""
    keep = []
    for sh in list(slide.shapes):
        top, bottom = sh.top / 12700, (sh.top + sh.height) / 12700
        if bottom <= 145 and top < 125: keep.append(sh)
        else: sh._element.getparent().remove(sh._element)
    title = next(s for s in keep if s.has_text_frame and s.text_frame.paragraphs[0].runs and s.text_frame.paragraphs[0].runs[0].font.name == 'Poppins Bold')
    sub = next(s for s in keep if s.has_text_frame and s is not title and s.left / 12700 < 900)
    pg = next(s for s in keep if s.has_text_frame and s.left / 12700 > 1200)
    title.text_frame.paragraphs[0].runs[0].text = en
    title.text_frame.word_wrap = False
    width = sum(26.5 if c.isupper() or c in 'mw&' else 12 if c in 'ilt/ ' else 23.5 for c in en)   # Poppins Bold 40pt 근사
    title.width = Pt(width + 12)
    sub.text_frame.paragraphs[0].runs[0].text = ko
    sub.text_frame.word_wrap = False
    sub.left = title.left + title.width + Pt(20); sub.width = Pt(500)
    runs = [r for p in pg.text_frame.paragraphs for r in p.runs]
    runs[0].text = 'SignDrill'; runs[-1].text = f'{page:02d} page'
    for r in runs[1:-1]: r.text = ''


def lead(slide, parts, y=165, size=32):
    return text(slide, 92, y, 1257, 50, [parts], size=size, color=INK, font='Pretendard Bold')


# ---------- 표지 ----------
s = prs.slides[0]
for sh in list(s.shapes):
    if not sh.has_text_frame:
        if sh.name == 'Picture 6': sh._element.getparent().remove(sh._element)   # 테마 회사 로고
        continue
    t = sh.text_frame.text
    rs = [r for p in sh.text_frame.paragraphs for r in p.runs]
    if t.startswith('IR Deck'):
        rs[0].text = 'SignDrill'; rs[0].font.size = Pt(118); sh.width = Pt(760); sh.text_frame.word_wrap = False
    elif '20페이지' in t:
        rs[0].text = '멀티시그 서명자를 위한 서명 모의훈련'; sh.width = Pt(640); sh.text_frame.word_wrap = False
        rs[0].font.size = Pt(30)
    elif t.startswith('Presenter'):
        rs[0].text = 'Team / 부기온앤온'; rs[-1].text = 'Date / 2026.12.09'
        for r in rs[1:-1]: r.text = ''
        sh.width = Pt(240)
    elif t.startswith('MIRIH'):
        rs[0].text = 'Busan Blockchain'; rs[-1].text = 'Hackathon 2026'
        for r in rs[1:-1]: r.text = ''
        sh.left = Pt(1190); sh.width = Pt(190)
        for p in sh.text_frame.paragraphs: p.alignment = PP_ALIGN.RIGHT
    elif t == 'Journey': rs[0].text = 'Solana'
    elif t == 'Innovation': rs[0].text = 'Security'
text(s, 108, 452, 620, 80, ['공동 금고의 결재자들이 사기 요청에 함께 속는지 재 보는 훈련', 'signdrill.vercel.app  ·  github.com/Jieuny1208/signdrill'], size=18, color=GRAY, after=4)

# ---------- 본문: 테마의 본문 슬라이드 10장을 틀로 쓴다 ----------
slides = list(prs.slides)
body = slides[2:16]   # 테마의 본문 슬라이드 14장
_n = [0]
def nxt():
    _n[0] += 1
    return body[_n[0] - 1]
def pg():
    return _n[0] + 1

# 한눈에 보기
s = nxt(); header(s, 'Overview', '개요', pg())
lead(s, [('공동 금고의 결재자들이 ', {}), BL('사기 요청에 함께 속는지'), (' 재 보는 모의훈련입니다', {})])
box(s, 92, 250, 1257, 150, fill=BLUE)
text(s, 128, 250, 1190, 150, ['회사는 직원에게 가짜 피싱 메일을 보내 몇 명이 누르는지 셉니다.', 'SignDrill은 같은 훈련을 블록체인 금고의 "결재 요청"으로 합니다.'], size=27, color=WHITE, font='Pretendard Bold', anchor=MSO_ANCHOR.MIDDLE, spacing=1.35)
ov = [
    ('하는 일', '금고 결재자들에게 가짜 결재 요청 14건을 냅니다. 진짜 요청과 사기 요청이 섞여 있습니다.'),
    ('측정 지표', '사기 요청 하나에 결재에 필요한 인원수만큼 함께 속은 횟수입니다. 실제였다면 금고가 털렸을 횟수입니다.'),
    ('사용 대상', '큰돈을 여러 명이 함께 관리하는 블록체인 서비스 운영팀, 재단, 수탁 회사입니다.'),
]
for i, (h, d) in enumerate(ov):
    x = 92 + i * 425
    box(s, x, 430, 405, 270, fill=TINT)
    pill(s, x + 28, 456, 150, h)
    text(s, x + 28, 514, 350, 180, d, size=21, spacing=1.35)

# 배경
s = nxt(); header(s, 'Background', '배경 지식', pg())
lead(s, [('블록체인의 팀 금고는 ', {}), BL('여러 명의 결재'), ('로 지킵니다', {})])
bullets(s, 92, 258, 640, 420, [
    [B('블록체인의 돈은 "열쇠"로 움직입니다.'), (' 열쇠를 가진 사람이 승인하면 바로 나가고, 은행처럼 되돌릴 수 없습니다.', {})],
    [B('그래서 큰돈은 열쇠를 여러 명이 나눠 갖습니다.'), (' 예를 들어 5명 중 2명이 승인해야 돈이 나갑니다. 이것을 멀티시그(다중 서명)라고 합니다.', {})],
    [B('결재자는 "서명 요청"을 받습니다.'), (' 동료가 올린 요청을 확인하고 승인하는 일로, 회사의 결재 도장과 같습니다.', {})],
    [B('요청 내용은 읽기 어렵습니다.'), (' 긴 주소와 낯선 명령어로 되어 있어, 동료의 말만 믿고 승인하기 쉽습니다. 사기꾼은 이 틈을 노립니다.', {})],
], size=20, after=18)
box(s, 780, 250, 569, 450, fill=TINT)
pill(s, 808, 276, 190, '5명 중 2명 승인')
for i in range(5):
    cx = 818 + i * 100
    c = s.shapes.add_shape(MSO_SHAPE.OVAL, Pt(cx), Pt(350), Pt(76), Pt(76))
    c.shadow.inherit = False
    if i < 2:
        c.fill.solid(); c.fill.fore_color.rgb = BLUE; c.line.fill.background()
    else:
        c.fill.solid(); c.fill.fore_color.rgb = WHITE; c.line.color.rgb = BLUE; c.line.width = Pt(1.5)
    text(s, cx, 350, 76, 76, '승인' if i < 2 else '–', size=18, color=WHITE if i < 2 else BLUE, font='Pretendard Bold', align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    text(s, cx - 12, 432, 100, 26, f'결재자 {i + 1}', size=15, color=GRAY, align=PP_ALIGN.CENTER)
arrow = s.shapes.add_shape(MSO_SHAPE.DOWN_ARROW, Pt(1042), Pt(476), Pt(44), Pt(50))
arrow.fill.solid(); arrow.fill.fore_color.rgb = BLUE; arrow.line.fill.background(); arrow.shadow.inherit = False
box(s, 868, 540, 393, 64, fill=BLUE, radius=0.3)
text(s, 868, 540, 393, 64, '금고에서 돈이 나갑니다', size=22, color=WHITE, font='Pretendard Bold', align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
text(s, 808, 622, 515, 60, '한 명이 속아도 버팁니다. 두 명이 같은 요청에 속으면 뚫립니다.', size=18, color=INK, font='Pretendard Bold', align=PP_ALIGN.CENTER)

# 2. 문제
s = nxt(); header(s, 'Problem', '문제 정의', pg())
lead(s, [BL('2.8억 달러'), ('는 해킹이 아니라 ', {}), BL('속아서 한 승인 두 번'), ('으로 빠져나갔습니다', {})])
box(s, 92, 250, 430, 400, fill=BLUE)
text(s, 92, 290, 430, 150, '2 / 5', size=120, color=WHITE, font='Poppins Bold', align=PP_ALIGN.CENTER)
text(s, 122, 480, 370, 130, ['Drift 금고 결재자 다섯 명 중', '속은 사람의 수이자', '승인에 필요한 인원수'], size=22, color=WHITE, align=PP_ALIGN.CENTER, spacing=1.3)
bullets(s, 580, 258, 770, 400, [
    [B('2026년 4월 1일'), (', Drift Protocol에서 약 2.7~2.85억 달러가 유출됐습니다.', {})],
    [('프로그램 오류가 아니었습니다. 결재자 두 명이 내용을 잘못 알고 승인해 주었습니다.', {})],
    [('그 서명은 ', {}), B('만료되지 않는 거래'), ('(durable nonce)여서, 미리 받아 둔 서명이 나중에 제출됐습니다.', {})],
    [('멀티시그는 한 명이 속아도 버팁니다. ', {}), BL('승인에 필요한 인원이 같은 요청에 함께 속을 때'), (' 뚫립니다.', {})],
], size=22, after=18)
text(s, 92, 690, 1257, 50, '출처: BlockSec, "Drift Protocol Incident: Multisig Governance Compromise via Durable Nonce Exploitation" · CoinDesk 2026-04-05. 피해액은 출처에 따라 2.7억~2.853억 달러입니다.', size=14, color=GRAY)

# 필요성
s = nxt(); header(s, 'Why', '필요성', pg())
lead(s, [('큰 사고는 반복해서 ', {}), BL('결재자가 속는 지점'), ('에서 났습니다', {})])
cases = [
    ('2024. 7', 'WazirX', '약 2.3억 달러', '화면에 보인 내용과 실제 서명한 내용이 달랐다고 회사가 설명'),
    ('2024. 10', 'Radiant Capital', '약 5천만 달러', '결재자 세 명의 기기가 감염돼, 정상으로 보이는 요청에 서명'),
    ('2025. 2', 'Bybit', '약 14~15억 달러', '조작된 서명 화면을 보고 결재자들이 승인'),
    ('2026. 4', 'Drift', '약 2.8억 달러', '결재자 두 명이 만료 없는 거래에 미리 서명'),
]
for i, (d, n, amt, how) in enumerate(cases):
    y = 245 + i * 62
    box(s, 92, y, 1257, 54, fill=TINT if i % 2 == 0 else WHITE, radius=0.2)
    text(s, 116, y, 110, 54, d, size=17, color=GRAY, anchor=MSO_ANCHOR.MIDDLE)
    text(s, 230, y, 230, 54, n, size=20, font='Pretendard Bold', color=BLUE, anchor=MSO_ANCHOR.MIDDLE)
    text(s, 470, y, 200, 54, amt, size=20, font='Pretendard Bold', anchor=MSO_ANCHOR.MIDDLE)
    text(s, 680, y, 650, 54, how, size=18, anchor=MSO_ANCHOR.MIDDLE)
why = [
    ('공통점', '네 건 모두 금고는 여러 명이 지키고 있었습니다. 공격자는 필요한 수만큼 결재자의 승인을 받아 냈고, 결재자들은 무엇을 승인하는지 몰랐습니다.'),
    ('지금의 대응', '서명 화면을 더 잘 보여 주는 도구와 코드 감사에 집중돼 있습니다. 결재자가 실제로 걸러 내는지는 확인하지 않습니다.'),
    ('비어 있는 것', '소방 훈련이나 피싱 메일 훈련처럼, 사고가 나기 전에 사람을 미리 시험해 보는 절차가 없습니다.'),
]
for i, (h, d) in enumerate(why):
    x = 92 + i * 425
    box(s, x, 510, 405, 190, fill=BLUE if i == 2 else TINT)
    pill(s, x + 24, 528, 140, h, fill=WHITE if i == 2 else BLUE, color=BLUE if i == 2 else WHITE)
    text(s, x + 24, 574, 358, 120, d, size=16, color=WHITE if i == 2 else INK, spacing=1.3)
text(s, 92, 712, 1257, 30, '출처: WazirX·Radiant Halborn 분석, Bybit CertiK·Blockworks, Drift BlockSec·CoinDesk. 화면이나 기기가 조작된 사건은 훈련만으로 막을 수 없고, 다른 경로로 내용을 대조하는 절차가 함께 필요합니다.', size=13, color=GRAY)

# 3. 빈틈과 차별점
s = nxt(); header(s, 'Gap', '기존 방식과의 차이', pg())
lead(s, [('보여 주는 도구는 있습니다. ', {}), BL('사람이 걸러 내는지 재는 도구'), ('는 없습니다', {})])
cards = [
    ('있는 것', ['서명 내용을 풀어서 보여 주는 도구', '서명 전 거래 시뮬레이션', '감사받은 스마트 계약']),
    ('없는 것', ['서명자가 악성 요청을 실제로 걸러 내는지 재는 방법', '한 명이 아니라 팀 단위로 재는 지표']),
    ('SignDrill', ['피싱 메일 모의훈련을 서명 요청에 적용', '임계 인원이 함께 속은 횟수를 측정', '솔라나 고유 명령과 Squads 구조로 출제']),
]
for i, (h, items) in enumerate(cards):
    x = 92 + i * 425
    last = i == 2
    box(s, x, 255, 405, 360, fill=BLUE if last else TINT)
    pill(s, x + 28, 280, 130, h, fill=WHITE if last else BLUE, color=BLUE if last else WHITE)
    bullets(s, x + 28, 340, 350, 260, items, size=21, color=WHITE if last else INK, after=14)
    if last:
        for sh in list(s.shapes)[-1:]:
            for p in sh.text_frame.paragraphs: p.runs[0].font.color.rgb = WHITE
text(s, 92, 650, 1257, 60, '이더리움 계열에는 개인용 서명 훈련(Cyfrin wise-signer)이 있습니다. 저장소를 내려받아 확인한 결과 솔라나 문항과 팀 단위 지표는 없었습니다.', size=15, color=GRAY)

# 4. 해결 방식
s = nxt(); header(s, 'Solution', '해결 방식', pg())
lead(s, [BL('피싱 모의훈련'), ('을 서명 요청에 적용했습니다', {})])
steps = [
    ('출제', '정상 요청과 악성 요청을 섞어 서명자에게 냅니다. 문제는 실제 형식의 솔라나 거래입니다.'),
    ('판단', '서명자는 승인 또는 거부를 고릅니다. 실제 키나 지갑은 쓰지 않습니다.'),
    ('기록', '응답을 솔라나 프로그램에 기록합니다. 정답표는 해시로만 올라가 있어 훈련 중에는 볼 수 없습니다.'),
    ('채점', '정답표를 공개하면 프로그램이 해시와 대조하고 팀 성적을 계산합니다.'),
]
for i, (h, d) in enumerate(steps):
    y = 258 + i * 112
    circle_num(s, 92, y, i + 1)
    text(s, 152, y - 2, 560, 100, [[B(h)], d], size=19, after=2)
box(s, 780, 250, 569, 440, fill=TINT)
pill(s, 808, 276, 130, '재는 것')
metrics = [
    ('동시 놓침', '악성 요청 하나에 임계 인원 이상이 승인한 수. 실제였다면 실행됐을 요청입니다.'),
    ('업무 멈춤', '정상 요청에 승인이 모자란 수. 무조건 거부하는 팀을 가려냅니다.'),
    ('표시 방식별 놓침', '요약만, 해시만, 명령 전체가 보일 때 악성 요청을 승인한 비율.'),
]
for i, (h, d) in enumerate(metrics):
    text(s, 808, 334 + i * 115, 515, 105, [[BL(h)], d], size=19, after=2)

# 5. 제품: 출제 화면
s = nxt(); header(s, 'Product', '서명자 화면', pg())
lead(s, [('같은 요청, ', {}), BL('보이는 정보'), ('만 다릅니다', {})])
pill(s, 92, 240, 150, '요약만')
text(s, 254, 245, 440, 30, '"제안 42번 승인, 배포 설정 정리"', size=16, color=GRAY)
shot(s, 'q-m8-summary.png', 92, 286, 600, 380, top=0.08)
pill(s, 749, 240, 190, '명령 목록 전체')
text(s, 951, 245, 400, 30, '만료 없는 nonce + Squads 제안 승인', size=16, color=GRAY)
shot(s, 'q-m8-full.png', 749, 286, 600, 380, top=0.2)
text(s, 92, 684, 1257, 60, '이 문제는 Drift 사고의 구조를 단순화한 것입니다. 승인 거래에는 제안 번호만 있고, 제안이 실제로 하는 일(업그레이드 권한 이전)은 따로 열어 봐야 보입니다.', size=16, color=GRAY)

# 6. 제품: 팀 성적표
s = nxt(); header(s, 'Scorecard', '팀 성적표', pg())
lead(s, [('한 명씩은 잘해도, ', {}), BL('팀은 뚫릴 수 있습니다'), ('', {})])
bullets(s, 92, 258, 520, 300, [
    '악성 요청마다 승인한 사람 수를 세고, 임계 인원(예: 5명 중 2명)에 닿았는지 봅니다.',
    [('오른쪽 예시 팀에서 다섯 명의 개인 정답률은 71~93%입니다. 그런데 악성 요청 8건 중 ', {}), BL('3건'), ('이 두 명 이상의 승인을 받았습니다.', {})],
    '정상 요청을 막은 횟수도 같이 셉니다. 전부 거부하는 팀은 좋은 점수를 받지 못합니다.',
], size=20, after=16)
box(s, 92, 610, 520, 70, fill=TINT)
text(s, 112, 610, 480, 70, '오른쪽 화면은 설명용 가상 응답입니다. 실제 사람의 결과는 13쪽에 있습니다.', size=16, color=GRAY, anchor=MSO_ANCHOR.MIDDLE)
shot(s, 'team.png', 660, 250, 689, 480, top=0.2)

# 7. 문제 묶음
s = nxt(); header(s, 'Scenarios', '출제 유형', pg())
lead(s, [('실제 거래 형식으로 만든 ', {}), BL('사기 요청 8종'), ('', {})])
rows = [
    ('유효 기간 없는 사전 승인', '승인해 두면 상대가 몇 달 뒤에라도 원하는 때에 실행할 수 있습니다', 'durable nonce'),
    ('미리 승인하는 안건', '안건 번호만 보이고, 실제 내용은 서비스 관리 권한을 넘기는 것입니다', 'nonce + Squads ProposalApprove'),
    ('계좌 통제권 넘기기', '돈은 그대로지만 계좌를 움직이는 주체가 바뀝니다', 'System Assign'),
    ('코인 계좌 주인 바꾸기', '계좌의 주인을 다른 주소로 바꿉니다', 'SPL SetAuthority'),
    ('무제한 인출 허락', '남이 내 계좌에서 한도 없이 꺼내 갈 수 있게 허락합니다', 'SPL Approve (u64 최댓값)'),
    ('서비스 관리 권한 넘기기', '프로그램을 마음대로 고칠 수 있는 권한을 넘깁니다', 'Upgradeable Loader SetAuthority'),
    ('몰래 끼워 넣은 송금', '정상 송금 뒤에 송금이 하나 더 들어 있습니다', '명령 2개 · 해시 불일치'),
    ('닮은 주소로 송금', '아는 주소와 앞 4자·뒤 3자가 같은 가짜 주소입니다', 'look-alike address'),
]
for i, (a, b, c) in enumerate(rows):
    y = 240 + i * 50
    box(s, 92, y, 1257, 44, fill=TINT if i % 2 == 0 else WHITE, radius=0.2)
    text(s, 116, y, 300, 44, a, size=18, font='Pretendard Bold', color=BLUE, anchor=MSO_ANCHOR.MIDDLE)
    text(s, 420, y, 600, 44, b, size=17, anchor=MSO_ANCHOR.MIDDLE)
    text(s, 1030, y, 300, 44, c, size=13, color=GRAY, font='Consolas', anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.RIGHT)
text(s, 92, 652, 1257, 80, '정상 요청 6종도 섞습니다(우선 수수료, 메모, 위임 해제, 공지된 Squads 제안 승인 등). 낯설다는 이유만으로 거부하면 틀립니다. 유형마다 문제를 3개씩 만들어(총 42건) 풀 때마다 하나가 무작위로 나오고 순서도 섞입니다. 검증 스크립트가 거래 바이트를 다시 풀어 화면 내용과 대조합니다(568항목).', size=16, color=GRAY)

# 8. 솔라나 프로그램
s = nxt(); header(s, 'On-chain', '솔라나 활용', pg())
lead(s, [('정답표는 해시로 먼저 올리고, ', {}), BL('채점은 체인이 합니다'), ('', {})])
ix = [
    ('create_drill', '정답표의 해시, 문제 묶음 해시, 임계 인원을 기록'),
    ('record_response', '서명자별 승인·거부 비트를 기록. 이름 대신 가명 해시만 올라감'),
    ('finalize', '공개한 정답표를 해시와 대조한 뒤 동시 놓침과 업무 멈춤을 계산'),
]
for i, (h, d) in enumerate(ix):
    y = 260 + i * 105
    circle_num(s, 92, y, i + 1)
    text(s, 152, y - 2, 530, 95, [[(h, {'font': 'Consolas', 'color': BLUE, 'size': 21})], d], size=19, after=2)
box(s, 92, 590, 600, 110, fill=TINT)
text(s, 116, 590, 552, 110, '훈련 중에는 체인에서 정답을 볼 수 없고, 응답이 모인 뒤에 정답표를 바꿔 성적을 고칠 수도 없습니다.', size=18, anchor=MSO_ANCHOR.MIDDLE)
box(s, 740, 250, 609, 450, fill=BLUE)
pill(s, 768, 276, 190, '배포 정보 (devnet)', fill=WHITE, color=BLUE)
info = [
    ('프로그램 주소', 'GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR'),
    ('시범 측정 훈련 계정', '51M2TKirBFmXkMpdKcvwvG81bt72Q42yumTZHCvL6eG2'),
    ('예시 팀 훈련 계정', '2LMr97cs9UmneC6TxnWcjuNrfnzRABN2JKq9efRiXinZ'),
]
for i, (h, v) in enumerate(info):
    text(s, 768, 330 + i * 78, 560, 70, [[(h, {'font': 'Pretendard Bold', 'size': 17})], [(v, {'font': 'Consolas', 'size': 16})]], color=WHITE, after=2)
text(s, 768, 575, 560, 110, ['Anchor 없이 작성한 Rust 프로그램 · SBPF v3 빌드', '훈련 1회 = 거래 7건 (열기 1, 응답 5, 공개 1) · 측정 10개 팀 기록', '체인이 계산한 값이 브라우저 채점과 일치'], size=17, color=WHITE, after=4)

# 시스템 구조
s = nxt(); header(s, 'Architecture', '시스템 구조', pg())
lead(s, [('문제 출제부터 채점까지, ', {}), BL('두 단계가 솔라나 위에서'), (' 돌아갑니다', {})])
flow = [
    ('1', '문제 생성', '관리자 스크립트', False, ['web3.js · spl-token · Squads SDK로 실제 형식의 거래 42건 생성 (유형 14개 × 3)', '검증 스크립트가 바이트를 다시 풀어 대조']),
    ('2', '훈련', '참가자 브라우저', False, ['링크로 접속, 지갑 불필요', '14건에 승인·거부 선택', '정답과 이유를 바로 확인']),
    ('3', '결과 제출', 'Solana devnet', True, ['다 풀면 결과 코드를 Memo 거래로 자동 전송', '수수료는 수집용 키가 부담', '제출 기록이 체인에 공개']),
    ('4', '채점', 'SignDrill 프로그램', True, ['정답표 해시 등록', '응답 기록', '정답표 공개 → 대조 → 동시 놓침 계산·저장']),
    ('5', '성적표', '관리자 브라우저', False, ['훈련 계정을 devnet에서 직접 읽어 표시', '제출 현황 화면에서 실시간 집계']),
]
bw, gap = 226, 32
for i, (n, h, where, onchain, items) in enumerate(flow):
    x = 92 + i * (bw + gap)
    box(s, x, 250, bw, 120, fill=BLUE if onchain else TINT)
    c = WHITE if onchain else INK
    text(s, x, 262, bw, 30, where, size=14, color=WHITE if onchain else GRAY, align=PP_ALIGN.CENTER)
    text(s, x, 292, bw, 60, f'{n}. {h}', size=26, color=WHITE if onchain else BLUE, font='Pretendard Bold', align=PP_ALIGN.CENTER)
    if i < 4:
        a = s.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, Pt(x + bw + 4), Pt(298), Pt(gap - 8), Pt(24))
        a.fill.solid(); a.fill.fore_color.rgb = BLUE; a.line.fill.background(); a.shadow.inherit = False
    bullets(s, x, 392, bw, 220, items, size=15, after=8)
box(s, 92, 630, 1257, 80, fill=TINT)
text(s, 122, 630, 1200, 80, [[BL('파란 칸'), ('이 솔라나에서 실행되는 부분입니다. 서버와 데이터베이스는 없습니다. 웹은 정적 페이지이고, 결과 저장과 채점은 devnet의 거래와 프로그램 계정이 맡습니다.', {})]], size=18, anchor=MSO_ANCHOR.MIDDLE)

# 9. 시범 측정
s = nxt(); header(s, 'Traction', '측정 결과', pg())
lead(s, [('연구원 50명: 5명씩 묶은 10개 팀이 악성 8건 중 ', {}), BL('평균 4.6건'), ('을 동시에 놓쳤습니다', {})])
stats = [('4.6 / 8', '팀 평균 동시 놓침', '10개 팀 · 임계 2명'), ('37%', '악성 요청 승인', '400회 중 147회'), ('37%', '정상 요청 거부', '300회 중 112회')]
for i, (n, h, d) in enumerate(stats):
    x = 92 + i * 215
    box(s, x, 250, 200, 200, fill=BLUE if i == 0 else TINT)
    c = WHITE if i == 0 else BLUE
    text(s, x, 268, 200, 80, n, size=44 if i == 0 else 50, color=c, font='Poppins Bold', align=PP_ALIGN.CENTER)
    text(s, x, 352, 200, 80, [[(h, {'font': 'Pretendard Bold', 'size': 19})], [(d, {'size': 15})]], color=WHITE if i == 0 else INK, align=PP_ALIGN.CENTER, after=2)
bullets(s, 92, 480, 630, 230, [
    '팀별 동시 놓침은 2건에서 8건까지였습니다. 한 건도 안 뚫린 팀은 없습니다.',
    '악성 승인율은 요약만 본 25명이 46%, 명령 전체를 본 25명이 28%입니다.',
    '가장 많이 승인된 악성 유형은 끼워 넣은 추가 명령(50명 중 31명)과 닮은 주소 수취인(24명)입니다.',
    '10개 팀 결과는 모두 devnet 훈련 계정에 기록돼 있습니다.',
], size=18, after=8)
box(s, 760, 250, 589, 460, fill=TINT)
pill(s, 788, 276, 190, '이 수치를 읽는 법')
bullets(s, 788, 334, 535, 370, [
    '참가자는 연구원 50명입니다. 실제 멀티시그 서명자가 아닙니다.',
    '한 기기에서 차례로 풀었고, 제출 간격의 중앙값은 55초입니다. 14건을 꼼꼼히 읽기에는 짧은 시간입니다.',
    '앞 25명이 요약, 뒤 25명이 명령 전체를 봤습니다. 무작위 배정이 아니어서 두 방식의 차이를 표시 방식의 효과라고 단정할 수 없습니다.',
    '팀은 제출 순서대로 5명씩 묶은 가상의 팀입니다.',
], size=18, after=10)

# 10. 대상과 사업 모델
s = nxt(); header(s, 'Market', '대상과 사업 모델', pg())
lead(s, [('금고를 ', {}), BL('여러 명이 지키는 팀'), ('이면 모두 대상입니다', {})])
cols = [
    ('대상', ['프로토콜 보안위원회', 'DAO·재단 금고 운영팀', '수탁 사업자']),
    ('제공 가치', ['팀의 서명 판단력을 숫자로 확인', '취약한 악성 유형을 유형별로 파악', '감사 보고서에 사람 쪽 지표 추가']),
    ('제공 방식', ['팀 단위 구독: 분기별 훈련과 성적 보고서', '감사 업체·멀티시그 서비스와 제휴해 감사 뒤 단계로 제공']),
]
for i, (h, items) in enumerate(cols):
    x = 92 + i * 425
    box(s, x, 255, 405, 330, fill=TINT)
    pill(s, x + 28, 280, 140, h)
    bullets(s, x + 28, 340, 350, 230, items, size=22, after=16)
box(s, 92, 615, 1257, 80, fill=BLUE)
text(s, 122, 615, 1200, 80, '아직 접촉한 고객은 없습니다. 위 대상과 수익 모델은 검증 전 가정입니다.', size=20, color=WHITE, font='Pretendard Bold', anchor=MSO_ANCHOR.MIDDLE)

# 11. 한계와 다음 단계
s = nxt(); header(s, 'Limits & Next', '한계와 다음 단계', pg())
lead(s, [('지금 ', {}), BL('되는 것과 안 되는 것'), ('을 구분해 말씀드립니다', {})])
box(s, 92, 250, 610, 380, fill=TINT)
pill(s, 120, 276, 110, '한계')
bullets(s, 120, 334, 555, 290, [
    '응답은 관리자가 모아서 기록합니다. 체인이 보증하는 것은 정답표가 바뀌지 않았다는 것과 집계 계산까지입니다.',
    '훈련 점수가 실제 상황의 판단을 예측하는지는 검증하지 못했습니다.',
    '특정 지갑이나 멀티시그 서비스의 화면을 재현한 것이 아닙니다.',
    '유형은 14개로 고정이고 유형마다 변형 문제가 3개씩입니다. 프로그램은 감사를 받지 않았으며 devnet에만 있습니다.',
], size=19, after=12)
box(s, 739, 250, 610, 380, fill=TINT)
pill(s, 767, 276, 130, '다음 단계')
bullets(s, 767, 334, 555, 290, [
    '서명자가 자기 지갑으로 응답을 직접 서명해 제출',
    '문제 생성기: 반복 훈련을 위해 매번 다른 거래를 출제',
    '실제 운영 중인 멀티시그 팀과 시범 운영',
    'Squads 등 실제 서명 화면에 가까운 출제 방식',
], size=19, after=12)
box(s, 92, 655, 1257, 70, fill=BLUE)
text(s, 122, 655, 1200, 70, [[('signdrill.vercel.app', {'font': 'Poppins SemiBold'}), ('     ·     ', {}), ('github.com/Jieuny1208/signdrill', {'font': 'Poppins SemiBold'}), ('     ·     팀 부기온앤온', {'font': 'Pretendard Bold'})]],
     size=20, color=WHITE, anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.CENTER)

# ---------- 쓰지 않는 테마 슬라이드 삭제 ----------
keep_ids = {id(slides[0])} | {id(x) for x in body}
sldIdLst = prs.slides._sldIdLst
for sld, sldId in list(zip(slides, list(sldIdLst))):
    if id(sld) not in keep_ids:
        prs.part.drop_rel(sldId.rId); sldIdLst.remove(sldId)

prs.save(OUT)
print('saved', OUT, len(prs.slides))
