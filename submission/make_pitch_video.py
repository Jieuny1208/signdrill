# 피칭 영상(장표 + 음성)을 만든다. 대본은 피칭_대본.md와 같은 내용이다.
#
#   python make_pitch_video.py <작업 폴더>
#
# 작업 폴더에 필요한 것
#   deck/sNN.png  발표자료 슬라이드 이미지 (16:9)
#   lib/          edge-tts 설치 위치 (pip install --target)
# 음성: edge-tts ko-KR-SunHiNeural, 시연 영상과 같은 목소리, 속도만 12% 빠르게.
import asyncio, os, subprocess, sys
from PIL import Image

WORK = sys.argv[1]
sys.path.insert(0, os.path.join(WORK, 'lib'))
import edge_tts
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'SignDrill_피칭영상.mp4')
VOICE, RATE = 'ko-KR-SunHiNeural', '+12%'   # 3분에 맞추려고 시연 영상보다 조금 빠르게
W, H = 1920, 1080

# (슬라이드 번호, 읽을 문장) — 읽는 표기는 발음에 맞춰 적는다.
S = [
    (1, '안녕하세요, 팀 부기온앤온입니다. 저희가 만든 것은 사인드릴, 블록체인 금고 결재자를 위한 모의훈련입니다.'),
    (2, '회사는 직원에게 가짜 피싱 메일을 보내서, 몇 명이 누르는지 셉니다. 사인드릴은 같은 훈련을 블록체인 금고의 결재 요청으로 합니다.'),
    (3, '블록체인의 큰돈은 여러 명이 함께 지킵니다. 예를 들어 다섯 명 중 두 명이 승인해야 돈이 나갑니다. 한 명이 속아도 버티지만, 두 명이 같은 요청에 속으면 뚫립니다.'),
    (4, '올해 사월 드리프트에서 약 이억 팔천만 달러가 빠져나갔습니다. 프로그램 오류가 아니었습니다. 결재자 다섯 명 중 두 명이 속아서 승인해 준 것이 원인이었습니다.'),
    (5, '드리프트만이 아닙니다. 와지르엑스, 래디언트, 바이비트까지, 큰 사고는 반복해서 결재자가 속는 지점에서 났습니다. 그런데 결재자가 실제로 걸러 내는지 미리 시험해 보는 절차는 없습니다.'),
    (6, '서명 내용을 풀어서 보여 주는 도구는 이미 있습니다. 저희는 보여 줬을 때 사람이 걸러 내는지를 잽니다. 그것도 한 명이 아니라 팀 단위로 잽니다.'),
    (7, '진짜 요청과 사기 요청을 섞어서 내고, 결재자는 승인이나 거부를 고릅니다. 핵심 지표는 동시 놓침입니다. 사기 요청 하나에 필요한 인원수만큼 함께 승인한 횟수, 즉 실제였다면 금고가 털렸을 횟수입니다.'),
    (8, '문제는 전부 실제 솔라나 거래 형식입니다. 요약만 보면 평범한 요청이지만, 펼쳐 보면 드리프트 사고와 같은 구조가 들어 있습니다.'),
    (9, '관리자는 팀 성적표에서, 어떤 요청에 몇 명이 속았는지 봅니다.'),
    (10, '사기 요청은 여덟 종으로, 모두 솔라나 고유의 유형입니다. 정상 요청도 섞어서, 무조건 거부하면 틀리게 만들었습니다.'),
    (11, '채점은 데브넷에 배포한 저희 프로그램이 합니다. 정답표는 해시로 먼저 올리고, 응답이 모인 뒤에 공개합니다.'),
    (12, '그래서 훈련 중에 정답을 볼 수 없고, 끝난 뒤에 성적을 고칠 수도 없습니다.'),
    (13, '실제 사람에게도 돌려 봤습니다. 연구원 쉰 명을 다섯 명씩 열 팀으로 묶었더니, 사기 요청 여덟 건 중 평균 사 점 육 건에 두 명 이상이 승인했습니다. 실제 서명자가 아니고 빠르게 푼 결과라는 한계는 있습니다.'),
    (14, '대상은 금고를 여러 명이 지키는 모든 팀입니다.'),
    (15, '한계도 있습니다. 응답은 관리자가 모아서 올리고, 특정 지갑의 화면을 그대로 재현한 것은 아닙니다. 다음 단계는 실제 운영 팀과의 시범 운영입니다.'),
    (1, '멀티시그의 보안은 결국 결재하는 사람에게 달려 있습니다. 사인드릴은 그 사람을 잽니다. 감사합니다.'),
]


async def tts(text, path):
    await edge_tts.Communicate(text, VOICE, rate=RATE).save(path)


def main():
    clips = os.path.join(WORK, 'pitch'); os.makedirs(clips, exist_ok=True)
    listing = []
    for i, (n, say) in enumerate(S):
        png, mp3, mp4 = (os.path.join(clips, f'{i:02d}.{e}') for e in ('png', 'mp3', 'mp4'))
        Image.open(os.path.join(WORK, 'deck', f's{n:02d}.png')).convert('RGB').resize((W, H), Image.LANCZOS).save(png)
        asyncio.run(tts(say, mp3))
        subprocess.run([FF, '-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-i', png, '-i', mp3,
                        '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-r', '30',
                        '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2',
                        '-af', 'adelay=300:all=1,apad=pad_dur=0.5', '-shortest', mp4], check=True)
        listing.append(f"file '{mp4.replace(os.sep, '/')}'")
    lst = os.path.join(clips, 'list.txt')
    open(lst, 'w', encoding='utf8').write('\n'.join(listing))
    subprocess.run([FF, '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', OUT], check=True)
    r = subprocess.run([FF, '-i', OUT], capture_output=True, text=True, encoding='utf8', errors='ignore')
    dur = [l for l in r.stderr.splitlines() if 'Duration' in l]
    print('saved', os.path.getsize(OUT), dur[0].strip() if dur else '')


main()
