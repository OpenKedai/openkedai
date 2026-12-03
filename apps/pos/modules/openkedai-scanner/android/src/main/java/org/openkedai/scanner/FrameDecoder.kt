package org.openkedai.scanner

import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer

/** A code read from a frame: its text and its type in the app's names ("qr", "ean13", …). */
data class DecodedCode(val data: String, val type: String)

/**
 * Reads QR codes and barcodes from a camera frame's luminance (Y) plane with ZXing, decoding only
 * the types asked for. Pure Kotlin on ZXing's core, with no Android classes, so it runs in JVM unit
 * tests. Not thread-safe: one per analysis thread.
 */
class FrameDecoder(types: Collection<String>) {
  private val formats = ScanFormats.toZxing(types)
  private val reader = MultiFormatReader().apply {
    setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to formats))
  }
  private var turned = ByteArray(0) // reused from frame to frame

  /**
   * The first code found in the frame, or null. [rowStride] is the plane's bytes per row (at least
   * [width]); [rotationDegrees] is how far the frame must turn clockwise to stand as the person
   * sees it (CameraX's ImageInfo.rotationDegrees), used to try the likely way up first.
   */
  fun decode(y: ByteArray, width: Int, height: Int, rowStride: Int, rotationDegrees: Int): DecodedCode? {
    if (formats.isEmpty() || width <= 0 || height <= 0) return null
    require(rowStride >= width && y.size >= rowStride * (height - 1) + width) { "plane too small" }
    // First upright as seen (the frame as it is, or turned a quarter), then the other way. Bars
    // read only across the rows (each row both ways, so upside down needs nothing), and ZXing's QR
    // detector occasionally misreads a symbol one way up that it reads turned a quarter. Each way
    // up, ZXing's local-threshold binarizer first, then its global one, which reads some blurred
    // small codes the first misses. TRY_HARDER is left off: on synthetic clean and degraded
    // frames it read nothing more with the quarter turn, and doubled the cost of a frame of goods
    // with no code in it (ADR 0043).
    val sideways = rotationDegrees % 180 != 0
    for (turn in listOf(sideways, !sideways)) {
      val source =
        if (turn) {
          if (turned.size < width * height) turned = ByteArray(width * height)
          quarterTurn(y, width, height, rowStride, turned)
          PlanarYUVLuminanceSource(turned, height, width, 0, 0, height, width, false)
        } else {
          PlanarYUVLuminanceSource(y, rowStride, height, 0, 0, width, height, false)
        }
      for (bitmap in listOf(BinaryBitmap(HybridBinarizer(source)), BinaryBitmap(GlobalHistogramBinarizer(source)))) {
        try {
          val result = reader.decodeWithState(bitmap)
          return DecodedCode(result.text, ScanFormats.nameOf(result.barcodeFormat))
        } catch (_: ReaderException) {
          // Not found this way.
        } finally {
          reader.reset()
        }
      }
    }
    return null
  }

  companion object {
    /** The plane turned a quarter clockwise, tightly packed: [height] wide, [width] high. */
    fun quarterTurn(
      y: ByteArray,
      width: Int,
      height: Int,
      rowStride: Int,
      out: ByteArray = ByteArray(width * height),
    ): ByteArray {
      var i = 0
      for (row in 0 until width) {
        for (col in 0 until height) {
          out[i++] = y[(height - 1 - col) * rowStride + row]
        }
      }
      return out
    }
  }
}
