# Before the first public day

Nothing below is done unless it is ticked.

**Owner**

- [ ] Field test: three rides with a phone (`docs/field-test/outing-1.md`)
- [ ] Legal review (`docs/legal/README.md`), then remove the draft notes
- [ ] Company name, domain, hosting
- [ ] Identity provider for admin sign-in
- [ ] Hindi checked by a native reader
- [ ] Someone who answers mail, checks hazard reports and enters notices
- [ ] Permission for a weather-warning feed, or the decision to go without

**With the first server**

- [ ] Image built and scanned; deployed to staging
- [ ] Node version other than 24.15.0, then `infra/load/load.mjs` for 10 minutes without a restart
- [ ] k6 from another machine (`infra/load/k6.js`)
- [ ] Outage test on staging (`infra/chaos/chaos.mjs`)
- [ ] https, `TRUST_PROXY`, backup of the state folder, uptime alarm
- [ ] Outside security review
- [ ] TalkBack and VoiceOver test
- [ ] SOS on three real phones (with 112 blocked on the test line)
- [ ] Demo tickets scanned with a real camera

**On the day**

- [ ] `DEPLOY_ENV=production`: robots.txt now lets search engines in
- [ ] One city first (Hyderabad has the most complete data), others after a week
