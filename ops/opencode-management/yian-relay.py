"""Expose the host's authenticated Yian API to the management Docker stack."""

import json
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class YianRelay(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Length", "0")
            self.end_headers()
        elif self.path == "/v1/models":
            self.forward()
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            self.send_error(411)
            return
        if not 0 < size <= 1024 * 1024:
            self.send_error(413)
            return
        try:
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict) or payload.get("model") not in ("Yian", "OpenCode-Yian"):
                raise ValueError
        except (UnicodeError, ValueError):
            self.send_error(400)
            return
        payload["model"] = "Yian"
        self.forward(json.dumps(payload).encode("utf-8"))

    def forward(self, body=None):
        authorization = self.headers.get("Authorization", "")
        if not authorization.startswith("Bearer "):
            self.send_error(401)
            return
        headers = {"Authorization": authorization}
        for name in ("Accept", "Content-Type"):
            if value := self.headers.get(name):
                headers[name] = value
        upstream = HTTPConnection("127.0.0.1", 33333, timeout=100)
        self.close_connection = True
        try:
            try:
                upstream.request(self.command, self.path, body, headers)
                result = upstream.getresponse()
            except (OSError, ValueError):
                self.send_error(502)
                return
            self.send_response(result.status)
            for name in ("Content-Type", "Content-Length"):
                if value := result.getheader(name):
                    self.send_header(name, value)
            self.send_header("Connection", "close")
            self.end_headers()
            while chunk := result.read1(65536):
                self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            upstream.close()


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 33334), YianRelay).serve_forever()
