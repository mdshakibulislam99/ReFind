import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

void main() => runApp(const ReFindApp());

final bundledAppUri = Uri.parse('https://appassets.androidplatform.net/');

Uri? bundledAuthCallback(String? value) {
  final callback = value == null ? null : Uri.tryParse(value);
  if (callback == null ||
      callback.scheme != 'com.refind.recovery' ||
      callback.host != 'auth' ||
      callback.path != '/callback' ||
      callback.userInfo.isNotEmpty ||
      callback.hasPort) {
    return null;
  }
  return bundledAppUri.replace(
    query: callback.hasQuery ? callback.query : null,
    fragment: callback.hasFragment ? callback.fragment : null,
  );
}

class ReFindApp extends StatelessWidget {
  const ReFindApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'ReFind',
      debugShowCheckedModeBanner: false,
      home: !kIsWeb && Platform.isAndroid
          ? ReFindWebView(uri: bundledAppUri)
          : const Scaffold(body: Center(child: Text('ReFind for Android'))),
    );
  }
}

class ReFindWebView extends StatefulWidget {
  const ReFindWebView({super.key, required this.uri});

  final Uri uri;

  @override
  State<ReFindWebView> createState() => _ReFindWebViewState();
}

class _ReFindWebViewState extends State<ReFindWebView> {
  static const _permissions = MethodChannel('refind/android');
  final _imagePicker = ImagePicker();
  late final WebViewController _controller;
  bool _loading = true;
  bool _failed = false;
  bool _assetsReady = false;
  Uri? _pendingAuthCallback;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController();
    _permissions.setMethodCallHandler((call) async {
      if (call.method != 'authCallback') return;
      final callback = bundledAuthCallback(call.arguments as String?);
      if (callback == null) return;
      if (_assetsReady) {
        await _controller.loadRequest(callback);
      } else {
        _pendingAuthCallback = callback;
      }
    });
    _configure();
  }

  Future<void> _configure() async {
    try {
      await _controller.setJavaScriptMode(JavaScriptMode.unrestricted);
      await _controller.setNavigationDelegate(
        NavigationDelegate(
          onPageStarted: (_) {
            if (mounted) {
              setState(() {
                _loading = true;
                _failed = false;
              });
            }
          },
          onPageFinished: (_) {
            if (mounted) setState(() => _loading = false);
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame == true && mounted) {
              setState(() {
                _failed = true;
                _loading = false;
              });
            }
          },
          onNavigationRequest: _handleNavigation,
        ),
      );
      final android = _controller.platform as AndroidWebViewController;
      await android.setOnShowFileSelector(_selectImages);
      await android.setGeolocationPermissionsPromptCallbacks(
        onShowPrompt: _locationPermission,
      );
      await _permissions.invokeMethod<void>(
        'loadBundledAssets',
        android.webViewIdentifier,
      );
      final initialCallback = bundledAuthCallback(
        await _permissions.invokeMethod<String>('takeAuthCallback'),
      );
      if (!mounted) return;
      _assetsReady = true;
      await _controller.loadRequest(
        _pendingAuthCallback ?? initialCallback ?? widget.uri,
      );
      _pendingAuthCallback = null;
    } catch (_) {
      if (mounted) {
        setState(() {
          _failed = true;
          _loading = false;
        });
      }
    }
  }

  @override
  void dispose() {
    _permissions.setMethodCallHandler(null);
    super.dispose();
  }

  bool _isAppOrigin(Uri? uri) =>
      uri != null &&
      uri.scheme == widget.uri.scheme &&
      uri.host == widget.uri.host &&
      uri.port == widget.uri.port;

  Future<NavigationDecision> _handleNavigation(
    NavigationRequest request,
  ) async {
    final uri = Uri.tryParse(request.url);
    if (!request.isMainFrame || _isAppOrigin(uri)) {
      return NavigationDecision.navigate;
    }
    if (uri != null && (uri.scheme == 'https' || uri.scheme == 'mailto')) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
    return NavigationDecision.prevent;
  }

  Future<List<String>> _selectImages(FileSelectorParams params) async {
    try {
      if (params.mode == FileSelectorMode.openMultiple &&
          !params.isCaptureEnabled) {
        final images = await _imagePicker.pickMultiImage();
        return images.map((image) => Uri.file(image.path).toString()).toList();
      }
      if (params.mode == FileSelectorMode.save) return [];
      final image = await _imagePicker.pickImage(
        source: params.isCaptureEnabled
            ? ImageSource.camera
            : ImageSource.gallery,
      );
      return image == null ? [] : [Uri.file(image.path).toString()];
    } on Exception {
      return [];
    }
  }

  Future<GeolocationPermissionsResponse> _locationPermission(
    GeolocationPermissionsRequestParams request,
  ) async {
    var allowed = false;
    if (_isAppOrigin(Uri.tryParse(request.origin))) {
      try {
        allowed =
            await _permissions.invokeMethod<bool>('requestLocation') ?? false;
      } on Exception {
        allowed = false;
      }
    }
    return GeolocationPermissionsResponse(allow: allowed, retain: false);
  }

  Future<bool> _goBack() async {
    if (!await _controller.canGoBack()) return false;
    await _controller.goBack();
    return true;
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (!didPop && !await _goBack()) await SystemNavigator.pop();
      },
      child: Scaffold(
        body: SafeArea(
          child: Stack(
            children: [
              WebViewWidget(controller: _controller),
              if (_loading) const LinearProgressIndicator(),
              if (_failed)
                ColoredBox(
                  color: Theme.of(context).scaffoldBackgroundColor,
                  child: Center(
                    child: Card(
                      margin: const EdgeInsets.all(24),
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Text('ReFind could not load.'),
                            TextButton(
                              onPressed: _assetsReady
                                  ? () => _controller.loadRequest(widget.uri)
                                  : _configure,
                              child: const Text('Try again'),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
