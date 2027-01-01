package com.pelops.ivorypersonal

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Rect
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class MainActivity : TauriActivity() {
  private var bridgeWebView: WebView? = null
  private val dirUriCache = ConcurrentHashMap<String, Uri>()
  private var multicastLock: WifiManager.MulticastLock? = null
  @Volatile private var safeTopCss = 0f
  @Volatile private var safeBottomCss = 0f
  @Volatile private var safeLeftCss = 0f
  @Volatile private var safeRightCss = 0f
  @Volatile private var editorGestureGuardActive = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    configureSystemBarsAndDisplay()
    registerBackPressHandler()
  }

  private fun registerBackPressHandler() {
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val webView = bridgeWebView
        if (webView == null) {
          isEnabled = false
          onBackPressedDispatcher.onBackPressed()
          isEnabled = true
          return
        }
        webView.evaluateJavascript(
          "(function(){try{return !!(window.__ivoryHandleBackPress&&window.__ivoryHandleBackPress());}catch(e){return false;}})();"
        ) { result ->
          if (isFinishing || isDestroyed) return@evaluateJavascript
          val consumed = result != null && result.trim().equals("true", ignoreCase = true)
          if (!consumed) {
            if (webView.canGoBack()) {
              webView.goBack()
            } else {
              isEnabled = false
              onBackPressedDispatcher.onBackPressed()
              isEnabled = true
            }
          }
        }
      }
    })
  }

  override fun onResume() {
    super.onResume()
    requestHighRefreshRateDisplayMode()
    acquireMulticastLock()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
  }

  override fun onPause() {
    releaseMulticastLock()
    super.onPause()
  }

  override fun onDestroy() {
    releaseMulticastLock()
    multicastLock = null
    super.onDestroy()
  }

  /**
   * Acquires a non-reference-counted WifiManager.MulticastLock so Android / Xiaomi HyperOS
   * does not drop incoming UDP broadcast & multicast LAN discovery beacons.
   */
  private fun acquireMulticastLock() {
    try {
      if (multicastLock?.isHeld == true) return
      val wifiManager =
        applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
      val lock = multicastLock ?: wifiManager.createMulticastLock("ivory-lan-sync").apply {
        setReferenceCounted(false)
      }.also { multicastLock = it }
      if (!lock.isHeld) {
        lock.acquire()
      }
    } catch (_: Throwable) {
    }
  }

  private fun releaseMulticastLock() {
    try {
      multicastLock?.let { lock ->
        if (lock.isHeld) {
          lock.release()
        }
      }
    } catch (_: Throwable) {
    }
  }

  private fun isSystemNightMode(): Boolean {
    val mode = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    return mode == Configuration.UI_MODE_NIGHT_YES
  }

  private fun applySystemBarAppearance(isLight: Boolean) {
    // Matched to src/personal/theme-tokens.css: Fildişi #f5f2ec / Mora #09090b
    val bgHex = if (isLight) "#f5f2ec" else "#09090b"
    val bgColor = Color.parseColor(bgHex)
    window.statusBarColor = bgColor
    window.navigationBarColor = bgColor
    window.decorView.setBackgroundColor(bgColor)
    bridgeWebView?.setBackgroundColor(bgColor)
    (bridgeWebView?.parent as? View)?.setBackgroundColor(bgColor)
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.isAppearanceLightStatusBars = isLight
    controller.isAppearanceLightNavigationBars = isLight
  }

  private fun configureSystemBarsAndDisplay() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        window.attributes = window.attributes.apply {
          layoutInDisplayCutoutMode =
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
      }
      applySystemBarAppearance(!isSystemNightMode())
    } catch (_: Throwable) {
    }
    requestHighRefreshRateDisplayMode()
  }

  /**
   * Optimizes refresh rate for Xiaomi 15T (144Hz adaptive CrystalRes AMOLED under HyperOS)
   * and any other high-refresh-rate Android display (90Hz/120Hz/144Hz).
   */
  private fun requestHighRefreshRateDisplayMode() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        val currentDisplay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          display
        } else {
          @Suppress("DEPRECATION")
          windowManager.defaultDisplay
        } ?: return

        val modes = currentDisplay.supportedModes
        val currentMode = currentDisplay.mode
        val bestMode = modes
          .filter { it.physicalWidth == currentMode.physicalWidth && it.physicalHeight == currentMode.physicalHeight }
          .maxByOrNull { it.refreshRate }
          ?: modes.maxByOrNull { it.refreshRate }

        if (bestMode != null) {
          val params = window.attributes
          if (params.preferredDisplayModeId != bestMode.modeId || params.preferredRefreshRate != bestMode.refreshRate) {
            params.preferredDisplayModeId = bestMode.modeId
            params.preferredRefreshRate = bestMode.refreshRate
            window.attributes = params
          }
        }
      }
    } catch (_: Throwable) {
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    val isLight = !isSystemNightMode()
    val bgColor = Color.parseColor(if (isLight) "#f5f2ec" else "#09090b")
    bridgeWebView = webView
    webView.setBackgroundColor(bgColor)
    webView.overScrollMode = View.OVER_SCROLL_NEVER
    webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)

    webView.settings.apply {
      domStorageEnabled = true
      databaseEnabled = true
      mediaPlaybackRequiresUserGesture = false
      textZoom = 100
    }

    webView.addJavascriptInterface(IvoryAndroidSafBridge(), "__IVORY_ANDROID__")

    window.decorView.setBackgroundColor(bgColor)
    (webView.parent as? View)?.setBackgroundColor(bgColor)

    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, windowInsets ->
      val density = view.resources.displayMetrics.density.coerceAtLeast(1f)
      val statusCutout = windowInsets.getInsets(
        WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val navInsets = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars())
      val imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime())

      safeTopCss = statusCutout.top / density
      safeLeftCss = statusCutout.left / density
      safeRightCss = statusCutout.right / density
      safeBottomCss = if (imeInsets.bottom > 0) 0f else maxOf(navInsets.bottom / density, 8f)

      // Keep WebView full-bleed edge-to-edge; only shrink bottom when soft keyboard (IME) is open.
      val lp = view.layoutParams as? ViewGroup.MarginLayoutParams
      if (lp != null) {
        if (lp.leftMargin != 0 || lp.topMargin != 0 || lp.rightMargin != 0 || lp.bottomMargin != imeInsets.bottom) {
          lp.setMargins(0, 0, 0, imeInsets.bottom)
          view.layoutParams = lp
        }
      } else {
        view.setPadding(0, 0, 0, imeInsets.bottom)
      }
      injectSafeAreaInsetsToWebView()
      WindowInsetsCompat.CONSUMED
    }
    webView.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ ->
      updateSystemGestureExclusionRects(v)
    }
    ViewCompat.requestApplyInsets(webView)
  }

  /**
   * Configures system gesture exclusion rects while respecting Android's 200dp per-edge
   * vertical limit. When the text editor is active, shifts the 196dp exclusion band to the
   * middle editing area on both edges so selection/cursor dragging avoids accidental back swipes.
   */
  private fun updateSystemGestureExclusionRects(view: View?) {
    val v = view ?: return
    val w = v.width
    val h = v.height
    if (w <= 0 || h <= 0) return
    val density = v.resources.displayMetrics.density.coerceAtLeast(1f)
    val rects = if (editorGestureGuardActive) {
      val sideWidthPx = (32f * density).toInt().coerceAtMost((w / 4).coerceAtLeast(1))
      val bandHeightPx = (196f * density).toInt().coerceAtMost(h)
      val bandTop = ((h - bandHeightPx) / 2).coerceIn(0, (h - bandHeightPx).coerceAtLeast(0))
      val bandBottom = (bandTop + bandHeightPx).coerceAtMost(h)
      val bottomGuardPx = (56f * density).toInt().coerceAtMost(h / 3)
      listOf(
        Rect(0, bandTop, sideWidthPx, bandBottom),
        Rect((w - sideWidthPx).coerceAtLeast(0), bandTop, w, bandBottom),
        Rect(sideWidthPx, (h - bottomGuardPx).coerceAtLeast(0), (w - sideWidthPx).coerceAtLeast(sideWidthPx), h)
      )
    } else {
      val guardPx = (56f * density).toInt().coerceAtMost(h / 3)
      val sideWidthPx = (48f * density).toInt().coerceAtMost((w / 4).coerceAtLeast(1))
      val sideBandPx = (guardPx * 2).coerceAtMost((196f * density).toInt()).coerceAtMost(h)
      listOf(
        Rect(0, (h - guardPx).coerceAtLeast(0), w, h),
        Rect(0, (h - sideBandPx).coerceAtLeast(0), sideWidthPx, h),
        Rect((w - sideWidthPx).coerceAtLeast(0), (h - sideBandPx).coerceAtLeast(0), w, h)
      )
    }
    ViewCompat.setSystemGestureExclusionRects(v, rects)
  }

  private fun injectSafeAreaInsetsToWebView() {
    val webView = bridgeWebView ?: return
    val top = String.format(Locale.US, "%.1fpx", safeTopCss)
    val bottom = String.format(Locale.US, "%.1fpx", safeBottomCss)
    val left = String.format(Locale.US, "%.1fpx", safeLeftCss)
    val right = String.format(Locale.US, "%.1fpx", safeRightCss)
    val script =
      "(function(){var r=document.documentElement.style;r.setProperty('--android-safe-top','$top');r.setProperty('--android-safe-bottom','$bottom');r.setProperty('--android-safe-left','$left');r.setProperty('--android-safe-right','$right');})();"
    webView.post {
      try {
        webView.evaluateJavascript(script, null)
      } catch (_: Throwable) {
      }
    }
  }

  private fun deliverBridgeCallback(callbackId: String, payload: JSONObject) {
    val quotedId = JSONObject.quote(callbackId)
    val quotedPayload = JSONObject.quote(payload.toString())
    val script =
      "(function(){var id=$quotedId,raw=$quotedPayload;if(window.__ivoryAndroidResolve){window.__ivoryAndroidResolve(id,raw);}else if(window.__IVORY_ANDROID_CB__&&window.__IVORY_ANDROID_CB__[id]){window.__IVORY_ANDROID_CB__[id](JSON.parse(raw));}})();"
    runOnUiThread {
      bridgeWebView?.evaluateJavascript(script, null)
    }
  }

  private fun extractDisplayName(treeUri: Uri): String {
    return try {
      val docId = DocumentsContract.getTreeDocumentId(treeUri)
      val tail = docId.substringAfterLast(':', docId).trim('/')
      if (tail.isNotEmpty()) tail.substringAfterLast('/') else "Paylaşılan Klasör"
    } catch (_: Throwable) {
      "Paylaşılan Klasör"
    }
  }

  private fun prefs() = getSharedPreferences("ivory_personal_saf", Context.MODE_PRIVATE)

  private fun findChildDocument(treeUri: Uri, parentDocUri: Uri, name: String): Pair<Uri, String>? {
    val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
      treeUri,
      DocumentsContract.getDocumentId(parentDocUri)
    )
    val projection = arrayOf(
      DocumentsContract.Document.COLUMN_DOCUMENT_ID,
      DocumentsContract.Document.COLUMN_DISPLAY_NAME,
      DocumentsContract.Document.COLUMN_MIME_TYPE
    )
    contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
      val nameIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
      val mimeIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE)
      while (cursor.moveToNext()) {
        val displayName = cursor.getString(nameIndex) ?: continue
        if (displayName == name) {
          val childId = cursor.getString(idIndex)
          val mime = cursor.getString(mimeIndex) ?: ""
          return Pair(DocumentsContract.buildDocumentUriUsingTree(treeUri, childId), mime)
        }
      }
    }
    return null
  }

  private fun resolveDirectoryUri(treeUri: Uri, segments: List<String>, createIfMissing: Boolean): Uri? {
    var currentUri = DocumentsContract.buildDocumentUriUsingTree(
      treeUri,
      DocumentsContract.getTreeDocumentId(treeUri)
    )
    if (segments.isEmpty()) return currentUri

    val pathBuilder = StringBuilder(treeUri.toString())
    for (segment in segments) {
      if (segment.isEmpty()) continue
      pathBuilder.append('/').append(segment)
      val cacheKey = pathBuilder.toString()
      val cached = dirUriCache[cacheKey]
      if (cached != null) {
        currentUri = cached
        continue
      }
      val existing = findChildDocument(treeUri, currentUri, segment)
      if (existing != null) {
        currentUri = existing.first
        dirUriCache[cacheKey] = currentUri
      } else if (createIfMissing) {
        val created = DocumentsContract.createDocument(
          contentResolver,
          currentUri,
          DocumentsContract.Document.MIME_TYPE_DIR,
          segment
        ) ?: return null
        currentUri = created
        dirUriCache[cacheKey] = currentUri
      } else {
        return null
      }
    }
    return currentUri
  }

  private fun collectFilesRecursive(
    treeUri: Uri,
    dirDocUri: Uri,
    prefix: String,
    out: JSONArray
  ) {
    val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
      treeUri,
      DocumentsContract.getDocumentId(dirDocUri)
    )
    val projection = arrayOf(
      DocumentsContract.Document.COLUMN_DOCUMENT_ID,
      DocumentsContract.Document.COLUMN_DISPLAY_NAME,
      DocumentsContract.Document.COLUMN_MIME_TYPE
    )
    contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
      val nameIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
      val mimeIndex = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE)
      while (cursor.moveToNext()) {
        val name = cursor.getString(nameIndex) ?: continue
        val childId = cursor.getString(idIndex) ?: continue
        val mime = cursor.getString(mimeIndex) ?: ""
        val relPath = if (prefix.isEmpty()) name else "$prefix/$name"
        val childUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childId)
        if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
          dirUriCache["$treeUri/$relPath"] = childUri
          collectFilesRecursive(treeUri, childUri, relPath, out)
        } else {
          out.put(relPath)
        }
      }
    }
  }

  inner class IvoryAndroidSafBridge {
    @JavascriptInterface
    fun getSafeInsets(): String {
      return JSONObject()
        .put("top", safeTopCss.toDouble())
        .put("bottom", safeBottomCss.toDouble())
        .put("left", safeLeftCss.toDouble())
        .put("right", safeRightCss.toDouble())
        .toString()
    }

    @JavascriptInterface
    fun setSystemBarTheme(isLight: Boolean) {
      runOnUiThread {
        try {
          applySystemBarAppearance(isLight)
        } catch (_: Throwable) {
        }
      }
    }

    @JavascriptInterface
    fun setEditorGestureGuard(active: Boolean) {
      editorGestureGuardActive = active
      runOnUiThread {
        try {
          updateSystemGestureExclusionRects(bridgeWebView)
        } catch (_: Throwable) {
        }
      }
    }

    @JavascriptInterface
    fun openExternalUrl(url: String): String {
      return try {
        val clean = url.trim()
        if (!clean.startsWith("https://github.com/thepelops/ivory-personal/")) {
          return JSONObject()
            .put("ok", false)
            .put("error", "İzin verilmeyen bağlantı adresi.")
            .toString()
        }
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(clean)).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(intent)
        JSONObject().put("ok", true).toString()
      } catch (e: Throwable) {
        JSONObject()
          .put("ok", false)
          .put("error", e.message ?: "Tarayıcı açılamadı.")
          .toString()
      }
    }

    @JavascriptInterface
    fun installApk(apkPath: String): String {
      return try {
        val updatesDir = File(cacheDir, "updates").canonicalFile
        val apkFile = File(apkPath).canonicalFile
        val insideUpdates = apkFile.path.startsWith(updatesDir.path + File.separator)
        if (!insideUpdates || !apkFile.name.endsWith(".apk", ignoreCase = true) || !apkFile.isFile) {
          return JSONObject()
            .put("ok", false)
            .put("error", "Geçersiz APK yolu.")
            .toString()
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
          val settingsIntent = Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:$packageName")
          ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          startActivity(settingsIntent)
          return JSONObject()
            .put("ok", false)
            .put("needsPermission", true)
            .toString()
        }
        val uri = FileProvider.getUriForFile(
          this@MainActivity,
          "$packageName.fileprovider",
          apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(installIntent)
        JSONObject().put("ok", true).toString()
      } catch (e: Throwable) {
        JSONObject()
          .put("ok", false)
          .put("error", e.message ?: "Kurulum ekranı açılamadı.")
          .toString()
      }
    }

    @JavascriptInterface
    fun pickDirectoryAsync(callbackId: String) {
      runOnUiThread {
        try {
          val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
              Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            )
          }
          launchActivityForResult(intent) { result ->
            if (result == null || result.resultCode != Activity.RESULT_OK) {
              deliverBridgeCallback(callbackId, JSONObject().put("cancelled", true))
              return@launchActivityForResult
            }
            val treeUri = result.data?.data
            if (treeUri == null) {
              deliverBridgeCallback(callbackId, JSONObject().put("cancelled", true))
              return@launchActivityForResult
            }
            try {
              val takeFlags =
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
              contentResolver.takePersistableUriPermission(treeUri, takeFlags)
            } catch (_: Throwable) {
            }
            dirUriCache.clear()
            val folderName = extractDisplayName(treeUri)
            prefs().edit()
              .putString("tree_uri", treeUri.toString())
              .putString("folder_name", folderName)
              .apply()
            deliverBridgeCallback(
              callbackId,
              JSONObject()
                .put("ok", true)
                .put("uri", treeUri.toString())
                .put("name", folderName)
            )
          }
        } catch (e: Throwable) {
          deliverBridgeCallback(
            callbackId,
            JSONObject().put("error", e.message ?: "Klasör seçici açılamadı.")
          )
        }
      }
    }

    @JavascriptInterface
    fun saveBackupAsync(callbackId: String, fileName: String, content: String) {
      runOnUiThread {
        try {
          val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            putExtra(Intent.EXTRA_TITLE, fileName)
          }
          launchActivityForResult(intent) { result ->
            if (result == null || result.resultCode != Activity.RESULT_OK) {
              deliverBridgeCallback(callbackId, JSONObject().put("cancelled", true))
              return@launchActivityForResult
            }
            val fileUri = result.data?.data
            if (fileUri == null) {
              deliverBridgeCallback(callbackId, JSONObject().put("cancelled", true))
              return@launchActivityForResult
            }
            Thread {
              try {
                contentResolver.openOutputStream(fileUri, "wt")?.use { stream ->
                  stream.write(content.toByteArray(Charsets.UTF_8))
                  stream.flush()
                } ?: throw IllegalStateException("Yedek dosyası yazılamadı.")
                deliverBridgeCallback(
                  callbackId,
                  JSONObject().put("ok", true).put("saved", true)
                )
              } catch (e: Throwable) {
                deliverBridgeCallback(
                  callbackId,
                  JSONObject().put("error", e.message ?: "Yedek kaydedilemedi.")
                )
              }
            }.start()
          }
        } catch (e: Throwable) {
          deliverBridgeCallback(
            callbackId,
            JSONObject().put("error", e.message ?: "Yedek kaydetme ekranı açılamadı.")
          )
        }
      }
    }

    @JavascriptInterface
    fun clearPersistedDirectory(): String {
      return try {
        prefs().edit()
          .remove("tree_uri")
          .remove("folder_name")
          .apply()
        dirUriCache.clear()
        JSONObject().put("ok", true).toString()
      } catch (e: Throwable) {
        JSONObject()
          .put("ok", false)
          .put("error", e.message ?: "Klasör tercihi temizlenemedi.")
          .toString()
      }
    }

    @JavascriptInterface
    fun getPersistedDirectory(): String {
      return try {
        val savedUriStr = prefs().getString("tree_uri", null)
          ?: return JSONObject().put("ok", false).toString()
        val savedName = prefs().getString("folder_name", "Paylaşılan Klasör") ?: "Paylaşılan Klasör"
        val savedUri = Uri.parse(savedUriStr)
        val hasPermission = contentResolver.persistedUriPermissions.any {
          it.uri == savedUri && it.isReadPermission && it.isWritePermission
        }
        if (!hasPermission) {
          return JSONObject().put("ok", false).toString()
        }
        JSONObject()
          .put("ok", true)
          .put("uri", savedUriStr)
          .put("name", savedName)
          .toString()
      } catch (e: Throwable) {
        JSONObject().put("ok", false).put("error", e.message ?: "").toString()
      }
    }

    @JavascriptInterface
    fun readFile(treeUriStr: String, relativePath: String): String {
      return try {
        val treeUri = Uri.parse(treeUriStr)
        val clean = relativePath.trim('/').split('/').filter { it.isNotEmpty() }
        if (clean.isEmpty()) {
          return JSONObject().put("ok", true).put("found", false).put("exists", false).toString()
        }
        val parentSegments = clean.dropLast(1)
        val fileName = clean.last()
        val parentUri = resolveDirectoryUri(treeUri, parentSegments, createIfMissing = false)
          ?: return JSONObject().put("ok", true).put("found", false).put("exists", false).toString()
        val child = findChildDocument(treeUri, parentUri, fileName)
          ?: return JSONObject().put("ok", true).put("found", false).put("exists", false).toString()
        val bytes = contentResolver.openInputStream(child.first)?.use { input ->
          val buffer = ByteArrayOutputStream()
          val chunk = ByteArray(16 * 1024)
          while (true) {
            val read = input.read(chunk)
            if (read <= 0) break
            buffer.write(chunk, 0, read)
          }
          buffer.toByteArray()
        } ?: return JSONObject().put("ok", true).put("found", false).put("exists", false).toString()
        val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
        JSONObject()
          .put("ok", true)
          .put("found", true)
          .put("exists", true)
          .put("data", encoded)
          .toString()
      } catch (e: Throwable) {
        JSONObject()
          .put("ok", false)
          .put("error", e.message ?: "Dosya okunamadı: $relativePath")
          .toString()
      }
    }

    @JavascriptInterface
    fun writeFile(treeUriStr: String, relativePath: String, base64Data: String): String {
      return try {
        val treeUri = Uri.parse(treeUriStr)
        val clean = relativePath.trim('/').split('/').filter { it.isNotEmpty() }
        if (clean.isEmpty()) {
          return JSONObject().put("ok", false).put("error", "Geçersiz dosya yolu.").toString()
        }
        val parentSegments = clean.dropLast(1)
        val fileName = clean.last()
        val parentUri = resolveDirectoryUri(treeUri, parentSegments, createIfMissing = true)
          ?: return JSONObject().put("ok", false).put("error", "Klasör oluşturulamadı.").toString()
        val existing = findChildDocument(treeUri, parentUri, fileName)
        val mime = when {
          fileName.endsWith(".json", ignoreCase = true) -> "application/json"
          fileName.endsWith(".pdf", ignoreCase = true) -> "application/pdf"
          else -> "application/octet-stream"
        }
        val targetUri = existing?.first ?: DocumentsContract.createDocument(
          contentResolver,
          parentUri,
          mime,
          fileName
        ) ?: return JSONObject().put("ok", false).put("error", "Dosya oluşturulamadı: $fileName").toString()

        val bytes = Base64.decode(base64Data, Base64.DEFAULT)
        contentResolver.openOutputStream(targetUri, "wt")?.use { output ->
          output.write(bytes)
          output.flush()
        } ?: contentResolver.openOutputStream(targetUri)?.use { output ->
          output.write(bytes)
          output.flush()
        } ?: return JSONObject().put("ok", false).put("error", "Dosya akışı açılamadı.").toString()

        JSONObject().put("ok", true).toString()
      } catch (e: Throwable) {
        dirUriCache.clear()
        JSONObject()
          .put("ok", false)
          .put("error", e.message ?: "Dosya yazılamadı: $relativePath")
          .toString()
      }
    }

    @JavascriptInterface
    fun listFiles(treeUriStr: String, relativeDir: String): String {
      return try {
        val treeUri = Uri.parse(treeUriStr)
        val clean = relativeDir.trim('/').split('/').filter { it.isNotEmpty() }
        val startUri = resolveDirectoryUri(treeUri, clean, createIfMissing = false)
          ?: return JSONObject().put("ok", true).put("files", JSONArray()).toString()
        val prefix = clean.joinToString("/")
        val files = JSONArray()
        collectFilesRecursive(treeUri, startUri, prefix, files)
        JSONObject()
          .put("ok", true)
          .put("files", files)
          .toString()
      } catch (e: Throwable) {
        JSONObject()
          .put("ok", false)
          .put("error", e.message ?: "Klasör listelenemedi.")
          .toString()
      }
    }

    private fun queryDisplayName(uri: Uri): String {
      return try {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
          if (cursor.moveToFirst()) {
            val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0) {
              val n = cursor.getString(idx)
              if (!n.isNullOrBlank()) return n
            }
          }
        }
        uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() } ?: "document.pdf"
      } catch (_: Throwable) {
        "document.pdf"
      }
    }

    private fun tryTakePersistableReadWrite(uri: Uri) {
      try {
        contentResolver.takePersistableUriPermission(
          uri,
          Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        )
      } catch (_: Throwable) {
        try {
          contentResolver.takePersistableUriPermission(
            uri,
            Intent.FLAG_GRANT_READ_URI_PERMISSION
          )
        } catch (_: Throwable) {
        }
      }
    }

    private fun streamFileToUri(sourceFile: File, targetUri: Uri) {
      val stream = try {
        contentResolver.openOutputStream(targetUri, "rwt")
      } catch (_: Throwable) {
        null
      } ?: try {
        contentResolver.openOutputStream(targetUri, "wt")
      } catch (_: Throwable) {
        null
      } ?: contentResolver.openOutputStream(targetUri)
        ?: throw IllegalStateException("PDF dosyasına yazma akışı açılamadı.")

      stream.use { output ->
        FileInputStream(sourceFile).use { input ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val read = input.read(buffer)
            if (read <= 0) break
            output.write(buffer, 0, read)
          }
          output.flush()
        }
      }
    }

    private fun isSafeAppInternalFile(file: File): Boolean {
      return try {
        val canonical = file.canonicalFile
        val filesRoot = filesDir.canonicalFile.path + File.separator
        val cacheRoot = cacheDir.canonicalFile.path + File.separator
        val parentFilesRoot = filesDir.parentFile?.canonicalFile?.path?.let { it + File.separator }
        canonical.isFile && (
          canonical.path.startsWith(filesRoot) ||
            canonical.path.startsWith(cacheRoot) ||
            (parentFilesRoot != null && canonical.path.startsWith(parentFilesRoot))
        )
      } catch (_: Throwable) {
        false
      }
    }

    @JavascriptInterface
    fun pickPdfFilesAsync(callbackId: String, multiple: Boolean) {
      runOnUiThread {
        try {
          val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/pdf"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
            addFlags(
              Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
          }
          launchActivityForResult(intent) { result ->
            if (result == null || result.resultCode != Activity.RESULT_OK) {
              deliverBridgeCallback(callbackId, JSONObject().put("cancelled", true).put("files", JSONArray()))
              return@launchActivityForResult
            }
            val data = result.data
            val uris = mutableListOf<Uri>()
            val clip = data?.clipData
            if (clip != null && clip.itemCount > 0) {
              for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
              }
            } else {
              data?.data?.let { uris.add(it) }
            }
            if (uris.isEmpty()) {
              deliverBridgeCallback(callbackId, JSONObject().put("cancelled", true).put("files", JSONArray()))
              return@launchActivityForResult
            }
            Thread {
              try {
                val outFiles = JSONArray()
                for (uri in uris) {
                  tryTakePersistableReadWrite(uri)
                  val displayName = queryDisplayName(uri)
                  val safeName = if (displayName.endsWith(".pdf", ignoreCase = true)) displayName else "$displayName.pdf"
                  val tempFile = File(cacheDir, "pdf_import_${UUID.randomUUID()}.pdf")
                  val input = contentResolver.openInputStream(uri)
                    ?: throw IllegalStateException("PDF okunamadı: $safeName")
                  input.use { src ->
                    FileOutputStream(tempFile).use { dst ->
                      val buf = ByteArray(64 * 1024)
                      while (true) {
                        val read = src.read(buf)
                        if (read <= 0) break
                        dst.write(buf, 0, read)
                      }
                      dst.flush()
                    }
                  }
                  outFiles.put(
                    JSONObject()
                      .put("tempPath", tempFile.absolutePath)
                      .put("name", safeName)
                      .put("contentUri", uri.toString())
                  )
                }
                deliverBridgeCallback(
                  callbackId,
                  JSONObject().put("ok", true).put("files", outFiles)
                )
              } catch (e: Throwable) {
                deliverBridgeCallback(
                  callbackId,
                  JSONObject().put("error", e.message ?: "PDF seçilemedi.")
                )
              }
            }.start()
          }
        } catch (e: Throwable) {
          deliverBridgeCallback(
            callbackId,
            JSONObject().put("error", e.message ?: "PDF seçici açılamadı.")
          )
        }
      }
    }

    private fun launchCreatePdfForOverwrite(
      callbackId: String,
      sourceFile: File,
      defaultFileName: String
    ) {
      runOnUiThread {
        try {
          val safeTitle = if (defaultFileName.endsWith(".pdf", ignoreCase = true)) {
            defaultFileName
          } else {
            "$defaultFileName.pdf"
          }
          val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/pdf"
            putExtra(Intent.EXTRA_TITLE, safeTitle)
            addFlags(
              Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
          }
          launchActivityForResult(intent) { result ->
            if (result == null || result.resultCode != Activity.RESULT_OK) {
              deliverBridgeCallback(callbackId, JSONObject().put("cancelled", true).put("wroteSource", false))
              return@launchActivityForResult
            }
            val newUri = result.data?.data
            if (newUri == null) {
              deliverBridgeCallback(callbackId, JSONObject().put("cancelled", true).put("wroteSource", false))
              return@launchActivityForResult
            }
            Thread {
              try {
                tryTakePersistableReadWrite(newUri)
                streamFileToUri(sourceFile, newUri)
                deliverBridgeCallback(
                  callbackId,
                  JSONObject()
                    .put("ok", true)
                    .put("wroteSource", true)
                    .put("uri", newUri.toString())
                )
              } catch (e: Throwable) {
                deliverBridgeCallback(
                  callbackId,
                  JSONObject().put("error", e.message ?: "PDF dosyasına yazılamadı.")
                )
              }
            }.start()
          }
        } catch (e: Throwable) {
          deliverBridgeCallback(
            callbackId,
            JSONObject().put("error", e.message ?: "PDF kaydetme ekranı açılamadı.")
          )
        }
      }
    }

    @JavascriptInterface
    fun writePdfUriAsync(
      callbackId: String,
      contentUriStr: String,
      sourceFilePath: String,
      defaultFileName: String
    ) {
      val sourceFile = File(sourceFilePath)
      if (!isSafeAppInternalFile(sourceFile)) {
        deliverBridgeCallback(
          callbackId,
          JSONObject().put("error", "Geçersiz geçici PDF dosya yolu.")
        )
        return
      }
      val cleanUri = contentUriStr.trim()
      if (cleanUri.startsWith("content://")) {
        Thread {
          try {
            val targetUri = Uri.parse(cleanUri)
            streamFileToUri(sourceFile, targetUri)
            deliverBridgeCallback(
              callbackId,
              JSONObject()
                .put("ok", true)
                .put("wroteSource", true)
                .put("uri", cleanUri)
            )
          } catch (_: Throwable) {
            // Original URI may be read-only (e.g. opened from chat/email or legacy import).
            // Ask once for a writable destination and persist that URI for subsequent saves.
            launchCreatePdfForOverwrite(callbackId, sourceFile, defaultFileName)
          }
        }.start()
      } else {
        launchCreatePdfForOverwrite(callbackId, sourceFile, defaultFileName)
      }
    }

    @JavascriptInterface
    fun deleteTempFile(tempPath: String): String {
      return try {
        val file = File(tempPath).canonicalFile
        val cacheRoot = cacheDir.canonicalFile.path + File.separator
        if (file.path.startsWith(cacheRoot) && file.isFile) {
          file.delete()
        }
        JSONObject().put("ok", true).toString()
      } catch (_: Throwable) {
        JSONObject().put("ok", false).toString()
      }
    }
  }
}
