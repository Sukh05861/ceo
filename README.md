# CEO Company OS

Local autonomous operating system for an AI-assisted website business.

## Run

```powershell
node server.js
```

Open:

```text
http://localhost:8787
```

## What Works

- CEO cycle assigns work to Research, Lead Generation, Sales, Production, Marketing, Finance/Admin, and Customer Success.
- Autopilot runs recurring internal cycles while the server is open.
- Lead Generation uses public internet sources:
  - OpenStreetMap Overpass public business listings
  - Wikipedia and DuckDuckGo instant-answer research
  - Public website and contact/about page checks
- Leads are scored for no website, weak site, slow response, missing SEO metadata, and public email availability.
- Outreach drafts are personalized with company/source context and signed as `Sukhjinder Singh`.
- Production generates local website mockups under `generated-sites/`.
- Direct specialist chat works from the sidebar.

## Safety And Email

Internal research, lead scoring, drafting, and mockup production are auto-approved.

Real customer emails are not sent automatically. They stay in Approvals because external outreach can affect Gmail reputation and must comply with CASL/CAN-SPAM.

To enable Gmail sending, use the Gmail Connection panel in the app or add these to `.env`:

```text
GMAIL_FROM=sgoraya0007@gmail.com
GMAIL_SMTP_HOST=smtp.gmail.com
GMAIL_SMTP_PORT=465
GMAIL_APP_PASSWORD=your_16_character_google_app_password
```

Then restart `node server.js`.

OAuth is also supported with `GMAIL_ACCESS_TOKEN`, but a Gmail App Password is simpler for this local app.

If Gmail fails with `self-signed certificate in certificate chain`, a VPN, antivirus, school/work network, or proxy is intercepting TLS. Best fix: export that root certificate as `.pem` or `.crt` and set:

```text
GMAIL_TLS_CA_FILE=C:\path\to\proxy-root-cert.pem
```

There is also a local-testing checkbox in the Gmail Connection panel to allow self-signed Gmail TLS. Use it only if you understand that it weakens certificate verification.

If Gmail fails with `getaddrinfo ENOTFOUND smtp.gmail.com`, DNS on the machine cannot resolve Gmail. The app now tries system DNS first, then fallback DNS. If it still fails, change network/VPN/DNS or test with `smtp.gmail.com:465` in the Gmail panel.

The approval queue will send through Gmail only after a draft has a recipient email and you click approve.
