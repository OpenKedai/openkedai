package org.openkedai.scanner

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The camera view that reads QR codes and barcodes on Android (ADR 0043): CameraX for the preview
 * and frames, ZXing to decode them on the device. No Google Play services, no network.
 */
class OpenKedaiScannerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OpenKedaiScanner")

    View(ScannerView::class) {
      Events("onCode")

      Prop("barcodeTypes") { view: ScannerView, types: List<String> ->
        view.setTypes(types)
      }

      OnViewDestroys { view: ScannerView ->
        view.release()
      }
    }
  }
}
