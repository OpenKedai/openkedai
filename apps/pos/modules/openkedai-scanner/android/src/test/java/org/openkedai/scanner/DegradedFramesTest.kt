package org.openkedai.scanner

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatWriter
import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Random
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * The decoder on 1280 × 720 frames that look a little more like a camera's: blurred, noisy,
 * turned a few degrees, seen slightly from below. Each case here reads with the decoder's
 * settings; the cases that didn't read with any setting tried (3-pixel QR modules blurred by
 * 2 pixels, barcodes with no quiet zone) are left out (ADR 0043).
 */
class DegradedFramesTest {
  private val retail = listOf("ean13", "ean8", "upc_a", "code128")
  private val w = 1280
  private val h = 720

  /** A code drawn [scale] pixels per module with its quiet zone, on light grey paper. */
  private fun render(text: String, format: BarcodeFormat, scale: Int): DoubleArray {
    val margin = if (format == BarcodeFormat.QR_CODE) 4 else 10
    val m = MultiFormatWriter().encode(text, format, 1, 1, mapOf(EncodeHintType.MARGIN to margin))
    val qr = format == BarcodeFormat.QR_CODE
    return draw(m.width, if (qr) m.height else 1, scale, if (qr) m.height * scale else 200) { x, y -> m.get(x, y) }
  }

  /** The app's own pairing QR (qrcode-generator, level M, as packages/escpos draws it). */
  private fun appQr(scale: Int): Pair<String, DoubleArray> {
    val lines = javaClass.getResource("/app-pairing-qr.txt")!!.readText().trim().lines()
    val rows = lines.drop(1)
    val n = rows.size + 8 // with a 4-module quiet zone
    val plane = draw(n, n, scale, n * scale) { x, y ->
      val r = y - 4
      val c = x - 4
      r in rows.indices && c in rows.indices && rows[r][c] == '1'
    }
    return lines[0] to plane
  }

  private fun draw(cols: Int, rows: Int, scale: Int, height: Int, dark: (Int, Int) -> Boolean): DoubleArray {
    val plane = DoubleArray(w * h) { 200.0 }
    val width = cols * scale
    val left = (w - width) / 2
    val top = (h - height) / 2
    for (y in 0 until height) for (x in 0 until width) {
      val my = if (rows == 1) 0 else y / scale
      plane[(top + y) * w + left + x] = if (dark(x / scale, my)) 20.0 else 245.0
    }
    return plane
  }

  private fun blur(p: DoubleArray, r: Int): DoubleArray {
    val a = DoubleArray(p.size)
    val b = DoubleArray(p.size)
    for (y in 0 until h) for (x in 0 until w) {
      val xs = (maxOf(0, x - r)..minOf(w - 1, x + r))
      a[y * w + x] = xs.sumOf { p[y * w + it] } / xs.count()
    }
    for (y in 0 until h) for (x in 0 until w) {
      val ys = (maxOf(0, y - r)..minOf(h - 1, y + r))
      b[y * w + x] = ys.sumOf { a[it * w + x] } / ys.count()
    }
    return b
  }

  private fun noise(p: DoubleArray, sigma: Double): DoubleArray {
    val random = Random(7)
    return DoubleArray(p.size) { p[it] + random.nextGaussian() * sigma }
  }

  /** Turned [degrees] about the centre, and narrower towards the top by [keystone] (a slight tilt). */
  private fun warp(p: DoubleArray, degrees: Double, keystone: Double): DoubleArray {
    val c = cos(Math.toRadians(degrees))
    val s = sin(Math.toRadians(degrees))
    val out = DoubleArray(p.size) { 200.0 }
    for (y in 0 until h) for (x in 0 until w) {
      val dy = y - h / 2.0
      val dx = (x - w / 2.0) * (1 - keystone * dy / (h / 2.0))
      val sx = c * dx + s * dy + w / 2.0
      val sy = -s * dx + c * dy + h / 2.0
      val x0 = floor(sx).toInt()
      val y0 = floor(sy).toInt()
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue
      val fx = sx - x0
      val fy = sy - y0
      out[y * w + x] = p[y0 * w + x0] * (1 - fx) * (1 - fy) + p[y0 * w + x0 + 1] * fx * (1 - fy) +
        p[(y0 + 1) * w + x0] * (1 - fx) * fy + p[(y0 + 1) * w + x0 + 1] * fx * fy
    }
    return out
  }

  private fun bytes(p: DoubleArray) = ByteArray(p.size) { p[it].roundToInt().coerceIn(0, 255).toByte() }

  private fun degraded(plane: DoubleArray) = mapOf(
    "blur 1" to blur(plane, 1),
    "blur 1 + noise" to noise(blur(plane, 1), 12.0),
    "turned 4°" to warp(plane, 4.0, 0.0),
    "tilted" to warp(plane, 2.0, 0.12),
  )

  private fun assertReads(want: DecodedCode, types: List<String>, planes: Map<String, DoubleArray>) {
    for ((name, plane) in planes) {
      assertEquals(name, want, FrameDecoder(types).decode(bytes(plane), w, h, w, 0))
    }
  }

  @Test
  fun readsTheAppsOwnPairingQrUprightAtSeveralSizes() {
    for (scale in listOf(3, 5, 8)) {
      val (link, plane) = appQr(scale)
      assertEquals("scale $scale", DecodedCode(link, "qr"), FrameDecoder(listOf("qr")).decode(bytes(plane), w, h, w, 0))
    }
  }

  @Test
  fun readsADegradedPairingQr() {
    val (link, plane) = appQr(5)
    assertReads(DecodedCode(link, "qr"), listOf("qr"), degraded(plane))
  }

  @Test
  fun readsASmallBlurredQrWithTheGlobalBinarizer() {
    // 3-pixel modules blurred by a pixel: only the fallback binarizer reads it.
    val link = "openkedai://pair?c=WXYZ6789&h=http%3A%2F%2F10.0.0.5%3A8080"
    val plane = blur(render(link, BarcodeFormat.QR_CODE, 3), 1)
    assertEquals(DecodedCode(link, "qr"), FrameDecoder(listOf("qr")).decode(bytes(plane), w, h, w, 0))
  }

  @Test
  fun readsADegradedEan13() {
    val plane = render("9556001234568", BarcodeFormat.EAN_13, 3)
    assertReads(DecodedCode("9556001234568", "ean13"), retail, degraded(plane) + ("blur 2" to blur(plane, 2)))
  }

  @Test
  fun readsADegradedCode128() {
    val plane = render("K1-T2-0042", BarcodeFormat.CODE_128, 3)
    assertReads(DecodedCode("K1-T2-0042", "code128"), retail, degraded(plane) + ("blur 2" to blur(plane, 2)))
  }
}
