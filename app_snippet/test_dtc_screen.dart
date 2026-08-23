// lib/presentation/screens/test_dtc_screen.dart
//
// A minimal, ready-to-use debug screen: pick a preset fault scenario, tap
// "Send to cloud", see the Arabic reports and the root-cause analysis come
// back — with no car connected.
//
// Add a route/button to reach it from your existing app (e.g. a debug entry
// in settings). It imports only the drop-in sender and Flutter material.

import 'package:flutter/material.dart';
import '../../data/cloud/test_dtc_sender.dart';

class TestDtcScreen extends StatefulWidget {
  const TestDtcScreen({super.key});
  @override
  State<TestDtcScreen> createState() => _TestDtcScreenState();
}

class _TestDtcScreenState extends State<TestDtcScreen> {
  // ---- EDIT THESE TWO for your setup ----
  // Local dev over Wi-Fi: 'http://<your-PC-IP>:8080', apiKey = null.
  // Deployed on Render:    'https://<name>.onrender.com', apiKey = '<key>'.
  static const String _baseUrl = 'http://192.168.1.13:8080';
  static const String? _apiKey = null;
  // ---------------------------------------

  // Preset scenarios so you can demo without typing codes.
  final Map<String, List<String>> _scenarios = const {
    'Misfire + catalyst (P0301, P0420)': ['P0301', 'P0420'],
    'Misfire + catalyst + EVAP (P0301, P0420, P0442)': [
      'P0301', 'P0420', 'P0442',
    ],
    'Lean chain (P0171, P0300, P0420)': ['P0171', 'P0300', 'P0420'],
    'Single EVAP leak (P0442)': ['P0442'],
  };

  late String _selected = _scenarios.keys.first;
  bool _loading = false;
  String? _error;
  DiagnoseResult? _result;

  Future<void> _send() async {
    setState(() {
      _loading = true;
      _error = null;
      _result = null;
    });
    try {
      final result = await sendTestDiagnostic(
        baseUrl: _baseUrl,
        apiKey: _apiKey,
        dtcCodes: _scenarios[_selected]!,
      );
      setState(() => _result = result);
    } on CloudException catch (e) {
      setState(() => _error = e.message);
    } finally {
      setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Test DTCs (no car)')),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            DropdownButton<String>(
              value: _selected,
              isExpanded: true,
              items: _scenarios.keys
                  .map((k) => DropdownMenuItem(value: k, child: Text(k)))
                  .toList(),
              onChanged: _loading
                  ? null
                  : (v) => setState(() => _selected = v!),
            ),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: _loading ? null : _send,
              child: Text(_loading ? 'Sending…' : 'Send to cloud'),
            ),
            const SizedBox(height: 16),
            if (_error != null)
              Container(
                padding: const EdgeInsets.all(12),
                color: Colors.red.shade50,
                child: Text('Error: $_error',
                    style: TextStyle(color: Colors.red.shade900)),
              ),
            if (_result != null) Expanded(child: _buildResult(_result!)),
          ],
        ),
      ),
    );
  }

  Widget _buildResult(DiagnoseResult r) {
    return ListView(
      children: [
        if (r.analysis.rootCauses.isNotEmpty)
          Card(
            color: Colors.orange.shade50,
            child: ListTile(
              title: const Text('السبب الجذري / Root cause'),
              subtitle: Text(r.analysis.rootCauses.join('، ')),
            ),
          ),
        if (r.analysis.symptoms.isNotEmpty)
          Card(
            color: Colors.blue.shade50,
            child: ListTile(
              title: const Text('أعراض تابعة / Symptoms'),
              subtitle: Text(
                '${r.analysis.symptoms.join('، ')} — لا تستبدل قطعها قبل إصلاح السبب',
              ),
            ),
          ),
        const Divider(),
        ...r.reports.map((rep) => Card(
              child: ListTile(
                leading: _severityDot(rep),
                title: Text('${rep.code} — ${rep.titleAr}'),
                subtitle: Text(
                  rep.descriptionAr +
                      (rep.severityKnown
                          ? ''
                          : '\n(درجة الخطورة غير مؤكدة)'),
                ),
                isThreeLine: true,
              ),
            )),
      ],
    );
  }

  Widget _severityDot(DtcReport rep) {
    final color = !rep.severityKnown
        ? Colors.grey
        : rep.severity == 'CRITICAL'
            ? Colors.red
            : rep.severity == 'WARNING'
                ? Colors.orange
                : Colors.green;
    return CircleAvatar(radius: 8, backgroundColor: color);
  }
}
