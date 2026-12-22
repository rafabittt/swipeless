"""Testes da atualização do app: python3 -m unittest (na raiz do repositório)."""

import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import updater  # noqa: E402


class VersionTest(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(updater.parse_version("v0.1.10"), (0, 1, 10))
        self.assertEqual(updater.parse_version("0.1.0"), (0, 1))
        self.assertEqual(updater.parse_version("0.0.0-test"), (0,))
        self.assertEqual(updater.parse_version(""), (0,))

    def test_newer_is_numeric(self):
        self.assertTrue(updater.is_newer("0.1.10", "0.1.9"))
        self.assertTrue(updater.is_newer("v0.2", "0.1.12"))
        self.assertTrue(updater.is_newer("1.0.0", "0.9.9"))
        self.assertFalse(updater.is_newer("0.1.2", "0.1.2"))
        self.assertFalse(updater.is_newer("0.1.2", "0.1.2.0"))
        self.assertFalse(updater.is_newer("0.1.1", "0.1.2"))


class AssetTest(unittest.TestCase):
    ASSETS = [
        {"name": "Swipeless-0.1.4-mac-x86_64.dmg"},
        {"name": "Swipeless-0.1.4-mac-arm64.dmg"},
        {"name": "Swipeless-0.1.4-mac-arm64.dmg.sha256"},
    ]

    def test_picks_this_architecture(self):
        self.assertEqual(updater.pick_asset(self.ASSETS, "arm64")["name"], "Swipeless-0.1.4-mac-arm64.dmg")
        self.assertEqual(updater.pick_asset(self.ASSETS, "x86_64")["name"], "Swipeless-0.1.4-mac-x86_64.dmg")

    def test_none_when_missing(self):
        self.assertIsNone(updater.pick_asset(self.ASSETS[:1], "arm64"))
        self.assertIsNone(updater.pick_asset([], "arm64"))
        self.assertIsNone(updater.pick_asset(None, "arm64"))
        self.assertIsNone(updater.pick_asset([{"name": "Other-0.1.4-mac-arm64.dmg"}], "arm64"))


@unittest.skipUnless(sys.platform == "darwin", "só no macOS")
class SignatureTest(unittest.TestCase):
    def test_refuses_an_app_from_someone_else(self):
        with self.assertRaises(updater.UpdateError):
            updater.verify_signature(Path("/System/Applications/Calculator.app"))


class DigestTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.file = Path(self.dir.name) / "Swipeless.dmg"
        self.file.write_bytes(b"swipeless" * 1000)
        self.hex = hashlib.sha256(self.file.read_bytes()).hexdigest()

    def tearDown(self):
        self.dir.cleanup()

    def test_accepts_matching_digest(self):
        updater.verify_digest(self.file, f"sha256:{self.hex}")
        updater.verify_digest(self.file, f"sha256:{self.hex.upper()}")

    def test_refuses_mismatch(self):
        with self.assertRaises(updater.UpdateError):
            updater.verify_digest(self.file, "sha256:" + "0" * 64)

    def test_refuses_missing_or_other_format(self):
        for digest in (None, "", self.hex, f"sha1:{self.hex[:40]}", f"sha256:{self.hex[:-1]}"):
            with self.assertRaises(updater.UpdateError, msg=digest):
                updater.verify_digest(self.file, digest)


if __name__ == "__main__":
    unittest.main()
