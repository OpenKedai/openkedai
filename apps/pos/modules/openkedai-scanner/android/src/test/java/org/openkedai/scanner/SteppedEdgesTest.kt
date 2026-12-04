package org.openkedai.scanner

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatWriter
import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.math.roundToInt

/**
 * A large EAN-13 whose bars' edges carry a two-pixel grey step instead of a ramp, as an Android
 * emulator's camera left them after resampling (luminances measured across one row of its
 * picture). ZXing sharpens a row before thresholding it, which turns such a step into a false
 * one-pixel bar or gap; the picture is the same on every row, so every row it tries fails. Half
 * the resolution has no step (ADR 0043).
 */
class SteppedEdgesTest {
  private val retail = listOf("ean13", "ean8", "upc_a", "code128")
  private val w = 1280
  private val h = 960

  /** One row: [unit] pixels a module (not whole), white 253, black 15, the measured steps at edges. */
  private fun row(text: String, unit: Double): IntArray {
    val m = MultiFormatWriter().encode(text, BarcodeFormat.EAN_13, 1, 1, mapOf(EncodeHintType.MARGIN to 0))
    val left = ((w - m.width * unit) / 2).toInt()
    val ideal = IntArray(w) { 253 }
    for (i in 0 until m.width) {
      if (!m.get(i, 0)) continue
      for (x in left + (i * unit).roundToInt() until left + ((i + 1) * unit).roundToInt()) ideal[x] = 15
    }
    val out = ideal.copyOf()
    for (x in 1 until w - 1) {
      if (ideal[x - 1] == 253 && ideal[x] == 15) intArrayOf(226, 146, 127).copyInto(out, x - 1)
      if (ideal[x - 1] == 15 && ideal[x] == 253) intArrayOf(61, 120, 164).copyInto(out, x - 1)
    }
    return out
  }

  /** The row repeated down the middle of a 1280 × 960 frame, white above and below. */
  private fun frame(row: IntArray): ByteArray {
    val plane = ByteArray(w * h) { 253.toByte() }
    for (y in 150 until h - 150) for (x in 0 until w) plane[y * w + x] = row[x].toByte()
    return plane
  }

  @Test
  fun readsALargeBarcodeWithSteppedEdges() {
    // The sample goods' code, as the emulator's camera showed it. With UPC-A among the types,
    // ZXing names an EAN-13 that starts with 0 as the 12-digit UPC-A (camera-scan.ts matches both).
    val plane = frame(row("0400000000022", 7.5))
    assertEquals(DecodedCode("400000000022", "upc_a"), FrameDecoder(retail).decode(plane, w, h, w, 0))
    assertEquals(DecodedCode("0400000000022", "ean13"), FrameDecoder(listOf("ean13")).decode(plane, w, h, w, 0))
  }

  @Test
  fun readsItTurnedAQuarter() {
    // The same frame as a sensor mounted sideways gives it: 960 wide, 1280 high, bars across.
    val plane = frame(row("9556001234568", 7.5))
    val turned = FrameDecoder.quarterTurn(plane, w, h, w)
    assertEquals(DecodedCode("9556001234568", "ean13"), FrameDecoder(retail).decode(turned, h, w, h, 90))
  }

  @Test
  fun readsItWithPaddedRows() {
    // A camera's plane often has more bytes a row than pixels.
    val plane = frame(row("9556001234568", 7.5))
    val stride = w + 64
    val padded = ByteArray(stride * h)
    for (y in 0 until h) plane.copyInto(padded, y * stride, y * w, (y + 1) * w)
    assertEquals(DecodedCode("9556001234568", "ean13"), FrameDecoder(retail).decode(padded, w, h, stride, 0))
  }
}
