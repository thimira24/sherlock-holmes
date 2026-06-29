# Sherlock UI

A web UI for [Sherlock](https://github.com/sherlock-project/sherlock) — enter a
username and watch results stream in live as it's checked against 400+
social networks. Styled like a Windows 2000 desktop app, just for fun.

Live demo: _add your deployed URL here once live_

![status](https://img.shields.io/badge/status-portfolio%20demo-blue)

## What it does

Sherlock is a CLI tool that checks whether a given username exists on a long
list of websites (GitHub, Reddit, TikTok, etc.) by probing each site's profile
URL pattern. This project wraps that tool in a small web app: type a username,
hit search, and see matches appear in a classic Windows-2000-style list view
as each site finishes checking — no waiting for the whole scan to end before
you see anything.

## Tech stack

| Layer | Tech | Why |
|---|---|---|
| Username lookup engine | [Sherlock](https://github.com/sherlock-project/sherlock) (vendored under `vendor/sherlock`) | Does the actual work of probing each site for a claimed username. Used as a library, not the CLI. |
| Backend | [Flask](https://flask.palletsprojects.com/) | Thin web layer around Sherlock's Python API. One route serves the page, one route runs a search. |
| Live updates | [Server-Sent Events (SSE)](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) over a streamed HTTP response | Sherlock checks sites concurrently in background threads; each result is pushed onto a queue and streamed to the browser as it arrives, instead of waiting for all ~420 sites to finish. |
| Concurrency | Python `threading` (a background thread per search + a `queue.Queue` to bridge it to the HTTP response, plus a `BoundedSemaphore` capping simultaneous searches) | Keeps the search non-blocking and bounds how many scans can run at once on a small/free hosting plan. |
| Rate limiting | [Flask-Limiter](https://flask-limiter.readthedocs.io/) | Public demo, so each visitor is capped (5 searches/minute, 60/hour) to avoid abuse and to avoid hammering the ~420 third-party sites Sherlock queries. |
| Frontend | Vanilla HTML/CSS/JS (no framework, no build step) | The whole UI is one template + one stylesheet + one script. `fetch()` with a streamed `ReadableStream` reader parses the SSE-formatted response so real error messages (rate limited, invalid username, etc.) can be shown instead of generic connection-closed text. |
| Styling | Hand-rolled CSS recreating the Windows 2000 / Win98 "Luna-era" look | Beveled buttons, sunken list view, title bar gradient, classic status bar — done with CSS borders/box-shadow tricks, no UI library. |
| Production server | [Gunicorn](https://gunicorn.org/) | Flask's built-in dev server isn't meant for real traffic; Gunicorn runs the app in production. Configured with 1 worker + multiple threads on purpose — rate limiting and the concurrency cap live in process memory, so a single worker keeps those limits accurate. |
| Hosting | [Render](https://render.com) (free tier), config in `render.yaml` | Connects directly to this GitHub repo and auto-deploys on push. Free tier, no credit card required. |

## Project structure

```
.
├── app.py                  # Flask app: routes, SSE streaming, rate limiting
├── templates/
│   └── index.html          # Single page (Win2000-style window UI)
├── static/
│   ├── style.css           # Windows 2000 visual styling
│   └── app.js               # Fetch-based SSE client, renders results live
├── vendor/sherlock/         # Sherlock, vendored as a local editable package
├── requirements.txt         # Python dependencies (Flask, Sherlock's deps, gunicorn, etc.)
├── Procfile                 # Process command for deployment (gunicorn)
└── render.yaml               # Render.com deploy config (free web service)
```

## How a search works, end to end

1. Browser submits a username via `fetch('/search?username=...')`.
2. Flask validates the input (single word, 1–40 chars, no spaces) and checks
   rate limits / concurrent-search cap before doing anything else.
3. A background thread calls Sherlock's `sherlock()` function with a custom
   `QueryNotify` subclass that pushes each result onto a `queue.Queue`
   instead of printing to a terminal.
4. The Flask route streams that queue back to the browser as
   `text/event-stream` data, one JSON object per site checked.
5. The frontend reads the stream chunk by chunk, parses each `data: {...}`
   event, and appends a row to the results list immediately when a match
   ("claimed") is found — updating a live counter and progress bar as it goes.
6. When Sherlock finishes, the backend manually emits a `finish` event
   (Sherlock's library function doesn't call this itself — only its CLI does)
   so the frontend knows the scan is complete.

## Running locally

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python app.py
```

Then open `http://127.0.0.1:5050`.

## Disclaimer

Built as a portfolio/educational project. Only search names you're
authorized to look up.
