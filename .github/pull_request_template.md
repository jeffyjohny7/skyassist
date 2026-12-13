## What and why

## Checklist
- [ ] Tests added or updated, `npm test` passes
- [ ] No PNR, last name or token in URLs or `console.*` (Semgrep `pnr-*` rules enforce this)
- [ ] No secrets committed (`.env` stays local; Gitleaks enforces this)
- [ ] New endpoints derive identity from the token, never from request parameters
- [ ] Metrics / alerts updated if this changes a critical path (rebooking, vouchers, live push)
