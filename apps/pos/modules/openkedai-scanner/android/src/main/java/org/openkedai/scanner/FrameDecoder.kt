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
  private var half = ByteArray(0) // likewise

  /**
   * The first code found in the frame, or null. [rowStride] is the plane's bytes per row (at least
   * [width]); [rotationDegrees] is how far the frame must turn clockwise to stand as the person
   * sees it (CameraX's ImageInfo.rotationDegrees), used to try the likely way up first.
   */
  fun decode(y: ByteArray, width: Int, height: Int, rowStride: Int, rotationDegrees: Int): DecodedCode? {
    if (formats.isEmpty() || width <= 0 || height <= 0) return null
    require(rowStride >= width && y.size >= rowStride * (height - 1) + width) { "plane too small" }
    decodePlane(y, width, height, rowStride, rotationDegrees)?.let { return it }
    // Nothing at full resolution: try half. ZXing sharpens each row before thresholding it, and a
    // large code whose edges were resampled into a two-pixel grey step reads there as false
    // one-pixel bars, the same on every row; averaging 2 x 2 blocks removes the step (ADR 0043).
    val halfWidth = width / 2
    val halfHeight = height / 2
    if (halfWidth < MIN_HALF_SIDE || halfHeight < MIN_HALF_SIDE) return null
    if (half.size < halfWidth * halfHeight) half = ByteArray(halfWidth * halfHeight)
    halve(y, width, height, rowStride, half)
    return decodePlane(half, halfWidth, halfHeight, halfWidth, rotationDegrees)
  }

  private fun decodePlane(y: ByteArray, width: Int, height: Int, rowStride: Int, rotationDegrees: Int): DecodedCode? {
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
    /** Below this, a half-resolution plane is too small to hold a readable code. */
    private const val MIN_HALF_SIDE = 64

    /** The plane at half resolution, each pixel the average of a 2 x 2 block, tightly packed. */
    fun halve(y: ByteArray, width: Int, height: Int, rowStride: Int, out: ByteArray = ByteArray((width / 2) * (height / 2))): ByteArray {
      val halfWidth = width / 2
      var i = 0
      for (row in 0 until height / 2) {
        val top = 2 * row * rowStride
        val bottom = top + rowStride
        for (col in 0 until halfWidth) {
          val x = 2 * col
          val sum = (y[top + x].toInt() and 0xFF) + (y[top + x + 1].toInt() and 0xFF) +
            (y[bottom + x].toInt() and 0xFF) + (y[bottom + x + 1].toInt() and 0xFF)
          out[i++] = ((sum + 2) / 4).toByte()
        }
      }
      return out
    }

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
