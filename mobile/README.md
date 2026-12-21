# LessonBox for Android

The web app's demo, packaged with [Capacitor](https://capacitorjs.com). All pages and sample data are inside the APK, so it needs no server. What a person changes is saved on that phone only.

## Build the APK

Needs the root `npm install`, Java 21 and the Android SDK (platform 37).

```bash
cd mobile
npm install
npm run build:apk
```

The APK is written to `mobile/dist/`. Before a release, raise `versionCode` and `versionName` in `android/app/build.gradle`: Android refuses an update whose `versionCode` is not higher.

## Signing

The release key is in `~/LessonBox-signing` (or `LESSONBOX_SIGNING_DIR`), never in Git. Back that folder up: an update must be signed with the same key, and a lost key cannot be recreated.

## How it fits together

| Part                                        | What it does                                                         |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `scripts/build-web.mjs`                     | Exports a copy of `apps/web` as static files, without an API address |
| `apps/web/src/features/staff/check-in*.ts*` | Staff and teacher check-in: the camera and location screens          |
| `scripts/icons.mjs`                         | Draws the launcher icons and splash screen from the brand SVGs       |
| `android/.../LessonBoxPlugin.java`          | Saves downloads, prints, opens page addresses as exported files      |
| `android/.../MainActivity.java`             | Back button: closes a dialog, then goes back, then leaves the app    |
| `apps/web/src/services/android-app.ts`      | The web side of saving and printing                                  |
| `apps/web/src/styles/phone.css`             | Phone layout (up to 625px), for the app and phone browsers           |

## Staff and teacher check-in

The app asks for the camera and location when someone taps **Check in**, and uses them only while that screen is open. Campuses, check-ins and photos are kept on the phone, because the app has no server: to try it on one phone, open School Admin → Administration → Attendance Settings and add the campus first. A fake-location app is flagged, not blocked.

## Real accounts

The app has no server address yet, so real schools can't sign in. That needs the API on a public HTTPS address, and a sign-in that works from the app's own origin (`https://localhost`): the refresh cookie is `SameSite=Lax`, which the app can't send to another site.
