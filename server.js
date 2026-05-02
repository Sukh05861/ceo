const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const tls = require("tls");
const dns = require("dns");
const net = require("net");

loadEnv();

const PORT = Number(process.env.PORT || 8787);
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, "agent-data.json");
const SITE_DIR = path.join(ROOT, "generated-sites");
const CLAW_RUNTIME_NOTE = "Claw OS layer: diagnose, execute, verify, log the result, and keep approval gates for external actions.";
const AUTH_USER = process.env.APP_USERNAME || "sukh";
const AUTH_PASSWORD = process.env.APP_PASSWORD || "Goraya";
const PUBLIC_ROUTES = new Set(["/api/login", "/api/signup", "/api/session", "/api/logout", "/api/voice/incoming", "/api/voice/business", "/api/voice/decision"]);

const agents = [
  ["ceo", "CEO AI", "Runs the operating cycle, chooses next work, delegates, approves internal work, and reports decisions using doctor checks and permission gates."],
  ["research", "Research AI", "Finds market signals, sources, ICP priorities, and next research questions with source-backed checks."],
  ["leads", "Lead Generation AI", "Discovers public business leads, checks website/contact gaps, scores prospects, dedupes outreach, and drafts compliant email."],
  ["marketing", "Marketing AI", "Creates positioning, offers, ads, landing copy, and content campaigns with verification notes."],
  ["sales", "Sales AI", "Builds discovery scripts, follow-ups, objections, and closing actions from the live pipeline."],
  ["production", "Production AI", "Builds multi-file website packages, service deliverables, SOPs, and client production plans."],
  ["finance", "Finance/Admin AI", "Checks pricing, budget, risk, compliance, approvals, and permission boundaries."],
  ["support", "Customer Success AI", "Creates onboarding, FAQs, service quality checks, retention actions, and handoff notes."],
  ["calling", "Calling Agent AI", "Handles professional customer calls, explains website issues, recommends fixes, and books meetings in allowed time windows."],
  ["claw", "OS Doctor AI", "Claw-inspired diagnostic AI for model, Gmail, task flow, production packages, duplicate email safety, and system issues."],
].map(([id, name, role]) => ({ id, name, role }));

const cityTargets = [
  { city: "Toronto", region: "Ontario", country: "Canada", lat: 43.6532, lon: -79.3832 },
  { city: "Mississauga", region: "Ontario", country: "Canada", lat: 43.589, lon: -79.6441 },
  { city: "Brampton", region: "Ontario", country: "Canada", lat: 43.7315, lon: -79.7624 },
  { city: "Vancouver", region: "British Columbia", country: "Canada", lat: 49.2827, lon: -123.1207 },
  { city: "Calgary", region: "Alberta", country: "Canada", lat: 51.0447, lon: -114.0719 },
  { city: "Montreal", region: "Quebec", country: "Canada", lat: 45.5019, lon: -73.5674 },
  { city: "Ottawa", region: "Ontario", country: "Canada", lat: 45.4215, lon: -75.6972 },
  { city: "New York", region: "New York", country: "United States", lat: 40.7128, lon: -74.006 },
  { city: "Los Angeles", region: "California", country: "United States", lat: 34.0522, lon: -118.2437 },
  { city: "Chicago", region: "Illinois", country: "United States", lat: 41.8781, lon: -87.6298 },
  { city: "Dallas", region: "Texas", country: "United States", lat: 32.7767, lon: -96.797 },
  { city: "Houston", region: "Texas", country: "United States", lat: 29.7604, lon: -95.3698 },
  { city: "Seattle", region: "Washington", country: "United States", lat: 47.6062, lon: -122.3321 },
  { city: "Miami", region: "Florida", country: "United States", lat: 25.7617, lon: -80.1918 },
  { city: "Boston", region: "Massachusetts", country: "United States", lat: 42.3601, lon: -71.0589 },
  { city: "San Francisco", region: "California", country: "United States", lat: 37.7749, lon: -122.4194 },
];

const nicheTargets = [
  { key: "clinics", label: "Clinic", filters: ['["amenity"~"clinic|doctors|dentist"]', '["healthcare"~"clinic|doctor|dentist|physiotherapist"]'] },
  { key: "restaurants", label: "Restaurant", filters: ['["amenity"~"restaurant|cafe"]'] },
  { key: "law-firms", label: "Law firm", filters: ['["office"="lawyer"]'] },
  { key: "consultants", label: "Consultant", filters: ['["office"~"consulting|accountant|financial|insurance"]'] },
  { key: "trades", label: "Home service", filters: ['["craft"]["name"]', '["shop"~"car_repair|hardware|garden_centre"]'] },
  { key: "retail", label: "Retail shop", filters: ['["shop"]["name"]'] },
];

const defaultBusiness = {
  name: "AI Website Growth Studio",
  senderName: "Sukhjinder Singh",
  offer:
    "AI-enhanced website design, development, hosting, maintenance, analytics, SEO optimization, and fast content updates for small and medium-sized businesses.",
  customer:
    "Startups and small-to-medium service businesses with 1-50 employees, including clinics, restaurants, e-commerce shops, legal firms, consultants, local trades, and independent professionals.",
  goal:
    "Secure 5 design-partner clients, build a portfolio of finished websites, improve client website speed/conversions, and reach CAD 100k ARR.",
  rules:
    "CEO may approve internal research, planning, production, CRM prep, and website mockups. Human approval is required before sending email, spending money, signing contracts, making legal claims, or contacting customers.",
  data:
    "Differentiator: full-service AI-assisted website design and proactive maintenance. Buyers care about trust, speed, clear outcomes, and not having to manage many tools.",
  leadRegions: "Canada and United States",
  leadCities: cityTargets.map((item) => item.city).join(", "),
  leadNiches: nicheTargets.map((item) => item.label).join(", "),
  callingNumber: process.env.CALLING_AGENT_NUMBER || "",
};

const defaultState = {
  business: defaultBusiness,
  messages: [],
  tasks: [],
  approvals: [],
  leads: [],
  doctorReports: [],
  meetings: [],
  callSessions: [],
  cycle: {
    number: 0,
    running: false,
    lastCommand: "",
    lastRunAt: "",
    nextJobs: [],
  },
  automation: {
    enabled: false,
    intervalMinutes: 30,
    lastRunAt: "",
    nextRunAt: "",
    lastError: "",
  },
  settings: {
    provider: process.env.LLM_PROVIDER || "ollama",
    model: process.env.OLLAMA_MODEL || process.env.LLM_MODEL || "qwen2.5:3b",
    emailConfigured: Boolean(process.env.GMAIL_FROM && (process.env.GMAIL_ACCESS_TOKEN || process.env.GMAIL_APP_PASSWORD)),
    emailFrom: process.env.GMAIL_FROM || "",
  },
};

let rootState = readState();
let activeUser = AUTH_USER;
let state;
useAccount(activeUser);
normalizeState();
setInterval(tickAutopilot, 30_000);

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

http
  .createServer(async (req, res) => {
    try {
      if (req.url.startsWith("/api/")) {
        const route = req.url.split("?")[0];
        if (!isPublicRoute(req)) {
          const account = sessionAccount(req);
          if (!account) {
            requireLogin(res);
            return;
          }
          useAccount(account.username);
        } else if (route.startsWith("/api/voice/")) {
          useAccount(AUTH_USER);
        }
        await api(req, res);
        return;
      }
      staticFile(req, res);
    } catch (error) {
      json(res, error.statusCode || 500, { error: error.message || "Server error" });
    }
  })
  .listen(PORT, () => console.log(`CEO Command OS running at http://localhost:${PORT}`));

function isPublicRoute(req) {
  const route = req.url.split("?")[0];
  return PUBLIC_ROUTES.has(route);
}

function sessionAccount(req) {
  const token = parseCookies(req).ceo_os_session;
  if (!token) return null;
  const session = rootState.auth.sessions[token];
  if (!session || Date.parse(session.expiresAt) < Date.now()) return null;
  const account = rootState.auth.users.find((user) => user.username === session.username);
  return account && rootState.accounts[account.username] ? account : null;
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function requireLogin(res) {
  json(res, 401, { error: "Login required." });
}

async function api(req, res) {
  const route = req.url.split("?")[0];
  if (req.method === "GET" && route === "/api/session") {
    const account = sessionAccount(req);
    if (!account) {
      json(res, 200, { authenticated: false });
      return;
    }
    useAccount(account.username);
    json(res, 200, { authenticated: true, user: publicUser(account), business: state.business });
    return;
  }

  if (req.method === "POST" && route === "/api/login") {
    const body = await readJson(req);
    const account = rootState.auth.users.find((user) => normalizeUsername(user.username) === normalizeUsername(body.username));
    if (!account || !verifyPassword(body.password || "", account)) throw httpError(401, "Username or password is incorrect.");
    useAccount(account.username);
    const token = createSession(account.username);
    setSessionCookie(res, token);
    json(res, 200, { authenticated: true, user: publicUser(account), state, agents, health: await health() });
    return;
  }

  if (req.method === "POST" && route === "/api/signup") {
    const body = await readJson(req);
    const account = createAccount(body);
    useAccount(account.username);
    const token = createSession(account.username);
    setSessionCookie(res, token);
    json(res, 200, { authenticated: true, user: publicUser(account), state, agents, health: await health() });
    return;
  }

  if (req.method === "POST" && route === "/api/logout") {
    const token = parseCookies(req).ceo_os_session;
    if (token) delete rootState.auth.sessions[token];
    saveRootState();
    clearSessionCookie(res);
    json(res, 200, { authenticated: false });
    return;
  }

  if (req.method === "GET" && req.url === "/api/state") {
    const account = sessionAccount(req);
    json(res, 200, { state, agents, health: await health(), user: account ? publicUser(account) : null });
    return;
  }

  if ((req.method === "GET" || req.method === "POST") && route === "/api/voice/incoming") {
    voiceXml(res, incomingVoiceResponse());
    return;
  }

  if (req.method === "POST" && route === "/api/voice/business") {
    const form = await readForm(req);
    voiceXml(res, businessVoiceResponse(form));
    return;
  }

  if (req.method === "POST" && route === "/api/voice/decision") {
    const form = await readForm(req);
    voiceXml(res, decisionVoiceResponse(form));
    return;
  }

  if (req.method === "POST" && req.url === "/api/business") {
    const body = await readJson(req);
    state.business = { ...state.business, ...body.business };
    refreshWaitingEmailDrafts();
    addMessage("ceo", "assistant", "Business memory saved. I will use it in the next operating cycle and lead sweep.");
    saveState();
    json(res, 200, { state });
    return;
  }

  if (req.method === "POST" && req.url === "/api/ceo-cycle") {
    const body = await readJson(req);
    const result = await runCeoCycle(body.command || "Run the full autonomous growth cycle.");
    json(res, 200, result);
    return;
  }

  if (req.method === "POST" && req.url === "/api/autopilot") {
    const body = await readJson(req);
    state.automation.enabled = Boolean(body.enabled);
    if (body.intervalMinutes) state.automation.intervalMinutes = clamp(Number(body.intervalMinutes), 10, 240);
    state.automation.lastError = "";
    state.automation.nextRunAt = state.automation.enabled ? addMinutes(now(), 0.15) : "";
    addMessage(
      "ceo",
      "assistant",
      state.automation.enabled
        ? "Autopilot is on. I will keep running internal growth cycles, discovering public leads, drafting outreach, and preparing production work. External emails still wait for approval."
        : "Autopilot is off. I will only run cycles when you ask.",
    );
    saveState();
    json(res, 200, { state });
    return;
  }

  if (req.method === "POST" && req.url === "/api/gmail-settings") {
    const body = await readJson(req);
    const result = saveGmailSettings(body);
    json(res, 200, result);
    return;
  }

  if (req.method === "POST" && req.url === "/api/gmail-test") {
    const result = await testGmailConnection();
    json(res, 200, result);
    return;
  }

  if (req.method === "POST" && req.url === "/api/os-doctor") {
    const body = await readJson(req);
    const answer = await clawAgent({ command: body.message || "Run a full OS doctor check.", discoveredLeads: [], marketSources: [] });
    addMessage("claw", "user", body.message || "Run OS doctor.");
    addMessage("claw", "assistant", answer);
    saveState();
    json(res, 200, { answer, report: state.doctorReports[0], state });
    return;
  }

  if (req.method === "POST" && req.url === "/api/calling-agent") {
    const body = await readJson(req);
    const result = callingAgent(body);
    addMessage("calling", "user", body.notes || `Customer call for ${body.company || "unknown business"}`);
    addMessage("calling", "assistant", result.script);
    saveState();
    json(res, 200, { ...result, state });
    return;
  }

  if (req.method === "POST" && req.url === "/api/book-meeting") {
    const body = await readJson(req);
    const result = bookMeeting(body);
    json(res, 200, { ...result, state });
    return;
  }

  if (req.method === "POST" && req.url === "/api/agent") {
    const body = await readJson(req);
    const result = await directAgent(body.agentId || "ceo", body.message || "");
    json(res, 200, result);
    return;
  }

  if (req.method === "POST" && req.url === "/api/approval") {
    const body = await readJson(req);
    const result = await approveOne(body.id, body.payload || {});
    json(res, 200, result);
    return;
  }

  if (req.method === "POST" && req.url === "/api/approve-all") {
    const results = [];
    for (const approval of state.approvals.filter((item) => item.status === "waiting")) {
      try {
        if (approval.type === "gmail_send" && !approval.payload?.to) {
          approval.result = "Skipped: no recipient email on this draft yet.";
          approval.updatedAt = now();
          results.push({ approval, skipped: true });
          continue;
        }
        results.push(await approveOne(approval.id, approval.payload || {}));
      } catch (error) {
        approval.result = error.message;
        approval.updatedAt = now();
        results.push({ approval, error: error.message });
      }
    }
    saveState();
    json(res, 200, { results, state });
    return;
  }

  if (req.method === "POST" && req.url === "/api/reject") {
    const body = await readJson(req);
    const approval = state.approvals.find((item) => item.id === body.id);
    if (!approval) throw new Error("Approval not found");
    approval.status = "rejected";
    approval.result = "Rejected by user. No external action was taken.";
    approval.updatedAt = now();
    saveState();
    json(res, 200, { approval, state });
    return;
  }

  if (req.method === "POST" && req.url === "/api/hide-failed") {
    for (const task of state.tasks) if (task.status === "failed") task.hidden = true;
    saveState();
    json(res, 200, { state });
    return;
  }

  if (req.method === "POST" && req.url === "/api/dedupe-mail") {
    const result = dedupeMailQueue();
    saveState();
    json(res, 200, { result, state });
    return;
  }

  json(res, 404, { error: "Route not found" });
}

async function runCeoCycle(command) {
  if (state.cycle.running) throw new Error("A CEO cycle is already running. Wait for it to finish.");

  state.cycle.running = true;
  state.cycle.number += 1;
  state.cycle.lastCommand = command;
  state.cycle.lastRunAt = now();
  addMessage("ceo", "user", command);

  const jobs = decideJobs(command);
  state.cycle.nextJobs = jobs.map((job) => job.title);
  saveState();

  const context = {
    command,
    discoveredLeads: [],
    marketSources: [],
  };

  try {
    const results = await runJobsFast(jobs, context);

    const summary = buildCeoSummary(command, results);
    addMessage("ceo", "assistant", summary);
    state.cycle.nextJobs = decideNextJobsAfterCycle();
    return { summary, results, state };
  } finally {
    state.cycle.running = false;
    saveState();
  }
}

async function runJobsFast(jobs, context) {
  const first = jobs.filter((job) => job.agentId === "research" || job.agentId === "leads");
  const rest = jobs.filter((job) => !first.includes(job));

  const firstResults = await Promise.all(first.map((job) => executeJob(job, context)));
  const restResults = await Promise.all(rest.map((job) => executeJob(job, context)));
  return [...firstResults, ...restResults];
}

async function executeJob(job, context) {
  const task = createTask(job.agentId, job.title, job.prompt, "running");
  task.startedAt = now();
  try {
    const output = await runSpecialist(job.agentId, job.prompt, context);
    task.status = "done";
    task.output = output;
    task.autoApproved = true;
  } catch (error) {
    task.status = "failed";
    task.output = `Live task error: ${error.message}`;
  }
  task.updatedAt = now();
  task.durationMs = Date.parse(task.updatedAt) - Date.parse(task.startedAt);
  saveState();
  return task;
}

function decideJobs(command) {
  const lower = command.toLowerCase();
  const fullCompany = /whole|company|cycle|business|grow|everything|all|automatic|autonomous|autopilot|run/i.test(lower);
  const wantsLeads = fullCompany || /lead|prospect|customer|email|outreach|canada|america|site|slow/i.test(lower);
  const wantsWebsite = fullCompany || /website|site|landing|production|build|mockup|customer request/i.test(lower);
  const wantsPlan = fullCompany || /plan|strategy|next|job|research/i.test(lower);
  const wantsDoctor = fullCompany || /doctor|diagnose|issue|not working|fix|claw|system|workflow|button|error/i.test(lower);

  const jobs = [];
  if (wantsPlan) jobs.push({ agentId: "research", title: "CEO market scan and next-job decision", prompt: "Research the next growth move and decide which specialists should work next." });
  if (wantsLeads) jobs.push({ agentId: "leads", title: "Public internet lead sweep", prompt: "Find public business leads across Canada and the United States, check website gaps, find contact emails, and draft outreach." });
  if (wantsLeads) jobs.push({ agentId: "sales", title: "Sales follow-up playbook", prompt: "Create a discovery script and follow-up process for new leads." });
  if (wantsWebsite) jobs.push({ agentId: "production", title: "Website production deliverable", prompt: "Create a website mockup for the highest-priority lead or niche." });
  if (fullCompany) jobs.push({ agentId: "marketing", title: "Campaign and offer system", prompt: "Create campaign hooks, landing page message, and content plan." });
  jobs.push({ agentId: "finance", title: "Risk, compliance, and approval review", prompt: "Review spend, claims, email approvals, and compliance risk." });
  jobs.push({ agentId: "support", title: "Customer onboarding and retention system", prompt: "Create onboarding and service quality process for new customers." });
  if (wantsDoctor) jobs.push({ agentId: "claw", title: "OS doctor and workflow check", prompt: "Diagnose model, Gmail, tasks, duplicate email safety, production packages, and next fixes." });
  return jobs;
}

async function runSpecialist(agentId, prompt, context) {
  if (agentId === "research") return researchAgent(context);
  if (agentId === "leads") return leadsAgent(context);
  if (agentId === "sales") return salesAgent(context);
  if (agentId === "production") return productionAgent(context);
  if (agentId === "marketing") return marketingAgent(context);
  if (agentId === "finance") return financeAgent();
  if (agentId === "support") return supportAgent();
  if (agentId === "calling") return callingAgent({ company: context.command, notes: prompt }).script;
  if (agentId === "claw") return clawAgent(context);
  return `Completed: ${prompt}`;
}

async function researchAgent(context) {
  context.marketSources = await webResearch(`${state.business.customer} ${state.business.offer} small business website redesign lead generation North America`);
  const sourceLines = context.marketSources.length
    ? context.marketSources.slice(0, 5).map((source) => `- ${source.title}: ${source.url}`).join("\n")
    : "- Live market APIs did not return sources this run; CEO used saved business memory and lead discovery APIs instead.";

  return [
    "CEO research decision:",
    "- Next best job: keep the pipeline full by finding businesses with no website, weak public web presence, or slow/outdated sites.",
    "- Search territory: Canada and the United States, starting with dense cities where SMB websites are common and visible.",
    "- Specialist routing: Leads finds and scores prospects, Sales writes follow-up, Production builds mockups, Marketing sharpens the offer, Finance checks compliance.",
    "- Internal work is auto-approved so the system keeps moving without waiting on you.",
    "Live research notes:",
    sourceLines,
    `Runtime guardrail: ${CLAW_RUNTIME_NOTE}`,
  ].join("\n");
}

async function leadsAgent(context) {
  dedupeMailQueue();
  const discovered = await discoverPublicLeads({ command: context.command, limit: 10 });
  context.discoveredLeads = discovered;

  let approvalCount = 0;
  for (const lead of discovered.slice(0, 8)) {
    if (hasAnyOutreachForLead(lead)) continue;
    const draft = buildOutreachDraft(lead);
    if (hasAnyOutreachForDraft(draft)) continue;
    state.approvals.unshift({
      id: id(),
      agentId: "leads",
      type: "gmail_send",
      title: `Send personalized outreach to ${lead.company}`,
      risk: "High",
      status: "waiting",
      payload: draft,
      createdAt: now(),
    });
    approvalCount += 1;
  }

  if (!discovered.length) {
    const fallback = createFallbackLeads();
    context.discoveredLeads = fallback;
    for (const lead of fallback.slice(0, 5)) {
      if (hasAnyOutreachForLead(lead)) continue;
      const draft = buildOutreachDraft(lead);
      if (hasAnyOutreachForDraft(draft)) continue;
      state.approvals.unshift({
        id: id(),
        agentId: "leads",
        type: "gmail_send",
        title: `Send personalized outreach to ${lead.company}`,
        risk: "High",
        status: "waiting",
        payload: draft,
        createdAt: now(),
      });
      approvalCount += 1;
    }
  }

  saveState();
  const checked = discovered.length || context.discoveredLeads.length;
  const withEmails = context.discoveredLeads.filter((lead) => lead.email).length;
  const weakSites = context.discoveredLeads.filter((lead) => lead.websiteIssue && !/looks healthy/i.test(lead.websiteIssue)).length;

  return [
    "Lead generation completed:",
    `- Added or updated ${checked} public lead(s) from internet/business listing sources.`,
    `- Found ${withEmails} public email/contact candidate(s).`,
    `- Flagged ${weakSites} lead(s) with no site, slow site, or weak website signals.`,
    `- Created ${approvalCount} personalized outreach draft(s) signed by ${state.business.senderName || "Sukhjinder Singh"}.`,
    "- CEO auto-approved discovery, scoring, CRM prep, and drafting.",
    "- External customer emails are waiting in Approvals until Gmail is configured and you approve sending.",
    `Runtime guardrail: ${CLAW_RUNTIME_NOTE}`,
  ].join("\n");
}

function salesAgent(context) {
  const leads = (context.discoveredLeads.length ? context.discoveredLeads : state.leads).slice(0, 5);
  const leadLines = leads.length ? leads.map((lead) => `- ${lead.company}: lead with ${lead.websiteIssue || "website improvement opportunity"}`).join("\n") : "- No fresh leads yet.";
  return [
    "Sales system completed:",
    "Priority leads:",
    leadLines,
    "Discovery call flow:",
    "- Ask what the current website is failing at: leads, trust, speed, updates, SEO, or mobile.",
    "- Confirm timeline, decision maker, current platform, budget range, and monthly maintenance needs.",
    "- Offer: a quick website audit, homepage improvement mockup, then a fixed-scope launch sprint plus maintenance.",
    "Follow-up sequence:",
    "- Day 1: personalized website gap email.",
    "- Day 3: send a 3-point audit or homepage mockup.",
    "- Day 7: ask if they want the improvement plan archived or reviewed on a 15-minute call.",
    `Runtime guardrail: ${CLAW_RUNTIME_NOTE}`,
  ].join("\n");
}

function productionAgent(context) {
  const bestLead = context.discoveredLeads[0] || bestLeadForProduction();
  const site = generateWebsite(bestLead);
  if (bestLead) {
    bestLead.status = "mockup-ready";
    bestLead.nextStep = "Use this mockup in follow-up after the prospect shows interest.";
    bestLead.productionUrl = site.url;
  }
  saveState();

  return [
    "Production completed:",
    `- Built a multi-file website production package for ${bestLead?.company || state.business.name}.`,
    `- Local preview: ${site.url}`,
    `- Package folder: ${site.dir}`,
    `- Files: ${site.files.join(", ")}`,
    "- Workflow ready: intake -> homepage mockup -> revision -> build -> QA -> launch -> monthly maintenance.",
    "- Paste any customer request into the CEO command and Production will turn it into a deliverable plan.",
    `Runtime guardrail: ${CLAW_RUNTIME_NOTE}`,
  ].join("\n");
}

function marketingAgent(context) {
  const niches = unique((context.discoveredLeads || []).map((lead) => lead.niche)).filter(Boolean).slice(0, 4);
  return [
    "Marketing system completed:",
    `- Active campaign: Website rescue for ${niches.length ? niches.join(", ") : "local service businesses"}.`,
    "- Core promise: Modern website, faster updates, less owner stress.",
    "- Hook 1: Your website should not be the reason customers hesitate.",
    "- Hook 2: We rebuild and maintain your site so you can focus on your business.",
    "- Content plan: before/after audits, niche landing pages, local SEO explainers, client maintenance tips, and website-speed check posts.",
    `Runtime guardrail: ${CLAW_RUNTIME_NOTE}`,
  ].join("\n");
}

function financeAgent() {
  return [
    "Finance/Admin approved internal work:",
    "- Auto-approved: public research, public lead discovery, lead scoring, outreach drafts, CRM prep, website mockups, and operating plans.",
    "- Requires user approval: sending email, ad spend, paid tools, contracts, guarantees, legal statements, or direct customer commitments.",
    "- Compliance note: for Canada/U.S. outreach, keep messages truthful, include identity/contact details, respect unsubscribe requests, and avoid scraped sensitive personal data.",
    "- Suggested pilot pricing: CAD 750-1500 setup plus CAD 150-400/month maintenance depending on scope.",
    `Runtime guardrail: ${CLAW_RUNTIME_NOTE}`,
  ].join("\n");
}

function supportAgent() {
  return [
    "Customer success system completed:",
    "- Onboarding: goals, pages, assets, brand, domain, hosting, access, launch date.",
    "- Weekly report: completed updates, traffic notes, SEO checks, issues, next recommendations.",
    "- Retention: fast content changes, uptime/performance monitoring, monthly improvement suggestions.",
    "- Service guardrail: do not access client accounts or customer data until a secure backend and explicit client permission exist.",
    `Runtime guardrail: ${CLAW_RUNTIME_NOTE}`,
  ].join("\n");
}

function callingAgent(input = {}) {
  const companyQuery = cleanName(input.company || "");
  const callerName = cleanName(input.callerName || "") || "there";
  const lead = findLeadForCall(companyQuery);
  const company = lead?.company || companyQuery || "your business";
  const issue = lead ? professionalWebsiteIssueLine(lead) : "I do not have a saved website audit for this business yet, so I would start with a quick public-site review covering speed, mobile layout, search metadata, service clarity, and contact paths.";
  const suggestions = callSuggestionsForLead(lead);
  const slots = nextMeetingSlots(6);
  const script = buildCallScript({ company, callerName, lead, issue, suggestions, slots, notes: input.notes || "" });
  const summary = [
    `${company}: ${lead ? "matched existing lead record" : "new call record"}.`,
    `Issue: ${issue}`,
    `Best meeting slot: ${formatMeetingSlot(slots[0])}`,
  ].join("\n");

  return {
    lead,
    company,
    callerName,
    issue,
    suggestions,
    slots,
    script,
    summary,
  };
}

function buildCallScript({ company, callerName, lead, issue, suggestions, slots, notes }) {
  const sender = state.business.senderName || "Sukhjinder Singh";
  const business = cleanName(state.business.name) || defaultBusiness.name;
  const phone = businessPhone();
  const firstName = callerName && !/there/i.test(callerName) ? callerName.split(/\s+/)[0] : "there";
  const location = [lead?.city, lead?.region].filter(Boolean).join(", ");
  const suggestionLines = suggestions.map((item) => `- ${item}`).join("\n");
  const slotLines = slots.slice(0, 4).map((slot, index) => `- Option ${index + 1}: ${formatMeetingSlot(slot)}`).join("\n");
  return [
    "Calling Agent response:",
    "",
    `Hi ${firstName}, thanks for calling ${business}. I am the website review assistant for ${sender}.${phone ? ` You reached us at ${phone}.` : ""}`,
    "",
    `Before I suggest anything, I would confirm I heard the business name correctly: ${company}. Then I would ask what matters most right now: more calls, more bookings, stronger trust, faster loading, SEO, or easier website updates.`,
    "",
    "What I can see from the current record:",
    `- Business: ${company}${location ? ` (${location})` : ""}`,
    `- Website issue: ${issue}`,
    lead?.website ? `- Website checked: ${lead.website}` : "- Website checked: no public website is saved in the lead record.",
    notes ? `- Caller notes: ${notes}` : "",
    "",
    "Professional recommendation:",
    suggestionLines,
    "",
    "How I would explain it to the customer:",
    `"The main opportunity is not just making the site look nicer. It is making the site easier to trust, faster to use, and simpler for customers to contact you. I would start with the public issue we noticed, then improve the homepage message, service structure, mobile layout, speed, and contact path. After that, we can set up ongoing updates so you do not have to manage everything yourself."`,
    "",
    "If the customer is interested, offer these meeting times:",
    slotLines,
    "",
    "Close:",
    `"If one of those times works, I can book it now with ${sender}. The call will focus on your current website issue, a practical improvement plan, and whether a website rebuild or maintenance plan makes sense."`,
  ].filter(Boolean).join("\n");
}

function callSuggestionsForLead(lead) {
  const issue = lead?.websiteIssue || "";
  const suggestions = [];
  if (!lead?.website) suggestions.push("Create or confirm a professional public website so customers can verify services, hours, and contact options.");
  if (/slow|response/i.test(issue) || lead?.siteSpeedMs) suggestions.push("Improve loading speed by reviewing hosting, image size, scripts, caching, and page weight.");
  if (/title/i.test(issue)) suggestions.push("Rewrite page titles so the business is clearer in search results and browser tabs.");
  if (/description/i.test(issue)) suggestions.push("Add stronger search descriptions that explain services, location, and why customers should contact the business.");
  if (/viewport|mobile/i.test(issue)) suggestions.push("Fix mobile layout basics so visitors on phones can read, navigate, and contact the business easily.");
  if (/no public email|contact/i.test(issue)) suggestions.push("Make the contact path easier with visible phone/email, contact form, booking prompt, and service-area details.");
  suggestions.push("Create a clearer homepage with service sections, proof points, calls to action, and a simple maintenance process.");
  suggestions.push("Set up monthly website updates, analytics review, SEO basics, and performance monitoring.");
  return unique(suggestions).slice(0, 6);
}

function findLeadForCall(query = "") {
  const key = normalizeKey(query);
  if (!key) return bestLeadForProduction();
  return (
    state.leads.find((lead) => normalizeKey(lead.company) === key) ||
    state.leads.find((lead) => normalizeKey(lead.company).includes(key) || key.includes(normalizeKey(lead.company))) ||
    state.leads.find((lead) => normalizeKey(`${lead.company} ${lead.website || ""} ${lead.email || ""}`).includes(key))
  );
}

function bookMeeting(input = {}) {
  const prepared = callingAgent(input);
  const requested = input.scheduledAt ? new Date(input.scheduledAt) : new Date(prepared.slots[0].start);
  const scheduled = isAllowedMeetingTime(requested) ? requested : new Date(prepared.slots[0].start);
  const existingAtSlot = state.meetings.find((meeting) => meeting.status !== "cancelled" && Date.parse(meeting.scheduledAt) === scheduled.getTime());
  const finalTime = existingAtSlot ? new Date(nextMeetingSlots(1, new Date(scheduled.getTime() + 30 * 60_000))[0].start) : scheduled;
  const lead = prepared.lead;
  const meeting = {
    id: id(),
    company: prepared.company,
    contactName: cleanName(input.callerName || prepared.callerName || "") || "Business Owner",
    email: cleanEmail(input.email || lead?.email || ""),
    phone: cleanName(input.phone || lead?.phone || ""),
    leadId: lead?.id || "",
    scheduledAt: finalTime.toISOString(),
    status: "booked",
    issue: prepared.issue,
    suggestions: prepared.suggestions,
    notes: cleanName(input.notes || ""),
    source: cleanName(input.source || "manual"),
    callSid: cleanName(input.callSid || ""),
    prepNotes: meetingPrepNotes(prepared, input),
    createdAt: now(),
  };
  state.meetings.unshift(meeting);
  if (lead) {
    lead.status = "meeting-booked";
    lead.nextStep = `Meeting booked for ${formatMeetingSlot(meeting.scheduledAt)}. Prepare audit and proposal.`;
  }
  addMessage("calling", "assistant", `Meeting booked for ${meeting.company} at ${formatMeetingSlot(meeting.scheduledAt)}.`);
  saveState();
  return { meeting, script: prepared.script };
}

function meetingPrepNotes(prepared, input = {}) {
  return [
    `Customer/business: ${prepared.company}`,
    `Contact: ${cleanName(input.callerName || prepared.callerName || "Business Owner")}${input.phone ? `, ${input.phone}` : ""}${input.email ? `, ${input.email}` : ""}`,
    `Issue to discuss: ${prepared.issue}`,
    "Suggestions already shared:",
    ...prepared.suggestions.map((item) => `- ${item}`),
    input.notes ? `Call notes: ${cleanName(input.notes)}` : "",
    "Meeting goal: confirm the website problem, show a practical improvement plan, and offer a build or maintenance package if it fits.",
  ].filter(Boolean).join("\n");
}

function nextMeetingSlots(count = 6, startFrom = new Date()) {
  const slots = [];
  const cursor = new Date(startFrom.getTime() + 30 * 60_000);
  cursor.setMinutes(cursor.getMinutes() < 30 ? 30 : 0, 0, 0);
  if (cursor.getMinutes() === 0 && cursor <= startFrom) cursor.setMinutes(30);

  while (slots.length < count) {
    if (isAllowedMeetingTime(cursor) && cursor > startFrom && !meetingExistsAt(cursor)) {
      slots.push({ start: cursor.toISOString(), label: formatMeetingSlot(cursor) });
    }
    cursor.setMinutes(cursor.getMinutes() + 30);
    if (slots.length < count && cursor.getHours() >= 21 && !isWeekend(cursor)) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(16, 0, 0, 0);
    }
    if (slots.length < count && isWeekend(cursor) && cursor.getHours() >= 18) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(10, 0, 0, 0);
    }
  }
  return slots;
}

function isAllowedMeetingTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  if (date <= new Date()) return false;
  const hour = date.getHours();
  return isWeekend(date) ? hour >= 10 && hour < 18 : hour >= 16 && hour < 21;
}

function isWeekend(date) {
  const day = date.getDay();
  return day === 0 || day === 6;
}

function meetingExistsAt(date) {
  const time = date.getTime();
  return state.meetings.some((meeting) => meeting.status !== "cancelled" && Date.parse(meeting.scheduledAt) === time);
}

function formatMeetingSlot(value) {
  const date = value instanceof Date ? value : new Date(value?.start || value);
  return Number.isNaN(date.getTime()) ? "next available allowed slot" : date.toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function incomingVoiceResponse() {
  const business = cleanName(state.business.name) || defaultBusiness.name;
  const phone = businessPhone();
  return twiml([
    `<Gather input="speech dtmf" action="/api/voice/business" method="POST" timeout="6" speechTimeout="auto">`,
    say(`${phone ? `You have reached ${business}.` : `Thanks for calling ${business}.`} I am the website review assistant. What is the business name you want me to check?`),
    `</Gather>`,
    say("Sorry, I did not catch the business name. I will ask one more time."),
    `<Redirect method="POST">/api/voice/incoming</Redirect>`,
  ]);
}

function businessVoiceResponse(form = {}) {
  const company = cleanVoiceInput(form.SpeechResult || form.Digits || "");
  if (!company) {
    return twiml([
      `<Gather input="speech dtmf" action="/api/voice/business" method="POST" timeout="6" speechTimeout="auto">`,
      say("I could not hear the business name clearly. Please say only the business name."),
      `</Gather>`,
      say("I could not continue without the business name. Please call again when you are ready."),
    ]);
  }

  const result = callingAgent({
    company,
    callerName: "Phone caller",
    phone: form.From || "",
    notes: `Inbound phone call${form.CallSid ? ` ${form.CallSid}` : ""}.`,
  });
  const callSid = form.CallSid || id();
  const session = {
    id: id(),
    callSid,
    from: form.From || "",
    company: result.company,
    leadId: result.lead?.id || "",
    issue: result.issue,
    suggestions: result.suggestions,
    slots: result.slots,
    createdAt: now(),
  };
  state.callSessions.unshift(session);
  state.callSessions = state.callSessions.slice(0, 80);
  addMessage("calling", "user", `Inbound phone call for ${company}${form.From ? ` from ${form.From}` : ""}.`);
  addMessage("calling", "assistant", result.script);
  saveState();

  const matched = Boolean(result.lead);
  const suggestionOne = result.suggestions[0] || "start with a quick website review and improvement plan";
  return twiml([
    say(matched ? `Thanks. I found the record for ${result.company}.` : `Thanks. I do not have a saved audit for ${result.company} yet, but I can still help with a quick website review plan.`),
    `<Pause length="1" />`,
    say(`The main issue is: ${voiceShort(result.issue, 250)}`),
    `<Pause length="1" />`,
    say(`My first suggestion would be: ${voiceShort(suggestionOne, 230)}`),
    say(`A meeting would let ${state.business.senderName || "Sukhjinder Singh"} review the site, explain the improvement plan, and answer questions directly.`),
    `<Gather input="speech dtmf" action="/api/voice/decision" method="POST" timeout="7" speechTimeout="auto">`,
    say(`To book the next available meeting, press 1 or say book meeting. To finish without booking, press 2 or say no.`),
    `</Gather>`,
    say("No problem. You can call back any time to book a website review. Goodbye."),
  ]);
}

function decisionVoiceResponse(form = {}) {
  const callSid = form.CallSid || "";
  const session = state.callSessions.find((item) => item.callSid === callSid) || state.callSessions[0];
  const answer = cleanVoiceInput(`${form.Digits || ""} ${form.SpeechResult || ""}`);
  const wantsMeeting = /\b(1|yes|book|meeting|schedule|appointment|sure|ok|okay)\b/i.test(answer);
  if (!wantsMeeting || !session) {
    return twiml([
      say("No problem. I will not book a meeting. Thanks for calling, and have a great day."),
      `<Hangup />`,
    ]);
  }

  const result = bookMeeting({
    company: session.company,
    callerName: "Phone caller",
    phone: form.From || session.from || "",
    scheduledAt: session.slots?.[0]?.start || "",
    notes: `Booked from inbound phone call. Website issue: ${session.issue}`,
    callSid: session.callSid,
    source: "phone",
  });
  return twiml([
    say(`Perfect. Your meeting has been booked for ${formatMeetingSlot(result.meeting.scheduledAt)}.`),
    say(`I saved the business name, website issue, and recommendations so ${state.business.senderName || "Sukhjinder Singh"} can prepare before the meeting.`),
    say("Thank you. Goodbye."),
    `<Hangup />`,
  ]);
}

function twiml(parts = []) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${parts.join("")}</Response>`;
}

function say(text) {
  return `<Say voice="alice" language="en-US">${escapeXml(text)}</Say>`;
}

function cleanVoiceInput(value = "") {
  return cleanName(String(value).replace(/[^\w\s&.'-]/g, " ")).slice(0, 120);
}

function businessPhone() {
  return cleanName(state.business.callingNumber || process.env.CALLING_AGENT_NUMBER || "");
}

function voiceShort(value = "", limit = 260) {
  return short(String(value).replace(/[;:]+/g, ". "), limit);
}

async function clawAgent(context = {}) {
  const report = await buildDoctorReport(context.command || "");
  state.doctorReports.unshift(report);
  state.doctorReports = state.doctorReports.slice(0, 20);
  saveState();
  return formatDoctorReport(report);
}

async function buildDoctorReport(command = "") {
  const dedupe = dedupeMailQueue();
  const model = await inspectModelBackend();
  const gmail = gmailHealth();
  const productionPackages = countProductionPackages();
  const failedTasks = state.tasks.filter((task) => task.status === "failed" && !task.hidden);
  const runningTasks = state.tasks.filter((task) => ["running", "queued"].includes(task.status));
  const waitingEmails = state.approvals.filter((approval) => approval.status === "waiting" && approval.type === "gmail_send");
  const readyEmails = waitingEmails.filter((approval) => approval.payload?.to);
  const approvedEmails = state.approvals.filter((approval) => approval.status === "approved" && approval.type === "gmail_send");
  const duplicateEmails = state.approvals.filter((approval) => approval.status === "duplicate" && approval.type === "gmail_send");
  const checks = [
    doctorCheck("Model backend", model.ok ? "pass" : "warn", model.message, model.fix),
    doctorCheck(
      "Gmail sending",
      gmail.gmailConfigured ? (gmail.gmailTlsAllowSelfSigned ? "warn" : "pass") : "warn",
      gmail.gmailConfigured
        ? `${gmail.gmailStatus}${gmail.gmailTlsAllowSelfSigned ? "; self-signed TLS is enabled for local testing" : ""}`
        : gmail.gmailStatus,
      gmail.gmailConfigured ? "Keep approving only reviewed emails." : "Add Gmail sender plus Google App Password or OAuth token.",
    ),
    doctorCheck(
      "Lead engine",
      state.leads.length ? "pass" : "warn",
      `${state.leads.length} lead(s) saved; ${state.leads.filter((lead) => lead.email).length} include public emails.`,
      state.leads.length < 50 ? "Run Internet Lead Sweep until the pipeline reaches at least 50 qualified leads." : "Keep refreshing weak-site opportunities.",
    ),
    doctorCheck(
      "Duplicate email guard",
      dedupe.duplicatesHidden || duplicateEmails.length ? "warn" : "pass",
      `${dedupe.duplicatesHidden} duplicate(s) hidden in this check; ${duplicateEmails.length} total duplicate mail record(s).`,
      "Approved Mail is the source of truth before any resend.",
    ),
    doctorCheck(
      "Production packages",
      productionPackages ? "pass" : "warn",
      `${productionPackages} generated website package folder(s) found.`,
      productionPackages ? "Use Production page previews in sales follow-up." : "Ask Production AI to build a website package for the best lead.",
    ),
    doctorCheck(
      "Task registry",
      failedTasks.length ? "warn" : "pass",
      `${runningTasks.length} active task(s), ${failedTasks.length} visible failed task(s), ${state.tasks.filter((task) => task.status === "done").length} completed task(s).`,
      failedTasks.length ? "Open Agent Activity, read recent failed outputs, then rerun the focused task." : "Task board is clean.",
    ),
    doctorCheck(
      "Permission gates",
      "pass",
      "Internal research, lead scoring, drafting, and website production can auto-run. Customer emails, spending, contracts, and legal claims still require approval.",
      "Keep this gate on while running the business from one command center.",
    ),
  ];

  return {
    id: id(),
    generatedAt: now(),
    command,
    runtime: CLAW_RUNTIME_NOTE,
    registry: agents.map((agent) => ({ id: agent.id, name: agent.name, role: agent.role })),
    metrics: {
      leads: state.leads.length,
      waitingEmails: waitingEmails.length,
      readyEmails: readyEmails.length,
      approvedEmails: approvedEmails.length,
      duplicateEmails: duplicateEmails.length,
      productionPackages,
      activeTasks: runningTasks.length,
      failedTasks: failedTasks.length,
    },
    checks,
    actions: doctorActions(checks),
    recentFailures: failedTasks.slice(0, 5).map((task) => ({
      agent: agentName(task.agentId),
      title: task.title,
      output: short(task.output || "", 260),
      updatedAt: task.updatedAt || task.createdAt,
    })),
  };
}

function doctorCheck(name, status, detail, fix) {
  return { name, status, detail, fix };
}

function doctorActions(checks) {
  const actions = checks.filter((check) => check.status !== "pass").map((check) => `${check.name}: ${check.fix}`);
  if (!actions.length) actions.push("System is ready. Run Full Cycle or ask CEO for the next growth job.");
  if (state.approvals.some((approval) => approval.status === "waiting" && approval.type === "gmail_send" && approval.payload?.to)) {
    actions.push("Review Approvals before bulk sending; duplicates are blocked automatically.");
  }
  return unique(actions);
}

async function inspectModelBackend() {
  const provider = process.env.LLM_PROVIDER || "ollama";
  const model = process.env.OLLAMA_MODEL || process.env.LLM_MODEL || "qwen2.5:3b";
  if (provider.toLowerCase() !== "ollama") {
    return { ok: true, message: `${provider} is selected with model ${model}.`, fix: "Verify provider credentials if model calls fail." };
  }

  const baseUrl = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");
  try {
    const response = await fetchWithTimeout(`${baseUrl}/api/tags`, {}, 2500);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const names = (data.models || []).map((item) => item.name).filter(Boolean);
    const found = names.includes(model) || names.some((name) => name === model || name.startsWith(`${model}:`) || model.startsWith(`${name}:`));
    if (!found) {
      return {
        ok: false,
        message: `Ollama is reachable, but model ${model} is not pulled. Available: ${names.slice(0, 8).join(", ") || "none"}.`,
        fix: `Run: ollama pull ${model}`,
      };
    }
    return { ok: true, message: `Ollama is reachable and ${model} is installed.`, fix: "No model fix needed." };
  } catch (error) {
    return {
      ok: false,
      message: `Ollama is not reachable at ${baseUrl}: ${error.message}`,
      fix: `Start Ollama and run: ollama pull ${model}`,
    };
  }
}

function countProductionPackages() {
  try {
    return fs
      .readdirSync(SITE_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .filter((entry) => fs.existsSync(path.join(SITE_DIR, entry.name, "index.html")))
      .length;
  } catch {
    return 0;
  }
}

function formatDoctorReport(report) {
  const checkLines = report.checks.map((check) => `- ${check.name}: ${check.status.toUpperCase()} - ${check.detail}`);
  const actionLines = report.actions.map((action) => `- ${action}`);
  const failureLines = report.recentFailures.length
    ? report.recentFailures.map((task) => `- ${task.agent}: ${task.title} (${task.output})`)
    : ["- No visible failed tasks."];
  return [
    "OS Doctor AI report:",
    `- Runtime: ${report.runtime}`,
    `- Leads: ${report.metrics.leads}; ready email approvals: ${report.metrics.readyEmails}; production packages: ${report.metrics.productionPackages}.`,
    "",
    "Checks:",
    ...checkLines,
    "",
    "Next fixes:",
    ...actionLines,
    "",
    "Recent failures:",
    ...failureLines,
  ].join("\n");
}

async function discoverPublicLeads({ command = "", limit = 10 } = {}) {
  const cities = pickCities(command);
  const niches = pickNiches(command);
  const newOrUpdated = [];

  for (const city of cities) {
    for (const niche of niches) {
      if (newOrUpdated.length >= limit) return newOrUpdated;
      const listings = await overpassBusinessSearch(city, niche, Math.max(4, limit - newOrUpdated.length));
      for (const listing of listings) {
        if (newOrUpdated.length >= limit) break;
        const lead = await listingToLead(listing, city, niche);
        if (!lead || isDuplicateWeakLead(lead)) continue;
        const saved = upsertLead(lead);
        newOrUpdated.push(saved);
      }
    }
  }

  return newOrUpdated;
}

async function overpassBusinessSearch(city, niche, limit) {
  const filters = niche.filters.slice(0, 2);
  const body = [
    "[out:json][timeout:18];",
    "(",
    ...filters.flatMap((filter) => [
      `node${filter}(around:18000,${city.lat},${city.lon});`,
      `way${filter}(around:18000,${city.lat},${city.lon});`,
      `relation${filter}(around:18000,${city.lat},${city.lon});`,
    ]),
    ");",
    `out tags center ${clamp(limit * 4, 20, 80)};`,
  ].join("\n");

  const endpoints = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
  for (const endpoint of endpoints) {
    try {
      const response = await fetchWithTimeout(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
          "User-Agent": "CEOCommandOS/1.0 public-lead-research",
        },
        body: `data=${encodeURIComponent(body)}`,
      }, 24_000);
      if (!response.ok) continue;
      const data = await response.json();
      return sortBusinessListings(data.elements || []).filter((element) => element.tags?.name).slice(0, limit);
    } catch {
      // Try the next public mirror.
    }
  }
  return [];
}

async function listingToLead(element, city, niche) {
  const tags = element.tags || {};
  const company = cleanName(tags.name);
  if (!company || company.length < 2) return null;
  if (isLikelyEnterpriseChain(tags, company)) return null;

  const website = normalizeWebsite(tags.website || tags["contact:website"] || tags.url || "");
  const listedEmail = cleanEmail(tags.email || tags["contact:email"] || "");
  const phone = tags.phone || tags["contact:phone"] || "";
  const address = formatAddress(tags, city);
  const sourceUrl = `https://www.openstreetmap.org/${element.type}/${element.id}`;

  let analysis = website ? await analyzeWebsite(website) : noWebsiteAnalysis(company);
  const websiteEmails = analysis.emails || [];
  const email = listedEmail || websiteEmails.find(isLikelyBusinessEmail) || websiteEmails[0] || "";
  const recipientName = cleanRecipient(tags["contact:person"] || tags.operator || analysis.recipientName || "Business Owner");
  const score = scoreLead({ website, email, analysis });

  return {
    id: id(),
    key: leadKey(company, city.city, city.country),
    company,
    recipientName,
    email,
    phone,
    niche: niche.label,
    city: city.city,
    region: city.region,
    country: city.country,
    address,
    website,
    websiteIssue: analysis.issue,
    siteSpeedMs: analysis.ms || null,
    score,
    status: "new",
    source: "OpenStreetMap public business listing + public website check",
    sourceUrl,
    evidence: analysis.evidence,
    lastCheckedAt: now(),
    nextStep: email ? "Review the personalized draft and approve sending." : "No public email found yet; use website/contact page or call before outreach.",
  };
}

async function analyzeWebsite(url) {
  if (!isPublicHttpUrl(url)) return { issue: "Website URL is not a public http/https URL.", evidence: "Skipped unsafe/non-public URL.", emails: [] };

  try {
    const page = await fetchHtmlPage(url);
    const html = page.html;
    const contactPages = [];
    for (const contactUrl of extractContactLinks(html, page.url).slice(0, 3)) {
      try {
        contactPages.push(await fetchHtmlPage(contactUrl, 8_000));
      } catch {
        // Contact pages are helpful, but not required for scoring.
      }
    }

    const checkedHtml = [html, ...contactPages.map((item) => item.html)].join("\n");
    const emails = extractEmails(checkedHtml);
    const title = extractTag(html, "title");
    const description = extractMeta(html, "description");
    const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
    const recipientName = extractRecipientName(checkedHtml);
    const issues = [];

    if (!page.response.ok) issues.push(`site returned HTTP ${page.response.status}`);
    if (page.ms > 2600) issues.push(`slow response around ${Math.round(page.ms / 100) / 10}s`);
    if (!title || title.length < 8) issues.push("weak or missing page title");
    if (!description || description.length < 45) issues.push("weak or missing search description");
    if (!hasViewport) issues.push("missing mobile viewport tag");
    if (!emails.length) issues.push("no public email found on checked pages");

    return {
      ms: page.ms,
      emails,
      recipientName,
      issue: issues.length ? sentence(issues.join(", ")) : "Website looks active; pitch maintenance, SEO, speed, and conversion improvements.",
      evidence: [
        `Checked ${page.url}`,
        contactPages.length ? `Also checked ${contactPages.length} contact/about page(s)` : "No contact/about page found",
        `Response: ${page.response.status} in ${page.ms}ms`,
        title ? `Title: ${short(title, 90)}` : "No strong title found",
        description ? `Description: ${short(description, 120)}` : "No strong description found",
        hasViewport ? "Mobile viewport present" : "Mobile viewport not detected",
      ].join(" | "),
    };
  } catch (error) {
    if (/^https:/i.test(url)) {
      try {
        return await analyzeWebsite(url.replace(/^https:/i, "http:"));
      } catch {
        // Keep the original error below.
      }
    }
    return {
      issue: `site could not be checked live (${error.name === "AbortError" ? "timeout" : "fetch failed"})`,
      evidence: `Tried ${url}; ${error.message}`,
      emails: [],
    };
  }
}

function noWebsiteAnalysis(company) {
  return {
    issue: "No public website was listed in the business source.",
    evidence: `Business listing for ${company} did not include a website URL.`,
    emails: [],
  };
}

function createFallbackLeads() {
  const fallback = [
    ["Toronto", "Canada", "Clinic", "Public listing search did not return enough live results; target clinics with no/weak website listings."],
    ["Vancouver", "Canada", "Restaurant", "Public listing search did not return enough live results; target restaurants with slow mobile sites."],
    ["New York", "United States", "Law firm", "Public listing search did not return enough live results; target small law firms with outdated websites."],
    ["Chicago", "United States", "Home service", "Public listing search did not return enough live results; target contractors missing SEO pages."],
    ["Dallas", "United States", "Retail shop", "Public listing search did not return enough live results; target local retailers with low-converting sites."],
  ];

  return fallback.map(([city, country, niche, evidence], index) =>
    upsertLead({
      id: id(),
      key: `fallback-${city}-${niche}-${index}`.toLowerCase(),
      company: `${niche} prospect in ${city}`,
      recipientName: "Business Owner",
      email: "",
      phone: "",
      niche,
      city,
      region: "",
      country,
      address: `${city}, ${country}`,
      website: "",
      websiteIssue: "Needs manual public contact lookup; live source did not return enough listings this run.",
      siteSpeedMs: null,
      score: 6,
      status: "research-needed",
      source: "Fallback prospect pattern",
      sourceUrl: "",
      evidence,
      lastCheckedAt: now(),
      nextStep: "Run another lead sweep or add recipient email before approving outreach.",
    }),
  );
}

function buildOutreachDraft(lead) {
  const sender = state.business.senderName || "Sukhjinder Singh";
  const studioName = cleanName(state.business.name) || defaultBusiness.name;
  const phone = businessPhone();
  const recipient = lead.recipientName && !/business owner/i.test(lead.recipientName) ? lead.recipientName.split(/\s+/)[0] : "there";
  const company = lead.company || "your business";
  const location = [lead.city, lead.region].filter(Boolean).join(", ");
  const niche = lead.niche ? `${lead.niche.toLowerCase()} ` : "";
  const issueLine = professionalWebsiteIssueLine(lead);
  const proofLine = lead.website
    ? `I reviewed the public website for ${company} and noticed one improvement area worth considering: ${issueLine}`
    : `I reviewed the public listing for ${company} and noticed that a public website was not clearly listed, which can make it harder for new customers to verify services, hours, and contact options.`;

  return {
    to: lead.email || "",
    recipientName: lead.recipientName || "Business Owner",
    company,
    sourceUrl: lead.sourceUrl || lead.website || "",
    subject: `Website improvement idea for ${company}`,
    body: [
      `Hi ${recipient},`,
      "",
      `I am reaching out on behalf of ${studioName}. We work with small businesses that want a stronger website without having to manage design, hosting, SEO, updates, and maintenance across too many tools.`,
      "",
      proofLine,
      "",
      `For a ${niche}business${location ? ` in ${location}` : ""}, small website improvements can make a real difference: clearer service pages, faster loading, easier contact options, better mobile layout, and ongoing updates when things change.`,
      "",
      "If it would be useful, I can prepare a short website improvement plan for you and walk through it on a 15-minute call. No pressure, just a practical review of what could be improved.",
      phone ? `If calling is easier, you can also reach our website review assistant at ${phone}. It can take your business name, explain the issue we noticed, and book a meeting with me.` : "",
      "",
      "Best,",
      sender,
    ].join("\n"),
    leadId: lead.id,
  };
}

function professionalWebsiteIssueLine(lead = {}) {
  const issue = cleanName(lead.websiteIssue || "");
  const details = [];
  if (lead.siteSpeedMs) {
    details.push(`the homepage response was around ${Math.round(Number(lead.siteSpeedMs) / 100) / 10}s during the public check`);
  }
  if (/missing mobile viewport/i.test(issue)) details.push("the mobile viewport setup appears to need attention");
  if (/weak or missing page title/i.test(issue)) details.push("the page title could be stronger for search and trust");
  if (/weak or missing search description/i.test(issue)) details.push("the search description could be improved");
  if (/no public email/i.test(issue)) details.push("the contact path was not easy to confirm from the checked pages");
  if (/slow response/i.test(issue) && !details.some((detail) => detail.includes("response"))) details.push("the site appeared slow during the public check");
  if (/HTTP \d+/i.test(issue)) details.push(issue.toLowerCase());

  if (details.length) return sentence(details.join("; "));
  if (issue) return sentence(issue.toLowerCase());
  return "the site could likely benefit from clearer structure, faster updates, and stronger contact paths.";
}

function buildCeoSummary(command, results) {
  const done = results.filter((task) => task.status === "done").map((task) => `${agentName(task.agentId)}: ${task.title}`).join("\n- ");
  const failed = results.filter((task) => task.status === "failed").length;
  const waiting = state.approvals.filter((approval) => approval.status === "waiting").length;
  const leads = state.leads.length;
  return [
    `CEO cycle ${state.cycle.number} completed for: "${command}"`,
    "",
    "Internal work auto-approved:",
    `- ${done || "No internal work completed."}`,
    "",
    `Pipeline now has ${leads} lead(s). Approval queue has ${waiting} external action(s) waiting.`,
    failed ? `${failed} specialist task(s) failed; check Work Board for details.` : "All assigned specialists completed their work.",
    "Next CEO jobs:",
    ...decideNextJobsAfterCycle().map((job) => `- ${job}`),
  ].join("\n");
}

function decideNextJobsAfterCycle() {
  const waitingEmails = state.approvals.filter((approval) => approval.status === "waiting" && approval.type === "gmail_send").length;
  const emailReady = state.approvals.filter((approval) => approval.status === "waiting" && approval.type === "gmail_send" && approval.payload?.to).length;
  const leads = state.leads.length;
  const jobs = [];
  if (emailReady) jobs.push(`Approve ${emailReady} ready outreach email(s) after review.`);
  if (waitingEmails - emailReady > 0) jobs.push(`Add recipient emails for ${waitingEmails - emailReady} draft(s) where no public email was found.`);
  if (leads < 50) jobs.push("Run another public internet lead sweep until the pipeline reaches 50 qualified leads.");
  jobs.push("Use Production AI to create a prospect-specific mockup for the best-scored lead.");
  jobs.push("Use Sales AI to follow up after replies and book calls.");
  return jobs;
}

async function directAgent(agentId, message) {
  addMessage(agentId, "user", message);
  let text;
  if (agentId === "claw") {
    text = await clawAgent({ command: message, discoveredLeads: [], marketSources: [] });
  } else {
    try {
      text = await callModel(agentId, message);
    } catch {
      text = await directFallback(agentId, message);
    }
  }
  addMessage(agentId, "assistant", text);
  saveState();
  return { agent: agents.find((agent) => agent.id === agentId), answer: text, state };
}

async function directFallback(agentId, message) {
  const lower = message.toLowerCase();
  if (agentId === "leads") {
    if (/find|sweep|discover|new leads/i.test(lower)) return leadsAgent({ command: message, discoveredLeads: [], marketSources: [] });
    const ready = state.leads.filter((lead) => lead.email).slice(0, 6);
    const top = (ready.length ? ready : state.leads).slice(0, 6);
    return [
      "Lead specialist summary:",
      top.length ? top.map((lead) => `- ${lead.company} (${lead.city || "unknown"}): ${lead.email || "no email yet"}; ${lead.websiteIssue || "website opportunity"}`).join("\n") : "- No leads yet. Run an Internet Lead Sweep.",
      "Next move: approve email-ready drafts after Gmail is configured, and keep sweeping until the pipeline has at least 50 qualified leads.",
    ].join("\n");
  }
  if (agentId === "production") {
    if (/build|mockup|website|site/i.test(lower)) return productionAgent({ discoveredLeads: [] });
    const best = bestLeadForProduction();
    return `Production is ready. Best current lead for a mockup: ${best?.company || "none yet"}. Use Build Website Mockup or ask me to build one.`;
  }
  if (agentId === "sales") return salesAgent({ discoveredLeads: state.leads.slice(0, 5) });
  if (agentId === "marketing") return marketingAgent({ discoveredLeads: state.leads.slice(0, 5) });
  if (agentId === "finance") return financeAgent();
  if (agentId === "support") return supportAgent();
  if (agentId === "research") return researchAgent({ command: message, discoveredLeads: [], marketSources: [] });
  if (agentId === "calling") return callingAgent({ company: message, notes: message }).script;
  if (agentId === "claw") return clawAgent({ command: message, discoveredLeads: [], marketSources: [] });
  return "I am ready. Give the CEO an outcome, or ask a specialist for a specific task.";
}

async function callModel(agentId, message) {
  const baseUrl = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");
  const model = process.env.OLLAMA_MODEL || process.env.LLM_MODEL || "qwen2.5:3b";
  const agent = agents.find((item) => item.id === agentId) || agents[0];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        stream: false,
        keep_alive: "10m",
        options: { num_predict: 160, num_ctx: 1400, temperature: 0.35 },
        messages: [
          { role: "system", content: `${agent.name}: ${agent.role}. Be concise, operational, and honest about external approvals.` },
          { role: "user", content: `${businessBrief()}\n\nRequest: ${message}` },
        ],
      }),
    });
    if (!response.ok) throw new Error(await response.text());
    const data = await response.json();
    return data.message?.content || "";
  } finally {
    clearTimeout(timer);
  }
}

async function approveOne(idValue, patch = {}) {
  const approval = state.approvals.find((item) => item.id === idValue);
  if (!approval) throw new Error("Approval not found");
  if (approval.status !== "waiting") return { approval, state };
  approval.payload = { ...(approval.payload || {}), ...patch };

  if (approval.type === "gmail_send") {
    const duplicate = findApprovedDuplicate(approval);
    if (duplicate) {
      approval.status = "duplicate";
      approval.result = `Blocked duplicate. This customer was already approved/sent on ${duplicate.updatedAt || duplicate.createdAt}.`;
      approval.updatedAt = now();
      saveState();
      return { approval, state, duplicate: true };
    }
    approval.result = await sendGmail(approval.payload);
  } else {
    approval.result = "Approved.";
  }
  approval.status = "approved";
  approval.updatedAt = now();
  const lead = state.leads.find((item) => item.id === approval.payload?.leadId);
  if (lead) {
    lead.status = "outreach-approved";
    lead.nextStep = "Wait for reply, then run Sales AI follow-up.";
  }
  saveState();
  return { approval, state };
}

async function sendGmail(payload) {
  if (!payload.to) throw new Error("Add a recipient email before approving.");
  const from = process.env.GMAIL_FROM;
  const token = process.env.GMAIL_ACCESS_TOKEN;
  const appPassword = process.env.GMAIL_APP_PASSWORD;
  if (!from) throw new Error("Gmail sender is missing. Set GMAIL_FROM in Gmail Setup.");
  if (!token && !appPassword) {
    throw new Error(`Gmail sender is set to ${from}, but sending permission is missing. Add a Gmail App Password in Gmail Setup, or add GMAIL_ACCESS_TOKEN to .env.`);
  }

  if (appPassword && !token) return sendGmailSmtp(payload, from, appPassword);

  const raw = Buffer.from(
    [`From: ${from}`, `To: ${payload.to}`, `Subject: ${payload.subject}`, "Content-Type: text/plain; charset=utf-8", "", payload.body].join("\r\n"),
  )
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  if (!response.ok) throw new Error(`Gmail send failed: ${await response.text()}`);
  const data = await response.json();
  return `Sent by Gmail. Message id: ${data.id}`;
}

async function sendGmailSmtp(payload, from, appPassword) {
  const password = String(appPassword).replace(/\s+/g, "");
  if (!isLikelyGmailAppPassword(password)) {
    throw new Error("Saved Gmail secret does not look like a Google App Password. Create a 16-character Gmail App Password and save it in Gmail Connection.");
  }
  const to = cleanEmail(payload.to);
  const message = [
    `From: ${sanitizeHeader(from)}`,
    `To: ${sanitizeHeader(to)}`,
    `Subject: ${sanitizeHeader(payload.subject || "Website idea")}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    payload.body || "",
  ].join("\r\n");

  const target = await resolveSmtpTarget();

  return new Promise((resolve, reject) => {
    const socket = tls.connect(target.port, target.connectHost, gmailTlsOptions(target));
    const lines = [];
    const waiters = [];
    let partial = "";
    let settled = false;

    const fail = (error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(error);
    };

    socket.setTimeout(25_000, () => fail(new Error("Gmail SMTP timed out.")));
    socket.on("error", (error) => fail(explainTlsError(error)));
    socket.on("data", (chunk) => {
      const parts = (partial + chunk.toString("utf8")).split(/\r?\n/);
      partial = parts.pop() || "";
      for (const line of parts) if (line) lines.push(line);
      drain();
    });

    function drain() {
      if (!waiters.length) return;
      const replyLines = [];
      for (let i = 0; i < lines.length; i += 1) {
        replyLines.push(lines[i]);
        if (/^\d{3} /.test(lines[i])) {
          lines.splice(0, i + 1);
          waiters.shift()(replyLines.join("\n"));
          drain();
          return;
        }
      }
    }

    function readReply() {
      return new Promise((replyResolve) => {
        waiters.push(replyResolve);
        drain();
      }).then((text) => ({ code: Number((text.match(/(\d{3}) /) || [])[1]), text }));
    }

    async function expectReply(reply, expected, label) {
      if (!expected.includes(reply.code)) throw new Error(`Gmail SMTP ${label} failed: ${reply.text}`);
    }

    async function command(value, expected, label) {
      socket.write(`${value}\r\n`);
      await expectReply(await readReply(), expected, label);
    }

    socket.on("secureConnect", async () => {
      try {
        await expectReply(await readReply(), [220], "connect");
        await command("EHLO localhost", [250], "hello");
        await command("AUTH LOGIN", [334], "auth start");
        await command(Buffer.from(from).toString("base64"), [334], "username");
        await command(Buffer.from(password).toString("base64"), [235], "password");
        await command(`MAIL FROM:<${from}>`, [250], "from");
        await command(`RCPT TO:<${to}>`, [250, 251], "recipient");
        await command("DATA", [354], "data");
        socket.write(`${dotStuff(message)}\r\n.\r\n`);
        await expectReply(await readReply(), [250], "send");
        socket.write("QUIT\r\n");
        settled = true;
        socket.end();
        resolve(`Sent by Gmail SMTP from ${from} to ${to}.`);
      } catch (error) {
        fail(error);
      }
    });
  });
}

async function webResearch(query) {
  const sources = [];
  const wiki = await safeJson(`https://en.wikipedia.org/w/api.php?action=opensearch&limit=4&namespace=0&format=json&search=${encodeURIComponent(query)}`);
  if (Array.isArray(wiki)) {
    (wiki[1] || []).forEach((title, index) => {
      sources.push({ title, url: wiki[3]?.[index] || "", snippet: wiki[2]?.[index] || "", source: "Wikipedia" });
    });
  }
  const ddg = await safeJson(`https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=${encodeURIComponent(query)}`);
  if (ddg?.AbstractText) sources.push({ title: ddg.Heading || query, url: ddg.AbstractURL, snippet: ddg.AbstractText, source: "DuckDuckGo" });
  return dedupe(sources).slice(0, 6);
}

async function safeJson(url) {
  try {
    const response = await fetchWithTimeout(url, { headers: { "User-Agent": "CEOCommandOS/1.0" } }, 10_000);
    if (!response.ok) return null;
    const type = response.headers.get("content-type") || "";
    if (!type.includes("json") && !url.includes("format=json")) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function generateWebsite(lead) {
  fs.mkdirSync(SITE_DIR, { recursive: true });
  const company = cleanName(lead?.company || state.business.name);
  const baseSlug = company.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 44) || "site";
  const slug = `${baseSlug}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const dir = path.join(SITE_DIR, slug);
  fs.mkdirSync(dir, { recursive: true });

  const niche = lead?.niche || "small business";
  const issue = lead?.websiteIssue || "outdated websites, slow updates, weak SEO, and unclear calls to action";
  const city = [lead?.city, lead?.region].filter(Boolean).join(", ") || "your local market";
  const sender = state.business.senderName || "Sukhjinder Singh";
  const business = state.business.name || "AI Website Growth Studio";
  const contactEmail = lead?.email || "hello@example.com";
  const issueSentence = sentence(issue);
  const nicheLower = niche.toLowerCase();
  const files = ["index.html", "services.html", "contact.html", "styles.css", "app.js", "README.md"];

  const nav = (active) => `
    <nav class="site-nav" aria-label="Main navigation">
      <a class="brand" href="./index.html">${escapeHtml(company)}</a>
      <div>
        <a class="${active === "home" ? "active" : ""}" href="./index.html">Home</a>
        <a class="${active === "services" ? "active" : ""}" href="./services.html">Services</a>
        <a class="${active === "contact" ? "active" : ""}" href="./contact.html">Contact</a>
      </div>
    </nav>`;

  const page = (title, active, body) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="description" content="${escapeHtml(company)} website improvement concept for a ${escapeHtml(nicheLower)} in ${escapeHtml(city)}." />
  <title>${escapeHtml(title)} | ${escapeHtml(company)}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  ${nav(active)}
  ${body}
  <footer>
    <strong>${escapeHtml(company)}</strong>
    <span>Prepared by ${escapeHtml(sender)} with ${escapeHtml(business)}. <span data-year></span></span>
  </footer>
  <script src="./app.js"></script>
</body>
</html>`;

  const home = page(
    `${company} Website Improvement Concept`,
    "home",
    `
  <header class="hero">
    <div class="hero-copy">
      <p class="eyebrow">${escapeHtml(niche)} website improvement concept</p>
      <h1>A faster, clearer website built to earn trust and turn visitors into inquiries.</h1>
      <p>${escapeHtml(issueSentence)} This package shows a cleaner structure, stronger calls to action, and a practical launch plan for ${escapeHtml(city)}.</p>
      <div class="hero-actions">
        <a class="button primary" href="./contact.html">Request a Website Review</a>
        <a class="button secondary" href="./services.html">View Services</a>
      </div>
    </div>
    <aside class="audit-panel" aria-label="Website opportunity">
      <strong>Public-site opportunity</strong>
      <span>${escapeHtml(issue)}</span>
      <dl>
        <dt>Market</dt><dd>${escapeHtml(city)}</dd>
        <dt>Business type</dt><dd>${escapeHtml(niche)}</dd>
        <dt>Next action</dt><dd>Speed, SEO, mobile, and contact-path review</dd>
      </dl>
    </aside>
  </header>

  <main>
    <section class="section-band">
      <div class="section-head">
        <p class="eyebrow">Growth plan</p>
        <h2>Website improvements that help customers decide quickly.</h2>
      </div>
      <div class="feature-grid">
        <article><span>01</span><h3>Trust first</h3><p>Clear service summary, local proof, staff or owner credibility, and easy-to-find contact options.</p></article>
        <article><span>02</span><h3>Fast updates</h3><p>Simple content workflow for announcements, service changes, analytics, SEO basics, and maintenance.</p></article>
        <article><span>03</span><h3>Lead ready</h3><p>Conversion-focused forms, phone/email prompts, booking links, and follow-up notes for new inquiries.</p></article>
      </div>
    </section>
    <section class="split-section">
      <div>
        <p class="eyebrow">First 7 days</p>
        <h2>Launch sprint for a stronger public presence.</h2>
      </div>
      <ol class="timeline">
        <li><strong>Day 1:</strong> audit current pages, speed, metadata, contact paths, mobile layout, and public reviews.</li>
        <li><strong>Day 2-3:</strong> write homepage and service page copy with clear calls to action.</li>
        <li><strong>Day 4-6:</strong> build responsive pages, forms, analytics, SEO basics, and hosting checks.</li>
        <li><strong>Day 7:</strong> QA, launch checklist, owner handoff, and monthly maintenance plan.</li>
      </ol>
    </section>
  </main>`,
  );

  const services = page(
    "Services",
    "services",
    `
  <main class="inner-page">
    <section class="section-head">
      <p class="eyebrow">Services</p>
      <h1>Practical website work for ${escapeHtml(nicheLower)} teams.</h1>
      <p>Every service below is designed to reduce owner workload while improving speed, trust, and lead capture.</p>
    </section>
    <section class="service-list">
      <article><h2>Website rebuild</h2><p>Responsive pages, stronger structure, accessibility basics, SEO metadata, and cleaner calls to action.</p></article>
      <article><h2>Maintenance plan</h2><p>Monthly updates, uptime checks, security patch reminders, analytics review, and small content changes.</p></article>
      <article><h2>AI-assisted content</h2><p>Draft service copy, FAQs, local landing page outlines, image direction, and reporting summaries.</p></article>
      <article><h2>Performance review</h2><p>Speed checks, mobile layout review, form testing, search snippet review, and conversion recommendations.</p></article>
    </section>
  </main>`,
  );

  const contact = page(
    "Contact",
    "contact",
    `
  <main class="inner-page">
    <section class="contact-layout">
      <div>
        <p class="eyebrow">Contact</p>
        <h1>Book a quick website review.</h1>
        <p>Use this page as the prospect-facing contact path. Replace placeholder details before publishing for a real client.</p>
        <div class="contact-card">
          <strong>Email</strong>
          <a href="mailto:${escapeHtml(contactEmail)}">${escapeHtml(contactEmail)}</a>
          <strong>Location</strong>
          <span>${escapeHtml(city)}</span>
        </div>
      </div>
      <form class="contact-form">
        <label>Name <input name="name" placeholder="Your name" /></label>
        <label>Email <input name="email" type="email" placeholder="you@example.com" /></label>
        <label>What do you need? <textarea name="message" rows="5" placeholder="Tell us about your current website or project."></textarea></label>
        <button class="button primary" type="button">Prepare Review Request</button>
      </form>
    </section>
  </main>`,
  );

  const css = `
:root {
  --ink: #172033;
  --muted: #667085;
  --paper: #f4f6f8;
  --panel: #ffffff;
  --line: #d7dde7;
  --accent: #0f766e;
  --accent-strong: #115e59;
  --blue: #244f9e;
  --gold: #a16207;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  color: var(--ink);
  background: var(--paper);
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
a { color: inherit; }
.site-nav {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  justify-content: space-between;
  gap: 20px;
  align-items: center;
  padding: 18px 7vw;
  border-bottom: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.96);
}
.brand { color: var(--ink); font-size: 20px; font-weight: 900; text-decoration: none; }
.site-nav div { display: flex; gap: 6px; flex-wrap: wrap; }
.site-nav a:not(.brand) {
  padding: 9px 12px;
  border-radius: 8px;
  color: #344054;
  font-weight: 800;
  text-decoration: none;
}
.site-nav a.active,
.site-nav a:hover { color: #ffffff; background: var(--accent); }
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(320px, 0.65fr);
  gap: 26px;
  align-items: stretch;
  min-height: 680px;
  padding: 70px 7vw 44px;
  background: linear-gradient(120deg, #ffffff 0%, #eef3f6 58%, #dce7ef 100%);
}
.hero-copy { display: grid; align-content: center; max-width: 860px; }
.eyebrow {
  margin: 0 0 10px;
  color: var(--accent);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0;
  text-transform: uppercase;
}
h1, h2, h3, p { margin-top: 0; }
h1 { max-width: 880px; font-size: 58px; line-height: 1.02; letter-spacing: 0; }
h2 { font-size: 34px; line-height: 1.1; }
p, li { color: #445166; line-height: 1.65; }
.hero-copy p { max-width: 760px; font-size: 18px; }
.hero-actions { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 8px; }
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
  font-weight: 900;
  text-decoration: none;
}
.button.primary { color: #ffffff; border-color: var(--accent); background: var(--accent); }
.button.secondary { color: var(--ink); background: #ffffff; }
.audit-panel,
.feature-grid article,
.service-list article,
.contact-card,
.contact-form {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel);
  box-shadow: 0 16px 32px rgba(23, 32, 51, 0.08);
}
.audit-panel {
  display: grid;
  gap: 14px;
  align-self: center;
  padding: 24px;
}
.audit-panel strong { font-size: 22px; }
dl { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 8px 12px; margin: 0; }
dt { color: var(--muted); font-size: 12px; font-weight: 900; text-transform: uppercase; }
dd { margin: 0; color: #344054; overflow-wrap: anywhere; }
.section-band,
.split-section,
.inner-page {
  padding: 56px 7vw;
}
.section-band { background: #ffffff; }
.section-head { max-width: 790px; }
.feature-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-top: 24px;
}
.feature-grid article,
.service-list article { padding: 22px; box-shadow: none; }
.feature-grid span { color: var(--gold); font-weight: 900; }
.split-section {
  display: grid;
  grid-template-columns: minmax(260px, 0.6fr) minmax(0, 1fr);
  gap: 30px;
}
.timeline {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.timeline li { padding: 16px; border-left: 4px solid var(--accent); background: #ffffff; }
.service-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 24px;
}
.contact-layout {
  display: grid;
  grid-template-columns: minmax(0, 0.75fr) minmax(340px, 1fr);
  gap: 24px;
  align-items: start;
}
.contact-card { display: grid; gap: 8px; max-width: 440px; padding: 18px; box-shadow: none; }
.contact-card a { color: var(--blue); font-weight: 900; }
.contact-form { display: grid; gap: 12px; padding: 20px; box-shadow: none; }
label { display: grid; gap: 6px; color: var(--muted); font-size: 13px; font-weight: 900; }
input, textarea {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 11px 12px;
  color: var(--ink);
  font: inherit;
}
footer {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 26px 7vw;
  border-top: 1px solid var(--line);
  color: var(--muted);
  background: #ffffff;
}
@media (max-width: 900px) {
  .hero,
  .split-section,
  .feature-grid,
  .service-list,
  .contact-layout {
    grid-template-columns: 1fr;
  }
  .hero { min-height: auto; padding-top: 42px; }
  h1 { font-size: 42px; }
  .site-nav,
  footer { align-items: flex-start; flex-direction: column; }
}`;

  const js = `
document.querySelectorAll("[data-year]").forEach((node) => {
  node.textContent = new Date().getFullYear();
});

document.querySelectorAll(".contact-form button").forEach((button) => {
  button.addEventListener("click", () => {
    const form = button.closest("form");
    const name = form.querySelector("[name='name']").value.trim() || "there";
    button.textContent = "Review request prepared";
    form.querySelector("[name='message']").value ||= "Hi, I would like a website review and improvement plan.";
    form.dataset.preparedFor = name;
  });
});`;

  const readme = `# ${company} Website Package

Prepared by ${sender} with ${business}.

## Files

${files.map((file) => `- ${file}`).join("\n")}

## Website opportunity

${issueSentence}

## QA checklist

- Test desktop and mobile layout.
- Replace placeholder contact details before publishing.
- Connect the contact form to a real backend or CRM.
- Add real reviews, photos, service details, and legal/privacy pages before launch.
- Run a speed, accessibility, SEO metadata, and broken-link check.
`;

  const outputs = {
    "index.html": home,
    "services.html": services,
    "contact.html": contact,
    "styles.css": css.trimStart(),
    "app.js": js.trimStart(),
    "README.md": readme,
  };

  for (const [file, content] of Object.entries(outputs)) {
    fs.writeFileSync(path.join(dir, file), content);
  }
  return { path: path.join(dir, "index.html"), dir, url: `/generated-sites/${slug}/index.html`, files };
}

async function tickAutopilot() {
  if (!state.automation?.enabled || state.cycle.running) return;
  const due = !state.automation.nextRunAt || Date.now() >= Date.parse(state.automation.nextRunAt);
  if (!due) return;

  try {
    state.automation.lastRunAt = now();
    state.automation.nextRunAt = addMinutes(now(), state.automation.intervalMinutes || 30);
    state.automation.lastError = "";
    saveState();
    await runCeoCycle("Autopilot: run the full growth cycle, find public leads, draft outreach, build a mockup, and decide next jobs.");
  } catch (error) {
    state.automation.lastError = error.message;
    state.automation.nextRunAt = addMinutes(now(), 10);
    saveState();
  }
}

function pickCities(command = "") {
  const lower = `${command} ${state.business.leadCities || ""} ${state.business.leadRegions || ""}`.toLowerCase();
  const chosen = cityTargets.filter((item) => lower.includes(item.city.toLowerCase()) || lower.includes(item.country.toLowerCase()));
  const source = chosen.length ? chosen : cityTargets;
  return rotate(source, state.cycle.number).slice(0, 4);
}

function pickNiches(command = "") {
  const commandLower = command.toLowerCase();
  const explicit = nicheTargets.filter((item) => commandLower.includes(item.key) || commandLower.includes(item.label.toLowerCase()) || commandLower.includes(item.label.toLowerCase().replace(" ", "")));
  if (explicit.length) return rotate(explicit, state.cycle.number).slice(0, 3);

  const lower = `${state.business.leadNiches || ""} ${state.business.customer || ""}`.toLowerCase();
  const chosen = nicheTargets.filter((item) => lower.includes(item.key) || lower.includes(item.label.toLowerCase()) || lower.includes(item.label.toLowerCase().replace(" ", "")));
  const source = chosen.length ? chosen : nicheTargets;
  return rotate(source, state.cycle.number).slice(0, 3);
}

function upsertLead(lead) {
  const existing = state.leads.find((item) => (item.key && item.key === lead.key) || leadKey(item.company, item.city, item.country) === lead.key);
  if (existing) {
    Object.assign(existing, { ...lead, id: existing.id, status: existing.status === "outreach-approved" ? existing.status : lead.status });
    return existing;
  }
  state.leads.unshift(lead);
  return lead;
}

function isDuplicateWeakLead(lead) {
  const existing = state.leads.find((item) => (item.key && item.key === lead.key) || leadKey(item.company, item.city, item.country) === lead.key);
  return Boolean(existing && existing.lastCheckedAt && Date.now() - Date.parse(existing.lastCheckedAt) < 24 * 60 * 60 * 1000);
}

function hasAnyOutreachForLead(lead) {
  const leadId = typeof lead === "string" ? lead : lead.id;
  const draft = typeof lead === "string" ? null : buildOutreachDraft(lead);
  return state.approvals.some((approval) => {
    if (approval.type !== "gmail_send") return false;
    if (["rejected", "duplicate"].includes(approval.status)) return false;
    if (leadId && approval.payload?.leadId === leadId) return true;
    return draft ? outreachKey(approval.payload) === outreachKey(draft) : false;
  });
}

function hasAnyOutreachForDraft(draft) {
  const key = outreachKey(draft);
  return state.approvals.some((approval) => {
    if (approval.type !== "gmail_send") return false;
    if (["rejected", "duplicate"].includes(approval.status)) return false;
    return outreachKey(approval.payload) === key;
  });
}

function findApprovedDuplicate(candidate) {
  const key = outreachKey(candidate.payload);
  return state.approvals.find((approval) => approval.id !== candidate.id && approval.type === "gmail_send" && approval.status === "approved" && outreachKey(approval.payload) === key);
}

function dedupeMailQueue() {
  const seen = new Map();
  let duplicates = 0;
  const mail = state.approvals
    .filter((approval) => approval.type === "gmail_send")
    .sort((a, b) => Date.parse(a.updatedAt || a.createdAt || 0) - Date.parse(b.updatedAt || b.createdAt || 0));

  for (const approval of mail) {
    if (["rejected", "duplicate"].includes(approval.status)) continue;
    const key = outreachKey(approval.payload);
    if (!key) continue;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, approval);
      continue;
    }

    const existingWins = existing.status === "approved" || approval.status !== "approved";
    const duplicate = existingWins ? approval : existing;
    const winner = existingWins ? existing : approval;
    if (winner !== existing) seen.set(key, winner);

    duplicate.status = "duplicate";
    duplicate.result = `Duplicate hidden. Kept ${winner.status} email from ${winner.updatedAt || winner.createdAt}.`;
    duplicate.updatedAt = now();
    duplicates += 1;
  }

  return { duplicatesHidden: duplicates, uniqueMailRecords: seen.size };
}

function outreachKey(payload = {}) {
  const email = cleanEmail(payload.to || "");
  if (email) return `email:${email}`;
  const company = normalizeKey(payload.company || "");
  const subject = normalizeKey(payload.subject || "");
  if (company) return `company:${company}`;
  if (subject) return `subject:${subject}`;
  return "";
}

function normalizeKey(value = "") {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function bestLeadForProduction() {
  return [...state.leads].sort((a, b) => (b.score || 0) - (a.score || 0))[0];
}

function scoreLead({ website, email, analysis }) {
  let score = 5;
  if (!website) score += 4;
  if (email) score += 1;
  if (/slow|missing|weak|could not|HTTP|No public website/i.test(analysis.issue || "")) score += 3;
  if (/looks active|looks healthy/i.test(analysis.issue || "")) score -= 1;
  if (analysis.ms && analysis.ms > 2600) score += 2;
  return clamp(score, 1, 10);
}

function createTask(agentId, title, prompt, status = "queued") {
  const task = { id: id(), agentId, title, prompt, status, output: "", sources: [], createdAt: now(), autoApproved: false };
  state.tasks.unshift(task);
  saveState();
  return task;
}

function addMessage(agentId, role, text) {
  state.messages.push({ id: id(), agentId, role, text, sources: [], createdAt: now() });
}

function staticFile(req, res) {
  const urlPath = req.url === "/" ? "/index.html" : decodeURIComponent(req.url.split("?")[0]);
  const filePath = path.normalize(path.join(ROOT, urlPath));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": mime[path.extname(filePath)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(data);
  });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
  });
}

function readForm(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const params = new URLSearchParams(body);
        const data = {};
        for (const [key, value] of params.entries()) data[key] = value;
        resolve(data);
      } catch (error) {
        reject(error);
      }
    });
  });
}

function readState() {
  try {
    const stored = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return normalizeRootState(stored);
  } catch {
    return normalizeRootState({});
  }
}

function normalizeRootState(stored = {}) {
  if (stored.auth && stored.accounts) {
    stored.auth.users ||= [];
    stored.auth.sessions ||= {};
    stored.accounts ||= {};
    ensureDefaultAccount(stored, stored.accounts[AUTH_USER]?.state || structuredClone(defaultState));
    return stored;
  }
  const legacyState = { ...structuredClone(defaultState), ...stored };
  const root = { auth: { users: [], sessions: {} }, accounts: {} };
  ensureDefaultAccount(root, legacyState);
  return root;
}

function ensureDefaultAccount(root, accountState) {
  if (!root.auth.users.some((user) => user.username === AUTH_USER)) {
    root.auth.users.push(newUserRecord(AUTH_USER, AUTH_PASSWORD, "Main Business"));
  }
  root.accounts[AUTH_USER] ||= { state: accountState || structuredClone(defaultState), createdAt: now() };
}

function useAccount(username) {
  activeUser = username;
  rootState.accounts[username] ||= { state: structuredClone(defaultState), createdAt: now() };
  state = rootState.accounts[username].state;
  return state;
}

function normalizeState() {
  state.business = { ...defaultBusiness, ...(state.business || {}) };
  state.messages ||= [];
  state.tasks ||= [];
  state.approvals ||= [];
  state.leads ||= [];
  state.doctorReports ||= [];
  state.meetings ||= [];
  state.callSessions ||= [];
  state.cycle = { ...structuredClone(defaultState.cycle), ...(state.cycle || {}) };
  state.automation = { ...structuredClone(defaultState.automation), ...(state.automation || {}) };
  state.settings = { ...defaultState.settings, ...(state.settings || {}) };
  state.business.senderName ||= "Sukhjinder Singh";
  for (const task of state.tasks) {
    if (task.status === "running") {
      task.status = "failed";
      task.output ||= "Interrupted by server restart.";
      task.updatedAt ||= now();
    }
  }
  for (const lead of state.leads) {
    lead.key ||= leadKey(lead.company, lead.city, lead.country);
    lead.recipientName ||= "Business Owner";
    lead.status ||= "new";
    lead.score ||= 5;
  }
  refreshWaitingEmailDrafts();
  saveState();
}

function refreshWaitingEmailDrafts() {
  for (const approval of state.approvals) {
    if (approval.type !== "gmail_send" || approval.status !== "waiting") continue;
    const lead = state.leads.find((item) => item.id === approval.payload?.leadId) || state.leads.find((item) => normalizeKey(item.company) === normalizeKey(approval.payload?.company || ""));
    if (!lead) continue;
    const draft = buildOutreachDraft(lead);
    approval.payload = {
      ...draft,
      to: approval.payload?.to || draft.to,
      recipientName: approval.payload?.recipientName || draft.recipientName,
    };
    approval.title = `Send professional outreach to ${draft.company}`;
  }
}

function saveState() {
  rootState.accounts[activeUser] ||= { state: structuredClone(defaultState), createdAt: now() };
  rootState.accounts[activeUser].state = state;
  rootState.accounts[activeUser].updatedAt = now();
  saveRootState();
}

function saveRootState() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(rootState, null, 2));
}

function normalizeUsername(value = "") {
  return String(value).trim().toLowerCase();
}

function newUserRecord(username, password, businessName = "") {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashPassword(password, salt);
  return { username, salt, hash, businessName: businessName || username, createdAt: now() };
}

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(String(password), salt, 120000, 32, "sha256").toString("hex");
}

function verifyPassword(password, account) {
  const hash = hashPassword(password, account.salt);
  return safeEqual(hash, account.hash);
}

function createSession(username) {
  const token = crypto.randomBytes(32).toString("hex");
  rootState.auth.sessions[token] = { username, createdAt: now(), expiresAt: addDays(now(), 14) };
  saveRootState();
  return token;
}

function createAccount(body = {}) {
  const username = normalizeUsername(body.username);
  const password = String(body.password || "");
  const businessName = cleanName(body.businessName || "");
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) throw httpError(400, "Username must be 3-32 characters using letters, numbers, dot, dash, or underscore.");
  if (password.length < 6) throw httpError(400, "Password must be at least 6 characters.");
  if (rootState.auth.users.some((user) => normalizeUsername(user.username) === username)) throw httpError(409, "That username already exists.");
  const account = newUserRecord(username, password, businessName || username);
  rootState.auth.users.push(account);
  const accountState = structuredClone(defaultState);
  accountState.business = { ...defaultBusiness, name: businessName || `${username}'s Business`, senderName: cleanName(body.senderName || defaultBusiness.senderName) || defaultBusiness.senderName };
  accountState.messages = [
    { id: id(), agentId: "ceo", role: "assistant", text: `Welcome to Company OS for ${accountState.business.name}. Save your business memory, then run the first CEO growth cycle.`, sources: [], createdAt: now() },
  ];
  rootState.accounts[username] = { state: accountState, createdAt: now() };
  saveRootState();
  return account;
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function publicUser(account) {
  return { username: account.username, businessName: account.businessName || account.username, createdAt: account.createdAt };
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const cookies = {};
  for (const part of header.split(";")) {
    const [rawKey, ...rawValue] = part.trim().split("=");
    if (!rawKey) continue;
    cookies[rawKey] = decodeURIComponent(rawValue.join("="));
  }
  return cookies;
}

function setSessionCookie(res, token) {
  res.setHeader("Set-Cookie", `ceo_os_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${14 * 24 * 60 * 60}`);
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", "ceo_os_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
}

function addDays(dateValue, days) {
  const date = new Date(dateValue);
  date.setDate(date.getDate() + days);
  return date.toISOString();
}

function saveGmailSettings(body = {}) {
  const from = cleanEmail(body.from || process.env.GMAIL_FROM || "");
  const appPassword = String(body.appPassword || "").trim();
  const tlsCaFile = String(body.tlsCaFile || process.env.GMAIL_TLS_CA_FILE || "").trim();
  const allowSelfSigned = Boolean(body.allowSelfSigned);
  const smtpHost = String(body.smtpHost || process.env.GMAIL_SMTP_HOST || "smtp.gmail.com").trim();
  const smtpPort = Number(body.smtpPort || process.env.GMAIL_SMTP_PORT || 465);
  if (!from) throw new Error("Enter your Gmail address.");
  if (!smtpHost) throw new Error("Enter an SMTP host.");
  if (!Number.isInteger(smtpPort) || smtpPort <= 0 || smtpPort > 65535) throw new Error("Enter a valid SMTP port.");

  const values = { GMAIL_FROM: from, GMAIL_SMTP_HOST: smtpHost, GMAIL_SMTP_PORT: String(smtpPort) };
  process.env.GMAIL_FROM = from;
  process.env.GMAIL_SMTP_HOST = smtpHost;
  process.env.GMAIL_SMTP_PORT = String(smtpPort);
  if (appPassword) {
    if (!isLikelyGmailAppPassword(appPassword)) throw new Error("Gmail App Password should be the 16-character app password from Google. Do not use your normal Gmail password.");
    values.GMAIL_APP_PASSWORD = appPassword.replace(/\s+/g, "");
    process.env.GMAIL_APP_PASSWORD = values.GMAIL_APP_PASSWORD;
  }
  if (tlsCaFile) {
    if (!fs.existsSync(tlsCaFile)) throw new Error("Custom CA file was not found. Use a full path to a .pem/.crt file.");
    values.GMAIL_TLS_CA_FILE = tlsCaFile;
    process.env.GMAIL_TLS_CA_FILE = tlsCaFile;
  }
  values.GMAIL_TLS_ALLOW_SELF_SIGNED = allowSelfSigned ? "true" : "false";
  process.env.GMAIL_TLS_ALLOW_SELF_SIGNED = values.GMAIL_TLS_ALLOW_SELF_SIGNED;

  updateEnv(values);
  state.settings.emailFrom = from;
  state.settings.emailConfigured = Boolean(from && (process.env.GMAIL_ACCESS_TOKEN || isLikelyGmailAppPassword(process.env.GMAIL_APP_PASSWORD || "")));
  addMessage("ceo", "assistant", state.settings.emailConfigured ? `Gmail sending is configured for ${from}. External emails still require approval before sending.` : `Gmail sender is saved as ${from}. Add an App Password or OAuth token to send.`);
  saveState();
  return { state, health: gmailHealth() };
}

function updateEnv(values) {
  const envPath = path.join(__dirname, ".env");
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8").split(/\r?\n/) : [];
  const keys = new Set(Object.keys(values));
  const next = existing.map((line) => {
    const trimmed = line.trim();
    const i = trimmed.indexOf("=");
    if (i <= 0) return line;
    const key = trimmed.slice(0, i);
    if (!keys.has(key)) return line;
    keys.delete(key);
    return `${key}=${values[key]}`;
  });
  for (const key of keys) next.push(`${key}=${values[key]}`);
  fs.writeFileSync(envPath, next.filter((line, index, arr) => line.trim() || index < arr.length - 1).join("\n") + "\n");
}

async function resolveSmtpTarget() {
  const host = process.env.GMAIL_SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.GMAIL_SMTP_PORT || 465);
  const result = { host, port, connectHost: host, resolvedBy: "system DNS", address: "" };
  if (net.isIP(host)) {
    result.address = host;
    result.resolvedBy = "host is IP address";
    return result;
  }

  try {
    const lookup = await dns.promises.lookup(host, { family: 4 });
    result.connectHost = lookup.address;
    result.address = lookup.address;
    return result;
  } catch (systemError) {
    const resolver = new dns.promises.Resolver();
    resolver.setServers(["8.8.8.8", "1.1.1.1"]);
    try {
      const addresses = await resolver.resolve4(host);
      if (!addresses.length) throw systemError;
      result.connectHost = addresses[0];
      result.address = addresses[0];
      result.resolvedBy = "fallback DNS 8.8.8.8/1.1.1.1";
      return result;
    } catch {
      throw explainDnsError(systemError, host);
    }
  }
}

function gmailTlsOptions(target = {}) {
  const options = { servername: target.host || process.env.GMAIL_SMTP_HOST || "smtp.gmail.com" };
  const caFile = process.env.GMAIL_TLS_CA_FILE || "";
  if (caFile) {
    try {
      options.ca = fs.readFileSync(caFile);
    } catch (error) {
      throw new Error(`Could not read Gmail TLS CA file: ${error.message}`);
    }
  }
  if (process.env.GMAIL_TLS_ALLOW_SELF_SIGNED === "true") {
    options.rejectUnauthorized = false;
  }
  return options;
}

function explainTlsError(error) {
  if (/self-signed|SELF_SIGNED|certificate chain|unable to verify/i.test(error.message || error.code || "")) {
    return new Error(
      "Gmail TLS certificate was not trusted by Node. This is usually caused by antivirus, VPN, school/work proxy, or a custom network certificate. Secure fix: export that proxy/antivirus root certificate as .pem/.crt and add its full path in Gmail Connection > Custom TLS CA file. Temporary local-testing option: enable 'Allow self-signed Gmail TLS', which weakens certificate verification.",
    );
  }
  return error;
}

function explainDnsError(error, host) {
  if (error.code === "ENOTFOUND" || error.code === "EAI_AGAIN") {
    return new Error(`DNS could not resolve ${host}. Check internet/VPN/DNS settings, or try setting SMTP host to smtp.gmail.com after switching networks. Original error: ${error.code || error.message}`);
  }
  return error;
}

async function testGmailConnection() {
  const report = {
    host: process.env.GMAIL_SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.GMAIL_SMTP_PORT || 465),
    dns: "not checked",
    tcp: "not checked",
    tls: "not checked",
    ok: false,
  };
  const target = await resolveSmtpTarget();
  report.dns = `${target.host} -> ${target.address || target.connectHost} (${target.resolvedBy})`;

  await new Promise((resolve, reject) => {
    const socket = net.connect(target.port, target.connectHost);
    socket.setTimeout(12_000);
    socket.on("connect", () => {
      report.tcp = `connected to ${target.connectHost}:${target.port}`;
      socket.end();
      resolve();
    });
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("TCP connection to Gmail SMTP timed out. Network/firewall may be blocking port 465."));
    });
    socket.on("error", reject);
  });

  await new Promise((resolve, reject) => {
    const socket = tls.connect(target.port, target.connectHost, gmailTlsOptions(target));
    socket.setTimeout(15_000);
    socket.on("secureConnect", () => {
      const cert = socket.getPeerCertificate();
      report.tls = `trusted TLS certificate for ${cert.subject?.CN || "smtp.gmail.com"}`;
      report.ok = true;
      socket.end();
      resolve();
    });
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("TLS connection to Gmail SMTP timed out."));
    });
    socket.on("error", (error) => reject(explainTlsError(error)));
  });

  return { report, health: gmailHealth() };
}

async function health() {
  return {
    modelProvider: process.env.LLM_PROVIDER || "ollama",
    model: process.env.OLLAMA_MODEL || process.env.LLM_MODEL || "qwen2.5:3b",
    research: "Wikipedia, DuckDuckGo, OpenStreetMap Overpass, public website checks",
    runtime: "Claw-inspired doctor, task registry, permission gates, duplicate guard",
    publicBaseUrl: process.env.PUBLIC_BASE_URL || "",
    voiceWebhook: "/api/voice/incoming",
    voiceProvider: "TwiML-compatible phone provider",
    callingNumber: businessPhone(),
    callingNumberConfigured: Boolean(businessPhone()),
    ...gmailHealth(),
    autopilot: state.automation.enabled ? `on; next run ${state.automation.nextRunAt || "soon"}` : "off",
  };
}

function gmailHealth() {
  const gmailFrom = process.env.GMAIL_FROM || "";
  const gmailTokenConfigured = Boolean(process.env.GMAIL_ACCESS_TOKEN);
  const gmailAppPasswordPresent = Boolean(process.env.GMAIL_APP_PASSWORD);
  const gmailAppPasswordValid = isLikelyGmailAppPassword(process.env.GMAIL_APP_PASSWORD || "");
  const gmailAppPasswordConfigured = Boolean(gmailAppPasswordPresent && gmailAppPasswordValid);
  const gmailConfigured = Boolean(gmailFrom && (gmailTokenConfigured || gmailAppPasswordConfigured));
  const method = gmailTokenConfigured ? "OAuth token" : gmailAppPasswordConfigured ? "Gmail App Password" : "";
  const gmailTlsCaFile = process.env.GMAIL_TLS_CA_FILE || "";
  const gmailTlsAllowSelfSigned = process.env.GMAIL_TLS_ALLOW_SELF_SIGNED === "true";
  const gmailSmtpHost = process.env.GMAIL_SMTP_HOST || "smtp.gmail.com";
  const gmailSmtpPort = Number(process.env.GMAIL_SMTP_PORT || 465);
  return {
    gmailConfigured,
    gmailFrom,
    gmailTokenConfigured,
    gmailAppPasswordPresent,
    gmailAppPasswordValid,
    gmailAppPasswordConfigured,
    gmailMethod: method,
    gmailTlsCaFile,
    gmailTlsAllowSelfSigned,
    gmailSmtpHost,
    gmailSmtpPort,
    gmailStatus: gmailConfigured
      ? `ready to send from ${gmailFrom} using ${method}`
      : gmailFrom && gmailAppPasswordPresent && !gmailAppPasswordValid
        ? `sender set to ${gmailFrom}; saved secret does not look like a Google App Password`
        : gmailFrom
        ? `sender set to ${gmailFrom}; add Gmail App Password or OAuth token`
        : "sender email not set",
  };
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body, null, 2));
}

function voiceXml(res, body) {
  res.writeHead(200, { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

function loadEnv() {
  const env = path.join(__dirname, ".env");
  if (!fs.existsSync(env)) return;
  for (const line of fs.readFileSync(env, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const i = trimmed.indexOf("=");
    if (i > 0 && !process.env[trimmed.slice(0, i)]) process.env[trimmed.slice(0, i)] = trimmed.slice(i + 1);
  }
}

function businessBrief() {
  return `Business: ${state.business.name}\nOwner/sender: ${state.business.senderName}\nOffer: ${short(state.business.offer, 350)}\nCustomer: ${short(state.business.customer, 300)}\nGoal: ${short(state.business.goal, 250)}`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHtmlPage(url, timeoutMs = 10_000) {
  const started = Date.now();
  const response = await fetchWithTimeout(url, {
    headers: {
      "User-Agent": "CEOCommandOS/1.0 website-quality-check",
      Accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
  }, timeoutMs);
  const ms = Date.now() - started;
  const contentType = response.headers.get("content-type") || "";
  const html = contentType.includes("text/html") ? await response.text() : "";
  return { response, html, ms, url: response.url || url };
}

function sortBusinessListings(elements) {
  return [...elements]
    .filter((element) => element.tags?.name)
    .sort((a, b) => listingPriority(b.tags || {}) - listingPriority(a.tags || {}));
}

function listingPriority(tags) {
  let score = 0;
  if (tags.email || tags["contact:email"]) score += 8;
  if (tags.website || tags["contact:website"] || tags.url) score += 4;
  if (tags.phone || tags["contact:phone"]) score += 1;
  if (tags["brand:wikidata"] || tags.brand) score -= 3;
  return score;
}

function extractEmails(html = "") {
  const matches = html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  return unique(
    matches
      .map(cleanEmail)
      .filter(Boolean)
      .filter((email) => !/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(email))
      .filter((email) => !/example\.com|domain\.com|yourname|sentry|wixpress|schema\.org/i.test(email)),
  ).slice(0, 5);
}

function extractContactLinks(html = "", baseUrl = "") {
  const links = [];
  const base = new URL(baseUrl);
  const pattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(pattern)) {
    const href = match[1] || "";
    const label = stripHtml(match[2] || "");
    if (!/(contact|about|team|staff|location|hours|get in touch|book)/i.test(`${href} ${label}`)) continue;
    if (/^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
    try {
      const next = new URL(href, base.href);
      if (!["http:", "https:"].includes(next.protocol)) continue;
      if (next.hostname !== base.hostname) continue;
      links.push(next.href);
    } catch {
      // Ignore malformed links.
    }
  }
  return unique(links);
}

function extractRecipientName(html = "") {
  const text = stripHtml(html).slice(0, 8000);
  const patterns = [
    /\b(?:owner|founder|president|principal|director)\s*[:\-]\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/,
    /([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\s*,?\s*(?:Owner|Founder|President|Principal|Director)\b/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1] && !/Home|About|Contact|Privacy|Website/i.test(match[1])) return match[1].trim();
  }
  return "";
}

function extractTag(html, tag) {
  const match = html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? stripHtml(match[1]).trim() : "";
}

function extractMeta(html, name) {
  const pattern = new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, "i");
  const reverse = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${name}["']`, "i");
  return html.match(pattern)?.[1] || html.match(reverse)?.[1] || "";
}

function stripHtml(value = "") {
  return String(value).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function formatAddress(tags, city) {
  const parts = [tags["addr:housenumber"], tags["addr:street"], tags["addr:city"] || city.city, tags["addr:province"] || tags["addr:state"] || city.region, city.country].filter(Boolean);
  return unique(parts).join(", ");
}

function normalizeWebsite(value = "") {
  const clean = String(value).trim();
  if (!clean) return "";
  const withProtocol = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  try {
    const url = new URL(withProtocol);
    return url.href;
  } catch {
    return "";
  }
}

function isPublicHttpUrl(value = "") {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local")) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(host)) return false;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return false;
    if (host === "::1" || host.startsWith("[")) return false;
    return true;
  } catch {
    return false;
  }
}

function cleanEmail(value = "") {
  return String(value).trim().replace(/^mailto:/i, "").replace(/[?].*$/, "").replace(/[<>"']/g, "").toLowerCase();
}

function cleanName(value = "") {
  return String(value).replace(/\s+/g, " ").trim();
}

function cleanRecipient(value = "") {
  const clean = cleanName(value).replace(/\b(inc|llc|ltd|corp|corporation|restaurant|clinic|office)\b\.?/gi, "").trim();
  return clean || "Business Owner";
}

function isLikelyBusinessEmail(email = "") {
  return /^(info|hello|contact|sales|admin|office|support|bookings|service|team|care)@/i.test(email);
}

function isLikelyGmailAppPassword(value = "") {
  const clean = String(value).replace(/\s+/g, "");
  return /^[a-zA-Z0-9]{16}$/.test(clean);
}

function isLikelyEnterpriseChain(tags, company) {
  const lower = company.toLowerCase();
  const knownChains = [
    "7-eleven",
    "starbucks",
    "mcdonald",
    "subway",
    "walmart",
    "target",
    "costco",
    "walgreens",
    "cvs",
    "urban outfitters",
    "z gallerie",
    "home depot",
    "lowe",
    "best buy",
    "dollar tree",
    "kfc",
    "burger king",
    "wendy",
    "tim hortons",
    "dunkin",
  ];
  if (knownChains.some((name) => lower.includes(name))) return true;
  return Boolean(tags["brand:wikidata"] && !tags.email && !tags["contact:email"] && !tags.website && !tags["contact:website"]);
}

function leadKey(company = "", city = "", country = "") {
  return `${company}|${city}|${country}`.toLowerCase().replace(/[^a-z0-9|]+/g, " ").replace(/\s+/g, " ").trim();
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = item.url || item.title;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function rotate(items, offset = 0) {
  if (!items.length) return items;
  const start = Math.abs(offset) % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

function agentName(agentId) {
  return agents.find((agent) => agent.id === agentId)?.name || agentId;
}

function short(value = "", limit = 240) {
  const clean = String(value).replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit).trim()}...` : clean;
}

function sentence(value = "") {
  const clean = String(value).trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) + (/[.!?]$/.test(clean) ? "" : ".") : "";
}

function escapeHtml(value = "") {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function escapeXml(value = "") {
  return escapeHtml(value).replaceAll("'", "&apos;");
}

function sanitizeHeader(value = "") {
  return String(value).replace(/[\r\n]+/g, " ").trim();
}

function dotStuff(value = "") {
  return String(value).replace(/\r?\n\./g, "\r\n..");
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}

function addMinutes(dateValue, minutes) {
  return new Date(Date.parse(dateValue) + minutes * 60_000).toISOString();
}

function now() {
  return new Date().toISOString();
}

function id() {
  return crypto.randomUUID();
}
