"""Regression checks for cold and warm dictionary taps against a production build.

Run with Python Playwright and `vite preview --host 127.0.0.1 --port 4173`.
Use BROWSER=webkit for WebKit or CHROMIUM_PATH to select an installed Chrome.
"""

import asyncio
import os
import re
from urllib.parse import urlparse

from playwright.async_api import async_playwright, expect

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:4173")
PODCAST = dict(id="p1", title="中文故事", feedUrl="https://example.test/feed", imageUrl=None)
EPISODE = dict(id="e1", title="学习的故事", audioUrl="https://example.test/audio",
               durationSec=900, positionSec=0, hasTranscript=True)
TEXT = "今天我们一起学习中文，慢慢学习新的东西。"
TRANSCRIPT = dict(lines=[dict(start=i * 2, text=TEXT * (1 + i % 3)) for i in range(450)], words=[])
STUDY_BUCKET = f"/zh-dict-v1/{ord('学') % 256}.json"
CHINESE_BUCKET = f"/zh-dict-v1/{ord('中') % 256}.json"
BUCKETS = {
    STUDY_BUCKET: dict(entries=[["學習", "xué xí", "to study"]], simp={"学习": [0]}, trad={}),
    CHINESE_BUCKET: dict(entries=[["中文", "zhōng wén", "Chinese language"]],
                         simp={"中文": [0]}, trad={"中文": [0]}),
}
INSTRUMENT = """() => {
  window.wordRectReads = 0;
  window.sheetTransitions = [];
  window.firstTapTimeline = [];
  window.Worker = class extends Worker {
    constructor(url, options) {
      if (String(url).includes("dictionary.worker")) window.firstTapTimeline.push("worker");
      super(url, options);
    }
  };
  document.addEventListener("click", event => {
    if (!event.target.closest("[data-word-btn]")) return;
    requestAnimationFrame(() => {
      const sheet = document.querySelector(".dictionary-sheet[open]");
      if (sheet?.getBoundingClientRect().top < innerHeight) {
        window.firstTapTimeline.push("sheet");
      }
    });
  }, true);
  const getRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function() {
    if (this.matches("[data-word-btn]")) window.wordRectReads++;
    return getRect.call(this);
  };
  document.addEventListener("transitionrun", event => {
    if (event.target.matches(".dictionary-sheet") && !event.pseudoElement) {
      window.sheetTransitions.push(event.propertyName);
    }
  });
}"""


async def open_player(browser, mobile, reduced=False, start=None):
    context = await browser.new_context(
        viewport={"width": 390 if mobile else 1280, "height": 844},
        has_touch=mobile, is_mobile=mobile, service_workers="block",
        reduced_motion="reduce" if reduced else "no-preference",
    )
    if mobile:
        # Hold idle prefetch off so the first tap genuinely exercises a cold worker.
        await context.add_init_script(
            "Object.defineProperty(navigator, 'connection', { value: { saveData: true } })"
        )
    release = asyncio.Event()
    requests = []
    vocabulary = {"中文": True}

    async def fixture(route, request):
        path = urlparse(request.url).path
        if path.startswith("/zh-dict-v1/"):
            requests.append(path)
            await release.wait()
            return await route.fulfill(json=BUCKETS[path])
        if path == "/api/episodes/e1":
            return await route.fulfill(json=dict(podcast=PODCAST, episode=EPISODE, hasTranscript=True))
        if path.endswith("/transcript"):
            data = TRANSCRIPT if mobile else dict(lines=TRANSCRIPT["lines"][:30], words=[])
            return await route.fulfill(json=data)
        if path.endswith("/audio") and start is not None:
            # Leave metadata loading while the player positions the transcript.
            await release.wait()
            return await route.abort()
        if path.endswith("/playback"):
            return await route.fulfill(json={"ok": True})
        if path == "/api/vocabulary/known-words":
            return await route.fulfill(json=dict(
                words=[word for word, known in vocabulary.items() if known],
                unknownWords=[word for word, known in vocabulary.items() if not known],
                hasImportedWords=True,
            ))
        if path == "/api/vocabulary/word" and request.method == "PUT":
            data = request.post_data_json
            vocabulary[data["word"]] = data["known"]
            return await route.fulfill(status=204)
        if path.startswith("/api/"):
            return await route.fulfill(status=404)
        return await route.continue_()

    await context.route("**/*", fixture)
    page = await context.new_page()
    await page.goto(BASE + "/player/e1" + (f"?t={start}" if start is not None else ""))
    await page.evaluate(INSTRUMENT)
    return page, release, requests


async def check_mobile(browser, reduced=False):
    page, release, requests = await open_player(browser, mobile=True, reduced=reduced)
    try:
        pane = page.locator(".transcript-scroll")
        rows = page.locator("ol.transcript-list > li")
        await expect(rows.first).to_have_attribute("aria-setsize", str(len(TRANSCRIPT["lines"])))
        assert await rows.count() < 30
        await pane.evaluate("(pane) => pane.scrollTop = 1000")
        await expect(page.get_by_text("↓ Auto-scroll", exact=True)).to_be_visible()
        # Capture a stable word in the viewport rather than an ordinal in the window.
        row, start = await pane.evaluate("""pane => {
          const {top, bottom} = pane.getBoundingClientRect();
          const word = [...pane.querySelectorAll('[data-word="学习"]')].find(el => {
            const rect = el.getBoundingClientRect();
            return rect.top > top + 50 && rect.bottom < bottom - 60;
          });
          return [word.dataset.lineIndex, word.dataset.start];
        }""")
        word = page.locator(f'[data-line-index="{row}"][data-start="{start}"]')
        await page.evaluate("window.wordRectReads = 0")
        before = await pane.evaluate("(pane) => pane.scrollTop")
        async with page.expect_worker() as worker:
            await word.tap()
        assert "dictionary.worker" in (await worker.value).url
        sheet = page.locator("dialog.dictionary-sheet")
        close = sheet.locator('[aria-label="Close definition"]')
        await expect(sheet).to_have_attribute("aria-label", "Definition of 学习")
        await expect(sheet.get_by_text("Loading definition…")).to_be_visible()
        await expect(close).to_be_focused()
        await expect(word).to_have_attribute("aria-expanded", "true")
        assert await page.evaluate("window.wordRectReads") == 0
        assert await page.evaluate("window.firstTapTimeline") == ["sheet", "worker"]
        # The loading state is readable on the first frame, even with the
        # dictionary request still waiting and normal motion enabled.
        assert await sheet.evaluate("""element => {
          const rect = element.getBoundingClientRect();
          return getComputedStyle(element).opacity === '1'
            && rect.top < innerHeight && rect.bottom <= innerHeight + 1
            && element.getAnimations().length === 0;
        }""")

        release.set()
        await page.wait_for_function("document.querySelector('#dictionary-dialog li')?.textContent === 'to study'")
        assert "xué xí" in await sheet.text_content()
        known = sheet.get_by_role("button", name="Mark known")
        await known.tap()
        await expect(known).to_have_attribute("aria-pressed", "true")
        await expect(word).not_to_have_class(re.compile("decoration-error"))
        await page.touchscreen.tap(20, 100)
        await expect(sheet).to_have_count(0)
        assert await page.evaluate("window.sheetTransitions.includes('opacity')")
        assert await page.evaluate("window.sheetTransitions.includes('transform')") == (not reduced)
        await expect(word).to_be_focused()
        assert await pane.evaluate("(pane) => pane.scrollTop") == before

        await page.evaluate("window.sheetTransitions = []")
        await word.press("Enter")
        await page.wait_for_function("document.querySelector('#dictionary-dialog li')?.textContent === 'to study'")
        await expect(close).to_be_focused()
        assert await page.evaluate("window.sheetTransitions") == []
        # Changing the scroll window while a dialog is open must keep its invoker.
        await pane.evaluate("(pane) => pane.scrollTop += 4000")
        await page.wait_for_function(f"!document.querySelector('li[data-index=\"{int(row) + 1}\"]')")
        await expect(word).to_have_count(1)
        await page.keyboard.press("Escape")
        await expect(sheet).to_have_count(0)
        await expect(word).to_be_focused()
        await expect(word).to_have_attribute("aria-expanded", "false")
        assert requests == [STUDY_BUCKET]

        # A jump into unvisited, variably sized rows must still follow the line.
        await page.locator('input[aria-label="Seek"]').evaluate("""(slider) => {
          const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
          setValue.call(slider, 520);
          slider.dispatchEvent(new Event("input", { bubbles: true }));
        }""")
        await page.wait_for_function("""() => {
          const pane = document.querySelector(".transcript-scroll");
          const line = pane.querySelector("li[aria-current]");
          if (line?.querySelector("time").dateTime !== "PT520S") return false;
          const a = pane.getBoundingClientRect(), b = line.getBoundingClientRect();
          return Math.abs(a.top + a.bottom - b.top - b.bottom) <= 4;
        }""")
        await expect(page.get_by_text("↓ Auto-scroll", exact=True)).to_have_count(0)
        assert await rows.count() < 30
        await expect(rows.filter(has=page.locator('time[datetime="PT520S"]'))).to_have_attribute("aria-posinset", "261")
    finally:
        release.set()
        await page.context.close()


async def check_mobile_initial_seek(browser):
    page, release, _ = await open_player(browser, mobile=True, start=720)
    try:
        await page.wait_for_function("""() => {
          const pane = document.querySelector(".transcript-scroll");
          const row = pane?.querySelector('li[aria-current="true"]');
          if (row?.querySelector("time").dateTime !== "PT720S") return false;
          const a = pane.getBoundingClientRect(), b = row.getBoundingClientRect();
          return Math.abs(a.top + a.bottom - b.top - b.bottom) <= 4;
        }""")
        await expect(page.locator("li[aria-current=true]")).to_have_attribute("aria-posinset", "361")
        await expect(page.get_by_text("↓ Auto-scroll", exact=True)).to_have_count(0)
    finally:
        release.set()
        await page.context.close()


async def check_desktop(browser):
    page, release, requests = await open_player(browser, mobile=False)
    release.set()
    try:
        word = page.locator('[data-word="中文"]').first
        await word.hover()
        await page.keyboard.press("u")
        await expect(page.get_by_text("Marked “中文” unknown.", exact=True)).to_be_visible()
        await expect(word).to_have_class(re.compile("decoration-error"))
        await page.keyboard.press("k")
        await expect(page.get_by_text("Marked “中文” known.", exact=True)).to_be_visible()
        await expect(word).not_to_have_class(re.compile("decoration-error"))
        popover = page.locator('#dictionary-dialog[role="dialog"]')
        close = popover.locator('[aria-label="Close definition"]')
        await page.wait_for_function("document.querySelector('#dictionary-dialog li')?.textContent === 'Chinese language'")
        await expect(popover).to_have_attribute("aria-modal", "false")
        await expect(close).not_to_be_focused()
        assert await page.evaluate("window.wordRectReads > 0")
        await word.click()
        await expect(close).to_be_focused()
        await page.keyboard.press("Escape")
        await expect(popover).to_have_count(0)
        await expect(word).to_be_focused()
        await page.locator('[data-word="学习"]').first.click()
        await page.wait_for_function("document.querySelector('#dictionary-dialog li')?.textContent === 'to study'")
        assert requests == [CHINESE_BUCKET, STUDY_BUCKET]
    finally:
        await page.context.close()


async def main():
    async with async_playwright() as playwright:
        name = os.environ.get("BROWSER", "chromium")
        browser = await getattr(playwright, name).launch(executable_path=os.environ.get("CHROMIUM_PATH"))
        await check_mobile(browser)
        await check_mobile(browser, reduced=True)
        await check_mobile_initial_seek(browser)
        await check_desktop(browser)
        await browser.close()
        print(f"Definition sheet checks passed in {name}")


asyncio.run(main())
