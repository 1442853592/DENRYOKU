"""Browser smoke tests for the POWER GRID MONITOR dashboard.

Run from the repository root after starting a local HTTP server:
  python -m playwright install chromium
  python tests/test_dashboard_browser.py
"""
from __future__ import annotations

import os
import unittest
from playwright.sync_api import sync_playwright


BASE_URL = os.environ.get("PGM_BASE_URL", "http://127.0.0.1:8000/index.html")


class DashboardBrowserSmoke(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self) -> None:
        self.page = self.browser.new_page(viewport={"width": 1440, "height": 1000})
        self.page_errors: list[str] = []
        self.page.on("pageerror", lambda error: self.page_errors.append(str(error)))

        # Keep radar frame controls deterministic; map image tiles remain live.
        def mock_nowcast_times(route) -> None:
            if "/rasrf/targetTimes.json" in route.request.url:
                body = '[{"basetime":"20261224110000","validtime":"20261224120000","member":"immed","elements":["rasrf"]},{"basetime":"20261224100000","validtime":"20261225010000","member":"none","elements":["rasrf"]},{"basetime":"20261224100000","validtime":"20261224100000","member":"none","elements":["rasrf24h"]},{"basetime":"20261224093000","validtime":"20261224093000","member":"none","elements":["rasrf24h"]}]'
            elif "/N2.json" in route.request.url:
                body = '[{"basetime":"20261224100000","validtime":"20261224101000","elements":["hrpns"]},{"basetime":"20261224100000","validtime":"20261224100500","elements":["hrpns"]}]'
            else:
                body = '[{"basetime":"20261224100000","validtime":"20261224100000","elements":["hrpns"]},{"basetime":"20261224095500","validtime":"20261224095500","elements":["hrpns"]}]'
            route.fulfill(status=200, content_type="application/json", body=body)

        self.page.route("https://www.jma.go.jp/bosai/jmatile/data/nowc/targetTimes_*.json", mock_nowcast_times)
        self.page.route("https://www.jma.go.jp/bosai/jmatile/data/rasrf/targetTimes.json", mock_nowcast_times)
        response = self.page.goto(BASE_URL, wait_until="domcontentloaded", timeout=60000)
        self.assertIsNotNone(response, "dashboard navigation did not return a response")
        self.assertEqual(response.status, 200, "dashboard did not return HTTP 200")
        self.page.wait_for_selector("#mainTabs .tab[data-view]", timeout=30000)
        self.page.wait_for_timeout(1200)

    def tearDown(self) -> None:
        self.page.close()

    def test_main_tabs_are_accessible_and_switch_all_views(self) -> None:
        tabs = self.page.locator("#mainTabs .tab[data-view]")
        self.assertEqual(tabs.count(), 9, "the dashboard should expose nine main views")
        self.assertEqual(self.page.locator('#mainTabs[role="tablist"]').count(), 1)
        for index in range(tabs.count()):
            tab = tabs.nth(index)
            view_id = tab.get_attribute("data-view")
            tab.click()
            self.assertEqual(tab.get_attribute("aria-selected"), "true", view_id)
            panel = self.page.locator("#" + view_id)
            self.assertTrue(panel.evaluate("(node) => node.classList.contains('active')"), view_id)
            self.assertEqual(panel.get_attribute("role"), "tabpanel")
            self.assertEqual(panel.get_attribute("aria-hidden"), "false")

    def test_keyboard_navigation_moves_between_main_tabs(self) -> None:
        first = self.page.locator('#mainTabs .tab[data-view="overview"]')
        first.focus()
        first.press("ArrowRight")
        second = self.page.locator('#mainTabs .tab[data-view="wide-reserve"]')
        self.assertEqual(second.get_attribute("aria-selected"), "true")
        self.assertTrue(second.evaluate("(node) => document.activeElement === node"))
        second.press("End")
        last = self.page.locator('#mainTabs .tab[data-view="advanced-monitor"]')
        self.assertEqual(last.get_attribute("aria-selected"), "true")

    def test_readability_and_motion_preferences_persist(self) -> None:
        maximum = self.page.locator('[data-readability-size="xxlarge"]')
        maximum.click()
        self.assertEqual(self.page.locator("body").get_attribute("data-pgm-font-scale"), "xxlarge")

        contrast = self.page.locator("#readabilityContrast")
        contrast.click()
        self.assertEqual(contrast.get_attribute("aria-pressed"), "true")

        motion = self.page.locator("#readabilityMotion")
        motion.click()
        self.assertEqual(motion.get_attribute("aria-pressed"), "true")
        self.assertEqual(self.page.locator("html").get_attribute("data-pgm-motion"), "reduced")

        self.page.reload(wait_until="domcontentloaded")
        self.page.wait_for_selector("#readabilityMotion", timeout=15000)
        self.assertEqual(self.page.locator("body").get_attribute("data-pgm-font-scale"), "xxlarge")
        self.assertEqual(self.page.locator("#readabilityContrast").get_attribute("aria-pressed"), "true")
        self.assertEqual(self.page.locator("#readabilityMotion").get_attribute("aria-pressed"), "true")

    def test_national_map_area_pins_are_operable(self) -> None:
        self.page.locator('#mainTabs .tab[data-view="overview"]').click()
        self.page.wait_for_selector("#pgmCommandDeck", timeout=20000)
        self.page.wait_for_selector('#pgmMapPins button.pgm-map-pin[data-area="北海道"]', timeout=20000)
        hokkaido = self.page.locator('#pgmMapPins button.pgm-map-pin[data-area="北海道"]')
        hokkaido.click()
        self.assertEqual(hokkaido.get_attribute("aria-pressed"), "true")
        self.assertEqual(self.page.locator('#pgmMapPins button.pgm-map-pin[data-area="東京"]').get_attribute("aria-pressed"), "false")
        self.assertEqual(self.page.locator('#pgmCommandDeck button[data-recorder-area="北海道"]').get_attribute("aria-pressed"), "true")

    def test_google_style_weather_card_interactions(self) -> None:
        self.page.locator('#mainTabs .tab[data-view="weather"]').click()
        self.page.wait_for_selector("#weatherGoogleCard", timeout=20000)
        for target in ("#weatherGoogleCard", "#weatherNowcastPanel", "#weatherDailyPanel", "#weatherHourlyPanel", "#weatherDetailPanel", "#weatherModelPanel", "#weatherSourcePanel"):
            self.assertEqual(self.page.locator(f'.weather-section-nav a[href="{target}"]').count(), 1, target)
            self.assertEqual(self.page.locator(target).count(), 1, target)
        self.assertTrue(self.page.locator(".weather-section-nav").is_visible())
        self.page.wait_for_selector("#weatherNow .weather-google-current", timeout=20000)
        daily = self.page.locator("#weatherDaily button[data-weather-date]")
        self.assertGreaterEqual(daily.count(), 3, "weekly forecast cards are missing")
        chosen = daily.nth(1)
        chosen.click()
        self.assertEqual(chosen.get_attribute("aria-pressed"), "true")
        selected_date = chosen.get_attribute("data-weather-date")
        hero = self.page.locator("#weatherNow .weather-google-current")
        self.assertEqual(hero.get_attribute("data-selected-date"), selected_date)
        scene = self.page.locator("#weatherNow .weather-current-scene")
        self.assertEqual(scene.count(), 0, "the decorative weather illustration should stay removed")
        self.assertEqual(self.page.locator("#weatherNow .weather-current-metric").count(), 4)
        self.assertTrue(self.page.locator("#weatherNowcastPanel").is_visible())
        self.assertTrue(self.page.locator("#weatherNowcastMap").is_visible())
        self.assertTrue(self.page.locator(".weather-selected-layout").is_visible())
        self.assertTrue(self.page.locator("#weatherRain24Panel").evaluate("(node) => node.previousElementSibling.classList.contains('weather-selected-layout')"))
        self.assertTrue(self.page.locator("#weatherNow").evaluate("(node) => node.parentElement.classList.contains('weather-selected-layout')"))
        rain24 = self.page.locator("#weatherRain24Hours [data-rain24-slot]")
        self.page.wait_for_function("() => document.querySelectorAll('#weatherRain24Hours [data-rain24-slot]').length >= 48")
        self.assertEqual(rain24.count(), 48, "the selected day should expose 48 half-hour selection marks")
        selected_rain = self.page.locator("#weatherRain24Selected")
        rain24.nth(3).click()
        self.assertIn("01:30選択", selected_rain.text_content())
        self.assertEqual(rain24.nth(3).get_attribute("aria-pressed"), "true")
        self.assertEqual(self.page.locator("#weatherNowcastModes button").count(), 4)
        self.page.locator('#weatherNowcastModes button[data-nowcast-mode="shortterm"]').click()
        self.page.wait_for_function("() => document.querySelector('#weatherNowcastMap .weather-nowcast-grid')?.dataset.overlayProduct === 'rasrf'")
        self.assertRegex(self.page.locator("#weatherNowcastTimeLabel").text_content(), r"\+\d+時間先")
        self.assertGreaterEqual(int(self.page.locator("#weatherNowcastTime").get_attribute("max")), 1, "JMA older forecast cycle should extend the timeline")
        self.page.locator('#weatherNowcastModes button[data-nowcast-mode="rain24"]').click()
        self.page.wait_for_function("() => document.querySelector('#weatherNowcastMap .weather-nowcast-grid')?.dataset.overlayProduct === 'rasrf24h'")
        self.assertIn("24時間雨量", self.page.locator("#weatherNowcastTimeLabel").text_content())
        self.page.locator('#weatherNowcastModes button[data-nowcast-mode="observed"]').click()
        self.page.wait_for_function("() => document.querySelector('#weatherNowcastMap .weather-nowcast-grid')?.dataset.overlayProduct === 'hrpns'")
        self.assertTrue(self.page.locator("#weatherNowcastTime").is_visible())
        self.assertTrue(self.page.locator("#weatherNowcastTimeline").is_visible())
        self.assertTrue(self.page.locator("#weatherNowcastExpand").is_visible())
        time_label = self.page.locator("#weatherNowcastTimeLabel")
        self.page.wait_for_function("() => { const node = document.querySelector('#weatherNowcastTimeLabel'); return !!node && node.textContent.includes('12/24 10:00'); }")
        self.assertNotIn("時刻不明", time_label.text_content())
        self.assertTrue(any(value in time_label.text_content() for value in ("12/24 10:00", "12/24 09:55")))
        self.assertGreaterEqual(int(self.page.locator("#weatherNowcastTime").get_attribute("max")), 1)
        self.page.locator("#weatherNowcastExpand").click()
        modal = self.page.locator("#weatherRadarModal")
        self.assertTrue(modal.is_visible(), "radar should open in an enlarged modal")
        self.assertTrue(self.page.locator("#weatherNowcastExpandedMount #weatherNowcastMap").is_visible())
        self.assertTrue(self.page.locator("#weatherNowcastExpandedControls #weatherNowcastTimeline").is_visible())
        self.page.locator("#weatherRadarZoomIn").click()
        self.assertEqual(self.page.locator("#weatherNowcastMap").get_attribute("data-zoom"), "11")
        self.page.locator("#weatherRadarClose").click()
        self.assertFalse(modal.is_visible())
        self.assertTrue(self.page.locator("#weatherNowcastMapInlineMount #weatherNowcastMap").is_visible())
        self.assertTrue(self.page.locator("#weatherNowcastTimelineHome #weatherNowcastTimeline").is_visible())
        self.assertGreater(self.page.locator("#weatherDaily .weather-weather-flow").count(), 0)
        self.assertTrue(self.page.locator(".weather-forecast-grid").is_visible())
        self.assertTrue(self.page.locator(".weather-analysis-grid").is_visible())
        self.assertTrue(self.page.locator("#weatherModelRows").is_visible())
        precipitation = self.page.locator('#weatherMetricTabs button[data-weather-metric="precipitation"]')
        precipitation.click()
        self.assertEqual(precipitation.get_attribute("aria-pressed"), "true")
        self.assertTrue(self.page.locator("#weatherMetricGraph").is_visible())
        wind = self.page.locator('#weatherMetricTabs button[data-weather-metric="wind"]')
        wind.click()
        self.assertEqual(wind.get_attribute("aria-pressed"), "true")
        daily.nth(0).click()
        self.assertEqual(daily.nth(0).get_attribute("aria-pressed"), "true")
        self.assertGreater(self.page.locator("#weatherHourly .weather-hour").count(), 0)


    def test_desktop_layout_customizer_reorders_resizes_and_persists(self) -> None:
        toolbar = self.page.locator("#pgmLayoutToolbar")
        entry = self.page.locator("#pgmLayoutToggle")
        self.assertTrue(entry.is_visible(), "layout editor entry should sit beside the main action buttons")
        self.assertFalse(toolbar.is_visible(), "layout editing controls should be hidden during normal use")
        self.assertEqual(entry.get_attribute("aria-pressed"), "false")

        cards = self.page.locator("#overview .grid2 > .panel")
        self.assertEqual(cards.count(), 2, "overview should expose two movable cards in its first grid")
        original_order = cards.evaluate_all("(nodes) => nodes.map(node => node.dataset.pgmLayoutBlockKey)")
        entry.click()
        self.assertTrue(toolbar.is_visible(), "editing toolbar should appear only after entering edit mode")
        self.assertEqual(entry.get_attribute("aria-pressed"), "true")
        self.assertEqual(self.page.locator("body").get_attribute("class").split().count("pgm-layout-editing"), 1)

        cards.first.locator('[data-pgm-layout-action="down"]').click()
        moved_order = self.page.locator("#overview .grid2 > .panel").evaluate_all(
            "(nodes) => nodes.map(node => node.dataset.pgmLayoutBlockKey)"
        )
        self.assertEqual(moved_order, [original_order[1], original_order[0]], "down control should reorder sibling cards")

        # The editor now exposes even single functional blocks and supports
        # pointer-based dragging (more reliable than native HTML5 drag in Chromium).
        self.assertTrue(self.page.locator("#overview .grid2 > .panel .pgm-layout-tools").count(),
                        "all functional panels in the overview grid should expose edit controls")
        drag_handle = self.page.locator("#overview .grid2 > .panel").first.locator(".pgm-layout-drag-handle")
        self.assertEqual(drag_handle.get_attribute("data-pgm-layout-drag-handle"), "true")
        handle_box = drag_handle.bounding_box()
        target_box = self.page.locator("#overview .grid2 > .panel").nth(1).bounding_box()
        self.page.mouse.move(handle_box["x"] + handle_box["width"] / 2, handle_box["y"] + handle_box["height"] / 2)
        self.page.mouse.down()
        self.page.mouse.move(target_box["x"] + target_box["width"] / 2,
                             target_box["y"] + target_box["height"] / 2, steps=6)
        self.page.mouse.up()
        dragged_order = self.page.locator("#overview .grid2 > .panel").evaluate_all(
            "(nodes) => nodes.map(node => node.dataset.pgmLayoutBlockKey)"
        )
        self.assertEqual(dragged_order, original_order, "drag handle should move a card next to another card")

        # Resize width through the right edge and height through the bottom edge.
        first_card = self.page.locator("#overview .grid2 > .panel").first
        x_handle = first_card.locator('[data-pgm-layout-resize="x"]')
        x_box = x_handle.bounding_box()
        self.page.mouse.move(x_box["x"] + x_box["width"] / 2, x_box["y"] + x_box["height"] / 2)
        self.page.mouse.down()
        self.page.mouse.move(x_box["x"] + x_box["width"] / 2 + 500,
                             x_box["y"] + x_box["height"] / 2, steps=6)
        self.page.mouse.up()
        initial_height = first_card.evaluate("(node) => node.getBoundingClientRect().height")
        y_handle = first_card.locator('[data-pgm-layout-resize="y"]')
        y_box = y_handle.bounding_box()
        self.page.mouse.move(y_box["x"] + y_box["width"] / 2, y_box["y"] + y_box["height"] / 2)
        self.page.mouse.down()
        self.page.mouse.move(y_box["x"] + y_box["width"] / 2,
                             y_box["y"] + y_box["height"] / 2 + 55, steps=6)
        self.page.mouse.up()
        resized = first_card.evaluate("(node) => ({gridColumn: node.style.gridColumn, height: node.style.height})")
        self.assertTrue(resized["gridColumn"].startswith("span "), "horizontal resize should widen the grid span")
        self.assertGreater(float(resized["height"].replace("px", "")), initial_height,
                           "vertical resize should increase panel height")

        stored = self.page.evaluate("JSON.parse(localStorage.getItem('pgm_desktop_layout_v1'))")
        self.assertTrue(stored["orders"], "customized order should be saved")
        self.assertTrue(stored["sizes"], "customized width and height should be saved")

        self.page.reload(wait_until="domcontentloaded")
        self.page.wait_for_selector("#pgmLayoutToolbar", timeout=15000)
        restored_order = self.page.locator("#overview .grid2 > .panel").evaluate_all(
            "(nodes) => nodes.map(node => node.dataset.pgmLayoutBlockKey)"
        )
        self.assertEqual(restored_order, dragged_order, "customized order should persist after reload")
        self.assertFalse(toolbar.is_visible(), "the editing toolbar should be hidden again after reload")
        restored_size = self.page.locator("#overview .grid2 > .panel").first.evaluate(
            "(node) => ({gridColumn: node.style.gridColumn, height: node.style.height})"
        )
        self.assertTrue(restored_size["gridColumn"].startswith("span "), "custom width should persist after reload")
        self.assertTrue(restored_size["height"].endswith("px"), "custom height should persist after reload")

        entry.click()
        self.assertTrue(toolbar.is_visible(), "the top action should reopen the layout editor")
        width_button = self.page.locator("#overview .grid2 > .panel").first.locator(
            '[data-pgm-layout-action="width"]'
        )
        self.assertTrue(width_button.is_visible(), "grid cards should expose the full-width control")
        width_button.click()
        self.assertEqual(
            self.page.locator("#overview .grid2 > .panel").first.evaluate("(node) => node.style.gridColumn"),
            "1 / -1",
            "full-width control should span the parent grid",
        )
        self.page.reload(wait_until="domcontentloaded")
        self.page.wait_for_selector("#pgmLayoutToolbar", timeout=15000)
        self.assertEqual(
            self.page.locator("#overview .grid2 > .panel").first.evaluate("(node) => node.style.gridColumn"),
            "1 / -1",
            "full-width setting should persist after reload",
        )

        self.page.locator("#mainTabs .tab[data-view='overview']").click()
        self.page.locator("#pgmLayoutToggle").click()
        self.page.locator("#pgmLayoutReset").click()
        reset_order = self.page.locator("#overview .grid2 > .panel").evaluate_all(
            "(nodes) => nodes.map(node => node.dataset.pgmLayoutBlockKey)"
        )
        self.assertEqual(reset_order, original_order, "reset should restore the original card order")
        self.assertEqual(
            self.page.locator("#overview .grid2 > .panel").first.evaluate("(node) => node.style.gridColumn"),
            "",
            "reset should remove custom full-width sizing",
        )
        reset_size = self.page.locator("#overview .grid2 > .panel").first.evaluate(
            "(node) => ({height: node.style.height, width: node.style.width})"
        )
        self.assertEqual(reset_size["height"], "", "reset should remove custom panel height")
        self.assertEqual(reset_size["width"], "", "reset should remove custom panel width")
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.assertFalse(toolbar.is_visible(), "desktop layout editor should stay hidden on phones")

    def test_mobile_occto_rows_and_weather_forecast_selectors_are_compact(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.locator('#mainTabs .tab[data-view="wide-reserve"]').click()
        self.page.wait_for_selector("#occtoAreaRows", timeout=15000)
        self.page.wait_for_selector("#occtoWideRows", timeout=15000)

        reserve_styles = self.page.evaluate("""() => {
          const areaBody = document.querySelector('#occtoAreaRows');
          const blockBody = document.querySelector('#occtoWideRows');
          const areaRow = areaBody.querySelector('tr');
          const blockRow = blockBody.querySelector('tr');
          const historyShell = document.querySelector('#wide-reserve .occto-area-shell');
          const historyTable = historyShell.querySelector('.occto-history');
          return {
            viewport: innerWidth,
            document: document.documentElement.scrollWidth,
            areaBodyDisplay: getComputedStyle(areaBody).display,
            blockBodyDisplay: getComputedStyle(blockBody).display,
            areaRowDisplay: areaRow ? getComputedStyle(areaRow).display : '',
            blockRowDisplay: blockRow ? getComputedStyle(blockRow).display : '',
            shellMaxHeight: getComputedStyle(historyShell).maxHeight,
            shellHeight: getComputedStyle(historyShell).height,
            historyTableDisplay: getComputedStyle(historyTable).display,
            historyBodyDisplay: getComputedStyle(historyTable.tBodies[0]).display,
            wideBodyDisplay: getComputedStyle(blockBody).display,
            wideRowDisplay: blockRow ? getComputedStyle(blockRow).display : '',
            wideTableWidth: document.querySelector('#wide-reserve .occto-block-summary table').getBoundingClientRect().width,
            wideCellFont: blockRow ? parseFloat(getComputedStyle(blockRow.cells[1]).fontSize) : 0
          };
        }""")
        self.assertLessEqual(reserve_styles["document"], reserve_styles["viewport"] + 1)
        self.assertEqual(reserve_styles["areaBodyDisplay"], "grid")
        self.assertEqual(reserve_styles["blockBodyDisplay"], "table-row-group")
        self.assertEqual(reserve_styles["areaRowDisplay"], "grid")
        self.assertEqual(reserve_styles["blockRowDisplay"], "table-row")
        self.assertGreaterEqual(reserve_styles["wideTableWidth"], 850,
                                "wide reserve summary should be horizontally scrollable at readable width")
        self.assertGreaterEqual(reserve_styles["wideCellFont"], 11,
                                "wide block names should not be compressed to tiny text")
        self.assertIn(reserve_styles["shellMaxHeight"], ("none", "0px"))
        self.assertEqual(reserve_styles["historyTableDisplay"], "table")
        self.assertEqual(reserve_styles["historyBodyDisplay"], "table-row-group")

        self.page.locator('#mainTabs .tab[data-view="weather"]').click()
        self.page.wait_for_selector("#weatherDaily button[data-weather-date]", timeout=20000)
        self.page.wait_for_selector("#weatherHourly .weather-hour", timeout=20000)
        forecast_styles = self.page.evaluate("""() => {
          const daily = document.querySelector('#weatherDaily');
          const hourly = document.querySelector('#weatherHourly');
          const day = daily.querySelector('.weather-day');
          const hour = hourly.querySelector('.weather-hour');
          return {
            dailyDisplay: getComputedStyle(daily).display,
            dailyOverflowX: getComputedStyle(daily).overflowX,
            dailyFlexBasis: getComputedStyle(day).flexBasis,
            hourlyDisplay: getComputedStyle(hourly).display,
            hourlyOverflowX: getComputedStyle(hourly).overflowX,
            hourlyFlexBasis: getComputedStyle(hour).flexBasis,
            dayMinHeight: parseFloat(getComputedStyle(day).minHeight),
            precipitationWhiteSpace: getComputedStyle(day.querySelector('.weather-day-pop')).whiteSpace,
            rainWhiteSpace: getComputedStyle(day.querySelector('.weather-day-rain')).whiteSpace,
            precipitationColumn: getComputedStyle(day.querySelector('.weather-day-pop')).gridColumn,
            rainColumn: getComputedStyle(day.querySelector('.weather-day-rain')).gridColumn
          };
        }""")
        self.assertEqual(forecast_styles["dailyDisplay"], "flex")
        self.assertIn(forecast_styles["dailyOverflowX"], ("auto", "scroll"))
        self.assertIn(forecast_styles["dailyFlexBasis"], ("90px", "86px"))
        self.assertGreaterEqual(forecast_styles["dayMinHeight"], 136)
        self.assertEqual(forecast_styles["precipitationWhiteSpace"], "pre-line")
        self.assertEqual(forecast_styles["rainWhiteSpace"], "pre-line")
        self.assertIn("1 / -1", forecast_styles["precipitationColumn"])
        self.assertIn("1 / -1", forecast_styles["rainColumn"])
        self.assertEqual(forecast_styles["hourlyDisplay"], "flex")
        self.assertIn(forecast_styles["hourlyOverflowX"], ("auto", "scroll"))
        self.assertIn(forecast_styles["hourlyFlexBasis"], ("74px", "70px"))

    def test_mobile_layout_is_readable_and_fits_viewport(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_timeout(350)
        viewport = self.page.evaluate("window.innerWidth")
        doc_width = self.page.evaluate("document.documentElement.scrollWidth")
        self.assertLessEqual(doc_width, viewport + 1, "mobile page must not overflow horizontally")
        self.page.locator('#mainTabs .tab[data-view="weather"]').click()
        self.page.wait_for_selector("#weatherNowcastMap", timeout=15000)
        map_width = self.page.locator("#weatherNowcastMapInlineMount").evaluate("(node) => node.getBoundingClientRect().width")
        panel_width = self.page.locator("#weatherNowcastPanel").evaluate("(node) => node.getBoundingClientRect().width")
        self.assertGreater(map_width, 260, "mobile radar should use the available screen width")
        self.assertLessEqual(panel_width, viewport + 1, "weather radar card should fit the mobile viewport")
        self.page.locator('#mainTabs .tab[data-view="overview"]').click()
        self.page.locator(".tepcon-ai-launch").click()
        chat = self.page.locator(".tepcon-ai-panel")
        self.assertTrue(chat.is_visible(), "Tepcon AI chat should open on mobile")
        chat_width = chat.evaluate("(node) => node.getBoundingClientRect().width")
        self.assertLessEqual(chat_width, viewport - 12, "mobile AI chat should stay inside the screen")

    def test_mobile_navigation_controls_and_type_scale_are_usable(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_timeout(300)

        # The mobile scale is deliberately compact even when the persisted
        # accessibility preference is "large"; users can still choose larger scales.
        metrics = self.page.evaluate("""() => ({
          viewport: window.innerWidth,
          document: document.documentElement.scrollWidth,
          tabFont: parseFloat(getComputedStyle(document.querySelector('#mainTabs .tab')).fontSize),
          kpiFont: parseFloat(getComputedStyle(document.querySelector('.kpi-value')).fontSize),
          tabZ: parseInt(getComputedStyle(document.querySelector('#mainTabs')).zIndex, 10),
          headerHeight: Math.round(document.querySelector('header').getBoundingClientRect().height)
        })""")
        self.assertLessEqual(metrics["document"], metrics["viewport"] + 1, "mobile layout must not overflow horizontally")
        self.assertLessEqual(metrics["tabFont"], 14.5, "mobile navigation text should not inherit oversized desktop text")
        self.assertLessEqual(metrics["kpiFont"], 27, "mobile KPI figures should remain compact")
        self.assertLess(metrics["tabZ"], 10050, "sticky navigation must not cover full-screen dialogs")
        mascot = self.page.locator(".tepcon-card")
        self.assertTrue(mascot.count(), "the animated Tepcon mascot should remain available")
        mascot_style = self.page.evaluate("""() => {
          const card = document.querySelector('.tepcon-card');
          const bunny = card.querySelector('.tepcon-bunny');
          const speech = card.querySelector('.tepcon-speech');
          const rect = card.getBoundingClientRect();
          return {
            y: rect.top,
            height: window.innerHeight,
            cardPointerEvents: getComputedStyle(card).pointerEvents,
            bunnyPointerEvents: getComputedStyle(bunny).pointerEvents,
            speechPointerEvents: getComputedStyle(speech).pointerEvents
          };
        }""")
        self.assertEqual(mascot_style["cardPointerEvents"], "none", "empty mascot wrapper must not intercept taps")
        self.assertEqual(mascot_style["bunnyPointerEvents"], "auto", "mascot must remain draggable")
        self.assertEqual(mascot_style["speechPointerEvents"], "auto", "mascot speech bubble must remain tappable")
        self.assertGreater(mascot_style["y"], mascot_style["height"] * 0.5, "mobile mascot should start in the lower screen area")

        # Exercise every main tab at phone width, including tabs outside the
        # initially visible horizontal portion of the rail.
        for view_id in ("overview", "wide-reserve", "imbalance", "area", "renewable",
                        "solar-sources", "alerts", "weather", "advanced-monitor"):
            tab = self.page.locator(f'#mainTabs .tab[data-view="{view_id}"]')
            tab.scroll_into_view_if_needed()
            tab.click()
            self.assertEqual(tab.get_attribute("aria-selected"), "true", view_id)
            self.assertTrue(self.page.locator("#" + view_id).evaluate("(node) => node.classList.contains('active')"), view_id)

        # Verify the compact font preference remains directly tappable.
        self.page.evaluate("window.scrollTo(0, 0)")
        standard = self.page.locator('[data-readability-size="standard"]')
        standard.click()
        self.assertEqual(self.page.locator("body").get_attribute("data-pgm-font-scale"), "standard")
        self.assertEqual(standard.get_attribute("aria-pressed"), "true")

        # Weather controls must sit above the map and respond to touch/click.
        self.page.locator('#mainTabs .tab[data-view="weather"]').click()
        self.page.wait_for_selector("#weatherNowcastMap", timeout=15000)
        modes = self.page.locator('#weatherNowcastModes button[data-nowcast-mode="shortterm"]')
        modes.click()
        self.assertEqual(modes.get_attribute("aria-pressed"), "true")
        previous = self.page.locator("#weatherNowcastPrev")
        next_button = self.page.locator("#weatherNowcastNext")
        self.assertTrue(previous.is_visible())
        self.assertTrue(next_button.is_visible())
        previous.click()
        next_button.click()
        self.page.locator("#weatherNowcastExpand").click()
        self.assertTrue(self.page.locator("#weatherRadarModal").is_visible())
        self.page.locator("#weatherRadarClose").click()
        self.assertFalse(self.page.locator("#weatherRadarModal").is_visible())

    def test_responsive_density_keeps_text_readable_and_spacing_compact(self) -> None:
        # Exercise desktop, tablet and common phone widths without reloading.
        for width in (1440, 1024, 768, 430, 390, 360):
            with self.subTest(viewport_width=width):
                self.page.set_viewport_size({"width": width, "height": 900})
                self.page.wait_for_timeout(100)
                metrics = self.page.evaluate("""() => {
                  const main = document.querySelector('main');
                  const panel = document.querySelector('#overview .grid2 > .panel');
                  const small = document.querySelector('#overview .balance-history-note');
                  const tabs = document.querySelector('#mainTabs');
                  const action = document.querySelector('#manualUpdateBtn');
                  const grid = document.querySelector('#overview .grid2');
                  const kpis = document.querySelector('#overview .kpis');
                  return {
                    viewport: innerWidth,
                    document: document.documentElement.scrollWidth,
                    main: Math.round(main.getBoundingClientRect().width),
                    bodyFont: parseFloat(getComputedStyle(document.body).fontSize),
                    metaFont: parseFloat(getComputedStyle(small).fontSize),
                    panelPadding: parseFloat(getComputedStyle(panel).paddingLeft),
                    gridGap: parseFloat(getComputedStyle(grid).columnGap),
                    kpiColumns: getComputedStyle(kpis).gridTemplateColumns.split(' ').length,
                    tabZ: parseInt(getComputedStyle(tabs).zIndex, 10),
                    actionHeight: Math.round(action.getBoundingClientRect().height)
                  };
                }""")
                self.assertLessEqual(metrics["document"], metrics["viewport"] + 1,
                                     "page must not overflow horizontally")
                self.assertLessEqual(metrics["main"], metrics["viewport"] + 1,
                                     "main content must fit the viewport")
                self.assertGreaterEqual(metrics["bodyFont"], 15,
                                        "body text should remain comfortably readable")
                self.assertGreaterEqual(metrics["metaFont"], 12,
                                        "secondary text should not become too small")
                self.assertLessEqual(metrics["gridGap"], 12,
                                     "card spacing should remain compact")
                self.assertGreaterEqual(metrics["actionHeight"], 40,
                                        "primary actions should remain easy to tap")

                if width <= 700:
                    self.assertLessEqual(metrics["panelPadding"], 11,
                                         "mobile cards should use compact padding")
                    self.assertEqual(metrics["kpiColumns"], 2,
                                     "mobile KPI cards should use a compact two-column grid")
                    self.assertLess(metrics["tabZ"], 10050,
                                    "sticky tabs must not cover the floating assistant")
                elif width <= 1024:
                    self.assertEqual(metrics["kpiColumns"], 2,
                                     "tablet KPI cards should use two columns")
                else:
                    self.assertGreaterEqual(metrics["kpiColumns"], 4,
                                            "desktop KPI cards should use the available width")


    def test_no_uncaught_browser_exceptions(self) -> None:
        self.page.wait_for_timeout(3500)
        self.assertEqual(self.page_errors, [], "uncaught JavaScript exceptions: " + " | ".join(self.page_errors))


if __name__ == "__main__":
    unittest.main(verbosity=2)
