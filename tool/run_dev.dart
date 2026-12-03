import 'dart:convert';
import 'dart:io';

/// One-command cross-platform runner that:
/// 1. Reads `.env` (AMAP_WEB_KEY, ZHIPU_API_KEY, ZHIPU_VISION_MODEL)
/// 2. Starts the local Zhipu Vision proxy (`tool/zhipu_vision_proxy.dart`) if `ZHIPU_API_KEY` is set
/// 3. Launches Flutter with all `--dart-define` flags wired automatically
///
/// Usage:
///   dart run tool/run_dev.dart              # defaults to Chrome (`-d chrome`)
///   dart run tool/run_dev.dart -d android   # pass any extra `flutter run` args
Future<void> main(List<String> args) async {
  final dotEnv = _loadDotEnv();
  String readEnv(String key, [String fallback = '']) {
    final fromShell = (Platform.environment[key] ?? '').trim();
    if (fromShell.isNotEmpty) return fromShell;
    final fromFile = (dotEnv[key] ?? '').trim();
    if (fromFile.isNotEmpty) return fromFile;
    return fallback;
  }

  final zhipuKey = readEnv('ZHIPU_API_KEY');
  final zhipuModel = readEnv('ZHIPU_VISION_MODEL', 'glm-4v-flash');
  final proxyPort = readEnv('PORT', '8787');
  final amapWebKey = readEnv('AMAP_WEB_KEY');
  final amapSecurityCode = readEnv('AMAP_WEB_SECURITY_CODE');

  Process? proxyProc;
  String proxyUrl = readEnv('ZHIPU_PROXY_URL');

  if (zhipuKey.isNotEmpty && proxyUrl.isEmpty) {
    stdout.writeln('Starting Zhipu Vision Proxy on port $proxyPort...');
    proxyProc = await Process.start(
      Platform.resolvedExecutable,
      ['run', 'tool/zhipu_vision_proxy.dart'],
      environment: {
        ...Platform.environment,
        'ZHIPU_API_KEY': zhipuKey,
        'ZHIPU_VISION_MODEL': zhipuModel,
        'PORT': proxyPort,
      },
    );
    proxyProc.stdout
        .transform(utf8.decoder)
        .listen((msg) => stdout.write('[proxy] $msg'));
    proxyProc.stderr
        .transform(utf8.decoder)
        .listen((msg) => stderr.write('[proxy] $msg'));
    proxyUrl = 'http://127.0.0.1:$proxyPort/api/vision/verify';
    await _waitForProxy(
      Uri.parse('http://127.0.0.1:$proxyPort/health'),
      proxyProc,
    );
  } else if (zhipuKey.isEmpty && proxyUrl.isEmpty) {
    stdout.writeln(
      'Note: ZHIPU_API_KEY not found in .env — running with on-device pixel matcher only.',
    );
  }

  final flutterArgs = <String>[
    'run',
    if (!args.contains('-d') && !args.contains('--device-id')) ...[
      '-d',
      'chrome',
    ],
    if (proxyUrl.isNotEmpty) '--dart-define=ZHIPU_PROXY_URL=$proxyUrl',
    if (zhipuModel.isNotEmpty) '--dart-define=ZHIPU_VISION_MODEL=$zhipuModel',
    if (amapWebKey.isNotEmpty) '--dart-define=AMAP_WEB_KEY=$amapWebKey',
    if (amapSecurityCode.isNotEmpty)
      '--dart-define=AMAP_WEB_SECURITY_CODE=$amapSecurityCode',
    ...args,
  ];

  stdout.writeln(
    'Launching Flutter (BigModel proxy: ${proxyUrl.isNotEmpty ? 'configured' : 'off'}, model: $zhipuModel).',
  );
  try {
    final flutterProc = await Process.start(
      Platform.isWindows ? 'flutter.bat' : 'flutter',
      flutterArgs,
      mode: ProcessStartMode.inheritStdio,
    );
    exitCode = await flutterProc.exitCode;
  } finally {
    proxyProc?.kill();
  }
}

Future<void> _waitForProxy(Uri healthUri, Process process) async {
  final client = HttpClient()..connectionTimeout = const Duration(seconds: 1);
  final deadline = DateTime.now().add(const Duration(seconds: 8));
  Object? lastError;

  try {
    while (DateTime.now().isBefore(deadline)) {
      try {
        final request = await client
            .getUrl(healthUri)
            .timeout(const Duration(seconds: 1));
        final response = await request.close().timeout(
          const Duration(seconds: 1),
        );
        final body = await utf8.decoder
            .bind(response)
            .join()
            .timeout(const Duration(seconds: 1));
        final decoded = jsonDecode(body);
        if (response.statusCode == HttpStatus.ok &&
            decoded is Map<String, dynamic> &&
            decoded['ok'] == true) {
          return;
        }
        lastError =
            'HTTP ${response.statusCode} with an invalid health response';
      } catch (error) {
        lastError = error;
      }
      await Future<void>.delayed(const Duration(milliseconds: 150));
    }
  } finally {
    client.close(force: true);
  }

  process.kill();
  throw StateError(
    'BigModel proxy did not become ready at $healthUri. Last error: $lastError',
  );
}

Map<String, String> _loadDotEnv() {
  final file = File('.env');
  if (!file.existsSync()) return const {};
  final map = <String, String>{};
  for (final rawLine in file.readAsLinesSync()) {
    final line = rawLine.trim();
    if (line.isEmpty || line.startsWith('#')) continue;
    final eq = line.indexOf('=');
    if (eq <= 0) continue;
    final key = line.substring(0, eq).trim();
    var value = line.substring(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.substring(1, value.length - 1);
    }
    map[key] = value;
  }
  return map;
}
