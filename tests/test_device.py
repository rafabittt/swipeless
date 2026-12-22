"""Testes da gravação no iPhone, sem iPhone: leitura e envio são trocados por versões de mentira."""

import plistlib
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import device  # noqa: E402


def app(name):
    return {"bundleIdentifier": f"com.demo.{name}", "displayIdentifier": f"com.demo.{name}", "displayName": name}


class FakePhone:
    """Guarda o layout na memória e responde como o SpringBoard."""

    def __init__(self, state):
        self.state = state
        self.sent = []

    async def read(self):
        return self.state

    async def send(self, state):
        self.sent.append(state)
        self.state = state


async def no_sleep(_):
    pass


class DeviceTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        self.raw = {f"com.demo.{n}": app(n) for n in "abc"}
        self.start = [[app("a")], [app("b"), app("c")]]
        self.phone = FakePhone(self.start)
        for name, value in {"AVAILABLE": True, "BACKUPS": home / "backups", "LAST_READ": home / "last_read.plist",
                            "_read_state": self.phone.read, "_send_state": self.phone.send}.items():
            p = mock.patch.object(device, name, value)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.object(device.asyncio, "sleep", no_sleep)
        p.start()
        self.addCleanup(p.stop)
        self.save_read({})

    def save_read(self, grid):
        device.LAST_READ.write_bytes(plistlib.dumps({"raw": self.raw, "state": self.start, "meta": {"grid": grid}}))

    @staticmethod
    def layout(dock, cells, folders=None):
        return {"dock": dock, "bank": [], "folders": folders or {}, "pages": [{"id": "p1", "name": "1", "cells": cells}]}

    def test_apply_backs_up_before_sending(self):
        device.apply(self.layout(["com.demo.b"], ["com.demo.a", "com.demo.c"]))
        self.assertEqual(len(self.phone.sent), 1)
        copies = list(device.BACKUPS.glob("*.plist"))
        self.assertEqual(len(copies), 1)
        self.assertEqual(plistlib.loads(copies[0].read_bytes()), self.start)

    def test_apply_refuses_a_draft_without_every_item(self):
        with self.assertRaises(device.DeviceError):
            device.apply(self.layout(["com.demo.a"], ["com.demo.b"]))
        self.assertEqual(self.phone.sent, [])

    def test_apply_refuses_when_the_phone_changed(self):
        self.phone.state = [[app("a")], [app("b"), app("c"), app("new")]]
        with self.assertRaises(device.DeviceError):
            device.apply(self.layout(["com.demo.a"], ["com.demo.b", "com.demo.c"]))
        self.assertEqual(self.phone.sent, [])

    def test_folder_pages_follow_the_device(self):
        ids = [f"com.demo.{i}" for i in range(20)]
        raw = {i: app(i.rsplit(".", 1)[1]) for i in ids}
        layout = self.layout([], ["f1"], {"f1": {"name": "Todos", "apps": ids}})
        sizes = lambda state: [len(page) for page in state[1][0]["iconLists"]]  # noqa: E731
        self.assertEqual(sizes(device.to_icon_state(layout, raw)), [9, 9, 2])
        self.assertEqual(sizes(device.to_icon_state(layout, raw, 16)), [16, 4])

    def test_an_unknown_app_in_a_folder_is_an_error(self):
        layout = self.layout([], ["f1"], {"f1": {"name": "Todos", "apps": ["com.demo.a", "com.demo.gone"]}})
        with self.assertRaises(device.DeviceError):
            device.to_icon_state(layout, self.raw)

    def test_restore_backs_up_the_current_layout_first(self):
        device.BACKUPS.mkdir(parents=True)
        old = [[app("c")], [app("a"), app("b")]]
        (device.BACKUPS / "2020-01-01_00-00-00.plist").write_bytes(plistlib.dumps(old))
        device.restore("2020-01-01_00-00-00.plist")
        self.assertEqual(self.phone.sent, [old])
        newest = device.BACKUPS / device.backups()[0]["name"]
        self.assertEqual(plistlib.loads(newest.read_bytes()), self.start)

    def test_restore_refuses_an_unknown_name(self):
        with self.assertRaises(device.DeviceError):
            device.restore("../../nope.plist")
        self.assertEqual(self.phone.sent, [])


if __name__ == "__main__":
    unittest.main()
