package com.example.refind

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugins.webviewflutter.WebViewFlutterAndroidExternalApi
import java.io.ByteArrayInputStream

class MainActivity : FlutterActivity() {
    private val locationRequestCode = 100
    private var pendingLocation: MethodChannel.Result? = null
    private var channel: MethodChannel? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "refind/android")
        channel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "loadBundledAssets" -> {
                    val id = (call.arguments as? Number)?.toLong()
                    try {
                        checkNotNull(id)
                        val webView = checkNotNull(
                            WebViewFlutterAndroidExternalApi.getWebView(flutterEngine, id)
                        )
                        installAssetLoader(webView)
                        result.success(null)
                    } catch (error: Exception) {
                        result.error("assets_unavailable", error.message, null)
                    }
                }
                "takeAuthCallback" -> {
                    val callback = authCallback(intent)
                    if (callback != null) setIntent(Intent(this, MainActivity::class.java))
                    result.success(callback)
                }
                "requestLocation" -> when {
                    hasLocationPermission() -> result.success(true)
                    pendingLocation != null -> result.success(false)
                    else -> {
                        pendingLocation = result
                        requestPermissions(
                            arrayOf(
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                            ),
                            locationRequestCode
                        )
                    }
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun installAssetLoader(webView: WebView) {
        val assetsHandler = WebViewAssetLoader.AssetsPathHandler(this)
        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/") { path ->
                val localFile = when {
                    path.isEmpty() -> "index.html"
                    path.startsWith("api/") || path.startsWith("ws/") -> null
                    !path.substringAfterLast('/').contains('.') -> "index.html"
                    else -> path
                }
                val response = localFile?.let { assetsHandler.handle("refind-web/$it") }
                if (response?.data != null) response else WebResourceResponse(
                    "text/plain", "UTF-8", 404, "Not Found", emptyMap(),
                    ByteArrayInputStream(ByteArray(0))
                )
            }
            .build()

        val navigation = WebViewCompat.getWebViewClient(webView)
        webView.settings.allowFileAccess = false
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
                navigation.shouldOverrideUrlLoading(view, request)

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) =
                navigation.onPageStarted(view, url, favicon)

            override fun onPageFinished(view: WebView, url: String) =
                navigation.onPageFinished(view, url)

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) =
                navigation.onReceivedError(view, request, error)

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) =
                navigation.onReceivedHttpError(view, request, errorResponse)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val callback = authCallback(intent) ?: return
        channel?.invokeMethod("authCallback", callback)
    }

    private fun authCallback(intent: Intent?): String? {
        val uri: Uri = intent?.data ?: return null
        return uri.takeIf {
            it.scheme == "com.refind.recovery" && it.host == "auth" &&
            it.path == "/callback" && it.port == -1 && it.userInfo == null
        }?.toString()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == locationRequestCode) {
            pendingLocation?.success(hasLocationPermission())
            pendingLocation = null
        }
    }

    private fun hasLocationPermission(): Boolean =
        checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
        checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
}
