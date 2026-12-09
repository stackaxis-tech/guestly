# Gustlog mobile release standards

What the Android and iOS apps must meet before real hotels use them. Screen design rules are in
[mobile-design-guide.md](mobile-design-guide.md). Store rules change: re-check each linked page before submitting.

## Reliability rules for new code

- **A weak network never signs anyone out.** Only a 401 or 403 from refresh ends a session (`lib/api.ts`).
- **Every request has a time limit.** Use `createClient`, not a bare `fetch`. After a timed-out save, tell
  staff to check before retrying.
- **Test browser features in the app.** The web view can't print and ignores file downloads. Share files
  with `@capacitor/share`, and open printable pages in the phone's browser.
- **The apps don't sell the Gustlog plan.** No price buttons, checkout or "pay on our website" wording behind
  `isNative`. The server's 402 messages still say "Subscribe": reword them before a Play submission.

## Builds

- Test APKs come from GitHub Actions (branch `ci/android-apk`). They use plain HTTP: made-up data only.
- Release builds: `make android API_URL_ANDROID=https://… CAP_DEV=0`. Anything but HTTPS fails.
- Release signing reads `GUSTLOG_KEYSTORE`, `GUSTLOG_KEYSTORE_PASSWORD`, `GUSTLOG_KEY_ALIAS` and
  `GUSTLOG_KEY_PASSWORD`. Never commit the key. Losing the upload key means asking Google to reset it.
- `GUSTLOG_VERSION_CODE` must go up on every upload; `GUSTLOG_VERSION_NAME` is what people see.
- Play wants an app bundle: `./gradlew bundleRelease`.

## Before real guest data

- [ ] A domain with HTTPS, and `SECURE_COOKIES=true`. ID details must never cross plain HTTP.
- [ ] `DATA_KEY` and the database backed up, and a restore tried.
- [ ] Attendance routes check roles, and `RecordAttendance` only accepts users of the same client.

## Before a Play release

- [ ] Account deletion inside the app and at a public web link, because the app allows registration
  ([policy](https://support.google.com/googleplay/android-developer/answer/13327111)).
- [ ] Privacy policy and terms pages. The links on the register screen go nowhere today.
- [ ] Data safety form: guest ID images, phone numbers, photos.
- [ ] Payments wording checked against the [Payments policy](https://support.google.com/googleplay/android-developer/answer/10281818).
- [ ] Account: a company account needs a D-U-N-S number. A new personal account needs a closed test with
  [12 testers for 14 days](https://support.google.com/googleplay/android-developer/answer/14151465).
- [ ] [Target API level](https://developer.android.com/google/play/requirements/target-sdk): 36 today; it rises yearly.
- [ ] A demo login for Google's reviewers, store screenshots, icon and description.

## Durability still to do

- [ ] A half-filled check-in is lost if Android closes the app while the camera is open.
- [ ] If the reply to a token refresh is lost, the next refresh signs the user out. Needs a short server-side
  grace period (and a migration).
- [ ] Crash reporting.
- [ ] Test on a low-end Android phone: camera, ID reading, back button, keyboard, dark mode.

## Law (India)

- DPDP Rules 2025: most duties, including breach notices, apply from 13 May 2027.
- Aadhaar: keep storing only the last 4 digits. Check UIDAI's
  [offline verification rules](https://uidai.gov.in/ovse) for hotels before launch.
