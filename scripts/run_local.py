"""Run the Crystal Logistics browser demo using SQLite and a shared in-memory bus."""

import argparse
from http import HTTPStatus
from http.server import ThreadingHTTPServer
from pathlib import Path
import re
import secrets
import signal
import sys

ROOT = Path(__file__).resolve().parent.parent
for package in ("common", "auth", "order", "courier", "tracking"):
    sys.path.insert(0, str(ROOT / "services" / package))

from auth_service.api import build_app as auth_app
from auth_service.schema import SCHEMA as AUTH_SCHEMA
from auth_service.service import AuthService
from courier_service.api import build_app as courier_app
from courier_service.schema import SCHEMA as COURIER_SCHEMA
from courier_service.service import AuthClient, CourierService, OrderClient
from crystal_common import __version__
from crystal_common.bus import InMemoryBus
from crystal_common.config import env, env_int
from crystal_common.db import Database
from crystal_common.events import OutboxRelay
from crystal_common.http import Handler, Request
from crystal_common.logs import setup_logging
from order_service.api import build_app as order_app
from order_service.schema import MIGRATIONS, SCHEMA as ORDER_SCHEMA
from order_service.service import CourierClient, OrderService
from tracking_service.api import build_app as tracking_app
from tracking_service.schema import SCHEMA as TRACKING_SCHEMA
from tracking_service.service import TrackingService

WEB_ROOT = ROOT / "gateway" / "demo"
ASSETS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/assets/crystal.css": ("assets/crystal.css", "text/css; charset=utf-8"),
    "/assets/crystal.js": ("assets/crystal.js", "text/javascript; charset=utf-8"),
    "/assets/charts.js": ("assets/charts.js", "text/javascript; charset=utf-8"),
    "/assets/depots.jpg": ("assets/depots.jpg", "image/jpeg"),
    "/assets/in-transit.jpg": ("assets/in-transit.jpg", "image/jpeg"),
    "/assets/on-delivery.jpg": ("assets/on-delivery.jpg", "image/jpeg"),
    "/assets/distribution-yard.jpg": ("assets/distribution-yard.jpg", "image/jpeg"),
}
PUBLIC_AUTH = {f"/api/v1/auth/{action}" for action in ("login", "refresh", "logout")}
ASSIGN = re.compile(r"/api/v1/orders/[A-Za-z0-9-]+/assign")
CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"


class LocalClient:
    """Call a service's internal HTTP handlers within the preview process."""

    def __init__(self, apps, name):
        self.apps = apps
        self.name = name

    def get(self, path):
        status, body, _ = self.apps[self.name].handle(Request("GET", path, {}, b""))
        return status, body


class LocalGateway:
    name = "local-preview"
    version = __version__

    def __init__(self, apps):
        self.apps = apps

    def handle(self, request):
        path = request.path.rstrip("/")
        if path == "/health" and request.method == "GET":
            return HTTPStatus.OK, {"service": self.name, "status": "ok"}, {}
        if request.method == "GET" and path in {f"/health/{name}" for name in self.apps}:
            return self.apps[path.rsplit("/", 1)[1]].handle(Request("GET", "/health", {}, b""))
        if not path.startswith("/api/v1/"):
            return HTTPStatus.NOT_FOUND, {"error": "Manzil topilmadi."}, {}

        # Only the auth service may set the identity delivered to another service.
        request.headers = {"Authorization": request.headers.get("Authorization", "")}
        is_tracking = path.startswith("/api/v1/tracking/")
        if path not in PUBLIC_AUTH and not is_tracking:
            verify = Request("GET", "/internal/verify", request.headers, b"")
            status, body, identity = self.apps["auth"].handle(verify)
            if status != HTTPStatus.OK:
                return status, body, {}
            request.headers.update(identity)

        if path.startswith("/api/v1/auth/"):
            service = "auth"
        elif is_tracking:
            service = "tracking"
        elif ASSIGN.fullmatch(path) or path.startswith("/api/v1/couriers/"):
            service = "courier"
        else:
            service = "order"
        return self.apps[service].handle(request)


class PreviewHandler(Handler):
    def do_HEAD(self):
        self._dispatch("HEAD")

    def _dispatch(self, method):
        port = self.server.server_port
        if self.headers.get("Host") not in {"localhost", "127.0.0.1", f"localhost:{port}", f"127.0.0.1:{port}"}:
            self.close_connection = True
            self.send_error(HTTPStatus.BAD_REQUEST)
            return
        asset = ASSETS.get(self.path.partition("?")[0])
        if asset and method in {"GET", "HEAD"}:
            self._asset(method, *asset)
        else:
            super()._dispatch(method)

    def _asset(self, method, filename, media_type):
        try:
            content = (WEB_ROOT / filename).read_bytes()
        except FileNotFoundError:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", media_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if method == "GET":
            self.wfile.write(content)


def build_stack(data):
    schemas = {"auth": AUTH_SCHEMA, "order": ORDER_SCHEMA, "courier": COURIER_SCHEMA,
               "tracking": TRACKING_SCHEMA}
    dbs = {}
    for name, schema in schemas.items():
        dbs[name] = Database(f"sqlite:///{data / (name + '.sqlite3')}")
        dbs[name].init_schema(schema)
    dbs["order"].migrate(MIGRATIONS)

    auth = AuthService(
        dbs["auth"], env("CRYSTAL_JWT_SECRET") or secrets.token_urlsafe(48),
        access_ttl=env_int("CRYSTAL_ACCESS_TOKEN_TTL_S", 900),
        refresh_ttl=env_int("CRYSTAL_REFRESH_TOKEN_TTL_S", 7 * 24 * 3600),
    )
    auth.ensure_admin(env("CRYSTAL_ADMIN_USERNAME", "admin"),
                      env("CRYSTAL_ADMIN_PASSWORD", "admin_dev_password"))

    apps = {"auth": auth_app(auth, dbs["auth"])}
    bus = InMemoryBus()
    order_relay = OutboxRelay(dbs["order"], bus)
    courier_relay = OutboxRelay(dbs["courier"], bus)
    orders = OrderService(dbs["order"], CourierClient(LocalClient(apps, "courier")))
    couriers = CourierService(
        dbs["courier"], OrderClient(LocalClient(apps, "order")), AuthClient(LocalClient(apps, "auth")),
    )
    tracking = TrackingService(dbs["tracking"])
    apps["order"] = order_app(orders, dbs["order"], bus, order_relay)
    apps["courier"] = courier_app(couriers, dbs["courier"], bus, courier_relay)
    apps["tracking"] = tracking_app(tracking, dbs["tracking"], bus)
    bus.subscribe("courier-service.events", ("order.status_changed",), couriers.on_event)
    bus.subscribe("tracking-service.events", ("order.*", "courier.assigned"), tracking.on_event)
    return LocalGateway(apps), (order_relay, courier_relay)


def stop(_signal, _frame):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=env_int("CRYSTAL_PUBLISH_PORT", 8000))
    parser.add_argument("--data-dir", type=Path, default=ROOT / ".crystal-local")
    args = parser.parse_args()
    setup_logging("local-preview", env("CRYSTAL_LOG_LEVEL", "INFO"))
    signal.signal(signal.SIGTERM, stop)

    with ThreadingHTTPServer(("127.0.0.1", args.port), PreviewHandler) as server:
        server.app, relays = build_stack(args.data_dir.resolve())
        for relay in relays:
            relay.start()
        print(f"Crystal Logistics: http://localhost:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            for relay in reversed(relays):
                relay.stop()


if __name__ == "__main__":
    main()
