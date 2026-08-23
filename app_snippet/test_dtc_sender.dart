// lib/data/cloud/test_dtc_sender.dart
//
// Drop-in "send test DTCs without a car" client for the AutoMind app.
//
// This is self-contained: it depends only on the `http` package (already
// in a Flutter OBD app; if not, add `http: ^1.2.0` to pubspec.yaml). Wire
// sendTestDiagnostic(...) to a debug button and you can exercise the whole
// cloud path — envelope -> resolution -> CAN analysis -> Arabic reports —
// with no ELM327 and no vehicle connected.
//
// The request shape below was verified against the running cloud. It is the
// SAME ACP envelope the real OBD path sends; only the source of the codes
// differs (a hard-coded list here vs. a Mode-03 read on a real car).

import 'dart:convert';
import 'package:http/http.dart' as http;

/// One decoded fault, as the cloud returns it.
class DtcReport {
  final String code;
  final String titleAr;
  final String descriptionAr;
  final String severity; // CRITICAL | WARNING | INFO
  final bool severityKnown; // false => severity is a placeholder, show a note
  final String recommendedActionAr;

  DtcReport({
    required this.code,
    required this.titleAr,
    required this.descriptionAr,
    required this.severity,
    required this.severityKnown,
    required this.recommendedActionAr,
  });

  factory DtcReport.fromJson(Map<String, dynamic> j) => DtcReport(
        code: j['code'] as String? ?? '',
        titleAr: j['title_ar'] as String? ?? '',
        descriptionAr: j['description_ar'] as String? ?? '',
        severity: j['severity'] as String? ?? 'WARNING',
        severityKnown: j['severityKnown'] as bool? ?? true,
        recommendedActionAr: j['recommendedAction_ar'] as String? ?? '',
      );
}

/// The whole-bus analysis: which code is the root cause, which are symptoms.
class DtcAnalysis {
  final List<String> rootCauses;
  final List<String> symptoms;

  DtcAnalysis({required this.rootCauses, required this.symptoms});

  factory DtcAnalysis.fromJson(Map<String, dynamic>? j) {
    if (j == null) return DtcAnalysis(rootCauses: [], symptoms: []);
    List<String> codes(String key) =>
        ((j[key] as List<dynamic>?) ?? [])
            .map((e) => (e as Map<String, dynamic>)['code'] as String)
            .toList();
    return DtcAnalysis(
      rootCauses: codes('rootCauses'),
      symptoms: codes('symptoms'),
    );
  }
}

class DiagnoseResult {
  final List<DtcReport> reports;
  final DtcAnalysis analysis;
  DiagnoseResult({required this.reports, required this.analysis});
}

class CloudException implements Exception {
  final int statusCode;
  final String message;
  CloudException(this.statusCode, this.message);
  @override
  String toString() => 'CloudException($statusCode): $message';
}

/// Sends a diagnostic to the AutoMind cloud.
///
/// [baseUrl]  e.g. 'http://192.168.1.13:8080'  (local dev, AUTH_MODE=none)
///            or   'https://automind-cloud.onrender.com'  (deployed)
/// [dtcCodes] e.g. ['P0301', 'P0420', 'P0442']
/// [apiKey]   the AUTOMIND_API_KEY. Pass null in local dev (AUTH_MODE=none);
///            required once the cloud runs with AUTH_MODE=apikey.
/// [vehicleToken] any string identifies the "vehicle" for this test.
Future<DiagnoseResult> sendTestDiagnostic({
  required String baseUrl,
  required List<String> dtcCodes,
  String? apiKey,
  String vehicleToken = 'vt_test_phone',
}) async {
  final uri = Uri.parse('$baseUrl/v1/diagnose');

  // This is the ACP envelope. It must match the cloud contract exactly:
  //   protocol    : "ACP-1.0"
  //   messageType : "DIAGNOSTIC_REPORT"
  //   timestamp   : ISO 8601
  //   vehicle.token
  //   payload.dtcCodes  (each matching ^[PCBU][0-3][0-9A-F]{3}$)
  final body = <String, dynamic>{
    'protocol': 'ACP-1.0',
    'messageType': 'DIAGNOSTIC_REPORT',
    'timestamp': DateTime.now().toUtc().toIso8601String(),
    'vehicle': {'token': vehicleToken},
    'payload': {'dtcCodes': dtcCodes},
  };

  final headers = <String, String>{'Content-Type': 'application/json'};
  if (apiKey != null && apiKey.isNotEmpty) {
    headers['Authorization'] = 'Bearer $apiKey';
  }

  final http.Response res;
  try {
    res = await http
        .post(uri, headers: headers, body: jsonEncode(body))
        .timeout(const Duration(seconds: 70)); // free hosts cold-start ~60s
  } catch (e) {
    // Network-level failure: wrong IP, firewall, phone on mobile data, or a
    // sleeping free host that never woke. Surface it plainly.
    throw CloudException(0, 'Could not reach the cloud at $baseUrl. $e');
  }

  if (res.statusCode != 200) {
    // The cloud returns { "status":"error", "error":"..." } with a 4xx/5xx.
    String msg = res.body;
    try {
      msg = (jsonDecode(res.body) as Map<String, dynamic>)['error'] as String;
    } catch (_) {}
    throw CloudException(res.statusCode, msg);
  }

  final decoded = jsonDecode(res.body) as Map<String, dynamic>;
  final reports = ((decoded['reports'] as List<dynamic>?) ?? [])
      .map((e) => DtcReport.fromJson(e as Map<String, dynamic>))
      .toList();

  return DiagnoseResult(
    reports: reports,
    analysis: DtcAnalysis.fromJson(decoded['analysis'] as Map<String, dynamic>?),
  );
}
