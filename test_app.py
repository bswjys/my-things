#!/usr/bin/env python3
"""내 물건 · 구매·보증 관리 PWA · 자동 검증

    LD_LIBRARY_PATH=/workspace/.browserlibs/lib python3 test_app.py

검증 항목
  · PWA 자원(manifest·sw·아이콘)과 첫 화면, 예시 없이 빈 목록 안내
  · 상단 요약 카드 접기/펼치기 · 접힘 상태 localStorage 기억
  · 입력 순서(날짜 → 구분 → 가격/렌탈료 → 품목 → 보증 → 보증기간 → 산 곳 → 사진·메모)
  · 구매 등록 · 렌탈 등록(약정 36/60개월 직접 입력) · 만료일 D-day 자동 계산
  · 영수증 사진 canvas 900px 이하 JPEG 압축 · 2장 제한 · 눌러서 크게 보기
  · 요약(건수·총 구매금액·월 렌탈료) · 30일 임박 알림 · 카테고리/구매·렌탈 필터 · 검색
  · 산 지 N년 N개월 · 무상 A/S D-day·만료됨·보증 없음 배지
  · 상세 · 수정(사진 유지) · 삭제(확인 창)
  · JSON 백업 내려받기 / 복원(사진 포함) · ⋯ 메뉴 전체 비우기(예시 데이터 정리)
  · 390 / 1280 가로 넘침 0 · 외부 전송 0 · 콘솔 오류 0
  · 스크린샷 downloads/my_things/01~04_v3_home_390
"""
import asyncio
import base64
import calendar
import io
import json
import os
import socket
import sys
import threading
from datetime import date, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from PIL import Image, ImageDraw
from playwright.async_api import async_playwright

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(BASE))
SHOTS = os.path.join(ROOT, "downloads", "my_things")
FIX = os.path.join(BASE, ".dev", "fixtures")
TODAY = date.today()

PASS, FAIL, WARN, ERRORS, EXTERNAL = [], [], [], [], []


def check(name, cond, detail=""):
    if cond:
        PASS.append(name)
        print(f"  ✓ {name}")
    else:
        FAIL.append(f"{name} — {detail}")
        print(f"  ✗ {name} — {detail}")


def warn(name, detail=""):
    WARN.append(f"{name} — {detail}")
    print(f"  ! {name} — {detail}")


# ── 날짜 (app.js 와 같은 방식) ──────────────────────────
def add_months(d, n):
    y = d.year + (d.month - 1 + n) // 12
    m = (d.month - 1 + n) % 12 + 1
    last = calendar.monthrange(y, m)[1]
    return date(y, m, min(d.day, last))


def days_until(d):
    return (d - TODAY).days


def full_date(d):
    return f"{d.year}년 {d.month}월 {d.day}일"


def pretty(d):
    return f"{d.year}. {d.month}. {d.day}."


def won(n):
    return f"{n:,}원"


# ── 테스트 사진 ─────────────────────────
def data_url_of(path):
    with open(path, "rb") as fh:
        return "data:image/jpeg;base64," + base64.b64encode(fh.read()).decode()


def make_receipt(path):
    W, H = 760, 1000
    img = Image.new("RGB", (W, H), "#FBFAF7")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 150], fill="#1B64DA")
    from PIL import ImageFont
    kr = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.otf"

    def font(size):
        try:
            return ImageFont.truetype(kr, size)
        except Exception:
            try:
                return ImageFont.load_default(size=size)
            except Exception:
                return ImageFont.load_default()

    big, mid, small = font(46), font(27), font(23)
    d.text((44, 40), "SAMSUNG STORE", fill="white", font=big)
    d.text((44, 100), "영수증 · RECEIPT", fill="#CFE2FF", font=mid)
    rows = [
        ("냉장고 4도어", "1,890,000"),
        ("설치비", "0"),
        ("배송비", "0"),
        ("합계", "1,890,000"),
    ]
    y = 210
    for label, price in rows:
        d.text((52, y), label, fill="#333333", font=mid)
        d.text((W - 250, y), price, fill="#333333", font=mid)
        y += 62
    d.line([52, y + 6, W - 52, y + 6], fill="#CCCCCC", width=3)
    y += 52
    d.text((52, y), "구매일 2024-03-02", fill="#555555", font=small)
    d.text((52, y + 44), "모델명 RF60A91D2AP", fill="#555555", font=small)
    d.text((52, y + 88), "시리얼 A1B2-C3D4-E5F6", fill="#555555", font=small)
    d.rectangle([52, y + 150, W - 52, y + 330], outline="#DDDDDD", width=3)
    for i in range(22):
        x = 62 + i * 28
        h = 40 + (i * 37) % 120
        d.rectangle([x, y + 300 - h, x + 16, y + 300], fill="#222222")
    img.save(path, "JPEG", quality=80)
    return path


def make_photo(path, w=1800, h=1350):
    img = Image.new("RGB", (w, h), "#EAF2FE")
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=(int(60 + 120 * t), int(120 + 60 * t), 240))
    d.rectangle([w * 0.12, h * 0.18, w * 0.88, h * 0.72], fill="#FFFFFF", outline="#1B64DA", width=14)
    for i in range(9):
        d.line([(w * 0.18, h * (0.26 + i * 0.05)), (w * (0.5 + (i % 3) * 0.1), h * (0.26 + i * 0.05))], fill="#4E5968", width=9)
    d.ellipse([w * 0.6, h * 0.62, w * 0.82, h * 0.84], fill="#3182F6")
    # 실제 사진처럼 고운 입자(노이즈)를 더해 JPEG 압축 효과를 확인할 수 있게 한다
    grain = Image.effect_noise((w, h), 26).convert("RGB")
    img = Image.blend(img, grain, 0.16)
    img.save(path, "PNG")
    return path


# ── 서버 ─────────────────────────
class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def start_server():
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    handler = lambda *a, **kw: QuietHandler(*a, directory=BASE, **kw)
    srv = ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


# ── 시드 데이터 ─────────────────────────
FRIDGE_DATE = add_months(TODAY, -28)
FRIDGE_END = add_months(FRIDGE_DATE, 24)
CLEANER_DATE = add_months(TODAY, -30)
CLEANER_END = add_months(CLEANER_DATE, 36)
MAC_DATE = add_months(TODAY, -2)
MAC_END = add_months(MAC_DATE, 12)
WATCH_DATE = TODAY - timedelta(days=355)
WATCH_END = add_months(WATCH_DATE, 12)
MICRO_DATE = add_months(TODAY, -7)


def build_seed(receipt_url):
    return [
        dict(id="seed-fridge", name="냉장고", kind="buy", category="appliance",
             date=FRIDGE_DATE.isoformat(), price=1890000, monthly=0, months=0,
             warranty=True, warrantyMonths=24, store="삼성스토어",
             memo="4도어 · 설치일 3월 5일", photos=[receipt_url], createdAt=5, updatedAt=5),
        dict(id="seed-cleaner", name="정수기", kind="rent", category="living",
             date=CLEANER_DATE.isoformat(), price=0, monthly=29900, months=36,
             warranty=False, warrantyMonths=0, store="코웨이",
             memo="36개월 약정 · 방문 관리", photos=[], createdAt=4, updatedAt=4),
        dict(id="seed-mac", name="맥북 에어", kind="buy", category="it",
             date=MAC_DATE.isoformat(), price=1590000, monthly=0, months=0,
             warranty=True, warrantyMonths=12, store="쿠팡",
             memo="국내 정품", photos=[], createdAt=3, updatedAt=3),
        dict(id="seed-watch", name="워치", kind="buy", category="it",
             date=WATCH_DATE.isoformat(), price=420000, monthly=0, months=0,
             warranty=True, warrantyMonths=12, store="네이버",
             memo="", photos=[], createdAt=2, updatedAt=2),
        dict(id="seed-micro", name="전자레인지", kind="buy", category="living",
             date=MICRO_DATE.isoformat(), price=129000, monthly=0, months=0,
             warranty=False, warrantyMonths=0, store="쿠팡",
             memo="", photos=[], createdAt=1, updatedAt=1),
    ]


async def new_page(browser, width=390, height=844, seed=None):
    ctx = await browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2,
        accept_downloads=True,
        locale="ko-KR",
    )
    page = await ctx.new_page()
    page.on("console", lambda m: ERRORS.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: ERRORS.append(f"[pageerror] {e}"))
    page.on("request", lambda r: EXTERNAL.append(r.url) if r.url.startswith("http") and "127.0.0.1" not in r.url else None)
    if seed is not None:
        payload = json.dumps({"version": 1, "items": seed})
        await page.add_init_script(
            "localStorage.setItem('mythings.v1', " + json.dumps(payload) + ");"
        )
    else:
        await page.add_init_script("try { localStorage.clear(); } catch (e) {}")
    return ctx, page


async def goto(page, port):
    await page.goto(f"http://127.0.0.1:{port}/index.html", wait_until="networkidle")
    await page.wait_for_function("document.documentElement.dataset.ready === '1'")


async def open_detail(page, item_id):
    await page.click(f'[data-open="{item_id}"]')
    await page.wait_for_selector("#detailWrap:not([hidden])")
    await page.wait_for_timeout(150)


async def form_open(page):
    await page.click("#addBtn")
    await page.wait_for_selector("#addWrap:not([hidden])")
    await page.wait_for_timeout(220)


async def run():
    os.makedirs(SHOTS, exist_ok=True)
    os.makedirs(FIX, exist_ok=True)
    receipt_path = make_receipt(os.path.join(FIX, "receipt.jpg"))
    photo_path = make_photo(os.path.join(FIX, "photo.png"))
    receipt_url = data_url_of(receipt_path)
    SEED = build_seed(receipt_url)

    srv, port = start_server()
    print(f"· 검증 서버 http://127.0.0.1:{port}")

    async with async_playwright() as p:
        browser = await p.chromium.launch()

        # ─────────────────────────────────────────────
        print("\n[1] 첫 화면 · PWA 자원")
        ctx0, page0 = await new_page(browser)
        await goto(page0, port)
        check("앱 제목", "내 물건" in (await page0.title()))
        check("브랜드 제목", (await page0.inner_text(".brand-title")) == "내 물건")
        check("빈 목록 안내", await page0.is_visible("#emptyState"))
        check("빈 목록 문구", "아직 등록한 물건이 없어요" in (await page0.inner_text("#emptyTitle")))
        check("처음엔 요약 0개", (await page0.inner_text("#sumCount")) == "0")
        check("임박 알림은 숨김", await page0.is_hidden("#alertCard"))
        check("예시 채우기 버튼 없음", await page0.locator("#exampleBtn").count() == 0)
        check("빈 상태 ＋ 물건 추가 안내", "＋ 물건 추가" in (await page0.inner_text("#emptyDesc")),
              await page0.inner_text("#emptyDesc"))
        check("빈 상태에 버튼 없이 깔끔", await page0.locator("#emptyState .btn").count() == 0)
        check("첫 실행은 빈 목록", await page0.locator(".item").count() == 0)
        check("첫 실행에 예시 저장 안 함", await page0.evaluate(
            "() => (localStorage.getItem('mythings.v1') ? JSON.parse(localStorage.getItem('mythings.v1')).items.length : 0)") == 0)
        check("목록에 예시 품목 없음", "맥북" not in (await page0.inner_text("#itemList")))
        check("요약 카드 기본 펼침", await page0.is_visible("#summaryBody"))
        check("요약 카드 aria-expanded=true", (await page0.get_attribute("#summaryToggle", "aria-expanded")) == "true")
        check("접힘 요약은 숨김", await page0.is_hidden("#sumBrief"))
        check("하단 추가 버튼", await page0.is_visible("#addBtn"))

        manifest = await page0.evaluate("fetch('./manifest.webmanifest').then(r => r.json())")
        check("manifest 이름", manifest.get("short_name") == "내 물건", str(manifest.get("short_name")))
        check("manifest 아이콘 3종", len(manifest.get("icons", [])) == 3)
        check("manifest 테마", manifest.get("theme_color") == "#F2F4F6")
        sw = await page0.evaluate("fetch('./sw.js').then(r => r.text())")
        check("sw 캐시 이름 my-things-v3", "my-things-v3" in sw)
        html = await page0.evaluate("fetch('./index.html').then(r => r.text())")
        check("index ?v=3", "styles.css?v=3" in html and "app.js?v=3" in html)
        check("아이폰 화면 고정 유지(viewport)", "user-scalable=no" in html and "viewport-fit=cover" in html)
        css = await page0.evaluate("fetch('./styles.css').then(r => r.text())")
        check("아이폰 화면 고정 유지(css)", "overflow-x: hidden" in css and "touch-action: manipulation" in css
              and "font-size: max(16px, 1em)" in css)
        for asset in ["icon.svg", "icon-192.png", "icon-512.png", "icon-maskable-512.png",
                      "apple-touch-icon.png", "manifest.webmanifest"]:
            ok = await page0.evaluate(f"fetch('./{asset}').then(r => r.ok)")
            check(f"{asset} 제공", ok)
        with Image.open(os.path.join(BASE, "icon-512.png")) as im:
            check("icon-512 512×512", im.size == (512, 512), str(im.size))
            core = im.convert("L").crop((150, 140, 400, 420))
            light = sum(1 for px in core.tobytes() if px > 235)
            check("icon-512에 흰 박스 그림", light > 800, f"{light}px")
        app_src = open(os.path.join(BASE, "app.js"), encoding="utf-8").read()
        check("실시간 공유 코드 없음", "firebase" not in app_src.lower() and "websocket" not in app_src.lower())
        check("저장 키 mythings.v1", "mythings.v1" in app_src)
        check("예시 자동 채움 코드 없음", "seedExample" not in app_src and "exampleBtn" not in app_src)

        await page0.screenshot(path=os.path.join(SHOTS, "06_v3_empty_390.png"))
        check("06_v3_empty_390.png", os.path.getsize(os.path.join(SHOTS, "06_v3_empty_390.png")) > 20000)

        # 0개일 때도 접힘 요약은 '0개'
        await page0.click("#summaryToggle")
        await page0.wait_for_timeout(250)
        check("0개 접힘: 본문 숨김", await page0.is_hidden("#summaryBody"))
        check("0개 접힘: '0개' 요약", (await page0.inner_text("#sumBrief")) == "0개",
              await page0.inner_text("#sumBrief"))
        await page0.click("#summaryToggle")
        await page0.wait_for_timeout(200)
        check("다시 누르면 펼침", await page0.is_visible("#summaryBody"))
        await ctx0.close()

        # ─────────────────────────────────────────────
        print("\n[1b] 요약 카드 접기·펼치기 · 접힘 기억")
        ctxS, pageS = await new_page(browser, seed=SEED)
        await goto(pageS, port)
        await pageS.wait_for_timeout(250)
        expanded_h = await pageS.evaluate("document.getElementById('summaryCard').getBoundingClientRect().height")
        check("접기 전 본문 보임", await pageS.is_visible("#summaryBody"))
        check("접기 전 캡션 보임", await pageS.is_visible("#sumCaption") and "구매 4 · 렌탈 1" == (await pageS.inner_text("#sumCaption")))
        check("접기 전 접힘 요약 숨김", await pageS.is_hidden("#sumBrief"))
        await pageS.click("#summaryToggle")
        await pageS.wait_for_timeout(300)
        collapsed_h = await pageS.evaluate("document.getElementById('summaryCard').getBoundingClientRect().height")
        check("헤더 누르면 접힘", await pageS.is_hidden("#summaryBody"))
        check("접힘: '등록한 물건' 제목 보임", await pageS.is_visible(".summary-label"))
        check("접힘: '5개' 요약 보임", (await pageS.inner_text("#sumBrief")) == "5개", await pageS.inner_text("#sumBrief"))
        check("접힘: 구매·렌탈 캡션 숨김", await pageS.is_hidden("#sumCaption"))
        check("접힘: 화살표 아이콘 보임", await pageS.is_visible(".summary-arrow"))
        check("접힘: aria-expanded=false", (await pageS.get_attribute("#summaryToggle", "aria-expanded")) == "false")
        check("접힘: 카드 높이 줄어듦", collapsed_h < expanded_h - 40, f"{expanded_h} → {collapsed_h}")
        overflow = await pageS.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("390 접힘 가로 넘침 0", overflow <= 1, f"{overflow}px")
        ui_saved = await pageS.evaluate("() => JSON.parse(localStorage.getItem('mythings.ui') || 'null')")
        check("접힘 상태 localStorage 저장", bool(ui_saved) and ui_saved.get("summaryCollapsed") is True, str(ui_saved))
        await pageS.screenshot(path=os.path.join(SHOTS, "05_v3_collapsed_390.png"))
        check("05_v3_collapsed_390.png", os.path.getsize(os.path.join(SHOTS, "05_v3_collapsed_390.png")) > 20000)

        await pageS.reload(wait_until="networkidle")
        await pageS.wait_for_function("document.documentElement.dataset.ready === '1'")
        await pageS.wait_for_timeout(200)
        check("다시 열어도 접힘 유지", await pageS.is_hidden("#summaryBody"))
        check("다시 열어도 '5개' 요약", (await pageS.inner_text("#sumBrief")) == "5개")
        check("다시 열어도 aria-expanded=false", (await pageS.get_attribute("#summaryToggle", "aria-expanded")) == "false")
        check("다시 열어도 목록은 5개", await pageS.locator(".item").count() == 5)

        await pageS.click("#summaryToggle")
        await pageS.wait_for_timeout(300)
        check("다시 누르면 펼쳐짐", await pageS.is_visible("#summaryBody"))
        check("펼치면 개수·금액 보임", (await pageS.inner_text("#sumCount")) == "5"
              and (await pageS.inner_text("#sumBuy")) == won(1890000 + 1590000 + 420000 + 129000))
        check("펼치면 캡션 다시 보임", await pageS.is_visible("#sumCaption"))
        check("펼치면 접힘 요약 숨김", await pageS.is_hidden("#sumBrief"))
        ui_saved = await pageS.evaluate("() => JSON.parse(localStorage.getItem('mythings.ui') || 'null')")
        check("펼침 상태도 저장", bool(ui_saved) and ui_saved.get("summaryCollapsed") is False, str(ui_saved))
        await pageS.reload(wait_until="networkidle")
        await pageS.wait_for_function("document.documentElement.dataset.ready === '1'")
        await pageS.wait_for_timeout(200)
        check("펼침도 다시 열면 유지", await pageS.is_visible("#summaryBody"))
        await ctxS.close()

        # ─────────────────────────────────────────────
        print("\n[2] 입력 순서 · 기본값")
        ctx1, page1 = await new_page(browser)
        await goto(page1, port)
        await form_open(page1)
        check("추가 시트 열림", await page1.is_visible("#addWrap"))
        check("제목 '물건 추가'", (await page1.inner_text("#addTitle")) == "물건 추가")
        check("날짜 기본 오늘", (await page1.input_value("#fDate")) == TODAY.isoformat())
        check("기본 구분 = 구매", await page1.get_attribute('#kindSeg button[data-kind="buy"]', "aria-selected") == "true")
        check("기본 가격 칸 보임", await page1.is_visible("#priceField"))
        check("기본은 렌탈 칸 숨김", await page1.is_hidden("#rentField"))
        check("기본 보증 있음", await page1.get_attribute('#warrantySeg button[data-warranty="yes"]', "aria-selected") == "true")
        check("기본 보증 1년", await page1.get_attribute('#warrantyChips button[data-months="12"]', "aria-selected") == "true")

        sels = ["#fDate", "#kindSeg", "#priceField", "#fName", "#warrantySeg", "#warrantyField", "#fStore", "#photoGrid", "#fMemo"]
        tops = await page1.evaluate(
            "(sels) => sels.map(s => { const el = document.querySelector(s); return el ? Math.round(el.getBoundingClientRect().top) : null; })",
            sels,
        )
        check("입력 순서: 날짜→구분→가격→품목→보증→보증기간→산곳→사진→메모",
              None not in tops and all(tops[i] < tops[i + 1] for i in range(len(tops) - 1)), str(tops))
        check("카테고리 칩 4개", await page1.locator("#catSeg button").count() == 4)
        check("빠른 품목 칩 12개", await page1.locator("#quickItems button").count() == 12)
        check("기본 산 곳 칩", await page1.locator("#storeChips button").count() >= 4,
              str(await page1.locator("#storeChips button").count()))

        await page1.click('#quickItems button[data-quick="세탁기"]')
        await page1.wait_for_timeout(120)
        check("빠른 칩 → 품목명", (await page1.input_value("#fName")) == "세탁기")
        check("빠른 칩 → 카테고리 대형가전", await page1.get_attribute('#catSeg button[data-cat="appliance"]', "aria-selected") == "true")
        await page1.fill("#fPrice", "1200000")
        check("가격 콤마 표시", (await page1.input_value("#fPrice")) == "1,200,000")
        await page1.click('#warrantyChips button[data-months="24"]')
        await page1.wait_for_timeout(120)
        w_end = add_months(TODAY, 24)
        check("보증 만료 D-day 미리보기",
              f"보증 만료 {full_date(w_end)} · 무상 A/S D-{days_until(w_end)}" == (await page1.inner_text("#warrantyCalc")),
              await page1.inner_text("#warrantyCalc"))
        await page1.click('#storeChips button[data-store="쿠팡"]')
        check("최근 산 곳 칩 → 입력", (await page1.input_value("#fStore")) == "쿠팡")

        # ─────────────────────────────────────────────
        print("\n[3] 영수증 사진 압축 · 2장 제한 · 확대")
        await page1.set_input_files("#photoInput", [photo_path])
        await page1.wait_for_selector(".photo-cell")
        check("사진 1장 첨부", await page1.locator(".photo-cell").count() == 1)
        stored = await page1.evaluate("() => window.__mythings.form.photos[0]")
        check("사진은 data URL JPEG", stored.startswith("data:image/jpeg;base64,"), stored[:32])
        raw = base64.b64decode(stored.split(",", 1)[1])
        with Image.open(io.BytesIO(raw)) as im:
            check("사진 900px 이하", max(im.size) <= 900, f"{im.size}")
            check("사진 비율 유지(4:3)", abs(im.size[0] / im.size[1] - 4 / 3) < 0.02, f"{im.size}")
        check("원본보다 작게 압축", len(raw) < os.path.getsize(photo_path) / 4,
              f"{len(raw)} vs {os.path.getsize(photo_path)}")

        await page1.set_input_files("#photoInput", [photo_path])
        await page1.wait_for_timeout(500)
        check("사진 2장까지", await page1.locator(".photo-cell").count() == 2,
              str(await page1.locator(".photo-cell").count()))
        await page1.set_input_files("#photoInput", [photo_path])
        await page1.wait_for_timeout(350)
        check("3장째는 토스트로 안내", "2장까지" in (await page1.inner_text("#toast")), await page1.inner_text("#toast"))
        check("3장째는 담기지 않음", await page1.locator(".photo-cell").count() == 2)
        await page1.click('.photo-del[data-remove="1"]')
        await page1.wait_for_timeout(150)
        check("사진 빼기", await page1.locator(".photo-cell").count() == 1)
        await page1.click('.photo[data-photo="0"]')
        await page1.wait_for_timeout(200)
        check("폼에서 사진 크게 보기", await page1.is_visible("#zoomWrap"))
        check("확대 사진 = 첨부 사진", (await page1.get_attribute("#zoomImg", "src")) == stored)
        await page1.click("#zoomClose")
        await page1.wait_for_timeout(150)
        check("확대 닫힘", await page1.is_hidden("#zoomWrap"))

        await page1.click("#addSave")
        await page1.wait_for_timeout(500)
        check("구매 등록 저장", await page1.locator(".item").count() == 1)
        card = await page1.inner_text(".item")
        check("카드 품목명", "세탁기" in card)
        check("카드 구매 배지", "구매" in card)
        check("카드 산 지", "산 지 1일" in card or "산 지 0일" in card, card)
        badge = f"무상 A/S D-{days_until(w_end)}"
        check("카드 무상 A/S D-day", badge in card, badge)
        check("카드 가격", "1,200,000원" in card)
        check("카드 산 곳", "쿠팡" in card)
        check("카드 영수증 썸네일", await page1.locator(".item-thumb.has-photo img").count() == 1)
        saved = await page1.evaluate("() => JSON.parse(localStorage.getItem('mythings.v1')).items[0]")
        check("localStorage 에 저장", saved["name"] == "세탁기" and saved["price"] == 1200000, str(saved)[:120])
        check("사진도 저장", len(saved["photos"]) == 1 and saved["photos"][0].startswith("data:image/jpeg"))

        # ─────────────────────────────────────────────
        print("\n[4] 렌탈 등록 · 약정 만료 D-day")
        await form_open(page1)
        await page1.click('#kindSeg button[data-kind="rent"]')
        await page1.wait_for_timeout(150)
        check("렌탈 선택 시 가격 숨김", await page1.is_hidden("#priceField"))
        check("렌탈 선택 시 월 렌탈료 보임", await page1.is_visible("#rentField"))
        check("날짜 라벨 '렌탈 시작일'", (await page1.inner_text("#dateLabel")) == "렌탈 시작일")
        check("렌탈 칸이 품목보다 위", await page1.evaluate(
            "document.getElementById('rentField').getBoundingClientRect().top < document.getElementById('fName').getBoundingClientRect().top"))
        await page1.fill("#fMonthly", "45000")
        await page1.click('#termChips button[data-months="36"]')
        await page1.wait_for_timeout(150)
        r_end = add_months(TODAY, 36)
        check("36개월 만료 D-day", f"{full_date(r_end)} 만료 · D-{days_until(r_end)}" == (await page1.inner_text("#rentCalc")),
              await page1.inner_text("#rentCalc"))
        await page1.click('#termChips button[data-months="custom"]')
        await page1.wait_for_timeout(120)
        check("직접 입력 칸 열림", await page1.is_visible("#termCustom"))
        await page1.fill("#fTermNum", "5")
        await page1.select_option("#fTermUnit", "year")
        await page1.wait_for_timeout(150)
        check("5년 = 60개월", await page1.evaluate("window.__mythings.form.termMonths") == 60,
              str(await page1.evaluate("window.__mythings.form.termMonths")))
        r_end60 = add_months(TODAY, 60)
        check("60개월 만료일 계산", full_date(r_end60) in (await page1.inner_text("#rentCalc")),
              await page1.inner_text("#rentCalc"))
        await page1.fill("#fName", "공기청정기")
        await page1.click('#catSeg button[data-cat="appliance"]')
        await page1.click('#warrantySeg button[data-warranty="no"]')
        await page1.wait_for_timeout(120)
        check("보증 없음이면 보증기간 숨김", await page1.is_hidden("#warrantyField"))
        await page1.fill("#fStore", "렌탈사")
        await page1.click("#addSave")
        await page1.wait_for_timeout(500)
        check("렌탈 등록 저장", await page1.locator(".item").count() == 2)
        cards = await page1.locator(".item").all_inner_texts()
        rent_card = [c for c in cards if "공기청정기" in c][0]
        check("렌탈 배지", "렌탈" in rent_card)
        check("월 렌탈료 표시", "월 45,000원" in rent_card, rent_card)
        check("약정 60개월 표시", "60개월 약정" in rent_card, rent_card)
        check("렌탈 만료 D-day", f"렌탈 만료 D-{days_until(r_end60)}" in rent_card, rent_card)
        check("보증 없음 배지는 렌탈에 안 붙음", "보증 없음" not in rent_card, rent_card)
        check("요약 월 렌탈료", (await page1.inner_text("#sumRent")) == "45,000원")
        check("요약 구매금액", (await page1.inner_text("#sumBuy")) == "1,200,000원")
        # 필터가 걸린 상태에서 다른 카테고리를 담아도 보이게 (필터 자동 해제)
        await page1.click('#catFilters button[data-cat="it"]')
        await page1.wait_for_timeout(200)
        check("필터 걸면 0개", await page1.locator(".item").count() == 0)
        await page1.click("#addBtn")
        await page1.wait_for_selector("#addWrap:not([hidden])")
        await page1.fill("#fName", "에어프라이어")
        await page1.fill("#fPrice", "99000")
        await page1.click('#catSeg button[data-cat="living"]')
        await page1.click('#warrantySeg button[data-warranty="no"]')
        await page1.click("#addSave")
        await page1.wait_for_timeout(500)
        check("담은 물건이 보이도록 필터 해제", await page1.locator(".item").count() == 3,
              f"{await page1.locator('.item').count()}개")
        check("카테고리 필터 전체로", await page1.get_attribute('#catFilters button[data-cat="all"]', "aria-selected") == "true")
        check("담은 물건 목록에 있음", "에어프라이어" in (await page1.inner_text("#itemList")))
        check("담은 물건 요약 반영", (await page1.inner_text("#sumCount")) == "3")
        af_id = await page1.evaluate("() => window.__mythings.items.find(i => i.name === '에어프라이어').id")
        check("담은 물건 생활/주방", "생활/주방" in (await page1.inner_text(f'[data-id="{af_id}"]')))
        await page1.click("#addBtn")
        await page1.wait_for_selector("#addWrap:not([hidden])")
        await page1.fill("#fName", "건조기")
        await page1.fill("#fPrice", "890000")
        await page1.wait_for_timeout(200)
        await page1.screenshot(path=os.path.join(SHOTS, "02_add_modal_390.png"))
        check("02_add_modal_390.png", os.path.getsize(os.path.join(SHOTS, "02_add_modal_390.png")) > 20000)
        await page1.click("#addClose")
        await page1.wait_for_timeout(250)
        check("닫기로 저장 안 됨", await page1.locator(".item").count() == 3)
        await ctx1.close()

        # ─────────────────────────────────────────────
        print("\n[5] 목록 · 요약 · 30일 알림")
        ctx2, page2 = await new_page(browser, seed=SEED)
        await goto(page2, port)
        await page2.wait_for_timeout(250)
        check("시드 5개 표시", await page2.locator(".item").count() == 5,
              f"{await page2.locator('.item').count()}개")
        check("요약 건수", (await page2.inner_text("#sumCount")) == "5")
        check("총 구매금액", (await page2.inner_text("#sumBuy")) == won(1890000 + 1590000 + 420000 + 129000))
        check("월 렌탈료 합계", (await page2.inner_text("#sumRent")) == won(29900))
        check("요약 캡션", "구매 4 · 렌탈 1" == (await page2.inner_text("#sumCaption")), await page2.inner_text("#sumCaption"))

        check("임박 알림 카드 보임", await page2.is_visible("#alertCard"))
        alert_text = await page2.inner_text("#alertList")
        check("알림에 워치", "워치" in alert_text, alert_text)
        check("알림 D-day", f"무상 A/S D-{days_until(WATCH_END)}" in alert_text, alert_text)
        check("알림 건수", (await page2.inner_text("#alertCount")) == "1", await page2.inner_text("#alertCount"))
        check("30일 밖 물건은 알림에 없음", "맥북" not in alert_text)

        all_text = await page2.inner_text("#itemList")
        check("냉장고 만료됨 배지", "무상 A/S 만료됨" in all_text)
        check("냉장고 산 지 2년 4개월", "산 지 2년 4개월" in all_text, all_text[:200])
        check("맥북 D-day", f"무상 A/S D-{days_until(MAC_END)}" in all_text)
        check("정수기 렌탈 D-day", f"렌탈 만료 D-{days_until(CLEANER_END)}" in all_text)
        check("전자레인지 보증 없음", "보증 없음" in all_text)
        check("렌탈한 지 표기", "렌탈한 지 2년 6개월" in all_text, all_text[:300])
        check("카드에 산 곳", "삼성스토어" in all_text and "코웨이" in all_text)
        check("카드에 날짜", pretty(FRIDGE_DATE) in all_text, all_text[:300])

        # ─────────────────────────────────────────────
        print("\n[6] 필터 · 검색")
        await page2.click('#catFilters button[data-cat="it"]')
        await page2.wait_for_timeout(200)
        check("카테고리 IT/디지털 2개", await page2.locator(".item").count() == 2,
              f"{await page2.locator('.item').count()}개")
        check("필터 개수 문구", (await page2.inner_text("#listCount")) == "IT/디지털 2개", await page2.inner_text("#listCount"))
        await page2.click('#catFilters button[data-cat="all"]')
        await page2.wait_for_timeout(150)
        await page2.click('#kindFilters button[data-kind="rent"]')
        await page2.wait_for_timeout(200)
        check("렌탈 필터 1개", await page2.locator(".item").count() == 1)
        check("렌탈 필터 문구", (await page2.inner_text("#listCount")) == "렌탈 1개", await page2.inner_text("#listCount"))
        await page2.click('#kindFilters button[data-kind="all"]')
        await page2.wait_for_timeout(150)

        await page2.fill("#searchInput", "4도어")
        await page2.wait_for_timeout(350)
        check("메모 검색", await page2.locator(".item").count() == 1)
        check("메모 검색 결과 냉장고", "냉장고" in (await page2.inner_text(".item")))
        await page2.fill("#searchInput", "코웨이")
        await page2.wait_for_timeout(350)
        check("산 곳 검색", await page2.locator(".item").count() == 1 and "정수기" in (await page2.inner_text(".item")))
        await page2.fill("#searchInput", "맥북")
        await page2.wait_for_timeout(350)
        check("품목명 검색", await page2.locator(".item").count() == 1)
        await page2.fill("#searchInput", "없는물건")
        await page2.wait_for_timeout(350)
        check("검색 결과 없음 안내", await page2.is_visible("#emptyState") and "조건에 맞는" in (await page2.inner_text("#emptyTitle")))
        check("검색 지우기 버튼", await page2.is_visible("#searchClear"))
        await page2.click("#searchClear")
        await page2.wait_for_timeout(300)
        check("검색 지우면 전체", await page2.locator(".item").count() == 5)
        check("검색 지우면 문구", (await page2.inner_text("#listCount")) == "전체 5개")

        # ─────────────────────────────────────────────
        print("\n[7] 상세 · 사진 확대")
        await open_detail(page2, "seed-fridge")
        body = await page2.inner_text("#detailBody")
        check("상세 이름", "냉장고" in body)
        check("상세 만료일", f"{full_date(FRIDGE_END)}까지" in body, body[:200])
        check("상세 만료됨", "만료됨" in body)
        check("상세 산 곳", "삼성스토어" in body)
        check("상세 가격", won(1890000) in body)
        check("상세 메모", "설치일 3월 5일" in body)
        check("상세 사진 1장", await page2.locator(".detail-photos button").count() == 1)
        await page2.click('.detail-photos button[data-zoom="0"]')
        await page2.wait_for_timeout(200)
        check("사진 크게 보기", await page2.is_visible("#zoomWrap"))
        check("확대 사진 = 저장 사진", (await page2.get_attribute("#zoomImg", "src")) == receipt_url)
        await page2.click("#zoomWrap", position={"x": 8, "y": 8})
        await page2.wait_for_timeout(150)
        check("배경 누르면 확대 닫힘", await page2.is_hidden("#zoomWrap"))

        # ─────────────────────────────────────────────
        print("\n[8] 수정 · 삭제")
        await page2.click("#detailEdit")
        await page2.wait_for_timeout(300)
        check("수정 시트 열림(추가 시트)", await page2.is_visible("#addWrap"))
        check("수정 제목", (await page2.inner_text("#addTitle")) == "물건 수정")
        check("품목명 채워짐", (await page2.input_value("#fName")) == "냉장고")
        check("가격 채워짐", (await page2.input_value("#fPrice")) == "1,890,000")
        check("카테고리 유지", await page2.get_attribute('#catSeg button[data-cat="appliance"]', "aria-selected") == "true")
        check("보증 유지", await page2.get_attribute('#warrantySeg button[data-warranty="yes"]', "aria-selected") == "true")
        check("보증기간 2년 유지", await page2.get_attribute('#warrantyChips button[data-months="24"]', "aria-selected") == "true")
        check("사진 유지", await page2.locator(".photo-cell").count() == 1)
        check("메모 유지", "설치일 3월 5일" in (await page2.input_value("#fMemo")))
        await page2.fill("#fPrice", "1990000")
        await page2.click("#addSave")
        await page2.wait_for_timeout(450)
        card = await page2.inner_text('[data-id="seed-fridge"]')
        check("수정 가격 반영", "1,990,000원" in card, card)
        check("수정 후에도 사진", await page2.locator('[data-id="seed-fridge"] .item-thumb.has-photo img').count() == 1)
        saved = await page2.evaluate("() => JSON.parse(localStorage.getItem('mythings.v1')).items.find(i => i.id === 'seed-fridge')")
        check("수정 저장", saved["price"] == 1990000 and len(saved["photos"]) == 1, str(saved)[:160])
        check("수정해도 등록 시각 유지", saved["createdAt"] == 5, str(saved["createdAt"]))

        await open_detail(page2, "seed-micro")
        await page2.click("#detailDelete")
        await page2.wait_for_timeout(250)
        check("삭제 확인 창", await page2.is_visible("#confirmWrap"))
        check("확인 창에 이름", "전자레인지" in (await page2.inner_text("#confirmTitle")))
        await page2.click("#confirmCancel")
        await page2.wait_for_timeout(250)
        check("취소하면 그대로", await page2.locator(".item").count() == 5)
        await page2.click("#detailDelete")
        await page2.wait_for_timeout(200)
        await page2.click("#confirmOk")
        await page2.wait_for_timeout(450)
        check("삭제 후 4개", await page2.locator(".item").count() == 4)
        check("삭제 후 상세 닫힘", await page2.is_hidden("#detailWrap"))
        check("삭제 후 localStorage", await page2.evaluate(
            "() => JSON.parse(localStorage.getItem('mythings.v1')).items.length") == 4)

        # ─────────────────────────────────────────────
        print("\n[9] JSON 백업 · 복원")
        await page2.click("#moreBtn")
        await page2.wait_for_timeout(250)
        check("더보기 시트", await page2.is_visible("#moreWrap"))
        info = await page2.inner_text("#moreInfo")
        check("백업 정보 표시", "물건 4개" in info and "사진 1장" in info, info)
        try:
            async with page2.expect_download(timeout=12000) as dl_info:
                await page2.click("#backupBtn")
            dl = await dl_info.value
            backup_path = os.path.join(FIX, "backup.json")
            await dl.save_as(backup_path)
            check("백업 파일 이름", dl.suggested_filename == f"my-things-backup-{TODAY.isoformat()}.json",
                  dl.suggested_filename)
            data = json.load(open(backup_path, encoding="utf-8"))
            check("백업 JSON app", data.get("app") == "my-things")
            check("백업 물건 4개", len(data.get("items", [])) == 4, str(len(data.get("items", []))))
            check("백업에 사진 포함", any(it.get("photos") for it in data["items"]))
            check("백업에 이름들", {it["name"] for it in data["items"]} == {"냉장고", "정수기", "맥북 에어", "워치"})
            check("백업 후 더보기 닫힘", await page2.is_hidden("#moreWrap"))
        except Exception as exc:
            backup_path = None
            check("백업 내려받기", False, str(exc))

        if backup_path:
            ctx3, page3 = await new_page(browser)
            await goto(page3, port)
            check("복원 전 빈 목록", await page3.locator(".item").count() == 0)
            await page3.click("#moreBtn")
            await page3.wait_for_timeout(200)
            await page3.set_input_files("#restoreInput", backup_path)
            await page3.wait_for_timeout(600)
            check("복원 확인 창", await page3.is_visible("#confirmWrap"))
            check("복원 개수 안내", "4개" in (await page3.inner_text("#confirmTitle")),
                  await page3.inner_text("#confirmTitle"))
            await page3.click("#confirmOk")
            await page3.wait_for_timeout(600)
            check("복원 후 4개", await page3.locator(".item").count() == 4,
                  f"{await page3.locator('.item').count()}개")
            check("복원된 사진 썸네일", await page3.locator(".item-thumb.has-photo img").count() == 1)
            restored = await page3.evaluate("() => JSON.parse(localStorage.getItem('mythings.v1')).items")
            fridge = [i for i in restored if i["id"] == "seed-fridge"][0]
            check("복원 사진 동일", fridge["photos"][0] == receipt_url)
            check("복원 가격", fridge["price"] == 1990000, str(fridge["price"]))
            check("복원 후 요약", (await page3.inner_text("#sumBuy")) == won(1990000 + 1590000 + 420000))
            await ctx3.close()

        # ─────────────────────────────────────────────
        print("\n[9b] ⋯ 메뉴 · 전체 비우기(예시 데이터 정리)")
        await page2.wait_for_timeout(200)
        check("비우기 전 4개", await page2.locator(".item").count() == 4)
        await page2.click("#moreBtn")
        await page2.wait_for_timeout(250)
        check("전체 비우기 버튼 보임", await page2.is_visible("#clearAllBtn"))
        check("전체 비우기 안내 문구", "예시 데이터까지" in (await page2.inner_text("#clearAllBtn")),
              await page2.inner_text("#clearAllBtn"))
        check("전체 비우기 버튼은 눈에 띄는 색", "danger" in (await page2.get_attribute("#clearAllBtn", "class")))
        await page2.screenshot(path=os.path.join(SHOTS, "07_v3_more_390.png"))
        check("07_v3_more_390.png", os.path.getsize(os.path.join(SHOTS, "07_v3_more_390.png")) > 20000)
        await page2.click("#clearAllBtn")
        await page2.wait_for_timeout(350)
        check("비우기 확인 창", await page2.is_visible("#confirmWrap"))
        check("확인 창에 개수 안내", "4개" in (await page2.inner_text("#confirmDesc")),
              await page2.inner_text("#confirmDesc"))
        check("확인 창은 위험 색 버튼", "danger" in (await page2.get_attribute("#confirmOk", "class")))
        await page2.screenshot(path=os.path.join(SHOTS, "08_v3_clear_confirm_390.png"))
        check("08_v3_clear_confirm_390.png", os.path.getsize(os.path.join(SHOTS, "08_v3_clear_confirm_390.png")) > 20000)
        await page2.click("#confirmCancel")
        await page2.wait_for_timeout(300)
        check("취소하면 그대로 4개", await page2.locator(".item").count() == 4)
        check("취소하면 더보기 닫힘", await page2.is_hidden("#moreWrap"))
        await page2.click("#moreBtn")
        await page2.wait_for_timeout(250)
        await page2.click("#clearAllBtn")
        await page2.wait_for_timeout(300)
        await page2.click("#confirmOk")
        await page2.wait_for_timeout(500)
        check("전체 비우기 후 0개", await page2.locator(".item").count() == 0,
              f"{await page2.locator('.item').count()}개")
        check("전체 비우기 후 빈 상태 안내", await page2.is_visible("#emptyState")
              and "아직 등록한 물건이 없어요" in (await page2.inner_text("#emptyTitle")))
        check("전체 비우기 후 요약 0", (await page2.inner_text("#sumCount")) == "0")
        check("전체 비우기 후 캡션", (await page2.inner_text("#sumCaption")) == "구매 0 · 렌탈 0")
        check("전체 비우기 후 저장소 비움", await page2.evaluate(
            "() => JSON.parse(localStorage.getItem('mythings.v1')).items.length") == 0)
        await ctx2.close()

        # ─────────────────────────────────────────────
        print("\n[10] 390 / 1280 레이아웃 · 스크린샷")
        ctx4, page4 = await new_page(browser, width=390, height=844, seed=SEED)
        await goto(page4, port)
        await page4.wait_for_timeout(250)
        overflow = await page4.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("390 목록 가로 넘침 0", overflow <= 1, f"{overflow}px")
        await page4.screenshot(path=os.path.join(SHOTS, "01_list_390.png"))
        check("01_list_390.png", os.path.getsize(os.path.join(SHOTS, "01_list_390.png")) > 20000)
        await page4.screenshot(path=os.path.join(SHOTS, "04_v3_home_390.png"), full_page=False)
        check("04_v3_home_390.png", os.path.getsize(os.path.join(SHOTS, "04_v3_home_390.png")) > 20000)
        await open_detail(page4, "seed-fridge")
        overflow = await page4.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("390 상세 가로 넘침 0", overflow <= 1, f"{overflow}px")
        await page4.screenshot(path=os.path.join(SHOTS, "03_detail_390.png"))
        check("03_detail_390.png", os.path.getsize(os.path.join(SHOTS, "03_detail_390.png")) > 20000)
        await page4.click("#detailClose")
        await page4.wait_for_timeout(200)
        await ctx4.close()

        ctx5, page5 = await new_page(browser, width=1280, height=900, seed=SEED)
        await goto(page5, port)
        await page5.wait_for_timeout(250)
        overflow = await page5.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("1280 가로 넘침 0", overflow <= 1, f"{overflow}px")
        cols = await page5.evaluate("""() => {
            const side = document.querySelector('.side').getBoundingClientRect();
            const main = document.querySelector('.main').getBoundingClientRect();
            return { sideLeft: side.left, sideRight: side.right, mainLeft: main.left, mainTop: main.top };
        }""")
        check("1280 두 단 배치", cols["sideRight"] <= cols["mainLeft"] and cols["mainTop"] < 200, str(cols))
        await page5.screenshot(path=os.path.join(SHOTS, "04_desktop_1280.png"))
        check("04_desktop_1280.png", os.path.getsize(os.path.join(SHOTS, "04_desktop_1280.png")) > 20000)
        await page5.click("#addBtn")
        await page5.wait_for_selector("#addWrap:not([hidden])")
        await page5.wait_for_timeout(200)
        overflow = await page5.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("1280 시트 가로 넘침 0", overflow <= 1, f"{overflow}px")
        await page5.click("#addClose")
        await ctx5.close()

        print("\n[11] 오프라인 실행")
        ctx6, page6 = await new_page(browser, seed=SEED)
        await goto(page6, port)
        try:
            await page6.evaluate("navigator.serviceWorker.ready.then(r => !!(r && r.active))")
            await page6.wait_for_timeout(600)
            await ctx6.set_offline(True)
            await page6.reload(wait_until="domcontentloaded")
            await page6.wait_for_function("document.documentElement.dataset.ready === '1'", timeout=12000)
            check("오프라인에서도 앱이 열림", True)
            check("오프라인에서도 목록 5개", await page6.locator(".item").count() == 5,
                  f"{await page6.locator('.item').count()}개")
            check("오프라인에서도 요약", (await page6.inner_text("#sumCount")) == "5")
        except Exception as exc:
            check("오프라인 실행", False, str(exc))
        finally:
            try:
                await ctx6.set_offline(False)
            except Exception:
                pass
            await ctx6.close()

        await browser.close()
    srv.shutdown()

    # ─────────────────────────────────────────────
    print("\n[12] 외부 전송 · 콘솔 오류")
    check("외부 서버로 보내는 요청 0", len(EXTERNAL) == 0, " | ".join(EXTERNAL[:3]))
    real_errors = [e for e in ERRORS if "favicon" not in e.lower()]
    check("콘솔 오류 0", len(real_errors) == 0, " | ".join(real_errors[:4]))

    print("\n" + "─" * 58)
    print(f"통과 {len(PASS)} · 실패 {len(FAIL)} · 경고 {len(WARN)}")
    if WARN:
        for w in WARN:
            print("  ! ", w)
    if FAIL:
        print("\n실패 항목:")
        for f in FAIL:
            print("  ✗ ", f)
        sys.exit(1)
    print("🎉 모든 검증 통과!")
    print("스크린샷:", SHOTS)


if __name__ == "__main__":
    asyncio.run(run())
