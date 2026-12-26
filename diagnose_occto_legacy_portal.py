#!/usr/bin/env python3
"""Inspect the legacy OCCTO public grid-information portal for public download metadata."""
from html.parser import HTMLParser
from urllib.parse import urljoin
import requests

BASE = "https://occtonet3.occto.or.jp"
ENTRY = BASE + "/public/dfw/RP11/OCCTO/SD/LOGIN_login"

class Inspect(HTMLParser):
    def __init__(self):
        super().__init__()
        self.forms = []
        self.links = []
        self.scripts = []
        self.inputs = []
        self.iframes = []
        self._form = None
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
        elif tag == "script" and a.get("src"):
            self.scripts.append(a["src"])
        elif tag == "iframe":
            self.iframes.append(a.get("src"))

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
    print("[COOKIES]", s.cookies.get_dict())
    parser = Inspect()
    parser.feed(r.text)
    print("[FORMS]", parser.forms[:10])
    print("[INPUTS]", parser.inputs[:40])
    print("[LINKS]", parser.links[:80])
    print("[SCRIPTS]", [urljoin(r.url, x) for x in parser.scripts[:60]])
    print("[IFRAMES]", [urljoin(r.url, x) if x else x for x in parser.iframes[:20]])
    print("[BODY_HEAD]", r.text[:6000].replace("\\r", " ").replace("\\n", " ") )
    for word in ("広域ブロック", "ダウンロード", "CSV", "ログイン", "LOGIN", "RP11"):
        print("[HAS]", word, word in r.text)
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
