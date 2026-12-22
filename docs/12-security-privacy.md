# 12. Security and privacy

## 12.1 Threat model (summary)

| Asset | Threat | Control |
|---|---|---|
| CVs, profile, decisions | Unauthorised access | Single account, bcrypt (cost 12) passwords, signed HttpOnly SameSite cookie, login rate limit, every query scoped by `user_id`, `proxy.ts` redirects unauthenticated pages, same-origin check on mutations, security headers (frame, nosniff, referrer, permissions). |
| Source credentials (IMAP, Adzuna) | Leakage | AES-256-GCM with `APP_ENCRYPTION_KEY`, never returned by the API or logged; logger redacts secret-like keys. |
| Anthropic API key | Leakage | Environment variable only; never stored in the DB or shown in the UI. |
| AI pipeline | Prompt injection in job ads / e-mails / documents | Untrusted-content wrapping with nonces, security preamble, schema-constrained outputs, injection heuristics shown as red flags, no tool use or actions triggered by model output. |
| CV truthfulness | Hallucinated experience | Validator rejects unconfirmed skills, new numbers, missing targets; titles and dates have no edit operation; every change needs user approval; original is immutable. |
| Server | SSRF via URL import | Only http(s); the hostname is resolved and every address is checked against loopback, private, link-local, CGNAT and unique-local ranges; size and time limits, robots.txt, policy block list. Known limitation: redirect targets are not re-checked. |
| Uploads | Malicious files | 8 MB limit, magic-byte check, text extraction only (no macros, no rendering). |
| Third-party sites | Terms-of-service violations | By default only official APIs, feeds and your own mailbox. Experimental scrapers (Pracuj.pl, No Fluff Jobs, LinkedIn) are opt-in with an explicit risk checkbox; no CAPTCHA or login bypass. The JobSpy LinkedIn source runs without a LinkedIn account and its Python process does not receive the app's secrets. The optional *LinkedIn – your account* source can get the owner's account restricted or banned; the password and session stay in a separate container and its volume, and only reading tools are called. |

## 12.2 Data minimisation (GDPR)

- What is sent to Anthropic: redacted document text (contact data replaced by placeholders, name removed), job ads, and derived profile facts. The CV header is rebuilt locally. Redaction can be inspected/disabled on the AI page; it is on by default.
- What is logged: event names, ids, counts, error messages. Never CV content, job text, contact data or secrets (`system_events` context is passed through `redactObject`).
- Retention: everything stays in your database until you delete it. API data retention at Anthropic follows your Claude Console organisation's settings.
- Rights: export everything as JSON (Settings → Export, art. 20), delete career data or the whole account (art. 17).
- Legal basis for a personal deployment: your own data processed for your own purposes. For a SaaS version a DPA with the AI provider and a privacy notice are required.

## 12.3 Operational recommendations

- Generate secrets with `openssl rand -base64 48` (session) and `openssl rand -hex 32` (encryption); keep a backup of `APP_ENCRYPTION_KEY`.
- Expose the app only through HTTPS (Caddy profile in docker-compose) or keep it on localhost / VPN.
- Use an app password or a dedicated mailbox for the IMAP adapter.
- Back up the PostgreSQL volume (`pg_dump`) – it contains the original CVs.
