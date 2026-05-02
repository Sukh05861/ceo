const app = {
  state: null,
  agents: [],
  health: null,
  callResult: null,
  user: null,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

boot();

async function boot() {
  bindAuth();
  bind();
  await checkSession();
  setInterval(() => {
    if (!app.user) return;
    const active = document.activeElement?.tagName;
    if (!["INPUT", "TEXTAREA", "SELECT"].includes(active)) load({ silent: true });
  }, 5000);
}

function bindAuth() {
  $("#login-tab").addEventListener("click", () => showAuthMode("login"));
  $("#signup-tab").addEventListener("click", () => showAuthMode("signup"));
  $("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    await login();
  });
  $("#signup-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    await signup();
  });
}

function bind() {
  $$(".nav").forEach((button) => button.addEventListener("click", () => showSection(button.dataset.section)));
  $("#refresh").addEventListener("click", () => load());
  $("#refresh-activity").addEventListener("click", () => load());
  $("#refresh-doctor").addEventListener("click", () => load());
  $("#refresh-calling").addEventListener("click", () => load());
  $("#refresh-meetings").addEventListener("click", () => load());
  $("#copy-voice-webhook").addEventListener("click", copyVoiceWebhook);
  $("#save-calling-number").addEventListener("click", saveCallingNumber);
  $("#refresh-sent").addEventListener("click", () => load());
  $("#run-cycle").addEventListener("click", () => runCycle(defaultCommand()));
  $("#run-doctor").addEventListener("click", () => runDoctor("Run a full OS doctor check."));
  $("#calling-form").addEventListener("submit", (event) => {
    event.preventDefault();
    prepareCall();
  });
  $("#book-meeting").addEventListener("click", bookMeeting);
  $("#autopilot-toggle").addEventListener("click", toggleAutopilot);
  $("#doctor-form").addEventListener("submit", (event) => {
    event.preventDefault();
    runDoctor($("#doctor-prompt").value.trim() || "Run a full OS doctor check.");
  });
  $("#ceo-form").addEventListener("submit", (event) => {
    event.preventDefault();
    runCycle($("#ceo-command").value.trim() || defaultCommand());
  });
  $$(".mini-cycle").forEach((button) => button.addEventListener("click", () => runCycle(button.dataset.command)));
  $$(".nav-jump").forEach((button) => button.addEventListener("click", () => showSection(button.dataset.sectionTarget)));
  $("#save-gmail").addEventListener("click", saveGmail);
  $("#test-gmail").addEventListener("click", testGmail);
  $("#save-business").addEventListener("click", saveBusiness);
  $("#approve-all").addEventListener("click", approveAll);
  $("#approve-all-2").addEventListener("click", approveAll);
  $("#hide-failed").addEventListener("click", hideFailed);
  $("#direct-send").addEventListener("click", askSpecialist);
  $("#agent-select").addEventListener("change", renderDirectLog);
  $("#logout").addEventListener("click", logout);

  $("#approval-list").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const card = button.closest("[data-id]");
    const id = card.dataset.id;
    try {
      if (button.dataset.action === "approve") {
        const to = card.querySelector("[data-email-to]")?.value.trim();
        const recipientName = card.querySelector("[data-recipient-name]")?.value.trim();
        await post("/api/approval", { id, payload: { to, recipientName } });
        toast("Approval processed.");
        showSection("sent");
      } else {
        await post("/api/reject", { id });
        toast("Approval rejected.");
      }
    } catch (error) {
      toast(error.message, true);
    }
    await load();
  });
}

function showAuthMode(mode) {
  $("#login-tab").classList.toggle("active", mode === "login");
  $("#signup-tab").classList.toggle("active", mode === "signup");
  $("#login-form").classList.toggle("hidden", mode !== "login");
  $("#signup-form").classList.toggle("hidden", mode !== "signup");
  authMessage("");
}

async function checkSession() {
  const session = await get("/api/session");
  if (!session.authenticated) {
    showLoggedOut();
    return;
  }
  app.user = session.user;
  showLoggedIn();
  await load();
}

async function login() {
  try {
    authMessage("Checking login...");
    const data = await post("/api/login", { username: $("#login-username").value.trim(), password: $("#login-password").value });
    app.user = data.user;
    authMessage("");
    showLoggedIn();
    await load();
  } catch (error) {
    authMessage(error.message || "Login failed.", true);
    toast(error.message, true);
  }
}

async function signup() {
  try {
    authMessage("Creating business workspace...");
    const data = await post("/api/signup", {
      businessName: $("#signup-business").value.trim(),
      senderName: $("#signup-sender").value.trim(),
      username: $("#signup-username").value.trim(),
      password: $("#signup-password").value,
    });
    app.user = data.user;
    authMessage("");
    showLoggedIn();
    await load();
  } catch (error) {
    authMessage(error.message || "Signup failed.", true);
    toast(error.message, true);
  }
}

async function logout() {
  await post("/api/logout", {});
  app.user = null;
  app.state = null;
  showLoggedOut();
}

function showLoggedIn() {
  $("#auth-screen").classList.add("hidden");
  $(".layout").classList.remove("locked");
}

function showLoggedOut() {
  $("#auth-screen").classList.remove("hidden");
  $(".layout").classList.add("locked");
}

function authMessage(message, error = false) {
  const box = $("#auth-message");
  if (!box) return;
  box.textContent = message;
  box.hidden = !message;
  box.classList.toggle("error", error);
}

function defaultCommand() {
  return "Run the full autonomous growth cycle across Canada and the United States: find public leads with no, weak, or slow websites, find recipient names and public emails, draft outreach signed by Sukhjinder Singh, build a mockup for the best lead, and decide the next jobs.";
}

function showSection(name) {
  $$(".nav").forEach((button) => button.classList.toggle("active", button.dataset.section === name));
  $$(".section").forEach((section) => section.classList.toggle("active", section.id === `${name}-section`));
}

async function load({ silent = false } = {}) {
  try {
    const data = await get("/api/state");
    app.state = data.state;
    app.agents = data.agents;
    app.health = data.health;
    app.user = data.user || app.user;
    render();
  } catch (error) {
    if (/login required/i.test(error.message)) showLoggedOut();
    if (!silent) toast(error.message, true);
  }
}

function render() {
  renderAccount();
  renderHealth();
  renderMetrics();
  renderAgents();
  renderAutopilot();
  renderMail();
  renderPhoneSetup();
  renderBusiness();
  renderCeoLog();
  renderDirectLog();
  renderNextJobs();
  renderTasks();
  renderDoctor();
  renderCalling();
  renderMeetings();
  renderAgentActivity();
  renderLeads();
  renderApprovals();
  renderSentMail();
  renderProduction();
}

function renderAccount() {
  if (!app.user) return;
  $("#account-pill").textContent = `${app.user.businessName || "Business"} / ${app.user.username}`;
}

function renderHealth() {
  $("#health").innerHTML = [
    `<strong>Model:</strong> ${esc(app.health.modelProvider)} / ${esc(app.health.model)}`,
    `<strong>Research:</strong> ${esc(app.health.research)}`,
    `<strong>Gmail:</strong> ${esc(app.health.gmailStatus || (app.health.gmailConfigured ? "configured" : "not configured"))}`,
    `<strong>Runtime:</strong> ${esc(app.health.runtime || "standard task runner")}`,
    `<strong>Autopilot:</strong> ${esc(app.health.autopilot || "off")}`,
  ].join("<br />");
}

function renderMail() {
  const readyDrafts = app.state.approvals.filter((approval) => approval.status === "waiting" && approval.type === "gmail_send" && approval.payload?.to).length;
  const waitingDrafts = app.state.approvals.filter((approval) => approval.status === "waiting" && approval.type === "gmail_send").length;
  const sender = app.health.gmailFrom || "Not set";
  const statusTone = app.health.gmailConfigured ? "good" : app.health.gmailFrom ? "warm" : "muted";
  const statusText = app.health.gmailConfigured ? "Ready to send approved emails" : app.health.gmailFrom ? "Gmail App Password needed before sending" : "Sender email needed";
  setValue("#gmail-from", app.health.gmailFrom || "sgoraya0007@gmail.com");
  setValue("#gmail-smtp-host", app.health.gmailSmtpHost || "smtp.gmail.com");
  setValue("#gmail-smtp-port", app.health.gmailSmtpPort || 465);
  setValue("#gmail-tls-ca-file", app.health.gmailTlsCaFile || "");
  $("#gmail-allow-self-signed").checked = Boolean(app.health.gmailTlsAllowSelfSigned);
  $("#gmail-app-password").placeholder = app.health.gmailAppPasswordConfigured ? "Saved - leave blank to keep current password" : "16-character Google app password";
  $("#mail-status").innerHTML = `
    <article class="mail-card">
      ${pill(statusText, statusTone)}
      <dl>
        <dt>Sender</dt><dd>${esc(sender)}</dd>
        <dt>Send method</dt><dd>${app.health.gmailMethod ? esc(app.health.gmailMethod) : "Missing"}</dd>
        <dt>App password</dt><dd>${gmailPasswordStatus()}</dd>
        <dt>SMTP server</dt><dd>${esc(app.health.gmailSmtpHost || "smtp.gmail.com")}:${esc(app.health.gmailSmtpPort || 465)}</dd>
        <dt>OAuth token</dt><dd>${app.health.gmailTokenConfigured ? "Configured" : "Missing"}</dd>
        <dt>TLS CA file</dt><dd>${app.health.gmailTlsCaFile ? esc(app.health.gmailTlsCaFile) : "Default Node certificates"}</dd>
        <dt>Self-signed TLS</dt><dd>${app.health.gmailTlsAllowSelfSigned ? "Allowed for local testing" : "Blocked"}</dd>
        <dt>Ready drafts</dt><dd>${readyDrafts} of ${waitingDrafts} waiting email draft(s) have recipient emails.</dd>
      </dl>
      <p>Emails only send after Gmail authorization is configured and you approve a draft. Your normal Gmail password should never be used here.</p>
    </article>
  `;
}

function renderPhoneSetup() {
  const origin = app.health.publicBaseUrl || location.origin;
  const webhook = `${origin}${app.health.voiceWebhook || "/api/voice/incoming"}`;
  const number = app.health.callingNumber || "";
  setValue("#business-calling-number", number);
  $("#phone-setup").innerHTML = `
    <article class="phone-card">
      ${pill(number ? `Live number: ${number}` : "No phone number saved yet", number ? "good" : "warm")}
      <dl>
        <dt>Number</dt><dd>${number ? esc(number) : "Buy/connect a provider number, then save it here."}</dd>
        <dt>Voice webhook</dt><dd><code>${esc(webhook)}</code></dd>
        <dt>Method</dt><dd>POST</dd>
        <dt>Flow</dt><dd>Ask business name, confirm it, explain saved website issue, suggest fixes, book meeting if caller presses or says 1.</dd>
      </dl>
      <p>${number ? "This number will be added to new and waiting lead emails." : "There is no real AI phone number connected yet. To use one, buy/connect a voice number in your provider and set its incoming call webhook to this URL. If this app is only on localhost, expose it with a secure tunnel first."}</p>
    </article>
  `;
}

function gmailPasswordStatus() {
  if (app.health.gmailAppPasswordConfigured) return "Configured";
  if (app.health.gmailAppPasswordPresent && !app.health.gmailAppPasswordValid) return "Saved value is not a Google App Password";
  return "Missing";
}

function renderMetrics() {
  const active = app.state.tasks.filter((task) => task.status === "running" || task.status === "queued").length;
  const done = app.state.tasks.filter((task) => task.status === "done").length;
  const waiting = app.state.approvals.filter((approval) => approval.status === "waiting").length;
  const readyEmail = app.state.approvals.filter((approval) => approval.status === "waiting" && approval.payload?.to).length;
  const sentEmail = approvedMail().length;
  const leads = app.state.leads.length;
  const hot = app.state.leads.filter((lead) => Number(lead.score || 0) >= 8).length;
  $("#metrics").innerHTML = [
    metric("CEO Cycle", app.state.cycle.number || 0, app.state.cycle.running ? "Running" : "Ready"),
    metric("Completed Work", done, `${active} active`),
    metric("Leads", leads, `${hot} high score`),
    metric("Mail", sentEmail, `${readyEmail} ready / ${waiting} waiting`),
  ].join("");
}

function metric(label, value, note) {
  return `<article class="metric"><span>${esc(label)}</span><strong>${esc(value)}</strong><em>${esc(note)}</em></article>`;
}

function renderAgents() {
  const select = $("#agent-select");
  const current = select.value || "leads";
  select.innerHTML = app.agents
    .filter((agent) => agent.id !== "ceo")
    .map((agent) => `<option value="${agent.id}">${esc(agent.name)}</option>`)
    .join("");
  if (app.agents.some((agent) => agent.id === current)) select.value = current;
}

function renderAutopilot() {
  const automation = app.state.automation || {};
  $("#autopilot-toggle").textContent = automation.enabled ? "Stop Autopilot" : "Start Autopilot";
  $("#autopilot-toggle").className = automation.enabled ? "danger" : "secondary";
  $("#autopilot-interval").value = automation.intervalMinutes || 30;
  const items = [
    pill(automation.enabled ? "Running" : "Off", automation.enabled ? "good" : "muted"),
    automation.lastRunAt ? `Last run: ${date(automation.lastRunAt)}` : "Last run: not yet",
    automation.nextRunAt ? `Next run: ${date(automation.nextRunAt)}` : "Next run: not scheduled",
    automation.lastError ? `<strong class="error-text">Last error: ${esc(automation.lastError)}</strong>` : "",
  ];
  $("#autopilot-status").innerHTML = items.filter(Boolean).join(" | ");
}

function renderBusiness() {
  const business = app.state.business;
  setValue("#business-name", business.name || "");
  setValue("#business-sender", business.senderName || "Sukhjinder Singh");
  setValue("#business-phone", business.callingNumber || "");
  setValue("#business-offer", business.offer || "");
  setValue("#business-customer", business.customer || "");
  setValue("#business-goal", business.goal || "");
  setValue("#business-rules", business.rules || "");
  setValue("#business-regions", business.leadRegions || "");
  setValue("#business-cities", business.leadCities || "");
  setValue("#business-niches", business.leadNiches || "");
  setValue("#business-data", business.data || "");
}

function setValue(selector, value) {
  const element = $(selector);
  if (document.activeElement !== element) element.value = value;
}

function renderCeoLog() {
  const messages = app.state.messages.filter((message) => message.agentId === "ceo").slice(-10).reverse();
  $("#ceo-log").innerHTML = messages.length
    ? messages.map((message) => `<article class="log-item ${message.role}"><strong>${message.role === "user" ? "You" : "CEO AI"}</strong><span>${date(message.createdAt)}</span><p>${linkify(esc(message.text))}</p></article>`).join("")
    : empty("No CEO activity yet.");
}

function renderDirectLog() {
  const agentId = $("#agent-select").value || "leads";
  const agent = agentName(agentId);
  const messages = app.state.messages.filter((message) => message.agentId === agentId).slice(-5).reverse();
  $("#direct-log").innerHTML = messages.length
    ? messages.map((message) => `<article class="mini-log ${message.role}"><strong>${message.role === "user" ? "You" : esc(agent)}</strong><p>${linkify(esc(message.text))}</p></article>`).join("")
    : `<div class="empty small">No direct chat with ${esc(agent)} yet.</div>`;
}

function renderNextJobs() {
  const jobs = app.state.cycle.nextJobs || [];
  $("#next-jobs").innerHTML = jobs.length ? jobs.map((job) => `<article class="list-item">${esc(job)}</article>`).join("") : empty("Run a CEO cycle to generate next jobs.");
}

function renderTasks() {
  const visible = app.state.tasks.filter((task) => !task.hidden);
  if (!visible.length) {
    $("#task-list").innerHTML = empty("No work assigned yet.");
    return;
  }
  $("#task-list").innerHTML = visible
    .slice(0, 24)
    .map(
      (task) => `
        <article class="task ${task.status}">
          <div>
            <strong>${esc(task.title)}</strong>
            <span>${esc(agentName(task.agentId))} | ${esc(task.status)}${task.autoApproved ? " | internal approved" : ""}</span>
          </div>
          <p>${esc(task.prompt)}</p>
          ${task.output ? `<pre>${linkify(esc(task.output))}</pre>` : ""}
        </article>
      `,
    )
    .join("");
}

function renderDoctor() {
  const report = (app.state.doctorReports || [])[0];
  const messages = app.state.messages.filter((message) => message.agentId === "claw").slice(-8).reverse();
  $("#doctor-log").innerHTML = messages.length
    ? messages.map((message) => `<article class="log-item ${message.role}"><strong>${message.role === "user" ? "You" : "OS Doctor AI"}</strong><span>${date(message.createdAt)}</span><p>${linkify(esc(message.text))}</p></article>`).join("")
    : empty("No OS Doctor conversation yet.");

  if (!report) {
    $("#doctor-report").innerHTML = empty("Run OS Doctor AI to diagnose the model, Gmail, tasks, lead flow, duplicate guard, and production output.");
    return;
  }

  $("#doctor-report").innerHTML = `
    <div class="doctor-summary">
      ${metric("Leads", report.metrics?.leads || 0, `${report.metrics?.readyEmails || 0} ready email approvals`)}
      ${metric("Production", report.metrics?.productionPackages || 0, "website packages")}
      ${metric("Tasks", report.metrics?.activeTasks || 0, `${report.metrics?.failedTasks || 0} failed visible`)}
      ${metric("Mail Guard", report.metrics?.duplicateEmails || 0, "duplicates blocked")}
    </div>
    <article class="doctor-card">
      <div class="doctor-card-head">
        <div>
          <strong>Latest Doctor Run</strong>
          <p>${date(report.generatedAt)} | ${esc(report.runtime || "")}</p>
        </div>
        ${pill("Diagnostic", "good")}
      </div>
      <div class="doctor-checks">
        ${(report.checks || []).map(renderDoctorCheck).join("")}
      </div>
    </article>
    <article class="doctor-card">
      <strong>Next Fixes</strong>
      <ul class="doctor-actions">${(report.actions || []).map((action) => `<li>${esc(action)}</li>`).join("")}</ul>
    </article>
    <article class="doctor-card">
      <strong>Recent Failures</strong>
      ${
        report.recentFailures?.length
          ? report.recentFailures.map((failure) => `<div class="tiny-row failed"><strong>${esc(failure.agent)}: ${esc(failure.title)}</strong><span>${esc(failure.output || "")}</span></div>`).join("")
          : `<div class="empty">No visible failed tasks.</div>`
      }
    </article>
  `;
}

function renderDoctorCheck(check) {
  const tone = check.status === "pass" ? "good" : check.status === "fail" ? "bad" : "warm";
  return `
    <article class="doctor-check ${esc(check.status)}">
      <div>${pill(check.status.toUpperCase(), tone)}<strong>${esc(check.name)}</strong></div>
      <p>${esc(check.detail)}</p>
      <span>${esc(check.fix || "")}</span>
    </article>
  `;
}

function renderCalling() {
  const messages = app.state.messages.filter((message) => message.agentId === "calling").slice(-8).reverse();
  $("#calling-log").innerHTML = messages.length
    ? messages.map((message) => `<article class="log-item ${message.role}"><strong>${message.role === "user" ? "Caller" : "Calling Agent AI"}</strong><span>${date(message.createdAt)}</span><p>${linkify(esc(message.text))}</p></article>`).join("")
    : empty("No calling activity yet.");

  if (!app.callResult) {
    $("#call-response").innerHTML = empty("Enter a business name from the call. The agent will look up saved lead issues and prepare a professional response.");
    $("#call-slots").innerHTML = "";
    return;
  }

  $("#call-response").innerHTML = `
    <article class="call-card">
      <div class="call-head">
        <div>
          <strong>${esc(app.callResult.company)}</strong>
          <p>${esc(app.callResult.summary || "")}</p>
        </div>
        ${pill(app.callResult.lead ? "Lead Matched" : "New Call", app.callResult.lead ? "good" : "warm")}
      </div>
      <dl>
        <dt>Issue</dt><dd>${esc(app.callResult.issue || "")}</dd>
        <dt>Contact</dt><dd>${esc($("#call-name").value || "Business Owner")} | ${esc($("#call-email").value || "No email")} | ${esc($("#call-phone").value || "No phone")}</dd>
      </dl>
      <pre>${esc(app.callResult.script || "")}</pre>
    </article>
  `;

  $("#call-slots").innerHTML = `
    <article class="call-card">
      <strong>Available Meeting Slots</strong>
      <div class="slot-list">
        ${(app.callResult.slots || []).map((slot, index) => `<label class="slot-option"><input name="meeting-slot" type="radio" value="${esc(slot.start)}" ${index === 0 ? "checked" : ""} /> ${esc(slot.label)}</label>`).join("")}
      </div>
    </article>
  `;
}

function renderMeetings() {
  const meetings = app.state.meetings || [];
  $("#meeting-list").innerHTML = meetings.length
    ? meetings
        .map(
          (meeting) => `
            <article class="meeting-card">
              <div class="meeting-head">
                <div>
                  <strong>${esc(meeting.company)}</strong>
                  <p>${date(meeting.scheduledAt)} | ${esc(meeting.status || "booked")}</p>
                </div>
                ${pill(meeting.status || "booked", meeting.status === "cancelled" ? "muted" : "good")}
              </div>
              <dl>
                <dt>Contact</dt><dd>${esc(meeting.contactName || "Business Owner")}</dd>
                <dt>Email</dt><dd>${esc(meeting.email || "Not saved")}</dd>
                <dt>Phone</dt><dd>${esc(meeting.phone || "Not saved")}</dd>
                <dt>Issue</dt><dd>${esc(meeting.issue || "")}</dd>
                <dt>Notes</dt><dd>${esc(meeting.notes || "")}</dd>
                <dt>Source</dt><dd>${esc(meeting.source || "manual")}${meeting.callSid ? ` | ${esc(meeting.callSid)}` : ""}</dd>
              </dl>
              ${meeting.prepNotes ? `<pre>${esc(meeting.prepNotes)}</pre>` : ""}
              <div class="suggestion-list">${(meeting.suggestions || []).map((item) => `<span>${esc(item)}</span>`).join("")}</div>
            </article>
          `,
        )
        .join("")
    : empty("No fixed meetings yet. Use Calling Agent to book one.");
}

function renderAgentActivity() {
  $("#agent-activity-list").innerHTML = app.agents.map((agent) => renderAgentCard(agent)).join("");
}

function renderAgentCard(agent) {
  const tasks = app.state.tasks.filter((task) => task.agentId === agent.id && !task.hidden);
  const messages = app.state.messages.filter((message) => message.agentId === agent.id).slice(-4).reverse();
  const waitingApprovals = app.state.approvals.filter((approval) => approval.agentId === agent.id && approval.status === "waiting").length;
  const running = tasks.find((task) => task.status === "running" || task.status === "queued");
  const done = tasks.filter((task) => task.status === "done").length;
  const failed = tasks.filter((task) => task.status === "failed").length;
  const latestTasks = tasks.slice(0, 4);
  const tone = running ? "warm" : failed ? "muted" : "good";
  const status = running ? "Working" : "Ready";

  return `
    <article class="agent-card">
      <div class="agent-head">
        <div>
          <strong>${esc(agent.name)}</strong>
          <p>${esc(agent.role)}</p>
        </div>
        ${pill(status, tone)}
      </div>
      <div class="agent-stats">
        ${smallStat("Done", done)}
        ${smallStat("Active", running ? 1 : 0)}
        ${smallStat("Waiting", waitingApprovals)}
      </div>
      ${running ? `<div class="active-work"><strong>Now:</strong> ${esc(running.title)}</div>` : ""}
      <div class="activity-columns">
        <div>
          <h4>Recent Work</h4>
          ${latestTasks.length ? latestTasks.map(renderTinyTask).join("") : `<div class="empty small light">No task yet.</div>`}
        </div>
        <div>
          <h4>Recent Chat</h4>
          ${messages.length ? messages.map(renderTinyMessage).join("") : `<div class="empty small light">No messages yet.</div>`}
        </div>
      </div>
    </article>
  `;
}

function smallStat(label, value) {
  return `<span><strong>${esc(value)}</strong>${esc(label)}</span>`;
}

function renderTinyTask(task) {
  return `<article class="tiny-row ${task.status}"><strong>${esc(task.title)}</strong><span>${esc(task.status)}${task.updatedAt ? ` | ${date(task.updatedAt)}` : ""}</span></article>`;
}

function renderTinyMessage(message) {
  return `<article class="tiny-row"><strong>${message.role === "user" ? "You" : "AI"}</strong><span>${shortText(message.text, 120)}</span></article>`;
}

function renderLeads() {
  const leads = app.state.leads || [];
  $("#lead-list").innerHTML = leads.length
    ? leads
        .slice(0, 80)
        .map(
          (lead) => `
            <article class="lead-card score-${scoreBand(lead.score)}">
              <div class="lead-top">
                <strong>${esc(lead.company)}</strong>
                ${pill(`Score ${lead.score || 0}`, scoreBand(lead.score))}
              </div>
              <span>${esc([lead.niche, lead.city, lead.country].filter(Boolean).join(" | "))}</span>
              <dl>
                <dt>Recipient</dt><dd>${esc(lead.recipientName || "Business Owner")}</dd>
                <dt>Email</dt><dd>${lead.email ? esc(lead.email) : "Not found yet"}</dd>
                <dt>Website</dt><dd>${lead.website ? `<a href="${esc(lead.website)}" target="_blank">Open</a>` : "No website listed"}</dd>
                <dt>Issue</dt><dd>${esc(lead.websiteIssue || "Website opportunity")}</dd>
                <dt>Evidence</dt><dd>${esc(lead.evidence || lead.source || "")}</dd>
              </dl>
              <p>${esc(lead.nextStep || "")}</p>
              ${lead.productionUrl ? `<a class="text-link" href="${esc(lead.productionUrl)}" target="_blank">Open mockup</a>` : ""}
            </article>
          `,
        )
        .join("")
    : empty("No leads yet. Run an internet lead sweep from the CEO.");
}

function renderApprovals() {
  const approvals = (app.state.approvals || []).filter((approval) => approval.status === "waiting");
  $("#approval-list").innerHTML = approvals.length
    ? approvals
        .slice(0, 80)
        .map(
          (approval) => `
            <article class="approval ${approval.status}" data-id="${approval.id}">
              <div class="approval-head">
                <div>
                  <strong>${esc(approval.title)}</strong>
                  <p>${esc(agentName(approval.agentId))} | ${esc(approval.risk)} risk | ${esc(approval.status)}</p>
                </div>
                <div class="actions">
                  <button class="primary" data-action="approve" ${approval.status !== "waiting" ? "disabled" : ""}>Approve Send</button>
                  <button class="danger" data-action="reject" ${approval.status !== "waiting" ? "disabled" : ""}>Reject</button>
                </div>
              </div>
              ${approval.payload ? renderEmail(approval.payload) : ""}
              ${approval.result ? `<pre>${esc(approval.result)}</pre>` : ""}
            </article>
          `,
        )
        .join("")
    : empty("No external actions waiting.");
}

function renderSentMail() {
  const sent = approvedMail();
  $("#sent-mail-list").innerHTML = sent.length
    ? sent
        .slice(0, 120)
        .map(
          (approval) => `
            <article class="sent-mail">
              <div class="sent-mail-head">
                <div>
                  <strong>${esc(approval.payload?.company || approval.title || "Approved email")}</strong>
                  <p>${esc(approval.payload?.to || "No recipient")} | ${date(approval.updatedAt || approval.createdAt)}</p>
                </div>
                ${pill(approval.status === "duplicate" ? "Duplicate Blocked" : "Approved", approval.status === "duplicate" ? "warm" : "good")}
              </div>
              <dl>
                <dt>Recipient</dt><dd>${esc(approval.payload?.recipientName || "Business Owner")}</dd>
                <dt>Email</dt><dd>${esc(approval.payload?.to || "")}</dd>
                <dt>Subject</dt><dd>${esc(approval.payload?.subject || "")}</dd>
                <dt>Source</dt><dd>${approval.payload?.sourceUrl ? `<a href="${esc(approval.payload.sourceUrl)}" target="_blank">${esc(approval.payload.sourceUrl)}</a>` : "No source link"}</dd>
                <dt>Result</dt><dd>${esc(approval.result || "Approved")}</dd>
              </dl>
              <pre>${esc(approval.payload?.body || "")}</pre>
            </article>
          `,
        )
        .join("")
    : empty("No approved mail yet. Approved emails will move here automatically.");
}

function approvedMail() {
  return (app.state.approvals || []).filter((approval) => approval.type === "gmail_send" && ["approved", "duplicate"].includes(approval.status));
}

function renderEmail(payload) {
  return `
    <div class="email-box">
      <div class="email-grid">
        <label>Recipient name <input data-recipient-name value="${esc(payload.recipientName || "")}" placeholder="Business Owner" /></label>
        <label>Recipient email <input data-email-to value="${esc(payload.to || "")}" placeholder="customer@example.com" /></label>
      </div>
      <p><strong>Company:</strong> ${esc(payload.company || "")}</p>
      ${payload.sourceUrl ? `<p><strong>Source:</strong> <a href="${esc(payload.sourceUrl)}" target="_blank">${esc(payload.sourceUrl)}</a></p>` : ""}
      <p><strong>Subject:</strong> ${esc(payload.subject || "")}</p>
      <pre>${esc(payload.body || "")}</pre>
    </div>
  `;
}

function renderProduction() {
  const production = app.state.tasks.filter((task) => task.agentId === "production" && task.status === "done");
  $("#production-list").innerHTML = production.length
    ? production.map((task) => `<article class="list-item"><strong>${esc(task.title)}</strong><pre>${linkify(esc(task.output))}</pre></article>`).join("")
    : empty("No production deliverables yet.");
}

async function runDoctor(message) {
  document.body.classList.add("busy");
  try {
    toast("OS Doctor AI is checking the runtime.");
    await post("/api/os-doctor", { message });
    $("#doctor-prompt").value = "";
    await load();
    showSection("doctor");
    toast("OS Doctor check completed.");
  } catch (error) {
    toast(error.message, true);
    await load({ silent: true });
  } finally {
    document.body.classList.remove("busy");
  }
}

async function prepareCall() {
  document.body.classList.add("busy");
  try {
    const result = await post("/api/calling-agent", callPayload());
    app.callResult = result;
    await load();
    app.callResult = result;
    showSection("calling");
    toast("Calling Agent response prepared.");
  } catch (error) {
    toast(error.message, true);
  } finally {
    document.body.classList.remove("busy");
  }
}

async function bookMeeting() {
  try {
    if (!app.callResult) {
      await prepareCall();
      if (!app.callResult) return;
    }
    const selected = document.querySelector("input[name='meeting-slot']:checked")?.value || app.callResult.slots?.[0]?.start || "";
    const result = await post("/api/book-meeting", { ...callPayload(), scheduledAt: selected });
    app.callResult = { ...app.callResult, bookedMeeting: result.meeting };
    await load();
    showSection("meetings");
    toast(`Meeting booked for ${date(result.meeting.scheduledAt)}.`);
  } catch (error) {
    toast(error.message, true);
    await load({ silent: true });
  }
}

async function copyVoiceWebhook() {
  const webhook = `${location.origin}${app.health.voiceWebhook || "/api/voice/incoming"}`;
  try {
    await navigator.clipboard.writeText(webhook);
    toast("Voice webhook copied.");
  } catch {
    toast(webhook);
  }
}

function callPayload() {
  return {
    company: $("#call-company").value.trim(),
    callerName: $("#call-name").value.trim(),
    email: $("#call-email").value.trim(),
    phone: $("#call-phone").value.trim(),
    notes: $("#call-notes").value.trim(),
  };
}

async function runCycle(command) {
  document.body.classList.add("busy");
  try {
    toast("CEO cycle running. This can take a minute while it checks public sources.");
    await post("/api/ceo-cycle", { command });
    $("#ceo-command").value = "";
    await load();
    showSection("command");
    toast("CEO cycle completed.");
  } catch (error) {
    toast(error.message, true);
    await load({ silent: true });
  } finally {
    document.body.classList.remove("busy");
  }
}

async function toggleAutopilot() {
  const enabled = !app.state.automation?.enabled;
  const intervalMinutes = Number($("#autopilot-interval").value || 30);
  try {
    await post("/api/autopilot", { enabled, intervalMinutes });
    await load();
    toast(enabled ? "Autopilot started." : "Autopilot stopped.");
  } catch (error) {
    toast(error.message, true);
  }
}

async function saveBusiness() {
  try {
    await post("/api/business", {
      business: {
        name: $("#business-name").value.trim(),
        senderName: $("#business-sender").value.trim() || "Sukhjinder Singh",
        callingNumber: $("#business-phone").value.trim(),
        offer: $("#business-offer").value.trim(),
        customer: $("#business-customer").value.trim(),
        goal: $("#business-goal").value.trim(),
        rules: $("#business-rules").value.trim(),
        leadRegions: $("#business-regions").value.trim(),
        leadCities: $("#business-cities").value.trim(),
        leadNiches: $("#business-niches").value.trim(),
        data: $("#business-data").value.trim(),
      },
    });
    await load();
    toast("Business memory saved.");
  } catch (error) {
    toast(error.message, true);
  }
}

async function saveCallingNumber() {
  const number = $("#business-calling-number").value.trim();
  setValue("#business-phone", number);
  try {
    await post("/api/business", { business: { ...app.state.business, callingNumber: number } });
    await load();
    toast(number ? "Calling Agent number saved and will be added to waiting lead emails." : "Calling Agent number cleared.");
  } catch (error) {
    toast(error.message, true);
  }
}

async function saveGmail() {
  const from = $("#gmail-from").value.trim();
  const appPassword = $("#gmail-app-password").value.trim();
  const smtpHost = $("#gmail-smtp-host").value.trim() || "smtp.gmail.com";
  const smtpPort = Number($("#gmail-smtp-port").value || 465);
  const tlsCaFile = $("#gmail-tls-ca-file").value.trim();
  const allowSelfSigned = $("#gmail-allow-self-signed").checked;
  try {
    await post("/api/gmail-settings", { from, appPassword, smtpHost, smtpPort, tlsCaFile, allowSelfSigned });
    $("#gmail-app-password").value = "";
    await load();
    toast(appPassword ? "Gmail sending is configured locally. Password is saved and hidden." : "Gmail settings saved. Existing saved password was kept.");
  } catch (error) {
    toast(error.message, true);
  }
}

async function testGmail() {
  try {
    toast("Testing Gmail DNS, TCP, and TLS...");
    const result = await post("/api/gmail-test", {});
    await load();
    const report = result.report;
    toast(`Gmail network test passed: ${report.dns}; ${report.tcp}; ${report.tls}`);
  } catch (error) {
    toast(error.message, true);
  }
}

async function askSpecialist() {
  const message = $("#direct-message").value.trim();
  if (!message) return;
  const agentId = $("#agent-select").value;
  document.body.classList.add("busy");
  try {
    await post("/api/agent", { agentId, message });
    $("#direct-message").value = "";
    await load();
    toast(`${agentName(agentId)} answered.`);
  } catch (error) {
    toast(error.message, true);
  } finally {
    document.body.classList.remove("busy");
  }
}

async function approveAll() {
  try {
    await post("/api/approve-all", {});
    await load();
    showSection("sent");
    toast("Approval run completed. Check each result.");
  } catch (error) {
    toast(error.message, true);
    await load({ silent: true });
  }
}

async function hideFailed() {
  await post("/api/hide-failed", {});
  await load();
}

async function get(url) {
  const response = await fetch(url, { credentials: "include" });
  return parse(response, url);
}

async function post(url, body) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
  return parse(response, url);
}

async function parse(response, url) {
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Expected JSON from ${url}. Server returned: ${text.slice(0, 100)}`);
  }
  if (!response.ok) throw new Error(data.error || `Request failed ${response.status}`);
  return data;
}

function agentName(agentId) {
  return app.agents.find((agent) => agent.id === agentId)?.name || agentId;
}

function empty(text) {
  return `<div class="empty">${esc(text)}</div>`;
}

function pill(text, tone = "muted") {
  return `<span class="pill ${esc(tone)}">${esc(text)}</span>`;
}

function scoreBand(score = 0) {
  const value = Number(score || 0);
  if (value >= 8) return "good";
  if (value >= 5) return "warm";
  return "muted";
}

function linkify(value) {
  return value.replaceAll(/(\/generated-sites\/[^\s<]+)/g, '<a href="$1" target="_blank">$1</a>');
}

function date(value) {
  return value ? new Date(value).toLocaleString() : "";
}

function shortText(value = "", limit = 120) {
  const clean = esc(String(value).replace(/\s+/g, " ").trim());
  return clean.length > limit ? `${clean.slice(0, limit)}...` : clean;
}

function toast(message, error = false) {
  const box = $("#toast");
  box.textContent = message;
  box.classList.toggle("error", error);
  box.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    box.hidden = true;
  }, error ? 6500 : 3600);
}

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
