"""Freeze the original marketing contract; only two new Help Centre links."""
import hashlib
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
ORIGINAL_HTML = ROOT / "tests/fixtures/marketing-original.html"

def git_blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()

class MarketingParity(unittest.TestCase):
    def test_exact_original_content_plus_help_links(self):
        original = ORIGINAL_HTML.read_bytes()
        self.assertEqual(git_blob(original), "f33320ea548c212219f10776c7f3f5e334ee05d1")
        current = (ROOT / "index.html").read_bytes()
        self.assertIn(b'        <a class="help-entry" href="/help">Help Centre</a>\n', current)
        self.assertIn(b'        <a href="/help">Help Centre</a>\n', current)
        current = current.replace(b'        <a class="help-entry" href="/help">Help Centre</a>\n', b"", 1)
        current = current.replace(b'        <a href="/help">Help Centre</a>\n', b"", 1)
        self.assertEqual(current, original)

    def test_original_interactions_and_destinations(self):
        current = (ROOT / "js/main.js").read_bytes()
        hook = b'      if (window.wefixAnalytics) document.dispatchEvent(new Event("wefix:waitlist-joined"));\n'
        self.assertEqual(current.count(hook), 1)
        self.assertIn(b'      if (!res.ok) throw new Error(res.status);\n      form.reset();', current)
        self.assertEqual(git_blob(current.replace(hook, b"", 1)), "5ac1d092109658d7d9ba8286d8379129da4bdf0e")
