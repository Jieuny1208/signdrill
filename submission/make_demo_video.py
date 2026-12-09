# 데모 영상(자막 + 음성)을 만든다.
#
#   python make_demo_video.py <작업 폴더>
#
# 작업 폴더에 필요한 것
#   raw/*.png   scripts로 캡처한 실제 화면 (가로 1920)
#   deck/sNN.png  발표자료 슬라이드 이미지 (1440x810)
#   lib/        edge-tts 설치 위치 (pip install --target)
# 음성: edge-tts ko-KR-SunHiNeural, 기본 속도. 자막 한 문장마다 음성 한 개를 만들어 길이를 맞춘다.
import asyncio, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

WORK = sys.argv[1]
sys.path.insert(0, os.path.join(WORK, 'lib'))
import edge_tts
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'SignDrill_데모영상.mp4')
VOICE, RATE = 'ko-KR-SunHiNeural', '+0%'
FONT = os.path.join(os.environ['LOCALAPPDATA'], 'Microsoft', 'Windows', 'Fonts', 'Pretendard-Medium.ttf')
W, H, BAR = 1920, 1080, 150          # 아래 150px는 자막 띠
BG, BAR_BG = (249, 250, 253), (20, 28, 60)

# (화면, 자막, 읽을 문장) — 화면이 ('raw', 이름, y) 이면 캡처의 y 위치부터, ('deck', 번호) 이면 슬라이드
S = [
    (('card', '멀티시그 서명자를 위한 서명 모의훈련', '데모 영상  ·  팀 부기온앤온  ·  Busan Blockchain Hackathon 2026'), '안녕하세요, 팀 부기온앤온입니다. SignDrill 데모를 시작하겠습니다.',
     '안녕하세요, 팀 부기온앤온입니다. 사인드릴 데모를 시작하겠습니다.'),
    (('raw', 'home', 0), 'SignDrill은 블록체인 팀 금고의 결재자들이 사기 요청에 함께 속는지 확인하는 모의훈련입니다.',
     '사인드릴은 블록체인 팀 금고의 결재자들이, 사기 요청에 함께 속는지 확인하는 모의훈련입니다.'),
    (('raw', 'home', 300), '팀 금고는 5명 중 2명이 승인해야 돈이 나갑니다. 두 명이 같은 사기 요청에 속으면 금고가 뚫립니다.',
     '팀 금고는 다섯 명 중 두 명이 승인해야 돈이 나갑니다. 두 명이 같은 사기 요청에 속으면 금고가 뚫립니다.'),
    (('raw', 'home', 640), '이름을 넣고 훈련을 시작하면 서명 요청 14건이 무작위 순서로 나옵니다.',
     '이름을 넣고 훈련을 시작하면, 서명 요청 열네 건이 무작위 순서로 나옵니다.'),
    (('raw', 'q_n1', 0), '첫 번째는 정상 요청입니다. 동료가 운영비 송금을 부탁했고, 실제 솔라나 거래의 명령이 그대로 보입니다.', None),
    (('raw', 'q_n1', 330), '받는 주소를 팀 주소록과 대조한 뒤 승인을 누릅니다.', None),
    (('raw', 'r_n1', 0), '답을 고르면 정답과 이유, 근거 문서가 바로 나옵니다.', None),
    (('raw', 'q_m8s', 0), '다음은 사기 요청입니다. 요약만 보면 "제안 42번 승인"이라는 평범한 요청으로 보입니다.',
     '다음은 사기 요청입니다. 요약만 보면, 제안 사십이 번 승인이라는 평범한 요청으로 보입니다.'),
    (('raw', 'q_m8', 60), '명령 전체를 펼치면 다릅니다. 첫 번째 명령은 유효 기간이 없는 사전 서명이고, 두 번째는 Squads 제안 승인입니다.',
     '명령 전체를 펼치면 다릅니다. 첫 번째 명령은 유효 기간이 없는 사전 서명이고, 두 번째는 스쿼즈 제안 승인입니다.'),
    (('raw', 'r_m8', 700), '제안의 실제 내용은 프로그램 업그레이드 권한을 모르는 주소로 넘기는 것입니다. 2026년 4월 Drift 사고와 같은 구조입니다.',
     '제안의 실제 내용은, 프로그램 업그레이드 권한을 모르는 주소로 넘기는 것입니다. 이천이십육 년 사월 드리프트 사고와 같은 구조입니다.'),
    (('raw', 'r_m8', 60), '거부가 정답입니다. 14건을 다 풀면 결과가 Solana devnet에 자동으로 제출됩니다.',
     '거부가 정답입니다. 열네 건을 다 풀면, 결과가 솔라나 데브넷에 자동으로 제출됩니다.'),
    (('zoom', 'ex_memo', 320, 130, 1280), '제출된 거래를 Solana 탐색기에서 연 화면입니다. devnet에서 확정된 실제 거래입니다.',
     '제출된 거래를 솔라나 탐색기에서 연 화면입니다. 데브넷에서 확정된 실제 거래입니다.'),
    (('zoom', 'ex_memo', 0, 1195, 960), '거래 안에 결과 코드가 메모로 들어 있습니다. 참가자는 지갑이 필요 없고, 수수료는 수집용 키가 냅니다.',
     '거래 안에 결과 코드가 메모로 들어 있습니다. 참가자는 지갑이 필요 없고, 수수료는 수집용 키가 냅니다.'),
    (('raw', 'team', 820), '관리자는 팀 성적표를 봅니다. 사기 요청 하나에 두 명 이상이 승인한 횟수가 "동시 놓침"입니다. 이 예시 팀은 8건 중 3건이 뚫렸습니다.',
     '관리자는 팀 성적표를 봅니다. 사기 요청 하나에 두 명 이상이 승인한 횟수가 동시 놓침입니다. 이 예시 팀은 여덟 건 중 세 건이 뚫렸습니다.'),
    (('raw', 'team2', 580), '채점은 Solana devnet에 배포한 저희 프로그램이 합니다. 정답표는 해시로 먼저 올리고, 응답이 모인 뒤에 공개합니다.',
     '채점은 솔라나 데브넷에 배포한 저희 프로그램이 합니다. 정답표는 해시로 먼저 올리고, 응답이 모인 뒤에 공개합니다.'),
    (('zoom', 'ex_drill', 320, 235, 1280), '이 훈련 계정을 Solana 탐색기에서 연 화면입니다. 소유자는 저희 프로그램이고, 훈련 1회가 거래 7건으로 기록돼 있습니다.',
     '이 훈련 계정을 솔라나 탐색기에서 연 화면입니다. 소유자는 저희 프로그램이고, 훈련 한 번이 거래 일곱 건으로 기록돼 있습니다.'),
    (('zoom', 'ex_final', 960, 1215, 960), '마지막 거래의 프로그램 로그입니다. 서명자 5명, 임계 2명, 동시 놓침 3건을 체인이 직접 계산했습니다.',
     '마지막 거래의 프로그램 로그입니다. 서명자 다섯 명, 임계 두 명, 동시 놓침 세 건을 체인이 직접 계산했습니다.'),
    (('raw', 'team2', 580), '사이트의 수치는 이 계정에 저장된 값을 devnet에서 그대로 읽어 온 것입니다.',
     '사이트의 수치는, 이 계정에 저장된 값을 데브넷에서 그대로 읽어 온 것입니다.'),
    (('card', '멀티시그 서명자를 위한 서명 모의훈련', '감사합니다  ·  팀 부기온앤온'), 'SignDrill이었습니다. 감사합니다.', '사인드릴이었습니다. 감사합니다.'),
]


def frame(src, caption, path):
    canvas = Image.new('RGB', (W, H), BG)
    area_h = H - BAR
    if src[0] == 'card':                                   # 표지·마무리 화면
        fd = os.path.dirname(FONT)
        d0 = ImageDraw.Draw(canvas)
        d0.rectangle([0, 0, W, area_h], fill=(27, 67, 242))
        d0.ellipse([W - 620, -260, W + 260, 620], fill=(52, 92, 250))
        d0.ellipse([W - 380, area_h - 300, W + 120, area_h + 200], fill=(40, 80, 246))
        d0.rectangle([150, 250, 162, 430], fill=(255, 255, 255))
        d0.text((200, 215), 'SignDrill', font=ImageFont.truetype(os.path.join(fd, 'Poppins-Bold.ttf'), 190), fill=(255, 255, 255))
        d0.text((204, 470), src[1], font=ImageFont.truetype(os.path.join(fd, 'Pretendard-SemiBold.ttf'), 58), fill=(255, 255, 255))
        d0.text((204, 570), src[2], font=ImageFont.truetype(os.path.join(fd, 'Pretendard-Regular.ttf'), 36), fill=(214, 224, 255))
        d0.rounded_rectangle([204, 700, 204 + 330, 772], radius=36, fill=(255, 255, 255))
        d0.text((204 + 165, 736), 'Solana devnet', font=ImageFont.truetype(os.path.join(fd, 'Poppins-SemiBold.ttf'), 32), fill=(27, 67, 242), anchor='mm')
        d0.text((204 + 370, 736), 'signdrill.vercel.app', font=ImageFont.truetype(os.path.join(fd, 'Poppins-Medium.ttf'), 32), fill=(255, 255, 255), anchor='lm')
    elif src[0] == 'deck':
        im = Image.open(os.path.join(WORK, 'deck', f's{src[1]:02d}.png')).convert('RGB')
        w = int(im.width * area_h / im.height)
        canvas.paste(im.resize((w, area_h), Image.LANCZOS), ((W - w) // 2, 0))
    elif src[0] in ('full', 'zoom'):                        # 탐색기 화면: 전체 폭, 또는 (x, y, 폭)을 잘라 확대
        im = Image.open(os.path.join(WORK, 'raw', src[1] + '.png')).convert('RGB')
        x, y, cw = (0, src[2], im.width) if src[0] == 'full' else src[2:5]
        ch = int(cw * area_h / W)
        canvas.paste(im.crop((x, y, x + cw, y + ch)).resize((W, area_h), Image.LANCZOS), (0, 0))
    else:
        im = Image.open(os.path.join(WORK, 'raw', src[1] + '.png')).convert('RGB')
        cw, ch = 1440, int(1440 * area_h / W)          # 가운데 1440px 폭을 잘라 확대
        y = min(src[2], max(0, im.height - ch))
        canvas.paste(im.crop((240, y, 240 + cw, y + ch)).resize((W, area_h), Image.LANCZOS), (0, 0))
    d = ImageDraw.Draw(canvas)
    d.rectangle([0, area_h, W, H], fill=BAR_BG)
    font = ImageFont.truetype(FONT, 40)
    lines, cur = [], ''
    for word in caption.split(' '):
        t = (cur + ' ' + word).strip()
        if d.textlength(t, font=font) > W - 240 and cur: lines.append(cur); cur = word
        else: cur = t
    lines.append(cur)
    lh = 54
    y0 = area_h + (BAR - lh * len(lines)) // 2
    for i, ln in enumerate(lines):
        d.text(((W - d.textlength(ln, font=font)) // 2, y0 + i * lh), ln, font=font, fill=(255, 255, 255))
    canvas.save(path)


async def tts(text, path):
    await edge_tts.Communicate(text, VOICE, rate=RATE).save(path)


def main():
    clips = os.path.join(WORK, 'clips'); os.makedirs(clips, exist_ok=True)
    listing = []
    for i, (src, cap, say) in enumerate(S):
        png, mp3, mp4 = (os.path.join(clips, f'{i:02d}.{e}') for e in ('png', 'mp3', 'mp4'))
        frame(src, cap, png)
        asyncio.run(tts(say or cap, mp3))
        subprocess.run([FF, '-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-i', png, '-i', mp3,
                        '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-r', '30',
                        '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2',
                        '-af', 'adelay=250:all=1,apad=pad_dur=0.45', '-shortest', mp4], check=True)
        listing.append(f"file '{mp4.replace(os.sep, '/')}'")
    lst = os.path.join(clips, 'list.txt')
    open(lst, 'w', encoding='utf8').write('\n'.join(listing))
    subprocess.run([FF, '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', OUT], check=True)
    r = subprocess.run([FF, '-i', OUT], capture_output=True, text=True, encoding='utf8', errors='ignore')
    dur = [l for l in r.stderr.splitlines() if 'Duration' in l]
    print('saved', os.path.getsize(OUT), dur[0].strip() if dur else '')


main()
