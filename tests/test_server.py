"""Testes do servidor local e da API de rascunho, numa porta livre qualquer."""

import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402

ITEMS = {n: {"kind": "app", "name": n} for n in "abc"} | {"w": {"kind": "widget", "name": "w", "w": 2, "h": 2}}


def layout():
    cells = [None] * 24
    cells[0], cells[2], cells[3] = "w", "a", "f"
    return {"pages": [{"id": "p1", "name": "Página 1", "cells": cells}], "dock": ["b"], "bank": [],
            "folders": {"f": {"name": "Pasta", "apps": ["c"]}}}


class ValidateTest(unittest.TestCase):
    def check(self, change=None):
        L = layout()
        if change:
            change(L)
        return server.validate(L, ITEMS, {"cols": 4, "rows": 6, "dock": 4})

    def test_a_good_layout_has_no_problems(self):
        self.assertEqual(self.check(), [])

    def test_wrong_types_are_problems_and_not_errors(self):
        for bad in (None, 3, [], "x", {"pages": [None]}, {"pages": [{"cells": [1]}]}):
            self.assertTrue(server.validate(bad, ITEMS), bad)
        for change in (lambda L: L.update(dock=None), lambda L: L.update(dock=[None]), lambda L: L.update(bank="ab"),
                       lambda L: L.update(folders=[]), lambda L: L["folders"].update(f=None),
                       lambda L: L["folders"]["f"].update(name=5), lambda L: L["folders"]["f"].update(apps=[["c"]]),
                       lambda L: L["pages"][0].update(name=None)):
            self.assertTrue(self.check(change))

    def test_layout_rules(self):
        def missing(L): L["dock"] = []
        def twice(L): L["bank"] = ["a"]
        def overlap(L): L["pages"][0]["cells"][5] = L["dock"].pop()
        def outside(L): L["pages"][0]["cells"][0], L["pages"][0]["cells"][23] = None, "w"
        def widget_in_dock(L): L["pages"][0]["cells"][0] = None; L["dock"].append("w")
        def empty_folder(L): L["folders"]["f"]["apps"] = []; L["bank"] = ["c"]
        for change in (missing, twice, overlap, outside, widget_in_dock, empty_folder):
            with self.subTest(change.__name__):
                self.assertTrue(self.check(change))


class ApiTest(unittest.TestCase):
    def setUp(self):
        p = mock.patch.dict(server.DRAFT, {"rev": 1, "source": "ui", "layout": layout(), "items": ITEMS,
                                           "grid": {"cols": 4, "rows": 6, "dock": 4}}, clear=True)
        p.start()
        self.addCleanup(p.stop)
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.http.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def call(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.http.server_port, timeout=5)
        self.addCleanup(c.close)
        c.request(method, path, body if isinstance(body, (bytes, type(None))) else json.dumps(body), headers or {})
        r = c.getresponse()
        data = r.read()
        return r.status, json.loads(data) if "json" in (r.getheader("Content-Type") or "") else data

    def test_a_bad_body_is_a_400(self):
        for bad in (b"{", b"[1]", b"\xff\xfe", b"3"):
            self.assertEqual(self.call("PUT", "/api/draft", bad)[0], 400, bad)
            self.assertEqual(self.call("POST", "/api/validate", bad)[0], 400, bad)
        self.assertEqual(self.call("PUT", "/api/draft", b"", {"Content-Length": "x"})[0], 400)

    def test_an_agent_writes_a_valid_layout(self):
        L = layout()
        L["dock"], L["bank"] = [], ["b"]
        status, res = self.call("PUT", "/api/draft", {"layout": L, "baseRev": 1})
        self.assertEqual((status, res["rev"]), (200, 2))
        self.assertEqual(self.call("PUT", "/api/draft", {"layout": L, "baseRev": 1})[0], 409)

    def test_an_agent_cannot_change_the_item_list(self):
        L = layout()
        L["dock"] = []
        items = {k: v for k, v in ITEMS.items() if k != "b"}
        self.assertEqual(self.call("PUT", "/api/draft", {"layout": L, "items": items})[0], 422)
        self.assertEqual(server.DRAFT["rev"], 1)

    def test_other_sites_are_refused(self):
        for headers in ({"Origin": "https://example.com"}, {"Origin": "null"}, {"Host": "example.com"}):
            self.assertEqual(self.call("GET", "/api/draft", headers=headers)[0], 403, headers)
            self.assertEqual(self.call("PUT", "/api/draft", {"layout": layout()}, headers)[0], 403, headers)

    def test_no_site_can_frame_the_app(self):
        c = http.client.HTTPConnection("127.0.0.1", self.http.server_port, timeout=5)
        self.addCleanup(c.close)
        c.request("GET", "/")
        r = c.getresponse()
        r.read()
        self.assertEqual(r.getheader("X-Frame-Options"), "DENY")
        self.assertIn("frame-ancestors 'none'", r.getheader("Content-Security-Policy"))

    def test_files_outside_web_are_refused(self):
        self.assertEqual(self.call("GET", "/")[0], 200)
        self.assertIn(self.call("GET", "/../server.py")[0], (403, 404))


class StoreIconTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for obj, name, value in ((server.device, "ICONS", root), (server, "STORE_ICONS", root / "store"), (server, "_store_retry_at", 0.0),
                                 (server, "DEMO_BUNDLES", {"com.demo.a"})):
            p = mock.patch.object(obj, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.miss = root / "store" / "com.demo.a.miss"

    def ask(self, **urlopen):
        with mock.patch.object(server, "urlopen", **urlopen) as called:
            self.assertIsNone(server.store_icon("com.demo.a"))
        return called.call_count

    def test_offline_is_not_remembered_as_missing(self):
        self.assertGreater(self.ask(side_effect=OSError("offline")), 0)
        self.assertFalse(self.miss.exists())
        self.assertEqual(self.ask(side_effect=OSError("offline")), 0)  # espera antes de tentar de novo
        server._store_retry_at = 0.0
        self.assertGreater(self.ask(side_effect=OSError("offline")), 0)

    def test_an_app_outside_the_store_is_asked_again_after_a_week(self):
        reply = mock.MagicMock()
        reply.__enter__.return_value.read.return_value = b'{"results": []}'
        self.ask(return_value=reply)
        self.assertTrue(self.miss.exists())
        self.assertEqual(self.ask(return_value=reply), 0)
        old = time.time() - server.MISS_FOR - 1
        os.utime(self.miss, (old, old))
        self.assertGreater(self.ask(return_value=reply), 0)


if __name__ == "__main__":
    unittest.main()
