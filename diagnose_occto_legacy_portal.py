#!/usr/bin/env python3
"""Inspect the legacy OCCTO public system menu and its documented client navigation."""
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
import re
import requests

BASE = "https://occtonet3.occto.or.jp"
ENTRY = BASE + "/public/dfw/RP11/OCCTO/SD/LOGIN_login"

class Inspect(HTMLParser):
    def __init__(self):
        super().__init__()
        self.forms, self.links, self.scripts, self.inputs, self.iframes = [], [], [], [], []
        self.nodes, self.texts, self.inline_scripts = [], [], []
        self._form = None
        self._in_script = False
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "form":
            self._form = {"attrs": a, "inputs": []}
            self.forms.append(self._form)
        elif tag == "input":
            self.inputs.append(a)
            if self._form is not None:
                self._form["inputs"].append(a)
        elif tag in ("a", "link"):
            self.links.append({"tag": tag, **a})
        elif tag == "script":
            if a.get("src"):
                self.scripts.append(a["src"])
            else:
                self._in_script = True
                self.inline_scripts.append("")
        elif tag == "iframe":
            self.iframes.append(a.get("src"))
        if tag in ("a", "button", "li", "div", "span", "form", "input", "img"):
            if any(k in a for k in ("id", "class", "onclick", "role", "title", "href", "name")):
                self.nodes.append({"tag": tag, **a})
    def handle_endtag(self, tag):
        if tag == "script":
            self._in_script = False
    def handle_data(self, data):
        text = " ".join(data.split())
        if text:
            self.texts.append(text)
        if self._in_script and self.inline_scripts:
            self.inline_scripts[-1] += data

def main():
    s = requests.Session()
    s.headers.update({
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ja,en-US;q=0.8,en;q=0.6",
    })
    try:
        r = s.get(ENTRY, timeout=35, allow_redirects=True)
    except Exception as exc:
        print("[REQUEST_ERROR]", repr(exc))
        return 1
    print("[STATUS]", r.status_code)
    print("[URL]", r.url)
    print("[CONTENT_TYPE]", r.headers.get("Content-Type"))
    print("[CONTENT_LENGTH]", len(r.content))
    # Never emit session cookie values into public CI logs.
    print("[COOKIE_NAMES]", sorted(cookie.name for cookie in s.cookies))
    parser = Inspect()
    parser.feed(r.text)

    # Reproduce the public page's own sdAjax.sendRequest() call to MENU_show.
    form_data = {
        item["name"]: item.get("value", "")
        for item in parser.inputs
        if item.get("name") and item["name"] != "menuLogoutLabel"
    }
    menu_url = BASE + "/public/dfw/RP11/OCCTO/SD/MENU_show"
    try:
        menu_response = s.post(
            menu_url,
            data=form_data,
            headers={
                "Accept": "application/json, text/javascript, */*; q=0.01",
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "X-Requested-With": "XMLHttpRequest",
                "sdReqType": "AJAX",
                "Origin": BASE,
                "Referer": r.url,
            },
            timeout=35,
        )
        print("[MENU_SHOW_STATUS]", menu_response.status_code)
        print("[MENU_SHOW_TYPE]", menu_response.headers.get("Content-Type"))
        print("[MENU_SHOW_BYTES]", len(menu_response.content))
        print("[MENU_SHOW_HEAD]", menu_response.text[:3000])
        try:
            menu_json = menu_response.json()
            biz_root = (menu_json.get("root") or {}).get("bizRoot") or {}
            def flatten_menu(node, parent=""):
                results = []
                for i, child in enumerate(node.get("children") or [], 1):
                    path = parent + "/" + str(i)
                    results.append({
                        "path": path,
                        "text": child.get("text"),
                        "menuId": child.get("menuId"),
                        "prgId": child.get("prgId"),
                        "prgBrh": child.get("prgBrh"),
                        "menuOutSideLink": child.get("menuOutSideLink"),
                        "children": len(child.get("children") or []),
                    })
                    results.extend(flatten_menu(child, path))
                return results
            print("[MENU_TREE]", flatten_menu(biz_root)[:400])
        except Exception as exc:
            print("[MENU_JSON_ERROR]", repr(exc))
    except Exception as exc:
        print("[MENU_SHOW_ERROR]", repr(exc))

    # Open the public wide-area block information screen exactly as
    # sdHMenu.openBizForm() does: native form POST to the program ID with
    # pathInfo/prgbrh in the query string, keeping the same session cookies.
    detail_program = "CC01S051C"
    detail_url = (
        BASE + "/public/dfw/RP11/OCCTO/SD/" + detail_program
        + "?fwExtention.pathInfo=" + detail_program
        + "&fwExtention.prgbrh=0"
    )
    detail_data = dict(form_data)
    detail_data["fwExtention.pathInfo"] = detail_program
    detail_data["fwExtention.prgbrh"] = "0"
    try:
        detail_response = s.post(
            detail_url,
            data=detail_data,
            headers={
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Content-Type": "application/x-www-form-urlencoded",
                "Origin": BASE,
                "Referer": r.url,
                "Upgrade-Insecure-Requests": "1",
            },
            timeout=45,
            allow_redirects=True,
        )
        print("[BLOCK_SCREEN_STATUS]", detail_response.status_code)
        print("[BLOCK_SCREEN_URL]", detail_response.url)
        print("[BLOCK_SCREEN_TYPE]", detail_response.headers.get("Content-Type"))
        print("[BLOCK_SCREEN_DISPOSITION]", detail_response.headers.get("Content-Disposition"))
        print("[BLOCK_SCREEN_BYTES]", len(detail_response.content))
        print("[BLOCK_SCREEN_HEAD]", detail_response.text[:10000])
        if "text/html" in (detail_response.headers.get("Content-Type") or "").lower():
            detail_parser = Inspect()
            detail_parser.feed(detail_response.text)
            print("[BLOCK_SCREEN_FORMS]", detail_parser.forms[:20])
            print("[BLOCK_SCREEN_INPUTS]", detail_parser.inputs[:180])
            print("[BLOCK_SCREEN_LINKS]", detail_parser.links[:160])
            print("[BLOCK_SCREEN_SCRIPTS]", [urljoin(detail_response.url, x) for x in detail_parser.scripts[:100]])
            print("[BLOCK_SCREEN_TEXT]", " | ".join(detail_parser.texts)[:18000])
            print("[BLOCK_SCREEN_INLINE]")
            for inline in detail_parser.inline_scripts:
                if inline.strip():
                    print(inline[:12000])
            for source in detail_parser.scripts:
                script_path = urlparse(source).path
                if not any(term.lower() in script_path.lower() for term in ("CC01S051C", "download", "csv", "sdCommon", "sdAjax")):
                    continue
                script_url = urljoin(detail_response.url, source)
                try:
                    script_response = s.get(script_url, timeout=25)
                    print("[BLOCK_SCREEN_SCRIPT]", script_url, script_response.status_code, len(script_response.content))
                    print(script_response.text[:16000])
                except Exception as exc:
                    print("[BLOCK_SCREEN_SCRIPT_ERROR]", script_url, repr(exc))
        else:
            print("[BLOCK_SCREEN_FILE_PREFIX]", detail_response.content[:3000])
    except Exception as exc:
        print("[BLOCK_SCREEN_ERROR]", repr(exc))

    # The archive CSV screen is a separate public menu item:
    # 公表 > ダウンロード情報 > CSVダウンロード > 情報ダウンロード (CF01S010C)
    download_program = "CF01S010C"
    download_url = (
        BASE + "/public/dfw/RP11/OCCTO/SD/" + download_program
        + "?fwExtention.pathInfo=" + download_program
        + "&fwExtention.prgbrh=0"
    )
    download_data = dict(form_data)
    download_data["fwExtention.pathInfo"] = download_program
    download_data["fwExtention.prgbrh"] = "0"
    try:
        download_response = s.post(
            download_url,
            data=download_data,
            headers={
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Content-Type": "application/x-www-form-urlencoded",
                "Origin": BASE,
                "Referer": r.url,
                "Upgrade-Insecure-Requests": "1",
            },
            timeout=45,
            allow_redirects=True,
        )
        print("[DOWNLOAD_SCREEN_STATUS]", download_response.status_code)
        print("[DOWNLOAD_SCREEN_URL]", download_response.url)
        print("[DOWNLOAD_SCREEN_TYPE]", download_response.headers.get("Content-Type"))
        print("[DOWNLOAD_SCREEN_DISPOSITION]", download_response.headers.get("Content-Disposition"))
        print("[DOWNLOAD_SCREEN_BYTES]", len(download_response.content))
        print("[DOWNLOAD_SCREEN_HEAD]", download_response.text[:12000])
        if "text/html" in (download_response.headers.get("Content-Type") or "").lower():
            download_parser = Inspect()
            download_parser.feed(download_response.text)
            print("[DOWNLOAD_SCREEN_FORMS]", download_parser.forms[:20])
            print("[DOWNLOAD_SCREEN_INPUTS]", download_parser.inputs[:250])
            print("[DOWNLOAD_SCREEN_LINKS]", download_parser.links[:180])
            print("[DOWNLOAD_SCREEN_SCRIPTS]", [urljoin(download_response.url, x) for x in download_parser.scripts[:120]])
            print("[DOWNLOAD_SCREEN_TEXT]", " | ".join(download_parser.texts)[:24000])
            print("[DOWNLOAD_SCREEN_INLINE]")
            for inline in download_parser.inline_scripts:
                if inline.strip():
                    print(inline[:16000])
            for source in download_parser.scripts:
                script_path = urlparse(source).path
                if not any(term.lower() in script_path.lower() for term in ("CF01S010C", "download", "csv", "sdCommon", "sdAjax")):
                    continue
                script_url = urljoin(download_response.url, source)
                try:
                    script_response = s.get(script_url, timeout=25)
                    print("[DOWNLOAD_SCREEN_SCRIPT]", script_url, script_response.status_code, len(script_response.content))
                    print(script_response.text[:18000])
                except Exception as exc:
                    print("[DOWNLOAD_SCREEN_SCRIPT_ERROR]", script_url, repr(exc))
        else:
            print("[DOWNLOAD_SCREEN_FILE_PREFIX]", download_response.content[:3000])
    except Exception as exc:
        print("[DOWNLOAD_SCREEN_ERROR]", repr(exc))

    print("[FORMS]", parser.forms[:10])
    print("[INPUTS]", parser.inputs[:60])
    print("[INTERACTIVE_NODES]", parser.nodes[:180])
    print("[PAGE_TEXT]", " | ".join(parser.texts)[:12000])
    print("[LINKS]", parser.links[:120])
    print("[SCRIPTS]", [urljoin(r.url, x) for x in parser.scripts[:80]])
    print("[IFRAMES]", [urljoin(r.url, x) if x else x for x in parser.iframes[:20]])
    print("[INLINE_SCRIPT]")
    for script in parser.inline_scripts:
        if script.strip():
            print(script[:10000])
    selected = ("sdMenu.js", "sdAjax.js", "sdShared.js", "sdCommon.js", "sdCommonUtil.js", "sdProtect.js", "sdLayout.js")
    for source in parser.scripts:
        script_path = urlparse(source).path
        if not any(script_path.endswith(name) for name in selected):
            continue
        url = urljoin(r.url, source)
        try:
            js = s.get(url, timeout=25).text
        except Exception as exc:
            print("[SCRIPT_ERROR]", url, repr(exc))
            continue
        print("[SCRIPT]", url, "bytes=", len(js))
        if script_path.endswith(("sdMenu.js", "sdAjax.js", "sdCommonUtil.js", "sdCommon.js")):
            print("[FULL_CLIENT_JS " + script_path.rsplit("/", 1)[-1] + "]")
            print(js)
        lines = js.splitlines()
        for i, line in enumerate(lines):
            if re.search(r"menu|download|pathInfo|actionType|transition|formId|jsonString|CSV|\u30c0\u30a6\u30f3\u30ed\u30fc\u30c9", line, re.I):
                lo, hi = max(0, i-1), min(len(lines), i+2)
                print(f"[JS_MATCH {i+1}]", " ".join(x.strip() for x in lines[lo:hi])[:1200])
    for word in ("広域ブロック", "ダウンロード", "CSV", "ログイン", "LOGIN", "RP11"):
        print("[HAS]", word, word in r.text)

    # Historical dailyData endpoint documented in a 2022 public-data example.
    # Probe 2022 and an in-window 2025 control to separate route from date limits.
    web_base = "https://web-kohyo.occto.or.jp/kks-web-public"
    probes = [
        ("dailyData_2022", web_base + "/home/dailyData?inputDate=2022%2F04%2F01"),
        ("dailyData_2025", web_base + "/home/dailyData?inputDate=2025%2F04%2F01"),
        ("download_zip_2022", web_base + "/home/dowonload?range=today&fromDate=2022%2F04%2F01"),
        ("download_csv_2022", web_base + "/download/downloadCsv?jhSybt=02&tgtYmdFrom=2022%2F04%2F01&tgtYmdTo=2022%2F04%2F01"),
        ("download_csv_2025", web_base + "/download/downloadCsv?jhSybt=02&tgtYmdFrom=2025%2F04%2F01&tgtYmdTo=2025%2F04%2F01"),
    ]
    for label, url in probes:
        try:
            response = requests.get(url, headers={
                "User-Agent": s.headers["User-Agent"],
                "Accept": "application/json,text/csv,application/zip,*/*",
                "Referer": web_base + "/",
            }, timeout=35)
            print("[WEB_KOHYO_PROBE]", label, response.status_code,
                  response.headers.get("Content-Type"),
                  response.headers.get("Content-Disposition"),
                  len(response.content), response.url)
            print("[WEB_KOHYO_BODY]", label, response.text[:1800]
                  if "text" in (response.headers.get("Content-Type") or "").lower()
                  or "json" in (response.headers.get("Content-Type") or "").lower()
                  else repr(response.content[:180]))
        except Exception as exc:
            print("[WEB_KOHYO_ERROR]", label, repr(exc))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
