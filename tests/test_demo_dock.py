"""Dock de demonstração: dados inventados e Aplicar/Voltar recusados, sem tocar no Dock real.

Sobe o servidor numa porta livre qualquer, com a leitura e a gravação do Dock real
trocadas por armadilhas: se a demonstração chamar alguma delas, o teste falha.
"""

import json
import os
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError
from urllib.request import Request, urlopen

# o mesmo domínio de teste de test_dock.py: quem importar o dock primeiro nunca aponta para o com.apple.dock
os.environ["SWIPELESS_DOCK_DOMAIN"] = "io.github.rafabittt.swipeless.docktest"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import dock  # noqa: E402
import server  # noqa: E402


class DemoDataTest(unittest.TestCase):
    def test_read_shape(self):
        d = dock.demo_read()
        self.assertTrue(d["ok"] and d["demo"])
        self.assertEqual(len(d["items"]), 14)
        self.assertEqual([it["id"] for it in d["items"]], [f"t{i}" for i in range(14)])
        labels = [it["label"] for it in d["items"]]
        self.assertEqual(len(set(labels)), 14)
        self.assertNotEqual(labels, sorted(labels))  # bagunçado de propósito
        for it in d["items"]:
            self.assertEqual(it["kind"], "app")
            self.assertIsNone(it["path"])  # nada aponta para /Applications
            self.assertNotIn("icon", it)   # ícone desenhado, não lido do Mac
            self.assertRegex(it["color"], r"^#[0-9A-F]{6}$")
            self.assertTrue(it["glyph"])
        self.assertIsNone(d["finderIcon"])
        self.assertEqual(d["backups"], [])
        self.assertTrue(d["signature"].startswith("demo-"))

    def test_usage_matches_items(self):
        d, u = dock.demo_read(), dock.demo_usage()
        self.assertTrue(u["demo"])
        self.assertEqual(u["source"], "screentime")
        self.assertEqual(u["signature"], d["signature"])
        self.assertEqual(set(u["apps"]), {it["id"] for it in d["items"]})
        minutes = [u["apps"][it["id"]]["minutes"] for it in d["items"]]
        self.assertTrue(all(m > 0 for m in minutes))
        self.assertNotEqual(minutes, sorted(minutes, reverse=True))  # "Mais usados" muda a ordem

    def test_demo_only_without_bridge_and_outside_the_app(self):
        with mock.patch.object(server, "APP_MODE", False), mock.patch.object(server.device, "AVAILABLE", False):
            self.assertTrue(server.demo_dock())
        with mock.patch.object(server, "APP_MODE", True), mock.patch.object(server.device, "AVAILABLE", False):
            self.assertFalse(server.demo_dock())
        with mock.patch.object(server, "APP_MODE", False), mock.patch.object(server.device, "AVAILABLE", True):
            self.assertFalse(server.demo_dock())


def trap(name):
    def f(*_a, **_k):
        raise AssertionError(f"a demonstração chamou dock.{name}")
    return f


class DemoServerTest(unittest.TestCase):
    def setUp(self):
        patches = [mock.patch.object(server, "APP_MODE", False), mock.patch.object(server.device, "AVAILABLE", False)]
        patches += [mock.patch.object(dock, n, trap(n))
                    for n in ("read", "usage_by_app", "icon", "apply", "restore", "_export", "_import", "_restart_dock", "_backup")]
        patches.append(mock.patch.object(dock.subprocess, "run", trap("subprocess.run")))
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def call(self, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = Request(self.base + path, data=data, headers={"Content-Type": "application/json"})
        try:
            with urlopen(req, timeout=5) as r:
                return r.status, json.load(r)
        except HTTPError as e:
            raw = e.read()
            return e.code, (json.loads(raw) if raw.startswith(b"{") else {})

    def test_get_serves_made_up_dock(self):
        status, d = self.call("/api/dock")
        self.assertEqual(status, 200)
        self.assertEqual(d, dock.demo_read())
        status, u = self.call("/api/dock/usage")
        self.assertEqual(status, 200)
        self.assertEqual(u["signature"], d["signature"])
        self.assertEqual(self.call("/dock/icon/" + "0" * 16 + ".png")[0], 404)

    def test_apply_and_restore_are_refused(self):
        d = dock.demo_read()
        order = [it["id"] for it in reversed(d["items"])]
        for path, body in (("/api/dock/apply", {"order": order, "signature": d["signature"]}),
                           ("/api/dock/restore", {}), ("/api/dock/restore", {"name": "dock-x.plist"})):
            status, res = self.call(path, body)
            self.assertEqual(status, 403, path)
            self.assertFalse(res["ok"])
            self.assertTrue(res["demo"])
            self.assertIn("demonstração", res["error"])


if __name__ == "__main__":
    unittest.main()
