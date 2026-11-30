"""The control panel's API refuses anything that is not the panel page itself, and checks
what it writes to config.json. No keyboard and no daemon are involved."""

import http.client
import json
import shutil
import tempfile
import threading
import unittest
from pathlib import Path

from b75lcd import daemon, panel

ROOT = Path(__file__).resolve().parent.parent


class PanelAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.config = Path(cls.dir.name) / "config.json"
        shutil.copy(ROOT / "config.example.json", cls.config)
        cls.old_config = daemon.CONFIG_FILE
        daemon.CONFIG_FILE = cls.config
        cls.server = panel.ThreadingHTTPServer(("127.0.0.1", 0), panel.Handler)
        cls.port = cls.server.server_port
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        daemon.CONFIG_FILE = cls.old_config
        cls.dir.cleanup()

    def request(self, method, path, body=None, token=True, host=None, origin=None):
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"Host": host or f"127.0.0.1:{self.port}", "Content-Type": "application/json"}
        if token:
            headers["X-Panel-Token"] = panel.TOKEN
        if origin:
            headers["Origin"] = origin
        con.request(method, path, body=json.dumps(body) if body is not None else None, headers=headers)
        res = con.getresponse()
        data = res.read()
        con.close()
        return res.status, data

    def test_api_needs_the_token(self):
        status, _ = self.request("POST", "/api/alert", {"text": "x"}, token=False)
        self.assertEqual(status, 401)

    def test_other_sites_are_refused(self):
        status, _ = self.request("POST", "/api/alert", {"text": "x"}, origin="https://example.com")
        self.assertEqual(status, 403)

    def test_other_host_names_are_refused(self):
        # A DNS-rebinding page reaches 127.0.0.1 under its own host name.
        status, _ = self.request("GET", "/api/status", host="attacker.example:80")
        self.assertEqual(status, 403)

    def test_unknown_daemon_action_is_refused(self):
        status, _ = self.request("POST", "/api/daemon", {"action": "format"})
        self.assertEqual(status, 400)

    def test_config_accepts_a_known_theme_only(self):
        status, _ = self.request("POST", "/api/config", {"theme": "Z"})
        self.assertEqual(status, 400)
        status, _ = self.request("POST", "/api/config", {"theme": "i"})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(self.config.read_text(encoding="utf-8"))["theme"], "I")

    def test_rotation_keeps_rotation_cards_only(self):
        status, _ = self.request("POST", "/api/config", {"rotation": ["media"]})
        self.assertEqual(status, 400)  # nothing left that can rotate
        status, _ = self.request("POST", "/api/config", {"rotation": ["crypto", "whatsapp", "weather"], "rotate_seconds": 5})
        self.assertEqual(status, 200)
        cfg = json.loads(self.config.read_text(encoding="utf-8"))
        self.assertEqual(cfg["rotation"], ["crypto", "weather"])
        self.assertEqual(cfg["rotate_seconds"], 10)  # clamped

    def test_demo_panel_changes_nothing(self):
        panel.DEMO = True
        try:
            status, _ = self.request("POST", "/api/config", {"theme": "B"})
            self.assertEqual(status, 403)
            status, body = self.request("GET", "/api/status")
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body)["whatsapp_sender"], "Widya")  # sample data, not yours
        finally:
            panel.DEMO = False

    def test_static_files_stay_inside_the_web_folder(self):
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        con.putrequest("GET", "/../../config.example.json", skip_host=True)
        con.putheader("Host", f"127.0.0.1:{self.port}")
        con.endheaders()
        body = con.getresponse().read()
        con.close()
        self.assertNotIn(b'"rotation"', body)


if __name__ == "__main__":
    unittest.main()
