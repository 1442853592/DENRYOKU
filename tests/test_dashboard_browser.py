"""Browser smoke tests for the POWER GRID MONITOR dashboard.

Run from the repository root after starting a local HTTP server:
  python -m playwright install chromium
  python tests/test_dashboard_browser.py
"""
from __future__ import annotations

import json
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

        self.radar_requests: list[str] = []
        self.page.on(
            "request",
            lambda request: self.radar_requests.append(request.url)
            if "jmatile/data/nowc/targetTimes_" in request.url
            or "jmatile/data/rasrf/targetTimes.json" in request.url
            else None,
        )
        response = self.page.goto(BASE_URL, wait_until="domcontentloaded", timeout=60000)
        self.assertIsNotNone(response, "dashboard navigation did not return a response")
        self.assertEqual(response.status, 200, "dashboard did not return HTTP 200")
        self.page.wait_for_selector("#mainTabs .tab[data-view]", timeout=30000)
        self.page.wait_for_timeout(1200)

    def tearDown(self) -> None:
        self.page.close()

    def test_main_tabs_are_accessible_and_switch_all_views(self) -> None:
        tabs = self.page.locator("#mainTabs .tab[data-view]")
        self.assertEqual(tabs.count(), 10, "the dashboard should expose ten main views including demand forecast")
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

    def test_demand_forecast_tab_renders_and_switches_horizons(self) -> None:
        tab = self.page.locator('#mainTabs .tab[data-view="demand-forecast"]')
        tab.click()
        view = self.page.locator("#demand-forecast")
        self.assertTrue(view.evaluate("(node) => node.classList.contains('active')"))
        self.page.wait_for_function(
            "() => document.querySelector('#dfTableCount')?.textContent === '24時間'",
            timeout=30000,
        )
        self.assertEqual(self.page.locator("#dfRows tr").count(), 24)
        self.assertTrue(self.page.locator("#dfChart").is_visible())
        self.assertGreater(
            int(self.page.locator("#dfChart").get_attribute("data-history-points") or "0"),
            0,
            "the chart should overlay recent observed demand",
        )
        self.assertEqual(self.page.locator("#dfChart").get_attribute("data-forecast-points"), "24")
        self.assertGreater(
            self.page.locator("#dfChart").evaluate("(node) => node.getBoundingClientRect().width"),
            200,
        )
        self.page.locator('.df-horizon[data-hours="48"]').click()
        self.assertEqual(self.page.locator("#dfTableCount").text_content(), "48時間")
        self.assertEqual(self.page.locator("#dfRows tr").count(), 48)
        self.page.locator('.df-horizon[data-hours="72"]').click()
        self.assertEqual(self.page.locator("#dfTableCount").text_content(), "72時間")
        self.assertEqual(self.page.locator("#dfRows tr").count(), 72)
        self.page.locator("#dfAreaSelect").select_option("北海道")
        self.assertEqual(self.page.locator("#dfAreaSelect").input_value(), "北海道")
        self.assertNotIn("NaN", self.page.locator("#dfValidation").text_content())
        self.assertTrue(self.page.locator("#dfModelSummary").is_visible())
        self.assertTrue(self.page.locator("#dfModelSummary").text_content())
        self.assertTrue(self.page.locator("#dfHumidityRange").is_visible())
        self.assertTrue(self.page.locator("#dfWeatherVariables").is_visible())
        self.assertIn("灰田式24時刻回帰", self.page.locator("#dfModelSummary").text_content())
        self.assertIn("採用", self.page.locator("#dfModelSummary").text_content())
        self.assertIn("被覆率", self.page.locator("#dfAccuracyNote").text_content())
        self.assertEqual(self.page.locator("#demand-forecast .df-table thead th").count(), 7)

    def test_keyboard_navigation_moves_between_main_tabs(self) -> None:
        first = self.page.locator('#mainTabs .tab[data-view="overview"]')
        self.page.evaluate("""() => {
            window.__pgmMainTabKeyTrace = [];
            document.addEventListener('keydown', event => {
                if (event.target?.closest?.('#mainTabs .tab[data-view]')) {
                    window.__pgmMainTabKeyTrace.push({
                        key: event.key,
                        target: event.target.closest('.tab[data-view]')?.dataset.view,
                        defaultPrevented: event.defaultPrevented
                    });
                }
            }, true);
        }""")
        first.focus()
        first.press("ArrowRight")
        second = self.page.locator('#mainTabs .tab[data-view="demand-forecast"]')
        diagnostic = self.page.evaluate("""() => ({
            trace: window.__pgmMainTabKeyTrace,
            tabs: [...document.querySelectorAll('#mainTabs .tab[data-view]')].map(tab => ({
                view: tab.dataset.view,
                active: tab.classList.contains('active'),
                selected: tab.getAttribute('aria-selected'),
                keyboardBound: tab.dataset.keyboardBound,
                focused: document.activeElement === tab,
                visible: tab.getClientRects().length > 0
            })),
            activeView: document.querySelector('.view.active')?.id,
            reorderMode: document.querySelector('#mainTabs')?.classList.contains('reorder-mode')
        })""")
        self.assertEqual(second.get_attribute("aria-selected"), "true", str(diagnostic))
        self.assertTrue(second.evaluate("(node) => document.activeElement === node"), str(diagnostic))
        second.press("End")
        last = self.page.locator('#mainTabs .tab[data-view="advanced-monitor"]')
        self.assertEqual(last.get_attribute("aria-selected"), "true", str(diagnostic))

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
        targets = (
            "#weatherGoogleCard", "#weatherRain24Panel", "#weatherDailyPanel",
            "#weatherHourlyPanel", "#weatherDetailPanel", "#weatherModelPanel",
            "#weatherSourcePanel",
        )
        for target in targets:
            self.assertEqual(self.page.locator(f'.weather-section-nav a[href="{target}"]').count(), 1, target)
            self.assertEqual(self.page.locator(target).count(), 1, target)
        self.assertEqual(self.page.locator("#weatherNowcastPanel").count(), 0,
                         "rain radar panel should be temporarily removed")
        self.assertEqual(self.page.locator("#weatherRadarModal").count(), 0,
                         "rain radar expansion modal should be removed")
        self.assertTrue(self.page.locator(".weather-selected-layout").is_visible())
        alert_layout = self.page.locator("#weatherAlerts").evaluate(
            "(node) => getComputedStyle(node).flexDirection"
        )
        self.assertEqual(alert_layout, "row", "JMA alert heading and message should be arranged horizontally")
        self.page.wait_for_selector("#weatherNow .weather-google-current", timeout=20000)
        daily_alignment = self.page.locator("#weatherDaily").evaluate("""host => {
            const card = document.createElement("button");
            card.className = "weather-day";
            const icon = document.createElement("span");
            icon.className = "weather-day-icon";
            const flow = document.createElement("span");
            flow.className = "weather-weather-flow weather-weather-flow--daily";
            flow.textContent = "🌧️ → ☁️";
            icon.appendChild(flow);
            card.appendChild(icon);
            host.appendChild(card);
            const result = {
                icon: getComputedStyle(icon).justifyContent,
                flow: getComputedStyle(flow).justifyContent
            };
            card.remove();
            return result;
        }""")
        self.assertEqual(daily_alignment["icon"], "center", "weekly forecast icons should be centered")
        self.assertEqual(daily_alignment["flow"], "center", "weather transition should be centered as one group")
        rain24_layout = self.page.locator("#weatherRain24Hours").evaluate("""host => {
            const probe = document.createElement("button");
            probe.className = "weather-rain24-hour is-current-time";
            host.appendChild(probe);
            const result = {
                flow: getComputedStyle(host).gridAutoFlow,
                overflowX: getComputedStyle(host).overflowX,
                highlighted: getComputedStyle(probe).borderTopColor
            };
            probe.remove();
            return result;
        }""")
        self.assertEqual(rain24_layout["flow"], "column", "24-hour rain timeline should scroll horizontally")
        self.assertIn(rain24_layout["overflowX"], ("auto", "scroll"), "24-hour rain timeline should be horizontally scrollable")
        self.assertNotEqual(rain24_layout["highlighted"], "rgba(0, 0, 0, 0)", "current rain time should be highlighted")

        daily = self.page.locator("#weatherDaily button[data-weather-date]")
        self.assertGreaterEqual(daily.count(), 3, "weekly forecast cards are missing")
        chosen = daily.nth(1)
        chosen.click()
        self.assertEqual(chosen.get_attribute("aria-pressed"), "true")
        selected_date = chosen.get_attribute("data-weather-date")
        hero = self.page.locator("#weatherNow .weather-google-current")
        self.assertEqual(hero.get_attribute("data-selected-date"), selected_date)
        self.assertEqual(self.page.locator("#weatherNow .weather-current-scene").count(), 0)
        self.assertEqual(self.page.locator("#weatherNow .weather-current-metric").count(), 4)

        self.page.wait_for_function(
            "() => document.querySelectorAll('#weatherRain24Hours [data-rain24-slot]').length >= 48"
        )
        rain24 = self.page.locator("#weatherRain24Hours [data-rain24-slot]")
        self.assertEqual(rain24.count(), 48, "the selected day should expose 48 half-hour selection marks")
        selected_rain = self.page.locator("#weatherRain24Selected")
        rain24.nth(3).click()
        self.assertIn("01:30選択", selected_rain.text_content())
        self.assertEqual(rain24.nth(3).get_attribute("aria-pressed"), "true")

        self.assertGreater(self.page.locator("#weatherDaily .weather-weather-flow").count(), 0)
        self.assertTrue(self.page.locator(".weather-forecast-grid").is_visible())
        self.assertTrue(self.page.locator(".weather-analysis-grid").is_visible())
        self.assertLess(
            self.page.locator("#weatherDailyPanel").evaluate("(node) => [...node.parentElement.children].indexOf(node)"),
            self.page.locator("#weatherHourlyPanel").evaluate("(node) => [...node.parentElement.children].indexOf(node)"),
            "weekly forecast should appear before detailed hourly forecast",
        )
        layout = self.page.locator(".weather-selected-layout").evaluate(
            "(node) => getComputedStyle(node).gridTemplateColumns.split(' ').length"
        )
        self.assertEqual(layout, 1, "current weather should use the full available width")
        self.assertTrue(self.page.locator("#weatherRain24Panel").is_visible())
        self.assertTrue(self.page.locator("#weatherSourceCards").is_visible())
        self.assertTrue(self.page.locator("#weatherModelRows").is_visible())
        precipitation = self.page.locator('#weatherMetricTabs button[data-weather-metric="precipitation"]')
        precipitation.click()
        self.assertEqual(precipitation.get_attribute("aria-pressed"), "true")
        self.assertTrue(self.page.locator("#weatherMetricGraph").is_visible())
        wind = self.page.locator('#weatherMetricTabs button[data-weather-metric="wind"]')
        wind.click()
        self.assertEqual(wind.get_attribute("aria-pressed"), "true")
        self.assertEqual(self.radar_requests, [], "weather forecasts must not call JMA radar tile-time APIs")

    def test_weather_visual_refresh_layout_and_readability(self) -> None:
        self.page.locator('#mainTabs .tab[data-view="weather"]').click()
        self.page.wait_for_selector("#weatherGoogleCard", timeout=20000)
        self.page.wait_for_selector("#weatherNow .weather-google-current", timeout=20000)

        desktop = self.page.locator("#weatherGoogleCard").evaluate("""card => {
            const main = card.querySelector(".weather-google-main");
            const metrics = card.querySelector(".weather-current-meta");
            const nav = document.querySelector("#weather .weather-section-nav");
            return {
                mainColumns: getComputedStyle(main).gridTemplateColumns.trim().split(/\\s+/).length,
                metricColumns: getComputedStyle(metrics).gridTemplateColumns.trim().split(/\\s+/).length,
                navOverflow: getComputedStyle(nav).overflowX
            };
        }""")
        self.assertEqual(desktop["mainColumns"], 1, "current weather hero should not reserve an empty illustration column")
        self.assertEqual(desktop["metricColumns"], 4, "desktop weather metrics should remain in one readable row")
        self.assertIn(desktop["navOverflow"], ("auto", "scroll"), "weather section navigation should remain horizontally accessible")

        self.page.set_viewport_size({"width": 390, "height": 844})
        mobile = self.page.locator("#weather").evaluate("""root => {
            const summary = root.querySelector(".weather-summary-strip");
            const daily = root.querySelector("#weatherDaily");
            const hourly = root.querySelector("#weatherHourly");
            const rain = root.querySelector("#weatherRain24Hours");
            const metrics = root.querySelector(".weather-current-meta");
            return {
                summaryColumns: getComputedStyle(summary).gridTemplateColumns.trim().split(/\\s+/).length,
                dailyFlow: getComputedStyle(daily).gridAutoFlow,
                hourlyDisplay: getComputedStyle(hourly).display,
                hourlyOverflow: getComputedStyle(hourly).overflowX,
                rainFlow: getComputedStyle(rain).gridAutoFlow,
                rainOverflow: getComputedStyle(rain).overflowX,
                metricColumns: getComputedStyle(metrics).gridTemplateColumns.trim().split(/\\s+/).length
            };
        }""")
        self.assertEqual(mobile["summaryColumns"], 2, "mobile weather status cards should use two columns")
        self.assertEqual(mobile["dailyFlow"], "column", "mobile weekly forecast should scroll horizontally")
        self.assertEqual(mobile["hourlyDisplay"], "flex", "mobile hourly forecast should be a horizontal card rail")
        self.assertIn(mobile["hourlyOverflow"], ("auto", "scroll"), "mobile hourly forecast should scroll horizontally")
        self.assertEqual(mobile["rainFlow"], "column", "mobile rain timeline should remain horizontal")
        self.assertIn(mobile["rainOverflow"], ("auto", "scroll"), "mobile rain timeline should scroll horizontally")
        self.assertEqual(mobile["metricColumns"], 2, "mobile current-weather metrics should use a readable two-column grid")

        # Test the real CSS layout independently of forecast API availability.
        # The daily forecast may be empty in CI when external weather feeds are unavailable.
        for viewport in ({"width": 1280, "height": 900}, {"width": 390, "height": 844}):
            self.page.set_viewport_size(viewport)
            icon_centering = self.page.locator("#weatherDaily").evaluate("""host => {
                const card = document.createElement("button");
                card.type = "button";
                card.className = "weather-day";
                const name = document.createElement("b");
                name.className = "weather-day-name";
                name.textContent = "月";
                const slot = document.createElement("span");
                slot.className = "weather-day-icon";
                const flow = document.createElement("span");
                flow.className = "weather-weather-flow weather-weather-flow--daily";
                for (const [cls, value] of [
                    ["weather-flow-icon", "🌧️"],
                    ["weather-flow-arrow", "→"],
                    ["weather-flow-icon", "☁️"]
                ]) {
                    const item = document.createElement("span");
                    item.className = cls;
                    item.textContent = value;
                    flow.appendChild(item);
                }
                slot.appendChild(flow);
                card.append(name, slot);
                host.appendChild(card);
                const cardRect = card.getBoundingClientRect();
                const slotRect = slot.getBoundingClientRect();
                const flowRect = flow.getBoundingClientRect();
                const cardStyle = getComputedStyle(card);
                const paddingLeft = parseFloat(cardStyle.paddingLeft) || 0;
                const paddingRight = parseFloat(cardStyle.paddingRight) || 0;
                const borderLeft = parseFloat(cardStyle.borderLeftWidth) || 0;
                const borderRight = parseFloat(cardStyle.borderRightWidth) || 0;
                const contentLeft = cardRect.left + borderLeft + paddingLeft;
                const contentWidth = cardRect.width - borderLeft - borderRight - paddingLeft - paddingRight;
                const result = {
                    contentCenter: contentLeft + contentWidth / 2,
                    slotCenter: (slotRect.left + slotRect.right) / 2,
                    flowCenter: (flowRect.left + flowRect.right) / 2,
                    contentWidth,
                    slotWidth: slotRect.width
                };
                card.remove();
                return result;
            }""")
            self.assertGreater(icon_centering["contentWidth"], 0, "weekly forecast test card should have layout width")
            self.assertGreaterEqual(icon_centering["slotWidth"], icon_centering["contentWidth"] * 0.98,
                                    "weekly weather icon slot should span the card content width")
            self.assertAlmostEqual(icon_centering["slotCenter"], icon_centering["contentCenter"], delta=1.5,
                                   msg="daily icon slot should span and center on the card content axis")
            self.assertAlmostEqual(icon_centering["flowCenter"], icon_centering["slotCenter"], delta=1.5,
                                   msg="daily weather transition group should be centered inside its full-width slot")

    def test_desktop_layout_customizer_reorders_resizes_and_persists(self) -> None:
        toolbar = self.page.locator("#pgmLayoutToolbar")
        entry = self.page.locator("#pgmLayoutToggle")
        self.assertTrue(entry.is_visible(), "layout editor entry should sit beside the main action buttons")
        self.assertFalse(toolbar.is_visible(), "layout editing controls should be hidden during normal use")
        self.assertFalse(self.page.locator("#tabReorderToolbar").is_visible(),
                         "screen navigation editor should stay inside the closed layout editor")
        self.assertEqual(
            self.page.locator("#tabReorderToolbar").evaluate("(node) => node.parentElement.id"),
            "pgmLayoutToolbar",
            "screen navigation editor should be nested inside the layout editor",
        )
        self.assertEqual(entry.get_attribute("aria-pressed"), "false")

        cards = self.page.locator("#overview .grid2 > .panel")
        self.assertEqual(cards.count(), 2, "overview should expose two movable cards in its first grid")
        original_order = cards.evaluate_all("(nodes) => nodes.map(node => node.dataset.pgmLayoutBlockKey)")
        entry.click()
        self.assertTrue(toolbar.is_visible(), "editing toolbar should appear only after entering edit mode")
        self.assertTrue(self.page.locator("#tabReorderToolbar").is_visible(),
                        "screen navigation editor should appear inside the layout editor")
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
        x_handle = first_card.locator(':scope > [data-pgm-layout-resize="x"]')
        x_box = x_handle.bounding_box()
        self.page.mouse.move(x_box["x"] + x_box["width"] / 2, x_box["y"] + x_box["height"] / 2)
        self.page.mouse.down()
        self.page.mouse.move(x_box["x"] + x_box["width"] / 2 + 500,
                             x_box["y"] + x_box["height"] / 2, steps=6)
        self.page.mouse.up()
        initial_height = first_card.evaluate("(node) => node.getBoundingClientRect().height")
        both_handle = first_card.locator(':scope > [data-pgm-layout-resize="both"]')
        # The resized card can extend below the initial viewport. Bring its
        # corner grip into the viewport before sending real pointer events.
        both_handle.scroll_into_view_if_needed()
        both_box = both_handle.bounding_box()
        self.page.mouse.move(both_box["x"] + both_box["width"] / 2,
                             both_box["y"] + both_box["height"] / 2)
        self.page.mouse.down()
        self.page.mouse.move(both_box["x"] + both_box["width"] / 2 + 20,
                             both_box["y"] + both_box["height"] / 2 + 55, steps=6)
        self.page.mouse.up()
        resized = first_card.evaluate("(node) => ({gridColumn: node.style.gridColumn, height: node.style.height})")
        self.assertTrue(resized["gridColumn"].startswith("span "), "horizontal resize should widen the grid span")
        self.assertGreater(float(resized["height"].replace("px", "")), initial_height,
                           "vertical resize should increase panel height")

        stored = self.page.evaluate("JSON.parse(localStorage.getItem('pgm_desktop_layout_v1'))")
        self.assertTrue(stored["orders"], "customized order should be saved")
        self.assertTrue(stored["sizes"], "customized width and height should be saved")

        self.page.reload(wait_until="domcontentloaded")
        self.page.wait_for_selector("#pgmLayoutToolbar", state="attached", timeout=15000)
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
        self.page.wait_for_selector("#pgmLayoutToolbar", state="attached", timeout=15000)
        self.assertFalse(self.page.locator("#pgmLayoutToolbar").is_visible(),
                         "layout editor toolbar should be hidden after reload")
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

    def test_mobile_screen_navigation_is_nested_in_layout_editor(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        entry = self.page.locator("#pgmLayoutToggle")
        navigation_editor = self.page.locator("#tabReorderToolbar")
        self.assertTrue(entry.is_visible(), "mobile users should be able to open navigation settings")
        self.assertFalse(navigation_editor.is_visible(),
                         "navigation settings should be hidden outside layout editing")
        entry.click()
        self.assertTrue(navigation_editor.is_visible(),
                        "navigation settings should appear within the opened layout editor")
        self.assertEqual(
            navigation_editor.evaluate("(node) => node.parentElement.id"),
            "pgmLayoutToolbar",
        )
        self.page.locator("#tabReorderToggle").click()
        self.assertIn("reorder-mode", self.page.locator("#mainTabs").get_attribute("class"))
        self.page.locator("#tabReorderToggle").click()
        entry.click()
        self.assertFalse(navigation_editor.is_visible())

    def test_occto_wide_reserve_panel_is_confined_to_its_own_tab(self) -> None:
        for viewport in ({"width": 390, "height": 844}, {"width": 1366, "height": 900}):
            self.page.set_viewport_size(viewport)
            for view_id in ("imbalance", "advanced-monitor"):
                self.page.locator(f'#mainTabs .tab[data-view="{view_id}"]').click()
                self.page.wait_for_function(
                    "viewId => document.querySelector('#' + viewId)?.classList.contains('active')",
                    arg=view_id,
                    timeout=5000,
                )
                state = self.page.evaluate("""(viewId) => {
                    const target = document.getElementById(viewId);
                    const panel = document.getElementById('occtoReservePanel');
                    const wide = document.getElementById('wide-reserve');
                    return {
                        activeViews: [...document.querySelectorAll('.view.active')].map(node => node.id),
                        panelOwner: panel?.closest('.view')?.id || null,
                        panelInWideReserve: !!wide && !!panel && wide.contains(panel),
                        panelInsideTarget: !!target && !!panel && target.contains(panel),
                        summaryInsideTarget: !!target && !!target.querySelector('.occto-block-summary'),
                    };
                }""", view_id)
                self.assertEqual(state["activeViews"], [view_id])
                self.assertFalse(self.page.locator("#" + view_id).evaluate("(node) => node.hidden"))
                self.assertTrue(
                    self.page.locator(".view:not(.active)").evaluate_all(
                        "(nodes) => nodes.every(node => node.hidden)"
                    ),
                    "every non-active view must carry the HTML hidden state",
                )
                self.assertEqual(state["panelOwner"], "wide-reserve")
                self.assertTrue(state["panelInWideReserve"])
                self.assertFalse(state["panelInsideTarget"])
                visibility = self.page.evaluate("""() => {
                    const wide = document.getElementById('wide-reserve');
                    const panel = document.getElementById('occtoReservePanel');
                    return {
                        wideDisplay: getComputedStyle(wide).display,
                        panelDisplay: getComputedStyle(panel).display,
                        wideHeight: wide.getBoundingClientRect().height,
                        panelHeight: panel.getBoundingClientRect().height,
                        panelInlineDisplay: panel.style.getPropertyValue('display'),
                        panelInlinePriority: panel.style.getPropertyPriority('display'),
                    };
                }""")
                self.assertEqual(visibility["wideDisplay"], "none")
                self.assertEqual(visibility["panelDisplay"], "none")
                self.assertEqual(visibility["wideHeight"], 0)
                self.assertEqual(visibility["panelHeight"], 0)
                self.assertEqual(visibility["panelInlineDisplay"], "none")
                self.assertEqual(visibility["panelInlinePriority"], "important")
                self.assertFalse(state["summaryInsideTarget"])

        self.page.locator('#mainTabs .tab[data-view="wide-reserve"]').click()
        self.page.wait_for_function(
            "() => document.querySelector('#wide-reserve')?.classList.contains('active')",
            timeout=5000,
        )
        self.assertTrue(self.page.locator("#wide-reserve #occtoReservePanel").count() == 1)
        self.assertEqual(self.page.locator("#imbalance #occtoReservePanel").count(), 0)
        self.assertEqual(self.page.locator("#advanced-monitor #occtoReservePanel").count(), 0)

    def test_mobile_tab_selection_stays_on_requested_view(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        imbalance = self.page.locator('#mainTabs .tab[data-view="imbalance"]')
        wide_reserve = self.page.locator('#mainTabs .tab[data-view="wide-reserve"]')
        imbalance.click()
        self.page.wait_for_timeout(1800)
        self.assertTrue(self.page.locator("#imbalance").evaluate("(node) => node.classList.contains('active')"))
        self.assertEqual(imbalance.get_attribute("aria-selected"), "true")
        self.assertFalse(self.page.locator("#wide-reserve").evaluate("(node) => node.classList.contains('active')"))
        wide_reserve.click()
        self.page.wait_for_timeout(400)
        imbalance.click()
        self.page.wait_for_timeout(1800)
        self.assertTrue(self.page.locator("#imbalance").evaluate("(node) => node.classList.contains('active')"))
        self.assertEqual(self.page.locator('#mainTabs .tab.active').get_attribute("data-view"), "imbalance")

    def test_mobile_occto_rows_and_weather_forecast_selectors_are_compact(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.locator('#mainTabs .tab[data-view="wide-reserve"]').click()
        self.page.wait_for_selector("#occtoAreaRows", timeout=15000)
        self.page.wait_for_selector("#occtoWideRows", timeout=15000)
        # The table bodies exist before the asynchronous OCCTO request resolves.
        # Wait for actual rows, not the initial one-cell loading placeholders.
        try:
            self.page.wait_for_function("""() => {
                const area = document.querySelector('#occtoAreaRows tr');
                const block = document.querySelector('#occtoWideRows tr');
                return area?.cells?.length === 5 && block?.cells?.length === 6;
            }""", timeout=30000)
        except Exception as error:
            diagnostic = self.page.evaluate("""async () => {
                let fileProbe;
                try {
                    const response = await fetch('occto_reserve.json', {cache: 'no-store'});
                    const payload = response.ok ? await response.json() : null;
                    fileProbe = {
                        status: response.status,
                        dataType: payload?.dataType,
                        records: payload?.records?.length,
                        blocks: payload?.blocks?.length
                    };
                } catch (probeError) {
                    fileProbe = {error: String(probeError)};
                }
                return {
                    status: document.querySelector('#occtoStatus')?.textContent,
                    hint: document.querySelector('#occtoModeHint')?.textContent,
                    selectedAt: document.querySelector('#occtoSelectedAt')?.textContent,
                    areaRow: document.querySelector('#occtoAreaRows')?.innerHTML,
                    blockRow: document.querySelector('#occtoWideRows')?.innerHTML,
                    activeView: document.querySelector('.view.active')?.id,
                    mode: typeof occtoMode !== 'undefined' ? occtoMode : 'unavailable',
                    resolvedMode: typeof occtoResolvedMode !== 'undefined' ? occtoResolvedMode : 'unavailable',
                    reserveRecords: typeof occtoReserve !== 'undefined' ? occtoReserve?.records?.length : 'unavailable',
                    loadInFlight: typeof occtoLoadPromises !== 'undefined' ? Boolean(occtoLoadPromises.next) : 'unavailable',
                    fileProbe
                };
            }""")
            self.fail(f"OCCTO rows were not rendered: {diagnostic}; wait error: {error}")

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
            wideHeadDisplay: getComputedStyle(document.querySelector('#wide-reserve .occto-block-summary thead')).display,
            wideBodyDisplay: getComputedStyle(blockBody).display,
            wideRowDisplay: blockRow ? getComputedStyle(blockRow).display : '',
            wideTableWidth: document.querySelector('#wide-reserve .occto-block-summary table').getBoundingClientRect().width,
            wideShellWidth: document.querySelector('#wide-reserve .occto-block-summary').clientWidth,
            wideShellScrollWidth: document.querySelector('#wide-reserve .occto-block-summary').scrollWidth,
            wideCellFont: blockRow ? parseFloat(getComputedStyle(blockRow.cells[2]).fontSize) : 0,
            wideCellLabel: document.querySelector('#wide-reserve .occto-block-summary thead th:nth-child(3)').textContent.trim()
          };
        }""")
        self.assertLessEqual(reserve_styles["document"], reserve_styles["viewport"] + 1)
        self.assertEqual(reserve_styles["areaBodyDisplay"], "table-row-group")
        self.assertEqual(reserve_styles["blockBodyDisplay"], "table-row-group")
        self.assertEqual(reserve_styles["areaRowDisplay"], "table-row")
        self.assertEqual(reserve_styles["blockRowDisplay"], "table-row")
        self.assertEqual(reserve_styles["wideHeadDisplay"], "table-header-group")
        self.assertGreater(reserve_styles["wideTableWidth"], reserve_styles["wideShellWidth"],
                           "mobile summary must retain PC-style columns inside a swipeable frame")
        self.assertGreater(reserve_styles["wideShellScrollWidth"], reserve_styles["wideShellWidth"],
                           "summary table must scroll inside its own frame")
        self.assertEqual(reserve_styles["wideCellLabel"], "広域予備率")
        self.assertGreaterEqual(reserve_styles["wideCellFont"], 12,
                             "wide block values should remain readable on phones")
        self.assertIn(reserve_styles["shellMaxHeight"], ("none", "0px"))
        self.assertEqual(reserve_styles["historyTableDisplay"], "table")
        self.assertEqual(reserve_styles["historyBodyDisplay"], "table-row-group")

        # Check the complete wide-reserve view at phone widths: only the two
        # timeline tables may scroll horizontally; cards and controls must fit.
        for width in (430, 390, 360):
            self.page.set_viewport_size({"width": width, "height": 844})
            mobile_metrics = self.page.evaluate("""() => {
              const root = document.querySelector('#wide-reserve');
              const panel = document.querySelector('#occtoReservePanel');
              const blockTable = document.querySelector('#wide-reserve .occto-block-summary table');
              const blockRow = document.querySelector('#occtoWideRows tr');
              const blockShell = document.querySelector('#wide-reserve .occto-wide-shell');
              const blockSummaryShell = document.querySelector('#wide-reserve .occto-block-summary');
              const blockHistory = blockShell.querySelector('.occto-history');
              const areaShell = document.querySelector('#wide-reserve .occto-area-shell');
              const areaHistory = areaShell.querySelector('.occto-history');
              const cell = blockRow?.cells?.[2];
              const slot = blockHistory.querySelector('thead th:nth-child(2)');
              return {
                viewport: innerWidth,
                document: document.documentElement.scrollWidth,
                rootWidth: root.getBoundingClientRect().width,
                panelWidth: panel.getBoundingClientRect().width,
                panelScrollWidth: panel.scrollWidth,
                blockTableWidth: blockTable.getBoundingClientRect().width,
                blockSummaryWidth: blockSummaryShell.clientWidth,
                blockSummaryScrollWidth: blockSummaryShell.scrollWidth,
                blockHeadDisplay: getComputedStyle(blockTable.tHead).display,
                blockBodyDisplay: getComputedStyle(blockTable.tBodies[0]).display,
                blockRowDisplay: blockRow ? getComputedStyle(blockRow).display : '',
                blockCellFont: cell ? parseFloat(getComputedStyle(cell).fontSize) : 0,
                blockCellLabel: blockTable.tHead.rows[0].cells[2].textContent.trim(),
                blockShellOverflow: getComputedStyle(blockSummaryShell).overflowX,
                blockHistoryWidth: blockHistory.getBoundingClientRect().width,
                blockShellClientWidth: blockShell.clientWidth,
                areaHistoryWidth: areaHistory.getBoundingClientRect().width,
                areaShellClientWidth: areaShell.clientWidth,
                slotWidth: slot ? slot.getBoundingClientRect().width : 0,
                switcherWidth: document.querySelector('#occtoPlanSwitcher').getBoundingClientRect().width,
                sourceWidth: document.querySelector('#occtoReservePanel .source-list').getBoundingClientRect().width
              };
            }""")
            self.assertLessEqual(mobile_metrics["document"], width + 1,
                                 f"wide-reserve must not expand the page at {width}px")
            self.assertLessEqual(mobile_metrics["rootWidth"], width + 1)
            self.assertLessEqual(mobile_metrics["panelScrollWidth"], mobile_metrics["panelWidth"] + 1,
                                 f"wide-reserve content must not clip beyond its panel at {width}px")
            self.assertGreater(mobile_metrics["blockTableWidth"], mobile_metrics["blockSummaryWidth"],
                               "PC-style summary columns should remain intact on mobile")
            self.assertGreater(mobile_metrics["blockSummaryScrollWidth"], mobile_metrics["blockSummaryWidth"],
                               "only the summary table frame should scroll horizontally")
            self.assertEqual(mobile_metrics["blockHeadDisplay"], "table-header-group")
            self.assertEqual(mobile_metrics["blockBodyDisplay"], "table-row-group")
            self.assertEqual(mobile_metrics["blockRowDisplay"], "table-row")
            self.assertGreaterEqual(mobile_metrics["blockCellFont"], 12,
                                    "summary values must remain readable")
            self.assertEqual(mobile_metrics["blockCellLabel"], "広域予備率")
            self.assertEqual(mobile_metrics["blockShellOverflow"], "auto")
            self.assertGreater(mobile_metrics["blockHistoryWidth"], mobile_metrics["blockShellClientWidth"],
                               "wide timeline should scroll inside its own shell")
            self.assertGreater(mobile_metrics["areaHistoryWidth"], mobile_metrics["areaShellClientWidth"],
                               "area timeline should scroll inside its own shell")
            self.assertGreaterEqual(mobile_metrics["slotWidth"], 58,
                                    "half-hour cells must remain finger-readable")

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
        self.page.wait_for_selector("#weatherGoogleCard", timeout=15000)
        self.assertEqual(self.page.locator("#weatherNowcastPanel").count(), 0,
                         "mobile weather tab should not contain the paused radar")
        self.assertTrue(self.page.locator("#weatherDailyPanel").is_visible())
        self.assertTrue(self.page.locator("#weatherHourlyPanel").is_visible())
        weather_card_width = self.page.locator("#weatherGoogleCard").evaluate("(node) => node.getBoundingClientRect().width")
        self.assertLessEqual(weather_card_width, viewport + 1, "mobile weather card should fit the viewport")
        self.assertEqual(self.radar_requests, [], "mobile weather load must not fetch radar time indexes")
        self.page.locator('#mainTabs .tab[data-view="overview"]').click()
        self.page.locator(".tepcon-ai-launch").click()
        chat = self.page.locator(".tepcon-ai-panel")
        self.assertTrue(chat.is_visible(), "Tepcon AI chat should open on mobile")
        chat_width = chat.evaluate("(node) => node.getBoundingClientRect().width")
        self.assertLessEqual(chat_width, viewport - 12, "mobile AI chat should stay inside the screen")

    def test_mobile_tepcon_chat_uses_full_viewport_without_forcing_keyboard(self) -> None:
        for viewport in (
            {"width": 390, "height": 844},
            {"width": 360, "height": 740},
            {"width": 430, "height": 932},
        ):
            with self.subTest(viewport=viewport):
                self.page.set_viewport_size(viewport)
                self.page.locator(".tepcon-ai-launch").click()
                chat = self.page.locator(".tepcon-ai-panel")
                self.assertTrue(chat.is_visible(), "Tepcon AI chat should open on a phone")
                metrics = self.page.evaluate("""() => {
                    const panel = document.querySelector('.tepcon-ai-panel');
                    const messages = panel.querySelector('.tepcon-ai-messages');
                    const quick = panel.querySelector('.tepcon-ai-quick');
                    const input = panel.querySelector('.tepcon-ai-input');
                    const form = panel.querySelector('.tepcon-ai-form');
                    const r = panel.getBoundingClientRect();
                    return {
                        panelTop: r.top, panelBottom: r.bottom, panelHeight: r.height,
                        messagesHeight: messages.getBoundingClientRect().height,
                        quickWrap: getComputedStyle(quick).flexWrap,
                        quickScroll: quick.scrollWidth, quickClient: quick.clientWidth,
                        inputFont: parseFloat(getComputedStyle(input).fontSize),
                        focusedInput: document.activeElement === input,
                        formBottom: form.getBoundingClientRect().bottom,
                        pageWidth: document.documentElement.scrollWidth,
                        viewportWidth: innerWidth, viewportHeight: innerHeight
                    };
                }""")
                self.assertLessEqual(metrics["panelTop"], 9, "phone chat should start near the top safe inset")
                self.assertGreaterEqual(metrics["panelHeight"], viewport["height"] - 20,
                                        "phone chat should use nearly the full visible screen")
                self.assertGreater(metrics["messagesHeight"], viewport["height"] * 0.45,
                                   "conversation history should receive most of the screen")
                self.assertEqual(metrics["quickWrap"], "nowrap",
                                 "suggested prompts should use a compact horizontal rail")
                self.assertGreater(metrics["quickScroll"], metrics["quickClient"],
                                   "all suggested prompts should remain reachable by horizontal swipe")
                self.assertGreaterEqual(metrics["inputFont"], 16,
                                        "iPhone input should avoid Safari auto-zoom")
                self.assertFalse(metrics["focusedInput"],
                                 "opening chat must not force the iPhone keyboard over the conversation")
                self.assertLessEqual(metrics["formBottom"], viewport["height"] + 1)
                self.assertLessEqual(metrics["pageWidth"], viewport["width"] + 1,
                                     "chat overlay must not widen the dashboard")
                chat.locator(".tepcon-ai-close").click()

        # A smaller visual viewport simulates the space left above the iOS keyboard.
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.locator(".tepcon-ai-launch").click()
        self.page.set_viewport_size({"width": 390, "height": 430})
        self.page.wait_for_timeout(180)
        keyboard_metrics = self.page.locator(".tepcon-ai-panel").evaluate(
            "(node) => ({top: node.getBoundingClientRect().top, bottom: node.getBoundingClientRect().bottom, height: node.getBoundingClientRect().height})"
        )
        self.assertLessEqual(keyboard_metrics["top"], 9)
        self.assertLessEqual(keyboard_metrics["bottom"], 431,
                             "chat composer and close control must stay inside the reduced viewport")
        self.assertGreaterEqual(keyboard_metrics["height"], 410,
                                "chat should resize to the remaining visible height")

    def test_tepcon_ai_compacts_long_context_before_sending(self) -> None:
        captured: dict[str, object] = {}

        def mock_chat(route) -> None:
            captured["body"] = route.request.post_data or ""
            route.fulfill(
                status=200,
                content_type="application/json",
                body='{"reply":"送信データを整理できたよ。"}',
            )

        self.page.route("**/tepcon-chat", mock_chat)
        self.page.evaluate("""() => {
          const models = {};
          for (let m = 0; m < 4; m++) {
            models['model_' + m] = {
              modelName: 'Forecast model ' + m,
              checkedAt: '2026-12-24T12:00:00+09:00',
              current: {temperature_2m: 12, cloud_cover: 40, precipitation: 0, wind_speed_10m: 3},
              hourly: Array.from({length: 24}, (_, i) => ({
                time: '2026-12-25T' + String(i).padStart(2, '0') + ':00',
                temperature_2m: 10 + i / 3, precipitation_probability: 25,
                precipitation: 0.1, rain: 0, wind_speed_10m: 3, cloud_cover: 40,
                cloud_cover_low: 20, cloud_cover_mid: 30, cloud_cover_high: 50,
                shortwave_radiation: 200, direct_radiation: 120, diffuse_radiation: 80,
                direct_normal_irradiance: 300, sunshine_duration: 2400, is_day: 1
              })),
              daily: Array.from({length: 7}, (_, i) => ({
                date: '2026-12-' + String(25 + i).padStart(2, '0'),
                temperature_2m_max: 15, temperature_2m_min: 5,
                precipitation_probability_max: 30, precipitation_sum: 1
              }))
            };
          }
          window.PGM_WEATHER_AI_CONTEXT = () => ({
            updatedAt: '2026-12-24T12:00:00+09:00', selectedArea: '東京',
            forecastWindowStart: '2026-12-25T00:00', forecastHours: 24, timezone: 'Asia/Tokyo',
            providers: {jma:{name:'JMA',status:'ok'},open_meteo:{name:'Open-Meteo',status:'ok'},met_no:{name:'MET Norway',status:'ok'}},
            regions: [{
              area:'東京',city:'東京',
              sources:{
                jma:{status:'ok',publishedAt:'2026-12-24T11:00:00+09:00',
                  daily:Array.from({length:7},(_,i)=>({date:'2026-12-'+String(25+i).padStart(2,'0'),weather:'晴れ時々曇り',pop:20,temperature:12,minTemp:5,maxTemp:15})),
                  warning:{headline:'警報なし',activeCount:0,items:Array.from({length:80},()=>({code:'00',status:'none'}))}},
                open_meteo:{status:'ok',models},
                met_no:{status:'ok',current:{temperature_2m:12,relative_humidity_2m:55,precipitation:0,wind_speed_10m:3},
                  hourly:Array.from({length:24},(_,i)=>({time:'2026-12-25T'+String(i).padStart(2,'0')+':00',temperature_2m:12,precipitation:0}))}
              }
            }],
            notes:Array.from({length:8},()=> '天気情報の参考メモ')
          });
        }""")
        self.page.locator(".tepcon-ai-launch").click()
        self.page.locator(".tepcon-ai-input").fill(
            "東京の電力需給と明日の需要・太陽光の予測を、過去実績と天気予報から分析して"
        )
        self.page.locator(".tepcon-ai-send").click()
        self.page.locator(".tepcon-ai-message.is-loading").wait_for(state="detached", timeout=20000)
        self.assertIn("body", captured, "Tepcon should send a chat request")
        body = str(captured["body"])
        payload = json.loads(body)
        self.assertLess(len(body.encode("utf-8")), 60 * 1024,
                        "Tepcon request must stay safely under the Worker 64 KiB body limit")
        self.assertLessEqual(len(payload.get("history", [])), 4,
                             "only the recent turns should be included")
        data = payload.get("data", {})
        self.assertLessEqual(len(data.get("powerHistory", {}).get("records", [])), 144,
                             "history observations should be sampled before sending")
        regions = data.get("weather", {}).get("regions", [])
        models = regions[0].get("sources", {}).get("open_meteo", {}).get("models", {}) if regions else {}
        self.assertLessEqual(len(models), 3, "only the leading forecast models should be sent")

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

        # Weather forecast controls remain available; the radar is intentionally paused.
        self.page.locator('#mainTabs .tab[data-view="weather"]').click()
        self.page.wait_for_selector("#weatherDaily button[data-weather-date]", timeout=15000)
        daily = self.page.locator("#weatherDaily button[data-weather-date]")
        self.assertGreaterEqual(daily.count(), 3)
        chosen = daily.nth(1)
        chosen.click()
        self.assertEqual(chosen.get_attribute("aria-pressed"), "true")
        self.assertTrue(self.page.locator("#weatherHourly").is_visible())
        self.assertEqual(self.page.locator("#weatherNowcastPanel").count(), 0)
        self.assertEqual(self.page.locator("#weatherRadarModal").count(), 0)
        self.assertEqual(self.radar_requests, [])

    def test_responsive_density_keeps_text_readable_and_spacing_compact(self) -> None:
        # Exercise desktop, tablet and common phone widths without reloading.
        for width in (1440, 1024, 768, 430, 390, 360):
            with self.subTest(viewport_width=width):
                self.page.set_viewport_size({"width": width, "height": 900})
                self.page.wait_for_timeout(100)
                metrics = self.page.evaluate("""() => {
                  const main = document.querySelector('main');
                  const panel = document.querySelector('#overview .grid2 > .panel');
                  const small = document.querySelector('#overview .balance-history-note') || document.querySelector('#overview .small') || document.body;
                  const tabs = document.querySelector('#mainTabs');
                  const action = document.querySelector('#manualUpdateBtn');
                  const grid = document.querySelector('#overview .grid2');
                  const kpis = document.querySelector('.kpis');
                  return {
                    viewport: innerWidth,
                    document: document.documentElement.scrollWidth,
                    main: Math.round(main.getBoundingClientRect().width),
                    bodyFont: parseFloat(getComputedStyle(document.body).fontSize),
                    metaFont: small ? parseFloat(getComputedStyle(small).fontSize) : 12,
                    panelPadding: parseFloat(getComputedStyle(panel).paddingLeft),
                    gridGap: parseFloat(getComputedStyle(grid).columnGap),
                    kpiColumns: kpis ? getComputedStyle(kpis).gridTemplateColumns.split(' ').length : 1,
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
                    self.assertGreaterEqual(metrics["kpiColumns"], 2,
                                            "desktop overview cards should use the available width")



    def test_tepcon_intelligence_actions_are_aligned_in_one_row(self) -> None:
        buttons = self.page.locator("#siteIntelligence .site-ai-actions button")
        self.assertEqual(buttons.count(), 3, "TEPCON Intelligence should expose exactly three actions")

        for width in (360, 375, 390, 430, 700, 1280):
            with self.subTest(viewport_width=width):
                self.page.set_viewport_size({"width": width, "height": 844})
                self.page.wait_for_timeout(120)
                metrics = self.page.evaluate("""() => {
                    const actions = document.querySelector('#siteIntelligence .site-ai-actions');
                    const live = actions?.querySelector('.site-ai-live');
                    const buttons = [...(actions?.querySelectorAll('button') || [])];
                    const rect = node => {
                        const r = node.getBoundingClientRect();
                        return {left:r.left,right:r.right,top:r.top,width:r.width,height:r.height,
                                scrollWidth:node.scrollWidth,clientWidth:node.clientWidth};
                    };
                    return {
                        viewport: innerWidth,
                        document: document.documentElement.scrollWidth,
                        actions: actions ? rect(actions) : null,
                        live: live ? rect(live) : null,
                        buttons: buttons.map(rect),
                        display: actions ? getComputedStyle(actions).display : ''
                    };
                }""")
                self.assertLessEqual(metrics["document"], width + 1,
                                     "AI controls must not create page-level horizontal scrolling")
                self.assertIsNotNone(metrics["actions"])
                self.assertEqual(len(metrics["buttons"]), 3)
                tops = [item["top"] for item in metrics["buttons"]]
                self.assertLessEqual(max(tops) - min(tops), 1.5,
                                     "the three AI actions must share one horizontal row")
                for item in metrics["buttons"]:
                    self.assertGreater(item["width"], 35)
                    self.assertLessEqual(item["right"], metrics["actions"]["right"] + 1)
                    self.assertLessEqual(item["scrollWidth"], item["clientWidth"] + 2,
                                         "AI action labels should fit without clipping")

                if width <= 680:
                    self.assertEqual(metrics["display"], "grid")
                    self.assertLess(metrics["live"]["top"], min(tops),
                                    "the live indicator should sit above the three action tabs")

        self.page.set_viewport_size({"width": 390, "height": 844})
        details = self.page.locator("#siteAiDetails")
        details.click()
        self.assertEqual(details.get_attribute("aria-expanded"), "true")
        self.assertTrue(self.page.locator("#siteAiDetailsPanel").is_visible())
        details.click()
        self.assertEqual(details.get_attribute("aria-expanded"), "false")
        self.assertEqual(details.text_content().strip(), "根拠・AI分析")
        self.assertFalse(self.page.locator("#siteAiDetailsPanel").is_visible())

    def test_area_supply_uses_one_area_selector_and_one_merged_table(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.locator('#mainTabs .tab[data-view="area"]').click()
        self.page.wait_for_selector("#areaUnifiedTable tbody tr", timeout=20000)
        self.page.wait_for_function(
            "() => document.querySelectorAll('#areaUnifiedTable thead th').length === 4",
            timeout=20000,
        )

        balance_labels = self.page.locator("#areaDetail tr.area-balance-row th:first-child").all_text_contents()
        self.assertEqual(
            balance_labels,
            ["エリア需要", "供給力", "エリア予備力", "エリア予備率", "広域予備率（ブロック）"],
            "the five original OCCTO area demand / reserve rows must remain unchanged",
        )
        self.assertGreaterEqual(self.page.locator("#areaDetail tr").count(), 20)
        self.assertEqual(self.page.locator("#area table").count(), 1)
        self.assertFalse(self.page.locator("#areaGenerationDetailRows").count())
        self.assertFalse(self.page.locator(".area-generation-panel").count())
        self.assertTrue(self.page.locator("#areaGenerationMeta").is_visible())
        self.assertIn("東京", self.page.locator("#areaSelectedName").text_content())
        self.assertIn("対象", self.page.locator("#areaUnifiedTable tbody").text_content())

        # One area selector changes both the balance rows and generation details in place.
        selector = self.page.locator("#areaSelect")
        options = selector.locator("option").evaluate_all("(nodes) => nodes.map(node => node.value)")
        self.assertEqual(len(options), 9)
        self.assertEqual(selector.input_value(), "東京")
        selector.select_option("北海道")
        self.assertEqual(self.page.locator("#areaSelectedName").text_content(), "北海道")
        balance_after = self.page.locator("#areaDetail tr.area-balance-row th:first-child").all_text_contents()
        self.assertEqual(balance_after, balance_labels)

        self.assertLessEqual(
            self.page.evaluate("document.documentElement.scrollWidth"),
            391,
            "the merged area table must scroll internally rather than widen the phone page",
        )

    def test_mobile_unified_experience_layer_keeps_controls_readable_and_contained(self) -> None:
        # Phones and the mobile/tablet breakpoint: no page-level horizontal overflow.
        for width in (360, 375, 390, 430, 700):
            with self.subTest(viewport_width=width):
                self.page.set_viewport_size({"width": width, "height": 844})
                self.page.wait_for_timeout(100)
                metrics = self.page.evaluate("""() => {
                    const rail = document.querySelector('#siteIntelligence');
                    const nav = document.querySelector('#mainTabs');
                    const main = document.querySelector('main');
                    const primary = document.querySelector('#siteAiAnalyze');
                    const lead = document.querySelector('#siteAiLead');
                    return {
                        viewport: innerWidth,
                        document: document.documentElement.scrollWidth,
                        main: main.getBoundingClientRect().width,
                        nav: nav.getBoundingClientRect().width,
                        navClient: nav.clientWidth,
                        navScroll: nav.scrollWidth,
                        railWidth: rail?.getBoundingClientRect().width || 0,
                        railLeadFont: lead ? parseFloat(getComputedStyle(lead).fontSize) : 0,
                        primaryHeight: primary ? primary.getBoundingClientRect().height : 0,
                        tabHeight: nav.querySelector('.tab').getBoundingClientRect().height,
                    };
                }""")
                self.assertLessEqual(metrics["document"], width + 1,
                                     "mobile experience must not create page-level horizontal scrolling")
                self.assertLessEqual(metrics["main"], width + 1)
                self.assertLessEqual(metrics["nav"], width + 1)
                self.assertLessEqual(metrics["railWidth"], width + 1)
                self.assertGreaterEqual(metrics["railLeadFont"], 12)
                self.assertGreaterEqual(metrics["primaryHeight"], 40)
                self.assertGreaterEqual(metrics["tabHeight"], 40)
                self.assertGreaterEqual(metrics["navScroll"], metrics["navClient"])

        # Imbalance filters stack, and the canvas remains a useful landscape.
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.locator('#mainTabs .tab[data-view="imbalance"]').click()
        self.page.wait_for_timeout(250)
        imbalance = self.page.evaluate("""() => {
            const grid = document.querySelector('#imbalance .imb-toolbar-grid');
            const chart = document.querySelector('#imbalance #imbChart');
            const detail = document.querySelector('#imbalance .imb-table-wrap');
            const cells = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
            return {
                columns: cells,
                chartHeight: chart.getBoundingClientRect().height,
                chartWidth: chart.getBoundingClientRect().width,
                detailOverflow: getComputedStyle(detail).overflowX,
                detailScroll: detail.scrollWidth,
                detailWidth: detail.clientWidth,
            };
        }""")
        self.assertEqual(imbalance["columns"], 1)
        self.assertGreaterEqual(imbalance["chartHeight"], 260)
        self.assertLessEqual(imbalance["chartHeight"], 370)
        self.assertLessEqual(imbalance["chartWidth"], 390)
        self.assertIn(imbalance["detailOverflow"], ("auto", "scroll"))
        self.assertGreaterEqual(imbalance["detailScroll"], imbalance["detailWidth"])

        # Daily and hourly forecasts use independent, touch-scrollable card rails.
        self.page.locator('#mainTabs .tab[data-view="weather"]').click()
        self.page.wait_for_selector("#weatherDaily button[data-weather-date]", timeout=20000)
        self.page.wait_for_selector("#weatherHourly .weather-hour", timeout=20000)
        weather = self.page.evaluate("""() => {
            const daily = document.querySelector('#weatherDaily');
            const hourly = document.querySelector('#weatherHourly');
            const day = daily.querySelector('.weather-day');
            const hour = hourly.querySelector('.weather-hour');
            const summary = document.querySelector('#weather .weather-summary-strip');
            return {
                dailyDisplay: getComputedStyle(daily).display,
                dailyOverflow: getComputedStyle(daily).overflowX,
                dayWidth: day.getBoundingClientRect().width,
                dayMinHeight: parseFloat(getComputedStyle(day).minHeight),
                dayCaption: parseFloat(getComputedStyle(day.querySelector('.weather-day-pop')).fontSize),
                hourlyDisplay: getComputedStyle(hourly).display,
                hourlyOverflow: getComputedStyle(hourly).overflowX,
                hourWidth: hour.getBoundingClientRect().width,
                hourCaption: parseFloat(getComputedStyle(hour.querySelector('.weather-hour-time')).fontSize),
                summaryColumns: getComputedStyle(summary).gridTemplateColumns.split(' ').length,
            };
        }""")
        self.assertEqual(weather["dailyDisplay"], "flex")
        self.assertIn(weather["dailyOverflow"], ("auto", "scroll"))
        self.assertGreaterEqual(weather["dayWidth"], 84)
        self.assertGreaterEqual(weather["dayMinHeight"], 136)
        self.assertGreaterEqual(weather["dayCaption"], 10)
        self.assertEqual(weather["hourlyDisplay"], "flex")
        self.assertIn(weather["hourlyOverflow"], ("auto", "scroll"))
        self.assertGreaterEqual(weather["hourWidth"], 68)
        self.assertGreaterEqual(weather["hourCaption"], 10)
        self.assertEqual(weather["summaryColumns"], 2)

        # Advanced monitoring gets readable two-column KPI cards and non-sticky quick navigation.
        self.page.locator('#mainTabs .tab[data-view="advanced-monitor"]').click()
        self.page.wait_for_timeout(300)
        advanced = self.page.evaluate("""() => {
            const cards = document.querySelector('#advanced-monitor .adv-ops-cards');
            const subtabs = document.querySelector('#advSubtabs .adv-subtab');
            const small = subtabs?.querySelector('small');
            const quick = document.querySelector('#advPanelQuickNav');
            return {
                columns: cards ? getComputedStyle(cards).gridTemplateColumns.split(' ').length : 0,
                subtabHeight: subtabs?.getBoundingClientRect().height || 0,
                subtabCaption: small ? parseFloat(getComputedStyle(small).fontSize) : 0,
                quickPosition: quick ? getComputedStyle(quick).position : 'none',
            };
        }""")
        self.assertLessEqual(advanced["columns"], 2)
        self.assertGreaterEqual(advanced["subtabHeight"], 52)
        self.assertGreaterEqual(advanced["subtabCaption"], 10)
        self.assertNotEqual(advanced["quickPosition"], "sticky")

    def test_phone_tables_keep_all_columns_scrollable_and_values_present(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})

        def inspect_table(shell_selector: str, expected_columns: int) -> dict:
            return self.page.evaluate("""({selector, expectedColumns}) => {
                const shell = document.querySelector(selector);
                const table = shell?.querySelector('table');
                if (!shell || !table || !table.tHead || !table.tBodies.length) {
                    return {exists: false, selector};
                }
                const spanCount = row => [...row.cells]
                    .reduce((total, cell) => total + Math.max(1, cell.colSpan || 1), 0);
                const rows = [...table.tBodies[0].rows];
                const cells = [...table.querySelectorAll('th,td')];
                const hiddenCells = cells.filter(cell => {
                    const style = getComputedStyle(cell);
                    return style.display === 'none' || style.visibility === 'hidden'
                        || cell.getBoundingClientRect().width < 1;
                }).length;
                const emptyCells = cells.filter(cell => !cell.textContent.trim()).length;
                return {
                    exists: true,
                    viewport: innerWidth,
                    pageWidth: document.documentElement.scrollWidth,
                    shellWidth: shell.clientWidth,
                    shellScrollWidth: shell.scrollWidth,
                    tableWidth: table.getBoundingClientRect().width,
                    headerColumns: spanCount(table.tHead.rows[0]),
                    rowColumns: rows.map(spanCount),
                    rowLabels: rows.map(row => row.cells[0]?.textContent.trim() || ""),
                    expectedColumns,
                    emptyCells,
                    hiddenCells,
                    headerDisplay: getComputedStyle(table.tHead).display,
                    bodyDisplay: getComputedStyle(table.tBodies[0]).display,
                    rowDisplays: [...new Set(rows.map(row => getComputedStyle(row).display))],
                    cellDisplays: [...new Set(cells.map(cell => getComputedStyle(cell).display))],
                    scrollHint: getComputedStyle(shell, '::before').content,
                    overflowX: getComputedStyle(shell).overflowX,
                };
            }""", {"selector": shell_selector, "expectedColumns": expected_columns})

        # National overview: all ten columns and all nine area rows remain available.
        self.page.locator('#mainTabs .tab[data-view="overview"]').click()
        self.page.wait_for_function(
            "() => document.querySelectorAll('#reserveRows tr').length === 9",
            timeout=15000,
        )
        overview = inspect_table("#overview .table-scroll", 10)
        self.assertTrue(overview["exists"])
        self.assertEqual(overview["headerColumns"], 10)
        self.assertEqual(overview["rowColumns"], [10] * 9)
        self.assertEqual(overview["emptyCells"], 0, "overview data cells must show a value or an explicit missing marker")
        self.assertEqual(overview["hiddenCells"], 0, "overview columns must not be hidden on phones")
        self.assertEqual(overview["headerDisplay"], "table-header-group")
        self.assertEqual(overview["bodyDisplay"], "table-row-group")
        self.assertEqual(overview["rowDisplays"], ["table-row"])
        self.assertEqual(overview["cellDisplays"], ["table-cell"])
        self.assertGreater(overview["tableWidth"], overview["shellWidth"])
        self.assertGreater(overview["shellScrollWidth"], overview["shellWidth"])
        self.assertIn("スワイプ", overview["scrollHint"])
        self.assertIn(overview["overflowX"], ("auto", "scroll"))
        self.assertLessEqual(overview["pageWidth"], 391)

        # Area detail: the four columns are never squeezed or silently clipped.
        self.page.locator('#mainTabs .tab[data-view="area"]').click()
        self.page.wait_for_selector("#areaDetail tr", timeout=15000)
        area = inspect_table("#area .pgm-phone-table--detail", 4)
        self.assertTrue(area["exists"])
        self.assertEqual(area["headerColumns"], 4)
        self.assertTrue(area["rowColumns"])
        self.assertTrue(all(count == 4 for count in area["rowColumns"]))
        self.assertEqual(area["emptyCells"], 0)
        self.assertEqual(area["hiddenCells"], 0)
        self.assertEqual(area["headerDisplay"], "table-header-group")
        self.assertEqual(area["bodyDisplay"], "table-row-group")
        self.assertGreater(area["tableWidth"], area["shellWidth"])
        self.assertGreater(area["shellScrollWidth"], area["shellWidth"])
        self.assertIn("スワイプ", area["scrollHint"])
        self.assertLessEqual(area["pageWidth"], 391)

        # Renewable summary and area curtailment tables keep every field, too.
        self.page.locator('#mainTabs .tab[data-view="renewable"]').click()
        self.page.wait_for_selector("#renSummary tr", timeout=15000)
        self.page.wait_for_selector("#curtailRows tr", timeout=15000)
        summary = inspect_table("#renewable .pgm-phone-table--compact", 3)
        curtailment = inspect_table("#renewable .pgm-phone-table--wide", 5)
        for name, result, columns in (
            ("renewable summary", summary, 3),
            ("curtailment", curtailment, 5),
        ):
            with self.subTest(table=name):
                self.assertTrue(result["exists"])
                self.assertEqual(result["headerColumns"], columns)
                self.assertTrue(result["rowColumns"])
                self.assertTrue(all(count == columns for count in result["rowColumns"]))
                self.assertEqual(result["emptyCells"], 0)
                self.assertEqual(result["hiddenCells"], 0)
                self.assertEqual(result["headerDisplay"], "table-header-group")
                self.assertEqual(result["bodyDisplay"], "table-row-group")
                self.assertEqual(result["rowDisplays"], ["table-row"])
                self.assertEqual(result["cellDisplays"], ["table-cell"])
                self.assertLessEqual(result["pageWidth"], 391)
        self.assertEqual(len(curtailment["rowColumns"]), 9,
                         "all nine areas must stay in the curtailment table even when a source has no data")
        self.assertEqual(
            set(curtailment["rowLabels"]),
            {"北海道", "東北", "東京", "中部", "北陸", "関西", "中国", "四国", "九州"},
            "no area may silently disappear from the mobile table",
        )
        self.assertGreater(curtailment["tableWidth"], curtailment["shellWidth"])
        self.assertGreater(curtailment["shellScrollWidth"], curtailment["shellWidth"])
        self.assertIn("スワイプ", curtailment["scrollHint"])

    def test_mobile_occto_block_summary_alignment_for_02_and_05(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.locator('#mainTabs .tab[data-view="wide-reserve"]').click()
        self.page.wait_for_selector("#occtoWideRows", timeout=15000)

        def inspect_block_table(mode_code: str) -> dict:
            return self.page.evaluate("""(modeCode) => {
                const shell = document.querySelector('#wide-reserve #occtoReservePanel .occto-block-summary');
                const table = shell?.querySelector(':scope > table');
                const head = table?.tHead?.rows?.[0];
                const body = table?.tBodies?.[0];
                const rows = body ? [...body.rows] : [];
                const dataRows = rows.filter(row => row.cells.length === 6);
                const firstDataRow = dataRows[0];
                const headerCells = head ? [...head.cells] : [];
                const rowAlignments = dataRows.map(row => [...row.cells].map((cell, index) => {
                    const h = headerCells[index]?.getBoundingClientRect();
                    const c = cell.getBoundingClientRect();
                    return h ? {
                        left: Math.abs(h.left - c.left),
                        right: Math.abs(h.right - c.right),
                        width: Math.abs(h.width - c.width),
                    } : {left: 999, right: 999, width: 999};
                }));
                const styleOf = cell => {
                    const style = getComputedStyle(cell);
                    return {
                        display: style.display,
                        borderRightWidth: parseFloat(style.borderRightWidth),
                        borderRightStyle: style.borderRightStyle,
                        borderLeftWidth: parseFloat(style.borderLeftWidth),
                        borderLeftStyle: style.borderLeftStyle,
                    };
                };
                const headerStyle = headerCells[0] ? styleOf(headerCells[0]) : null;
                const bodyStyle = firstDataRow?.cells?.[0] ? styleOf(firstDataRow.cells[0])
                    : rows[0]?.cells?.[0] ? styleOf(rows[0].cells[0]) : null;
                const bodyDisplays = rows.map(row => getComputedStyle(row).display);
                const cellDisplays = rows.flatMap(row => [...row.cells].map(cell => getComputedStyle(cell).display));
                const pseudoContents = rows.flatMap(row => [...row.cells].map(cell =>
                    getComputedStyle(cell, '::before').content));
                return {
                    modeCode,
                    actualModeCode: document.querySelector('#occtoDataCode')?.textContent.trim(),
                    pressed: document.querySelector('#occtoModeDayAfter')?.getAttribute('aria-pressed'),
                    viewport: innerWidth,
                    pageWidth: document.documentElement.scrollWidth,
                    shellWidth: shell?.clientWidth || 0,
                    shellScrollWidth: shell?.scrollWidth || 0,
                    tableWidth: table?.getBoundingClientRect().width || 0,
                    tableDisplay: table ? getComputedStyle(table).display : '',
                    headDisplay: head ? getComputedStyle(table.tHead).display : '',
                    bodyDisplay: body ? getComputedStyle(body).display : '',
                    headerCount: headerCells.length,
                    rowDisplays: [...new Set(bodyDisplays)],
                    cellDisplays: [...new Set(cellDisplays)],
                    rowColumnCounts: rows.map(row => row.cells.length === 1 && row.cells[0].colSpan === 6
                        ? 6 : row.cells.length),
                    dataRowCount: dataRows.length,
                    rowAlignments,
                    headerStyle,
                    bodyStyle,
                    pseudoContents,
                };
            }""", mode_code)

        for mode, button_id, code in (
            ("当日・翌日", "occtoSelectTodayTomorrow", "02"),
            ("翌々日", "occtoModeDayAfter", "05"),
        ):
            with self.subTest(mode=mode):
                self.page.locator("#" + button_id).click()
                self.page.wait_for_function(
                    """code => document.querySelector('#occtoDataCode')?.textContent.trim().includes(code)""",
                    arg=code,
                    timeout=15000,
                )
                self.page.wait_for_timeout(250)
                metrics = inspect_block_table(code)
                self.assertEqual(metrics["actualModeCode"], "jhSybt=" + code,
                                 f"{mode} must display its own OCCTO feed")
                self.assertEqual(metrics["headerCount"], 6)
                self.assertEqual(metrics["tableDisplay"], "table")
                self.assertEqual(metrics["headDisplay"], "table-header-group")
                self.assertEqual(metrics["bodyDisplay"], "table-row-group")
                self.assertEqual(metrics["rowDisplays"], ["table-row"])
                self.assertEqual(metrics["cellDisplays"], ["table-cell"])
                self.assertGreaterEqual(metrics["tableWidth"], 850)
                self.assertGreater(metrics["shellScrollWidth"], metrics["shellWidth"])
                self.assertLessEqual(metrics["pageWidth"], metrics["viewport"] + 1)
                self.assertIsNotNone(metrics["headerStyle"])
                self.assertGreaterEqual(metrics["headerStyle"]["borderRightWidth"], 1)
                self.assertEqual(metrics["headerStyle"]["borderRightStyle"], "solid")
                self.assertIsNotNone(metrics["bodyStyle"])
                self.assertGreaterEqual(metrics["bodyStyle"]["borderRightWidth"], 1)
                self.assertEqual(metrics["bodyStyle"]["borderRightStyle"], "solid")
                self.assertGreaterEqual(metrics["bodyStyle"]["borderLeftWidth"], 1)
                self.assertEqual(metrics["bodyStyle"]["borderLeftStyle"], "solid")
                self.assertTrue(all(content in ("none", "normal") for content in metrics["pseudoContents"]),
                                "legacy mobile label prefixes must not be injected into table cells")
                for row in metrics["rowAlignments"]:
                    for cell in row:
                        self.assertLessEqual(cell["left"], 1.1, "body column left edge must align with its header")
                        self.assertLessEqual(cell["right"], 1.1, "body column right edge must align with its header")
                        self.assertLessEqual(cell["width"], 1.1, "body cell width must match its header")

    def test_final_device_layout_bounds_across_pc_tablet_and_phone(self) -> None:
        # Verify the last-loaded layout layer at wide PC, laptop, tablet and phone sizes.
        for width in (1920, 1440, 1280, 1024, 900, 821, 820, 768, 701, 700, 430, 390, 360):
            with self.subTest(viewport_width=width):
                self.page.set_viewport_size({"width": width, "height": 900})
                self.page.wait_for_timeout(80)
                metrics = self.page.evaluate("""() => {
                    const main = document.querySelector('main');
                    const header = document.querySelector('header');
                    const nav = document.querySelector('#mainTabs');
                    const grid = document.querySelector('#overview .grid2');
                    const kpis = document.querySelector('.kpis');
                    const meta = document.querySelector('#overview .balance-history-note');
                    const required = { main, header, nav, grid, kpis };
                    const missing = Object.entries(required)
                        .filter(([, element]) => !(element instanceof Element))
                        .map(([name]) => name);
                    return {
                        missing,
                        viewport: innerWidth,
                        document: document.documentElement.scrollWidth,
                        main: main ? main.getBoundingClientRect().width : 0,
                        header: header ? header.getBoundingClientRect().width : 0,
                        nav: nav ? nav.getBoundingClientRect().width : 0,
                        gridColumns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
                        kpiColumns: kpis ? getComputedStyle(kpis).gridTemplateColumns.split(' ').length : 0,
                        metaFont: meta ? parseFloat(getComputedStyle(meta).fontSize) : 0,
                    };
                }""")
                self.assertEqual(metrics["missing"], [],
                                 f"required layout elements missing at {width}px: {metrics['missing']}")
                self.assertLessEqual(metrics["document"], width + 1,
                                     "the full page must not scroll horizontally")
                self.assertLessEqual(metrics["main"], width + 1,
                                     "main content must stay within the device viewport")
                self.assertLessEqual(metrics["header"], width + 1,
                                     "the header must stay within the device viewport")
                self.assertLessEqual(metrics["nav"], width + 1,
                                     "main navigation must stay within the device viewport")
                self.assertGreaterEqual(metrics["metaFont"], 12,
                                        "secondary data labels must remain readable")

                if width <= 1024:
                    self.assertEqual(metrics["kpiColumns"], 2,
                                     "tablet and phone KPI cards should use two columns")
                else:
                    self.assertEqual(metrics["kpiColumns"], 4,
                                     "desktop KPI cards should use four balanced columns")

                if width <= 820:
                    self.assertEqual(metrics["gridColumns"], 1,
                                     "tablet portrait and phone panels should stack")
                else:
                    self.assertGreaterEqual(metrics["gridColumns"], 2,
                                            "landscape tablet and desktop panels should use two columns")


    def test_unified_command_center_and_workspace_tab_bars(self) -> None:
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_selector("#pgmCommandDeck", timeout=20000)

        # Command-center buttons and the nine-area selector must remain aligned.
        for width in (360, 390, 430, 700, 768, 1024, 1366):
            with self.subTest(viewport_width=width):
                self.page.set_viewport_size({"width": width, "height": 844})
                self.page.wait_for_timeout(100)
                command = self.page.evaluate("""() => {
                    const actions = document.querySelector('#pgmCommandDeck .pgm-cc-actions:not(.compact)');
                    const live = actions?.querySelector('.pgm-cc-live');
                    const buttons = [...(actions?.querySelectorAll('button') || [])];
                    const areas = document.querySelector('#pgmCommandDeck .pgm-recorder-area-tabs');
                    const areaButtons = [...(areas?.querySelectorAll('button[data-recorder-area]') || [])];
                    const rect = node => {
                        const r = node.getBoundingClientRect();
                        return {left:r.left,right:r.right,top:r.top,width:r.width,height:r.height,
                                scrollWidth:node.scrollWidth,clientWidth:node.clientWidth};
                    };
                    return {
                        viewport: innerWidth,
                        document: document.documentElement.scrollWidth,
                        actions: actions ? rect(actions) : null,
                        live: live ? rect(live) : null,
                        buttons: buttons.map(rect),
                        areas: areas ? rect(areas) : null,
                        areaButtons: areaButtons.map(rect)
                    };
                }""")
                self.assertLessEqual(command["document"], width + 1,
                                     "command center must not create page-level horizontal overflow")
                self.assertIsNotNone(command["actions"])
                self.assertEqual(len(command["buttons"]), 3,
                                 "command center should keep three primary actions")
                button_tops = [item["top"] for item in command["buttons"]]
                self.assertLessEqual(max(button_tops) - min(button_tops), 1.5,
                                     "command actions must share one row")
                for item in command["buttons"]:
                    self.assertGreater(item["width"], 55)
                    self.assertLessEqual(item["right"], command["actions"]["right"] + 1)
                    self.assertLessEqual(item["scrollWidth"], item["clientWidth"] + 2,
                                         "command action label must fit without clipping")

                self.assertIsNotNone(command["areas"])
                self.assertEqual(len(command["areaButtons"]), 9,
                                 "flight recorder should show all nine areas")
                area_tops = [item["top"] for item in command["areaButtons"]]
                self.assertLessEqual(max(area_tops) - min(area_tops), 1.5,
                                     "nine area selectors must stay on one horizontal line")
                self.assertLessEqual(command["areas"]["scrollWidth"],
                                     command["areas"]["clientWidth"] + 2,
                                     "all nine area selectors must fit the recorder bar")

                if width <= 700:
                    self.assertLess(command["live"]["top"], min(button_tops),
                                    "live connection state should sit above the three actions")

        # Weather section links and graph metrics use the same one-row tab language.
        for width in (390, 1366):
            self.page.set_viewport_size({"width": width, "height": 844})
            self.page.locator('#mainTabs .tab[data-view="weather"]').click()
            self.page.wait_for_timeout(180)
            weather = self.page.evaluate("""() => {
                const nav = document.querySelector('#weather .weather-section-nav');
                const links = [...(nav?.querySelectorAll('a') || [])];
                const metrics = document.querySelector('#weatherMetricTabs');
                const metricButtons = [...(metrics?.querySelectorAll('button') || [])];
                const tops = nodes => nodes.map(n => n.getBoundingClientRect().top);
                return {
                    document: document.documentElement.scrollWidth,
                    navWrap: nav ? getComputedStyle(nav).flexWrap : '',
                    navTops: tops(links),
                    metricDisplay: metrics ? getComputedStyle(metrics).display : '',
                    metricColumns: metrics ? getComputedStyle(metrics).gridTemplateColumns.split(' ').length : 0,
                    metricTops: tops(metricButtons),
                    metricWidths: metricButtons.map(n => n.getBoundingClientRect().width)
                };
            }""")
            self.assertLessEqual(weather["document"], width + 1)
            self.assertGreaterEqual(len(weather["navTops"]), 5)
            self.assertLessEqual(max(weather["navTops"]) - min(weather["navTops"]), 1.5,
                                 "weather section navigation should stay in one swipeable row")
            self.assertEqual(weather["navWrap"], "nowrap")
            self.assertEqual(len(weather["metricTops"]), 4)
            self.assertLessEqual(max(weather["metricTops"]) - min(weather["metricTops"]), 1.5,
                                 "weather graph metric selectors should stay on one row")
            self.assertEqual(weather["metricDisplay"], "grid")
            self.assertEqual(weather["metricColumns"], 4)
            self.assertLess(max(weather["metricWidths"]) - min(weather["metricWidths"]), 2,
                            "weather metric selectors should have equal widths")

        # Advanced monitor uses five balanced columns on wide screens and one
        # readable horizontal swipe row on phones.
        for width in (390, 1366):
            self.page.set_viewport_size({"width": width, "height": 844})
            self.page.locator('#mainTabs .tab[data-view="advanced-monitor"]').click()
            self.page.wait_for_selector("#advSubtabs .adv-subtab", timeout=15000)
            self.page.wait_for_timeout(100)
            advanced = self.page.evaluate("""() => {
                const nav = document.querySelector('#advSubtabs');
                const tabs = [...(nav?.querySelectorAll('.adv-subtab') || [])];
                const tops = tabs.map(n => n.getBoundingClientRect().top);
                return {
                    document: document.documentElement.scrollWidth,
                    count: tabs.length,
                    display: nav ? getComputedStyle(nav).display : '',
                    overflowX: nav ? getComputedStyle(nav).overflowX : '',
                    tops
                };
            }""")
            self.assertLessEqual(advanced["document"], width + 1)
            self.assertEqual(advanced["count"], 5)
            self.assertLessEqual(max(advanced["tops"]) - min(advanced["tops"]), 1.5,
                                 "advanced monitor categories should share one aligned row")
            self.assertEqual(advanced["display"], "grid" if width > 700 else "flex")


    def test_no_uncaught_browser_exceptions(self) -> None:
        self.page.wait_for_timeout(3500)
        self.assertEqual(self.page_errors, [], "uncaught JavaScript exceptions: " + " | ".join(self.page_errors))


if __name__ == "__main__":
    unittest.main(verbosity=2)
