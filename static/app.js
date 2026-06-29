const form = document.getElementById("search-form");
const input = document.getElementById("username");
const btn = document.getElementById("search-btn");
const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");
const foundStatusEl = document.getElementById("found-status");
const checkedStatusEl = document.getElementById("checked-status");
const progressWrap = document.getElementById("progress-wrap");
const progressBar = document.getElementById("progress-bar");

const TOTAL_SITES = 421;
const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{1,40}$/;

let foundCount = 0;
let checkedCount = 0;
let activeController = null;

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const username = input.value.trim();
  if (!username) return;

  if (!USERNAME_PATTERN.test(username)) {
    statusEl.textContent =
      "Username must be a single word (letters, numbers, '.', '_', '-' only, max 40 chars) - no spaces.";
    return;
  }

  startSearch(username);
});

async function startSearch(username) {
  if (activeController) {
    activeController.abort();
  }
  activeController = new AbortController();

  resultsEl.innerHTML = "";
  foundCount = 0;
  checkedCount = 0;
  updateSummary();
  progressWrap.classList.remove("hidden");
  progressBar.style.width = "0%";
  statusEl.textContent = `Searching for "${username}"...`;
  btn.disabled = true;

  try {
    const response = await fetch(`/search?username=${encodeURIComponent(username)}`, {
      signal: activeController.signal,
    });

    if (!response.ok) {
      const message = await response.text();
      statusEl.textContent = message || `Request failed (HTTP ${response.status}).`;
      btn.disabled = false;
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop();

      for (const rawEvent of events) {
        const line = rawEvent.trim();
        if (!line.startsWith("data:")) continue;
        const data = JSON.parse(line.slice(5).trim());
        handleEvent(data);
      }
    }

    btn.disabled = false;
  } catch (err) {
    if (err.name === "AbortError") return;
    statusEl.textContent = "Connection error - please try again.";
    btn.disabled = false;
  }
}

function handleEvent(data) {
  if (data.type === "start") {
    return;
  }

  if (data.type === "result") {
    checkedCount += 1;
    if (data.status === "claimed") {
      foundCount += 1;
      addResultRow(data.site, data.url);
    }
    updateSummary();
    return;
  }

  if (data.type === "finish") {
    statusEl.textContent = "Search complete.";
    progressBar.style.width = "100%";
  }
}

function addResultRow(site, url) {
  const li = document.createElement("li");
  li.className = "result-row";

  const name = document.createElement("span");
  name.className = "site-name";
  name.textContent = site;

  const linkCell = document.createElement("span");
  linkCell.className = "link-cell";

  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = url;

  linkCell.appendChild(link);
  li.appendChild(name);
  li.appendChild(linkCell);
  resultsEl.appendChild(li);
}

function updateSummary() {
  foundStatusEl.textContent = `${foundCount} found`;
  checkedStatusEl.textContent = `${checkedCount} / ${TOTAL_SITES} checked`;
  const pct = Math.min(100, (checkedCount / TOTAL_SITES) * 100);
  progressBar.style.width = `${pct}%`;
}
