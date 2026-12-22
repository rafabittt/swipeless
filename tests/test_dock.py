"""Testes do Dock do Mac: python3 -m unittest (na raiz do repositório).

Usam um domínio de preferências de teste, nunca o com.apple.dock, e não reiniciam o Dock.
"""

import os
import plistlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

TEST_DOMAIN = "io.github.rafabittt.swipeless.docktest"
os.environ["SWIPELESS_DOCK_DOMAIN"] = TEST_DOMAIN
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import dock  # noqa: E402

APPS = ["Calculator", "Chess", "Stickies", "TextEdit"]


def tile(name, guid):
    url = f"file:///System/Applications/{name}.app/"
    return {"GUID": guid, "tile-type": "file-tile", "tile-data": {
        "file-label": name, "bundle-identifier": f"com.apple.{name}",
        "file-data": {"_CFURLString": url, "_CFURLStringType": 15}}}


@unittest.skipUnless(sys.platform == "darwin", "só no macOS")
class DockTest(unittest.TestCase):
    def setUp(self):
        self.assertEqual(dock.DOMAIN, TEST_DOMAIN)
        self.tmp = tempfile.TemporaryDirectory()
        dock.BACKUPS = Path(self.tmp.name) / "backups"
        dock.ICONS = Path(self.tmp.name) / "icons"
        prefs = {"persistent-apps": [tile(n, 100 + i) for i, n in enumerate(APPS)]
                 + [{"GUID": 7, "tile-type": "spacer-tile", "tile-data": {}}],
                 "persistent-others": [], "tilesize": 48, "autohide": False}
        src = Path(self.tmp.name) / "start.plist"
        src.write_bytes(plistlib.dumps(prefs))
        subprocess.run(["defaults", "import", TEST_DOMAIN, str(src)], check=True)

    def tearDown(self):
        subprocess.run(["defaults", "delete", TEST_DOMAIN], capture_output=True)
        (Path.home() / "Library" / "Preferences" / f"{TEST_DOMAIN}.plist").unlink(missing_ok=True)
        self.tmp.cleanup()

    def labels(self):
        return [it["label"] for it in dock.read()["items"]]

    def test_read(self):
        d = dock.read()
        self.assertEqual(self.labels(), APPS + ["Espaço"])
        self.assertEqual([it["kind"] for it in d["items"]], ["app"] * 4 + ["spacer"])
        self.assertEqual(d["items"][0]["path"], "/System/Applications/Calculator.app")
        self.assertTrue(d["items"][0]["icon"].startswith("/dock/icon/"))
        self.assertEqual(d["backups"], [])

    def test_apply_and_restore(self):
        d = dock.read()
        res = dock.apply(["t3", "t4", "t0", "t2", "t1"], d["signature"])
        self.assertTrue(res["changed"])
        self.assertEqual(self.labels(), ["TextEdit", "Espaço", "Calculator", "Stickies", "Chess"])
        # outros ajustes do Dock continuam iguais
        out = subprocess.run(["defaults", "read", TEST_DOMAIN, "tilesize"], capture_output=True, text=True).stdout
        self.assertEqual(out.strip(), "48")
        self.assertEqual(len(dock.backups()), 1)

        # mudar outro ajuste e depois voltar: só a lista de apps volta
        subprocess.run(["defaults", "write", TEST_DOMAIN, "tilesize", "-int", "64"], check=True)
        dock.restore()
        self.assertEqual(self.labels(), APPS + ["Espaço"])
        out = subprocess.run(["defaults", "read", TEST_DOMAIN, "tilesize"], capture_output=True, text=True).stdout
        self.assertEqual(out.strip(), "64")
        self.assertEqual(dock.backups(), [])

    def test_restore_keeps_the_copy_when_the_dock_does_not_change(self):
        dock.apply(["t3", "t4", "t0", "t2", "t1"], dock.read()["signature"])
        with mock.patch.object(dock, "_write", return_value=False), self.assertRaises(dock.DockError):
            dock.restore()
        self.assertEqual(len(dock.backups()), 1)

    def test_same_order_changes_nothing(self):
        d = dock.read()
        res = dock.apply([it["id"] for it in d["items"]], d["signature"])
        self.assertFalse(res["changed"])
        self.assertEqual(dock.backups(), [])

    def test_rejects_stale_or_bad_order(self):
        d = dock.read()
        with self.assertRaises(dock.DockError):
            dock.apply(["t0", "t1", "t2", "t3", "t4"], "outra-assinatura")
        for bad in (["t0", "t1", "t2", "t3"], ["t0", "t0", "t1", "t2", "t3"], ["t0", "t1", "t2", "t3", "t9"], None):
            with self.assertRaises(dock.DockError):
                dock.apply(bad, d["signature"])
        self.assertEqual(self.labels(), APPS + ["Espaço"])
        with self.assertRaises(dock.DockError):
            dock.restore()  # sem cópia ainda

    def test_icon_only_for_apps_in_the_dock(self):
        d = dock.read()
        key = d["items"][0]["icon"].rsplit("/", 1)[1][:-4]
        path = dock.icon(key)
        self.assertIsNotNone(path)
        self.assertEqual(path.read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
        self.assertIsNone(dock.icon("0" * 16))


if __name__ == "__main__":
    unittest.main()
