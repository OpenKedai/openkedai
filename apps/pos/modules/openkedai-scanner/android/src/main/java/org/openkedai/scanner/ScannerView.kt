package org.openkedai.scanner

import android.content.Context
import android.content.res.Configuration
import android.os.SystemClock
import android.util.Log
import android.util.Size
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * The back camera's preview, reading the codes of the types asked for with [FrameDecoder] on a
 * background thread. Every frame with a code sends `onCode` ({ data, type, monotonicFrameMs }:
 * when this view received the frame, on Android's monotonic elapsed-realtime clock in
 * milliseconds, not wall-clock time); counting a sighting once is the app's TypeScript, by those
 * times, so sightings it handles late in a burst still count once. The camera is held only while the view is in
 * a window and the app is in the foreground: each attachment gets its own lifecycle, which follows
 * the activity's and ends when the view is detached, and CameraX lets the camera go with it.
 */
class ScannerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true

  // No coalescing key: every sighting reaches the screen. Merging sightings of one code while the
  // screen's JavaScript is busy would leave only the newest, and the gap since the one before
  // would look like the code was out of view, counting it twice.
  private val onCode by EventDispatcher<Map<String, Any>>()

  private val previewView = PreviewView(context).apply {
    // A TextureView, so the rounded corners the screens give the strip clip it.
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    scaleType = PreviewView.ScaleType.FILL_CENTER
    layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
  }

  private val analysisThread: ExecutorService = Executors.newSingleThreadExecutor()
  private var frame = ByteArray(0)

  @Volatile private var decoder: FrameDecoder? = null
  private var session: Session? = null
  private var preview: Preview? = null
  private var analysis: ImageAnalysis? = null

  init {
    addView(previewView)
  }

  fun setTypes(types: List<String>) {
    decoder = if (types.isEmpty()) null else FrameDecoder(types)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    start()
  }

  override fun onDetachedFromWindow() {
    stop()
    super.onDetachedFromWindow()
  }

  override fun onConfigurationChanged(newConfig: Configuration?) {
    super.onConfigurationChanged(newConfig)
    val rotation = previewView.display?.rotation ?: return
    preview?.targetRotation = rotation
    analysis?.targetRotation = rotation
  }

  /** The view is gone for good: stop the camera and the analysis thread. */
  fun release() {
    stop()
    analysisThread.shutdown()
  }

  private fun start() {
    val activity = appContext.currentActivity as? LifecycleOwner ?: return
    if (session != null || analysisThread.isShutdown) return
    val current = Session(activity.lifecycle).also { session = it }
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      if (session !== current || current.ended) return@addListener
      try {
        bind(future.get(), current)
      } catch (e: Exception) {
        // No back camera, or it is in use elsewhere: the strip stays dark, as expo-camera's did.
        Log.w(TAG, "Couldn't start the camera: ${e.message}")
      }
    }, ContextCompat.getMainExecutor(context))
  }

  private fun stop() {
    analysis?.clearAnalyzer()
    session?.end()
    session = null
    preview = null
    analysis = null
  }

  private fun bind(provider: ProcessCameraProvider, owner: Session) {
    val rotation = previewView.display?.rotation ?: android.view.Surface.ROTATION_0
    val preview = Preview.Builder().setTargetRotation(rotation).build().also {
      it.surfaceProvider = previewView.surfaceProvider
    }
    // 720p is plenty for a code filling part of the frame, and keeps each decode quick.
    val resolution = ResolutionSelector.Builder()
      .setResolutionStrategy(
        ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER),
      )
      .build()
    val analysis = ImageAnalysis.Builder()
      .setResolutionSelector(resolution)
      .setTargetRotation(rotation)
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
      .build()
      .also { it.setAnalyzer(analysisThread, ::analyze) }
    provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
    this.preview = preview
    this.analysis = analysis
  }

  /** On the analysis thread. CameraX drops frames that arrive while one is being read. */
  private fun analyze(image: ImageProxy) {
    // Not imageInfo.timestamp: its clock differs between camera drivers (boot time or uptime),
    // and on the emulator's it barely moved in 40 s. Frames reach here within a frame or two of
    // capture, since only the newest is kept.
    val monotonicFrameMs = SystemClock.elapsedRealtimeNanos() / 1_000_000.0
    image.use {
      val decoder = decoder ?: return
      val plane = it.planes[0]
      val buffer = plane.buffer
      val size = buffer.remaining()
      if (frame.size < size) frame = ByteArray(size)
      buffer.get(frame, 0, size)
      val found = try {
        decoder.decode(frame, it.width, it.height, plane.rowStride, it.imageInfo.rotationDegrees)
      } catch (e: RuntimeException) {
        Log.w(TAG, "Couldn't read a frame: ${e.message}")
        null
      } ?: return
      ContextCompat.getMainExecutor(context).execute {
        if (isAttachedToWindow && session != null) {
          onCode(mapOf("data" to found.data, "type" to found.type, "monotonicFrameMs" to monotonicFrameMs))
        }
      }
    }
  }

  /**
   * One attachment's lifecycle: follows the activity's (so the camera stops in the background and
   * starts again in front) until [end], which destroys it for good. Main thread only.
   */
  private class Session(private val activity: Lifecycle) : LifecycleOwner {
    private val registry = LifecycleRegistry(this)
    private val follow = LifecycleEventObserver { _, event ->
      if (event == Lifecycle.Event.ON_DESTROY) end() else registry.handleLifecycleEvent(event)
    }
    var ended = false
      private set

    override val lifecycle: Lifecycle get() = registry

    init {
      activity.addObserver(follow) // brings the registry up to the activity's state
    }

    fun end() {
      if (ended) return
      ended = true
      activity.removeObserver(follow)
      registry.currentState = Lifecycle.State.DESTROYED
    }
  }

  private companion object {
    const val TAG = "OpenKedaiScanner"
  }
}
