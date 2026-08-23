# Send test DTCs from the app — no car required

Two files that let your AutoMind app send DTCs to the cloud with no ELM327
and no vehicle connected. Same ACP envelope the real OBD path uses; only the
codes are hard-coded instead of read from the car.

## Files
- `test_dtc_sender.dart` -> copy to `lib/data/cloud/test_dtc_sender.dart`
- `test_dtc_screen.dart`  -> copy to `lib/presentation/screens/test_dtc_screen.dart`

## Setup (3 steps)
1. Ensure `http` is in `pubspec.yaml`:
   ```yaml
   dependencies:
     http: ^1.2.0
   ```
   then `flutter pub get`.

2. In `test_dtc_screen.dart`, set the two constants at the top:
   - Local dev over Wi-Fi:  `_baseUrl = 'http://<your-PC-IP>:8080'`, `_apiKey = null`
   - Deployed on Render:    `_baseUrl = 'https://<name>.onrender.com'`, `_apiKey = '<AUTOMIND_API_KEY>'`

3. Open the screen from anywhere in your app:
   ```dart
   Navigator.of(context).push(
     MaterialPageRoute(builder: (_) => const TestDtcScreen()),
   );
   ```

## Android: allow HTTP for LOCAL testing only
If `_baseUrl` is `http://` (local dev), Android blocks it by default. Add to
the `<application>` tag in `android/app/src/main/AndroidManifest.xml`:
```xml
android:usesCleartextTraffic="true"
```
Not needed for the `https://` Render URL — remove it before release.

## What you should see
Pick "Misfire + catalyst (P0301, P0420)" -> Send. The result shows:
- Root cause: P0301
- Symptom:    P0420  (with "don't replace its parts first")
- Three-colour severity dots; grey = severity not yet reviewed

If you get a network error, the cloud isn't reachable: check the PC IP,
the firewall rule, that the phone is on the same Wi-Fi (not mobile data),
or — on Render free tier — that the service woke up (first call can take
~60s after it sleeps).
