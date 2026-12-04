package org.openkedai.scanner

import com.google.zxing.BarcodeFormat

/**
 * The barcode types' names the app uses (expo-camera's, so iOS and Android share them) and
 * ZXing's formats. Unknown names are ignored.
 */
object ScanFormats {
  private val byName = mapOf(
    "qr" to BarcodeFormat.QR_CODE,
    "ean13" to BarcodeFormat.EAN_13,
    "ean8" to BarcodeFormat.EAN_8,
    "upc_a" to BarcodeFormat.UPC_A,
    "upc_e" to BarcodeFormat.UPC_E,
    "code128" to BarcodeFormat.CODE_128,
    "code39" to BarcodeFormat.CODE_39,
    "code93" to BarcodeFormat.CODE_93,
    "itf14" to BarcodeFormat.ITF,
    "codabar" to BarcodeFormat.CODABAR,
    "datamatrix" to BarcodeFormat.DATA_MATRIX,
    "pdf417" to BarcodeFormat.PDF_417,
    "aztec" to BarcodeFormat.AZTEC,
  )
  private val byFormat = byName.entries.associate { (name, format) -> format to name }

  fun toZxing(names: Collection<String>): Set<BarcodeFormat> = names.mapNotNull { byName[it] }.toSet()

  fun nameOf(format: BarcodeFormat): String = byFormat[format] ?: format.name.lowercase()
}
