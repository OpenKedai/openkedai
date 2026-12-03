package org.openkedai.scanner

import com.google.zxing.BarcodeFormat
import com.google.zxing.MultiFormatWriter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The decoder on camera-like frames: codes drawn by ZXing's own writers into a grey frame whose
 * rows are padded past its width, as camera planes often are.
 */
class FrameDecoderTest {
  private val retail = listOf("ean13", "ean8", "upc_a", "code128")

  /** A [frameWidth] × [frameHeight] Y plane (row stride [stride]) with the code in its middle. */
  private fun frame(
    text: String,
    format: BarcodeFormat,
    codeWidth: Int,
    codeHeight: Int,
    frameWidth: Int = 640,
    frameHeight: Int = 480,
    stride: Int = frameWidth + 32,
  ): ByteArray {
    val matrix = MultiFormatWriter().encode(text, format, codeWidth, codeHeight)
    val plane = ByteArray(stride * frameHeight) { 0xC8.toByte() } // light grey paper
    val left = (frameWidth - matrix.width) / 2
    val top = (frameHeight - matrix.height) / 2
    for (y in 0 until matrix.height) {
      for (x in 0 until matrix.width) {
        val dark = matrix.get(x, y)
        plane[(top + y) * stride + left + x] = if (dark) 0x14.toByte() else 0xF5.toByte()
      }
    }
    return plane
  }

  @Test
  fun readsAPairingQrCode() {
    // ZXing's own writer makes this link a level-L symbol that ZXing's detector misreads upright at
    // every size (its decoder reads it given the modules); the quarter-turn retry reads it. The
    // app's own pairing QR (level M) reads upright: see DegradedFramesTest.
    val link = "openkedai://pair?c=ABCD2345&h=http%3A%2F%2F192.168.1.20%3A8080"
    val plane = frame(link, BarcodeFormat.QR_CODE, 300, 300)
    assertEquals(DecodedCode(link, "qr"), FrameDecoder(listOf("qr")).decode(plane, 640, 480, 672, 90))
  }

  @Test
  fun readsAnEan13() {
    val plane = frame("9556001234568", BarcodeFormat.EAN_13, 400, 160)
    assertEquals(DecodedCode("9556001234568", "ean13"), FrameDecoder(retail).decode(plane, 640, 480, 672, 0))
  }

  @Test
  fun readsCode128() {
    val plane = frame("K1-T2-0042", BarcodeFormat.CODE_128, 420, 140)
    assertEquals(DecodedCode("K1-T2-0042", "code128"), FrameDecoder(retail).decode(plane, 640, 480, 672, 0))
  }

  @Test
  fun readsAnEan8() {
    val plane = frame("96385074", BarcodeFormat.EAN_8, 300, 140)
    assertEquals(DecodedCode("96385074", "ean8"), FrameDecoder(retail).decode(plane, 640, 480, 672, 0))
  }

  @Test
  fun reportsAnEan13StartingWithZeroAsItsUpcA() {
    // As ML Kit did on Android; the app's normalizeCode treats both alike.
    val plane = frame("0400000000022", BarcodeFormat.EAN_13, 400, 160)
    assertEquals(DecodedCode("400000000022", "upc_a"), FrameDecoder(retail).decode(plane, 640, 480, 672, 0))
  }

  @Test
  fun readsBarsHeldAcrossTheFrame() {
    // A phone in portrait: the sensor's frame is landscape, so bars across the screen run down it.
    val upright = frame("9556001234568", BarcodeFormat.EAN_13, 400, 160, frameWidth = 640, frameHeight = 480, stride = 640)
    val turned = FrameDecoder.quarterTurn(upright, 640, 480, 640) // 480 wide, 640 high
    for (rotation in listOf(0, 90, 180, 270)) {
      assertEquals(
        "rotation $rotation",
        DecodedCode("9556001234568", "ean13"),
        FrameDecoder(retail).decode(turned, 480, 640, 480, rotation),
      )
    }
  }

  @Test
  fun readsATurnedQrCode() {
    val link = "openkedai://pair?c=WXYZ6789&h=http%3A%2F%2F10.0.0.5%3A8080"
    val upright = frame(link, BarcodeFormat.QR_CODE, 300, 300, stride = 640)
    val turned = FrameDecoder.quarterTurn(upright, 640, 480, 640)
    assertEquals(DecodedCode(link, "qr"), FrameDecoder(listOf("qr")).decode(turned, 480, 640, 480, 0))
  }

  @Test
  fun findsNothingInABlankFrame() {
    val plane = ByteArray(672 * 480) { 0x80.toByte() }
    assertNull(FrameDecoder(retail + "qr").decode(plane, 640, 480, 672, 90))
  }

  @Test
  fun readsOnlyTheTypesAskedFor() {
    val qr = frame("openkedai://pair?c=ABCD2345", BarcodeFormat.QR_CODE, 300, 300)
    assertNull(FrameDecoder(retail).decode(qr, 640, 480, 672, 0))
    val ean = frame("9556001234568", BarcodeFormat.EAN_13, 400, 160)
    assertNull(FrameDecoder(listOf("qr")).decode(ean, 640, 480, 672, 0))
    assertNull(FrameDecoder(emptyList()).decode(ean, 640, 480, 672, 0))
  }

  @Test
  fun turnsAPlaneAQuarterClockwise() {
    // 3 × 2 with a row stride of 4:  a b c .      becomes 2 × 3:  d a
    //                                 d e f .                      e b
    //                                                              f c
    val plane = byteArrayOf(1, 2, 3, 0, 4, 5, 6, 0)
    assertEquals(listOf<Byte>(4, 1, 5, 2, 6, 3), FrameDecoder.quarterTurn(plane, 3, 2, 4).toList())
  }

  @Test
  fun namesFormatsAsTheAppDoes() {
    assertEquals(setOf(BarcodeFormat.QR_CODE), ScanFormats.toZxing(listOf("qr", "nonsense")))
    assertEquals("upc_a", ScanFormats.nameOf(BarcodeFormat.UPC_A))
    assertEquals("itf14", ScanFormats.nameOf(BarcodeFormat.ITF))
  }
}
