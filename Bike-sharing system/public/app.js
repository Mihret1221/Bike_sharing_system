const state = {
  token: sessionStorage.getItem("cabit_token") || "",
  admin: JSON.parse(sessionStorage.getItem("cabit_admin") || "null"),
};

const loginDialog = document.querySelector("#login-dialog");
const qrDialog = document.querySelector("#qr-dialog");
const toast = document.querySelector("#toast");

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2600);
}

function setAdminState() {
  document.querySelector("#admin-label").textContent = state.admin?.name || "Admin sign in";
  document.querySelector(".avatar").textContent = state.admin?.name?.charAt(0)?.toUpperCase() || "A";
}

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || "Request failed");
  return data;
}

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
}

async function loadPublicData() {
  try {
    const qrData = await api("/api/qr/list?limit=100");
    document.querySelector("#devices-count").textContent = qrData.pagination?.total ?? qrData.qrList?.length ?? 0;
    renderDevices(qrData.qrList || []);
  } catch {
    document.querySelector("#devices-count").textContent = "—";
  }
}

async function loadAdminData() {
  if (!state.token) return;
  try {
    const [active, all, qr] = await Promise.all([
      api("/api/trip/active-trips?limit=5"),
      api("/api/trip/all-trips?limit=5"),
      api("/api/qr/list?limit=100"),
    ]);
    document.querySelector("#active-trips-count").textContent = active.pagination?.total ?? active.trips?.length ?? 0;
    document.querySelector("#total-trips-count").textContent = all.pagination?.total ?? all.trips?.length ?? 0;
    document.querySelector("#devices-count").textContent = qr.pagination?.total ?? qr.qrList?.length ?? 0;
    document.querySelector("#db-status").textContent = "API connected";
    renderActiveTrips(active.trips || []);
    renderDevices(qr.qrList || []);
  } catch (error) {
    document.querySelector("#active-trips-count").textContent = "—";
    document.querySelector("#total-trips-count").textContent = "—";
  }
}

async function loadAllTrips() {
  if (!state.token) {
    document.querySelector("#all-trips-body").innerHTML = '<tr><td colspan="6" class="empty">Sign in to load trips</td></tr>';
    return;
  }
  try {
    const data = await api("/api/trip/all-trips?limit=20");
    const rows = (data.trips || []).map((trip) => `
      <tr>
        <td>#${escapeHtml(trip.id)}</td>
        <td>${escapeHtml(trip.user_id)}</td>
        <td>${escapeHtml(trip.device_id)}</td>
        <td>${escapeHtml(formatDate(trip.start_time))}</td>
        <td>${trip.total_minutes ? `${escapeHtml(trip.total_minutes)} min` : "—"}</td>
        <td>${trip.total_fare != null ? `${escapeHtml(trip.total_fare)} ETB` : "—"}</td>
      </tr>
    `);
    document.querySelector("#all-trips-body").innerHTML = rows.length ? rows.join("") : '<tr><td colspan="6" class="empty">No trips recorded</td></tr>';
  } catch (error) {
    document.querySelector("#all-trips-body").innerHTML = `<tr><td colspan="6" class="empty">${escapeHtml(error.message)}</td></tr>`;
  }
}

function renderActiveTrips(trips) {
  const body = document.querySelector("#active-trips-body");
  if (!trips.length) {
    body.innerHTML = '<tr><td colspan="4" class="empty">No active trips</td></tr>';
    return;
  }
  body.innerHTML = trips.slice(0, 5).map((trip) => `
    <tr>
      <td>#${escapeHtml(trip.id)}</td>
      <td>${escapeHtml(trip.device_id)}</td>
      <td>${escapeHtml(formatDate(trip.start_time))}</td>
      <td><span class="status-pill">Active</span></td>
    </tr>
  `).join("");
}

function renderDevices(devices) {
  const grid = document.querySelector("#devices-grid");
  if (!state.token) {
    grid.innerHTML = '<div class="empty-card">Sign in to view registered devices</div>';
    return;
  }
  if (!devices.length) {
    grid.innerHTML = '<div class="empty-card">No devices registered</div>';
    return;
  }
  grid.innerHTML = devices.map((device) => `
    <article class="device-card">
      <span class="status-pill">Registered</span>
      <strong>${escapeHtml(device.device_id)}</strong>
      <small>${escapeHtml(formatDate(device.created_at))}</small>
      <code>${escapeHtml(device.qr_value)}</code>
    </article>
  `).join("");
}

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((nav) => nav.classList.remove("active"));
    item.classList.add("active");
    const view = item.dataset.view;
    document.querySelectorAll(".content").forEach((section) => section.classList.add("hidden"));
    document.querySelector(`#${view}-view`).classList.remove("hidden");
    document.querySelector("#page-title").textContent = item.textContent.trim();
    if (view === "trips") loadAllTrips();
  });
});

document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => {
  document.querySelector(`.nav-item[data-view="${button.dataset.go}"]`).click();
}));

document.querySelector("#refresh-button").addEventListener("click", () => {
  loadPublicData();
  loadAdminData();
  showToast("Dashboard refreshed");
});

document.querySelector("#admin-button").addEventListener("click", () => {
  if (state.token) {
    state.token = "";
    state.admin = null;
    sessionStorage.removeItem("cabit_token");
    sessionStorage.removeItem("cabit_admin");
    setAdminState();
    document.querySelector("#active-trips-count").textContent = "—";
    document.querySelector("#total-trips-count").textContent = "—";
    renderActiveTrips([]);
    loadPublicData();
    showToast("Signed out");
  } else {
    loginDialog.showModal();
  }
});

document.querySelector("#login-close").addEventListener("click", () => loginDialog.close());
document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const message = document.querySelector("#login-message");
  message.textContent = "";
  try {
    const data = await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
    });
    state.token = data.token;
    state.admin = data.admin;
    sessionStorage.setItem("cabit_token", data.token);
    sessionStorage.setItem("cabit_admin", JSON.stringify(data.admin));
    setAdminState();
    loginDialog.close();
    event.currentTarget.reset();
    await loadAdminData();
    showToast("Welcome back");
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#generate-qr-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.token) {
    loginDialog.showModal();
    showToast("Sign in to register devices");
    return;
  }
  const form = new FormData(event.currentTarget);
  try {
    const data = await api("/api/qr/generate", {
      method: "POST",
      body: JSON.stringify({ device_id: form.get("device_id") }),
    });
    document.querySelector("#qr-device-name").textContent = data.device_id;
    document.querySelector("#qr-image").src = data.qr_image;
    document.querySelector("#qr-value").textContent = data.qr_value;
    qrDialog.showModal();
    event.currentTarget.reset();
    await loadAdminData();
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector("#add-device-button").addEventListener("click", () => {
  document.querySelector(".nav-item[data-view='overview']").click();
  document.querySelector("#device-id").focus();
});
document.querySelector("#load-trips-button").addEventListener("click", loadAllTrips);
document.querySelector("#qr-close").addEventListener("click", () => qrDialog.close());
document.querySelector("#qr-copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(document.querySelector("#qr-value").textContent);
  showToast("QR value copied");
});

setAdminState();
loadPublicData();
loadAdminData();
