import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main


class StaticFileTests(unittest.TestCase):
    def test_only_files_of_the_frontend_build_are_served(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            build = root / "static"
            build.mkdir()
            (build / "index.html").write_text("page")
            (build / "favicon.png").write_text("icon")
            (root / "secret.txt").write_text("SECRET")
            (root / "static-old").mkdir()
            (root / "static-old" / "secret.txt").write_text("SECRET")

            with (
                patch.object(main, "frontend_dist_dir", build),
                patch.object(main, "frontend_index_file", build / "index.html"),
            ):
                client = TestClient(main.app)
                for path in (
                    "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/x/%2e%2e/%2e%2e/secret.txt", "/..%2fstatic-old/secret.txt",
                    f"/%2f{root}/secret.txt", f"/{root}/secret.txt", "/%2fproc/self/environ", "/%00", "/student/dashboard",
                ):
                    # http://testserver is spelled out, or "//etc" would be read as a host name.
                    self.assertEqual(client.get(f"http://testserver{path}").text, "page", path)
                self.assertEqual(client.get("/favicon.png").text, "icon")


if __name__ == "__main__":
    unittest.main()
