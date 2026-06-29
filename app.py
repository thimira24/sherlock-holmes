import json
import os
import queue
import re
import threading

from flask import Flask, Response, render_template, request, stream_with_context
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from sherlock_project import __file__ as sherlock_pkg_file

from sherlock_project.notify import QueryNotify
from sherlock_project.result import QueryStatus
from sherlock_project.sherlock import sherlock
from sherlock_project.sites import SitesInformation

app = Flask(__name__)

# Public hobby-project deployment: keep request volume and per-search cost low.
PER_SITE_TIMEOUT_SECONDS = 10
MAX_CONCURRENT_SEARCHES = 3
USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_.\-]{1,40}$")

limiter = Limiter(
    get_remote_address,
    app=app,
    default_limits=["60 per hour"],
    storage_uri="memory://",
)

_search_slots = threading.BoundedSemaphore(MAX_CONCURRENT_SEARCHES)

_local_data_path = os.path.join(
    os.path.dirname(sherlock_pkg_file), "resources", "data.json"
)
_sites_information = SitesInformation(data_file_path=_local_data_path)
_sites_information.remove_nsfw_sites()
SITE_DATA = {site.name: site.information for site in _sites_information}


class QueueNotify(QueryNotify):
    def __init__(self, result_queue: queue.Queue):
        super().__init__()
        self.queue = result_queue

    def start(self, message=None):
        self.queue.put({"type": "start", "username": message})

    def update(self, result):
        super().update(result)
        if result.status == QueryStatus.CLAIMED:
            status = "claimed"
        elif result.status == QueryStatus.AVAILABLE:
            status = "available"
        elif result.status == QueryStatus.ILLEGAL:
            status = "illegal"
        elif result.status == QueryStatus.WAF:
            status = "waf"
        else:
            status = "unknown"

        self.queue.put(
            {
                "type": "result",
                "site": result.site_name,
                "status": status,
                "url": result.site_url_user if status == "claimed" else None,
            }
        )

    def finish(self, message=None):
        self.queue.put({"type": "finish"})


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/search")
@limiter.limit("5 per minute")
def search():
    username = request.args.get("username", "").strip()
    if not username:
        return Response("Missing username", status=400)
    if not USERNAME_PATTERN.match(username):
        return Response(
            "Username must be 1-40 characters: letters, numbers, '.', '_', '-'.",
            status=400,
        )

    if not _search_slots.acquire(blocking=False):
        return Response(
            "Server is busy with other searches right now. Please try again shortly.",
            status=503,
        )

    result_queue: queue.Queue = queue.Queue()
    notify = QueueNotify(result_queue)

    def run():
        try:
            sherlock(username, SITE_DATA, notify, timeout=PER_SITE_TIMEOUT_SECONDS)
            notify.finish()
        finally:
            result_queue.put(None)
            _search_slots.release()

    thread = threading.Thread(target=run, daemon=True)
    thread.start()

    @stream_with_context
    def stream():
        while True:
            item = result_queue.get()
            if item is None:
                break
            yield f"data: {json.dumps(item)}\n\n"

    return Response(stream(), mimetype="text/event-stream")


@app.errorhandler(429)
def ratelimit_handler(e):
    return Response(f"Rate limit exceeded: {e.description}", status=429)


if __name__ == "__main__":
    app.run(debug=True, threaded=True, port=5050)
