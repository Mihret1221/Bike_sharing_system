const USER_TOKEN_KEY = "cabit_user_token";
const USER_PROFILE_KEY = "cabit_user";
const userState = {
  token: sessionStorage.getItem(USER_TOKEN_KEY) || "",
  user: JSON.parse(sessionStorage.getItem(USER_PROFILE_KEY) || "null"),
  trips: [],
};

const userToast = document.querySelector("#toast");

function showUserToast(message) {
  userToast.textContent = message;
  userToast.classList.add("show");
  window.clearTimeout(showUserToast.timer);
  showUserToast.timer = window.setTimeout(() => userToast.classList.remove("show"), 2800);
}

async function userApi(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (userState.token) headers.Authorization = `Bearer ${userState.token}`;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || "Request failed");
  return data;
}

function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  })[character]);
}

function formatRideDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

function switchAuthMode(mode) {
  const registering = mode === "register";
  document.querySelector("#user-login-form").classList.toggle("hidden", registering);
  document.querySelector("#user-register-form").classList.toggle("hidden", !registering);
  document.querySelector("#auth-eyebrow").textContent = registering ? "Join Cabit" : "Welcome to Cabit";
  document.querySelector("#auth-title").textContent = registering ? "Create your account" : "Sign in to ride";
  document.querySelector("#auth-switch").innerHTML = registering
    ? 'Already a member? <button type="button" id="show-login">Sign in</button>'
    : 'New to Cabit? <button type="button" id="show-register">Create an account</button>';
  document.querySelector("#show-register")?.addEventListener("click", () => switchAuthMode("register"));
  document.querySelector("#show-login")?.addEventListener("click", () => switchAuthMode("login"));
}

function renderSession() {
  const loggedIn = Boolean(userState.token && userState.user);
  document.querySelector("#user-greeting").textContent = loggedIn ? `Hi, ${userState.user.name}` : "";
  document.querySelector("#user-auth-button").textContent = loggedIn ? "Sign out" : "Sign in";
  document.querySelector("#auth-card").classList.toggle("hidden", loggedIn);
  document.querySelector("#start-trip-form").querySelector("input").disabled = !loggedIn;
  document.querySelector("#start-trip-form").querySelector("button").disabled = !loggedIn;
  document.querySelector("#start-trip-form").querySelector("button").textContent = loggedIn ? "Start trip" : "Sign in to ride";
  if (loggedIn) {
    loadTrips();
  } else {
    userState.trips = [];
    renderHistory();
    renderActiveTrip();
  }
}

function renderHistory() {
  const body = document.querySelector("#history-body");
  if (!userState.token) {
    body.innerHTML = '<tr><td colspan="5" class="empty">Sign in to see your rides.</td></tr>';
    return;
  }
  if (!userState.trips.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty">No rides yet. Your first trip starts here.</td></tr>';
    return;
  }
  body.innerHTML = userState.trips.map((trip) => `
    <tr>
      <td>${escapeText(trip.device_id)}</td>
      <td>${escapeText(formatRideDate(trip.start_time))}</td>
      <td>${trip.total_minutes == null ? "—" : `${escapeText(trip.total_minutes)} min`}</td>
      <td>${trip.total_fare == null ? "—" : `${escapeText(trip.total_fare)} ETB`}</td>
      <td><span class="status-pill">${trip.end_time ? "Completed" : "In progress"}</span></td>
    </tr>
  `).join("");
}

function renderActiveTrip() {
  const activeTrip = userState.trips.find((trip) => !trip.end_time);
  const card = document.querySelector("#active-trip-card");
  card.classList.toggle("hidden", !activeTrip);
  if (!activeTrip) return;
  document.querySelector("#active-trip-id").textContent = `Trip #${escapeText(activeTrip.id)}`;
  document.querySelector("#active-device").textContent = escapeText(activeTrip.device_id);
  document.querySelector("#active-start-time").textContent = `Started ${escapeText(formatRideDate(activeTrip.start_time))}`;
}

async function loadTrips() {
  if (!userState.token) return;
  const body = document.querySelector("#history-body");
  body.innerHTML = '<tr><td colspan="5" class="empty">Loading your rides…</td></tr>';
  try {
    const data = await userApi("/api/trip/history?limit=50");
    userState.trips = data.trips || [];
    renderHistory();
    renderActiveTrip();
  } catch (error) {
    body.innerHTML = `<tr><td colspan="5" class="empty">${escapeText(error.message)}</td></tr>`;
    if (/token|unauthorized|expired/i.test(error.message)) signOut();
  }
}

function signOut() {
  userState.token = "";
  userState.user = null;
  sessionStorage.removeItem(USER_TOKEN_KEY);
  sessionStorage.removeItem(USER_PROFILE_KEY);
  renderSession();
  switchAuthMode("login");
  showUserToast("You have signed out");
}

document.querySelector("#user-auth-button").addEventListener("click", () => {
  if (userState.token) signOut();
  else {
    switchAuthMode("login");
    document.querySelector("#auth-card").scrollIntoView({ behavior: "smooth", block: "center" });
    document.querySelector("#login-phone").focus({ preventScroll: true });
  }
});

document.querySelector("#show-register").addEventListener("click", () => switchAuthMode("register"));

document.querySelector("#user-login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const message = document.querySelector("#login-message");
  message.textContent = "";
  try {
    const data = await userApi("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone: form.get("phone"), password: form.get("password") }),
    });
    userState.token = data.token;
    userState.user = data.user;
    sessionStorage.setItem(USER_TOKEN_KEY, data.token);
    sessionStorage.setItem(USER_PROFILE_KEY, JSON.stringify(data.user));
    event.currentTarget.reset();
    renderSession();
    showUserToast(`Welcome, ${data.user.name}`);
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#user-register-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const message = document.querySelector("#register-message");
  message.textContent = "";
  message.classList.remove("success");
  try {
    await userApi("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: form.get("name"),
        phone_number: form.get("phone_number"),
        email: form.get("email"),
        national_id: form.get("national_id"),
        password: form.get("password"),
      }),
    });
    event.currentTarget.reset();
    switchAuthMode("login");
    const loginMessage = document.querySelector("#login-message");
    loginMessage.textContent = "Account created. Sign in with your phone number and password.";
    loginMessage.classList.add("success");
    document.querySelector("#login-phone").value = form.get("phone_number");
    showUserToast("Account created. Sign in to continue.");
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#start-trip-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = document.querySelector("#trip-message");
  message.textContent = "";
  if (!userState.token) {
    showUserToast("Sign in before starting a trip");
    return;
  }
  if (userState.trips.some((trip) => !trip.end_time)) {
    message.textContent = "You already have an active trip. Ask an attendant to end it first.";
    return;
  }
  const form = new FormData(event.currentTarget);
  try {
    const data = await userApi("/api/trip/start", {
      method: "POST",
      body: JSON.stringify({ qr_value: form.get("qr_value").trim() }),
    });
    event.currentTarget.reset();
    showUserToast(data.message || "Your trip has started");
    await loadTrips();
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#refresh-history").addEventListener("click", loadTrips);

renderSession();
