import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from app import main


class PagePreloadTests(unittest.TestCase):
    def test_header_lists_page_code_and_api_calls_for_logged_in_users_only(self):
        with patch.object(main, "frontend_chunk_links", {"StudentClubs": ["</assets/c.js>; rel=modulepreload"]}):
            logged_out = main.page_preload_header("/student/clubs/", False)
            logged_in = main.page_preload_header("/student/clubs", True)
        self.assertEqual(logged_out, "</assets/c.js>; rel=modulepreload")
        self.assertIn("</api/clubs/>; rel=preload; as=fetch; crossorigin", logged_in)

    def test_only_a_real_id_reaches_the_header(self):
        club_id = uuid4()
        self.assertIn(f"</api/clubs/{club_id}/events>", main.page_preload_header(f"/student/clubs/{club_id}", True))
        self.assertEqual(main.page_preload_header("/student/clubs/x>; rel=preload", True), "")

    def test_chunk_links_follow_imports_and_skip_the_entry(self):
        manifest = {
            "index.html": {"file": "assets/index.js", "name": "index", "isEntry": True},
            "page.jsx": {"file": "assets/page.js", "name": "Page", "css": ["assets/page.css"], "imports": ["index.html", "_a.js"]},
            "_a.js": {"file": "assets/a.js", "name": "a", "imports": ["index.html"]},
        }
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "manifest.json"
            self.assertEqual(main.load_chunk_links(file), {})
            file.write_text(json.dumps(manifest))
            self.assertEqual(main.load_chunk_links(file)["Page"], [
                "</assets/page.js>; rel=modulepreload",
                "</assets/page.css>; rel=preload; as=style; crossorigin",
                "</assets/a.js>; rel=modulepreload",
            ])


if __name__ == "__main__":
    unittest.main()
