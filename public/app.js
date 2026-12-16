const api = "/api/v1";
let token = sessionStorage.getItem("parkflowToken") || "";
let currentUser = null;
let facilityId = "";
let previewMode = false;
let checkoutSession = "";
let checkoutAmount = 0;
const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const previewSlots = ["A01","A02","A03","A04","B01","B02","B03","B04","C01","C02","C03","C04"].map((slotNumber,index) => ({id:`preview-${index+1}`,slotNumber,vehicleType:index===3||index===11?"VAN":index===4?"MOTORCYCLE":"CAR",status:[1,3,4,9,11].includes(index)?"OCCUPIED":"AVAILABLE",registrationNumber:{1:"UAB 123C",3:"UAX 456D",4:"UBB 789E",9:"UAT 234F",11:"UAF 890H"}[index]||null}));
const previewSessions = [{id:"demo-1",ticket_number:"PF-DEMO-1001",registration_number:"UAB 123C",vehicle_type:"CAR",slot_number:"A02",entry_time:new Date(Date.now()-7200000).toISOString()},{id:"demo-2",ticket_number:"PF-DEMO-1002",registration_number:"UAX 456D",vehicle_type:"VAN",slot_number:"A04",entry_time:new Date(Date.now()-3600000).toISOString()},{id:"demo-3",ticket_number:"PF-DEMO-1003",registration_number:"UBB 789E",vehicle_type:"MOTORCYCLE",slot_number:"B01",entry_time:new Date(Date.now()-5400000).toISOString()},{id:"demo-4",ticket_number:"PF-DEMO-1004",registration_number:"UAT 234F",vehicle_type:"CAR",slot_number:"C02",entry_time:new Date(Date.now()-10800000).toISOString()},{id:"demo-5",ticket_number:"PF-DEMO-1005",registration_number:"UAF 890H",vehicle_type:"VAN",slot_number:"C04",entry_time:new Date(Date.now()-1800000).toISOString()}];

async function request(path, options = {}) {
    const response = await fetch(api + path, {
        ...options,
        headers: {"Content-Type":"application/json", ...(token ? {Authorization:`Bearer ${token}`} : {}), ...(options.headers || {})}
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Request could not be completed.");
    return result;
}

function showPage(page) {
    if (!token && !previewMode && page !== "login") page = "login";
    document.querySelectorAll(".page").forEach(item => item.classList.toggle("active", item.id === page));
    document.querySelectorAll("#navigation [data-page]").forEach(item => item.classList.toggle("selected", item.dataset.page === page));
    if (page === "dashboard") loadDashboard();
    if (page === "parking") loadSlots();
    if (page === "entry") loadEntrySlots();
    if (page === "sessions") loadSessions();
    if (page === "profile") loadProfile();
    window.scrollTo({top:0,behavior:"smooth"});
}

function setMessage(id, message, good = false) {
    $(id).textContent = message;
    $(id).style.color = good ? "#17845b" : "#a63333";
}

async function finishLogin(data) {
    previewMode = false;
    $("preview-note").classList.add("hidden");
    $("logout").textContent = "Log out";
    token = data.token;
    if ($("remember").checked) localStorage.setItem("parkflowToken", token);
    else {localStorage.removeItem("parkflowToken");sessionStorage.setItem("parkflowToken", token);}
    const profile = await request("/auth/me");
    currentUser = profile.user;
    if (!profile.facilities.length) throw new Error("This account has no parking facility assigned.");
    $("facility-select").innerHTML = profile.facilities.map(item => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join("");
    facilityId = String(profile.facilities[0].id);
    $("navigation").classList.remove("hidden");
    $("logout").classList.remove("hidden");
    showPage("dashboard");
}

async function login(event) {
    event.preventDefault();
    setMessage("login-message", "Signing in…", true);
    try {
        const data = await request("/auth/login", {method:"POST",body:JSON.stringify({email:$("email").value.trim(),password:$("password").value})});
        await finishLogin(data);
        $("login-form").reset();
    } catch (error) {
        sessionStorage.removeItem("parkflowToken");
        localStorage.removeItem("parkflowToken");
        token = "";
        setMessage("login-message", error.message);
    }
}

async function loadDashboard() {
    if (!facilityId) return;
    if (previewMode) {
        $("facility-select").innerHTML = '<option value="preview-facility">City Centre Parking</option>';
        $("stats").innerHTML = [["Total slots",12,""],["Available",7,"available"],["Occupied",5,"occupied"],["Active sessions",5,""],["Vehicles today",8,""],["Revenue today","UGX 18,000",""]].map(([label,value,kind]) => `<article class="stat ${kind}"><span>${label}</span><strong>${value}</strong></article>`).join("");
        $("recent-sessions").innerHTML = `<table class="data-table"><thead><tr><th>Ticket</th><th>Plate</th><th>Slot</th></tr></thead><tbody>${previewSessions.slice(0,5).map(item => `<tr><td>${item.ticket_number}</td><td>${item.registration_number}</td><td>${item.slot_number}</td></tr>`).join("")}</tbody></table>`;
        return;
    }
    facilityId = $("facility-select").value || facilityId;
    try {
        const [data, active] = await Promise.all([
            request(`/reports/dashboard?facilityId=${encodeURIComponent(facilityId)}`),
            request(`/sessions?facilityId=${encodeURIComponent(facilityId)}`)
        ]);
        $("stats").innerHTML = [
            ["Total slots",data.slots.totalSlots,""],["Available",data.slots.availableSlots,"available"],["Occupied",data.slots.occupiedSlots,"occupied"],
            ["Active sessions",data.activeSessions,""],["Vehicles today",data.vehiclesToday,""],["Revenue today",`${escapeHtml(data.currency)} ${escapeHtml(data.revenueToday)}`,""]
        ].map(([label,value,kind]) => `<article class="stat ${kind}"><span>${label}</span><strong>${value}</strong></article>`).join("");
        $("recent-sessions").innerHTML = active.sessions.length ? `<table class="data-table"><thead><tr><th>Ticket</th><th>Plate</th><th>Slot</th></tr></thead><tbody>${active.sessions.slice(0,5).map(item => `<tr><td>${escapeHtml(item.ticket_number)}</td><td>${escapeHtml(item.registration_number)}</td><td>${escapeHtml(item.slot_number)}</td></tr>`).join("")}</tbody></table>` : "<p class='muted'>There are no active vehicles.</p>";
    } catch (error) { $("recent-sessions").textContent = error.message; }
}

async function getSlots() {
    const result = await request(`/facilities/${encodeURIComponent(facilityId)}/slots`);
    return result.slots;
}

async function loadSlots() {
    if (!facilityId) return;
    if (previewMode) {
        $("slot-grid").innerHTML = previewSlots.map(slot => `<article class="slot ${slot.status.toLowerCase()}"><strong>${slot.slotNumber}</strong><small>${slot.status} · ${slot.vehicleType}</small>${slot.registrationNumber ? `<em>${slot.registrationNumber}</em>` : ""}</article>`).join("");
        setMessage("slot-message", "7 slots available · Preview sample", true);
        return;
    }
    try {
        const slots = await getSlots();
        $("slot-grid").innerHTML = slots.map(slot => {
            const state = slot.status.toLowerCase();
            const plate = slot.registrationNumber ? `<em>${escapeHtml(slot.registrationNumber)}</em>` : "";
            return `<article class="slot ${state}"><strong>${escapeHtml(slot.slotNumber)}</strong><small>${escapeHtml(slot.status)} · ${escapeHtml(slot.vehicleType)}</small>${plate}</article>`;
        }).join("") || "<p>No slots are set up for this facility.</p>";
        setMessage("slot-message", `${slots.filter(slot => slot.status === "AVAILABLE").length} slots available`, true);
    } catch (error) { setMessage("slot-message", error.message); }
}

async function loadEntrySlots() {
    if (!facilityId) return;
    if (previewMode) {
        const type = $("vehicle-type").value;
        const free = previewSlots.filter(slot => slot.status === "AVAILABLE" && (!type || slot.vehicleType === type));
        $("slot-select").innerHTML = `<option value="">${free.length ? "Select an available slot" : "No matching slot available"}</option>` + free.map(slot => `<option value="${slot.id}">${slot.slotNumber} · ${slot.vehicleType}</option>`).join("");
        return;
    }
    try {
        const slots = await getSlots();
        const type = $("vehicle-type").value;
        const free = slots.filter(slot => slot.status === "AVAILABLE" && (!type || slot.vehicleType === type));
        $("slot-select").innerHTML = `<option value="">${free.length ? "Select an available slot" : "No matching slot available"}</option>` + free.map(slot => `<option value="${slot.id}">${escapeHtml(slot.slotNumber)} · ${escapeHtml(slot.vehicleType)}</option>`).join("");
    } catch (error) { setMessage("entry-message", error.message); }
}

async function registerVehicle(event) {
    event.preventDefault();
    if (previewMode) {setMessage("entry-message", "Preview only. Sign in to save a vehicle.");return;}
    const button = event.submitter;
    button.disabled = true;
    try {
        const result = await request("/vehicles/entry", {method:"POST",body:JSON.stringify({facilityId,slotId:$ ("slot-select").value,registrationNumber:$ ("plate").value.trim(),vehicleType:$ ("vehicle-type").value,phoneNumber:$ ("phone").value.trim() || null,photoReference:$ ("photo").value.trim() || null})});
        setMessage("entry-message", `Vehicle registered. Ticket ${result.session.ticket}.`, true);
        $("entry-form").reset();
        $("photo-preview").textContent = "Photo preview appears here";
        await loadDashboard();
        await loadSlots();
        await loadEntrySlots();
    } catch (error) { setMessage("entry-message", error.message); }
    finally { button.disabled = false; }
}

async function loadSessions() {
    if (!facilityId) return;
    if (previewMode) {
        const search = $("search").value.trim().toLowerCase();
        const results = previewSessions.filter(item => `${item.ticket_number} ${item.registration_number}`.toLowerCase().includes(search));
        $("session-list").innerHTML = results.map(item => `<article class="session-card"><h2>${item.registration_number} <span class="muted">· ${item.ticket_number}</span></h2><p>Type: ${item.vehicle_type}</p><p>Parking slot: ${item.slot_number}</p><p>Entry: ${new Date(item.entry_time).toLocaleString()}</p><p>Duration: ${duration(item.entry_time)}</p><button class="secondary" disabled>Sign in to process exit</button></article>`).join("") || "<p class='muted'>No matching sample sessions.</p>";
        return;
    }
    try {
        const search = encodeURIComponent($("search").value.trim());
        const data = await request(`/sessions?facilityId=${encodeURIComponent(facilityId)}&search=${search}`);
        $("session-list").innerHTML = data.sessions.map(item => `<article class="session-card"><h2>${escapeHtml(item.registration_number)} <span class="muted">· ${escapeHtml(item.ticket_number)}</span></h2><p>Type: ${escapeHtml(item.vehicle_type)}</p><p>Parking slot: ${escapeHtml(item.slot_number)}</p><p>Entry: ${escapeHtml(new Date(item.entry_time).toLocaleString())}</p><p>Duration: ${escapeHtml(duration(item.entry_time))}</p>${item.photo_reference ? `<p><a href="${escapeHtml(item.photo_reference)}" target="_blank" rel="noopener">View entry photo</a></p>` : ""}<button class="primary" data-checkout="${item.id}">Vehicle exit · Payment</button></article>`).join("") || "<p class='muted'>No active parking sessions found.</p>";
    } catch (error) { setMessage("session-message", error.message); }
}

function duration(entry) {
    const mins = Math.max(0,Math.floor((Date.now() - new Date(entry).getTime()) / 60000));
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

async function openCheckout(id) {
    if (previewMode) {setMessage("session-message", "Preview only. Sign in to process a vehicle exit.");return;}
    checkoutSession = String(id);
    try {
        const result = await request(`/sessions/${encodeURIComponent(id)}/quote`, {method:"POST",body:"{}"});
        checkoutAmount = Number(result.quote.amount);
        $("checkout-quote").textContent = `${result.quote.currency} ${result.quote.amount} · ${result.quote.minutes} minute(s)`;
        $("checkout-message").textContent = "";
        $("checkout-dialog").showModal();
    } catch (error) { setMessage("session-message", error.message); }
}

async function pay(event) {
    event.preventDefault();
    const method = $("payment-method").value;
    try {
        const result = await request(`/sessions/${encodeURIComponent(checkoutSession)}/payments`, {method:"POST",headers:{"Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({method,amount:Number($("checkout-quote").textContent.match(/[0-9]+(?:\.[0-9]+)?$/)?.[0] || 0),...(method === "MOBILE_MONEY" ? {provider:$("provider").value,simulationResult:$("simulation-result").value} : {})})});
        $("checkout-dialog").close();
        setMessage("session-message", `Payment ${result.payment.status}. Receipt ${result.payment.reference}.`, true);
        await loadSessions();
        await loadDashboard();
        await loadSlots();
    } catch (error) { setMessage("checkout-message", error.message); }
}

async function loadProfile() {
    if (previewMode) {
        $("profile-info").innerHTML = "<p><strong>Name:</strong> Annet Katusime</p><p><strong>Email:</strong> attendant@example.com</p><p><strong>Role:</strong> ATTENDANT</p><p><strong>Facility:</strong> City Centre Parking</p>";
        return;
    }
    if (!currentUser) return;
    $("profile-info").innerHTML = `<p><strong>Name:</strong> ${escapeHtml(currentUser.fullName)}</p><p><strong>Email:</strong> ${escapeHtml(currentUser.email)}</p><p><strong>Role:</strong> ${escapeHtml(currentUser.role)}</p><p><strong>Facility:</strong> ${escapeHtml($("facility-select").selectedOptions[0]?.textContent || "")}</p>`;
}

function logout() {
    token = "";
    currentUser = null;
    facilityId = "";
    previewMode = false;
    sessionStorage.removeItem("parkflowToken");
    localStorage.removeItem("parkflowToken");
    $("navigation").classList.add("hidden");
    $("logout").classList.add("hidden");
    $("preview-note").classList.add("hidden");
    $("login-form").reset();
    setMessage("login-message", "You are signed out.", true);
    showPage("login");
}

function startPreview() {
    previewMode = true;
    token = "";
    currentUser = {fullName:"Annet Katusime",email:"attendant@example.com",role:"ATTENDANT"};
    facilityId = "preview-facility";
    $("navigation").classList.remove("hidden");
    $("logout").classList.remove("hidden");
    $("logout").textContent = "Exit preview";
    $("preview-note").classList.remove("hidden");
    showPage("dashboard");
}

$("login-form").addEventListener("submit", login);
$("preview-button").addEventListener("click", startPreview);
$("entry-form").addEventListener("submit", registerVehicle);
$("search").addEventListener("input", () => loadSessions());
$("vehicle-type").addEventListener("change", loadEntrySlots);
$("facility-select").addEventListener("change", () => {facilityId = $("facility-select").value;loadDashboard();});
$("logout").addEventListener("click", logout);
$("show-password").addEventListener("click", () => {const input = $("password");input.type = input.type === "password" ? "text" : "password";$("show-password").textContent = input.type === "password" ? "Show password" : "Hide password";});
$("payment-method").addEventListener("change", () => {const mobile = $("payment-method").value === "MOBILE_MONEY";$("provider-label").classList.toggle("hidden",!mobile);$("simulation-label").classList.toggle("hidden",!mobile);});
$("checkout-form").addEventListener("submit", pay);
$("entry-form").addEventListener("reset", () => setTimeout(() => {$("photo-preview").textContent="Photo preview appears here";loadEntrySlots();},0));
$("photo").addEventListener("input", () => {const url = $("photo").value.trim();$("photo-preview").innerHTML = url ? `<img src="${escapeHtml(url)}" alt="Vehicle photo preview" onerror="this.replaceWith(document.createTextNode('Photo could not be loaded'))">` : "Photo preview appears here";});
document.addEventListener("click", event => {
    const page = event.target.closest("[data-page]");
    const checkout = event.target.closest("[data-checkout]");
    if (page) {event.preventDefault();showPage(page.dataset.page);}
    if (checkout) openCheckout(checkout.dataset.checkout);
});

const savedToken = localStorage.getItem("parkflowToken") || sessionStorage.getItem("parkflowToken");
if (savedToken) {
    token = savedToken;
    request("/auth/me").then(profile => {
        currentUser = profile.user;
        if (!profile.facilities.length) throw new Error("No facility assigned.");
        $("facility-select").innerHTML = profile.facilities.map(item => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join("");
        facilityId = String(profile.facilities[0].id);
        $("navigation").classList.remove("hidden");
        $("logout").classList.remove("hidden");
        showPage("dashboard");
    }).catch(logout);
}

