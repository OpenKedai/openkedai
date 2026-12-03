package org.openkedai.printer

import android.content.Context
import com.sunmi.peripheral.printer.InnerPrinterCallback
import com.sunmi.peripheral.printer.InnerPrinterException
import com.sunmi.peripheral.printer.InnerPrinterManager
import com.sunmi.peripheral.printer.InnerResultCallback
import com.sunmi.peripheral.printer.SunmiPrinterService
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The printer built into Sunmi terminals. Sunmi has two SDKs, both Apache-2.0:
 * `printerlibrary` binds the classic print service (`woyou.aidlservice.jiuiv5`,
 * T2, V2, D2 mini…), and PrinterX covers newer devices such as the P-series
 * payment terminals that only answer it. The classic service is tried first;
 * PrinterX is the fallback. On other devices both are simply unavailable.
 */
internal class SunmiPrinter(context: Context) {
  private val classic = ClassicSunmiPrinter(context)
  private val printerX = SunmiPrinterX(context)

  /** Which SDK answered on this device, decided once so later prints don't wait on the other. */
  @Volatile private var useClassic: Boolean? = null

  private suspend fun classicWorks(): Boolean =
    useClassic ?: classic.isAvailable().also { if (it || printerX.isAvailable()) useClassic = it }

  suspend fun isAvailable(): Boolean = classicWorks() || printerX.isAvailable()

  suspend fun print(data: ByteArray, timeoutMs: Long) {
    if (classicWorks()) classic.print(data, timeoutMs) else printerX.print(data)
  }

  fun close() {
    classic.close()
    printerX.close()
  }
}

/** Sunmi's classic print service, through `com.sunmi:printerlibrary`. */
internal class ClassicSunmiPrinter(private val context: Context) {
  @Volatile private var service: SunmiPrinterService? = null
  private var connecting: CompletableDeferred<SunmiPrinterService?>? = null

  private val callback =
    object : InnerPrinterCallback() {
      override fun onConnected(connected: SunmiPrinterService?) {
        service = connected
        connecting?.complete(connected)
      }

      override fun onDisconnected() {
        service = null
        connecting = null
      }
    }

  /** Binds to Sunmi's print service once, waiting up to 3 s. Null on devices without it. */
  @Synchronized
  private fun startConnecting(): CompletableDeferred<SunmiPrinterService?> {
    connecting?.let { return it }
    val deferred = CompletableDeferred<SunmiPrinterService?>()
    connecting = deferred
    val bound =
      try {
        InnerPrinterManager.getInstance().bindService(context, callback)
      } catch (_: InnerPrinterException) {
        false
      } catch (_: SecurityException) {
        false
      }
    if (!bound) deferred.complete(null)
    return deferred
  }

  private suspend fun connect(): SunmiPrinterService? {
    service?.let { return it }
    val result = withTimeoutOrNull(3000) { startConnecting().await() }
    if (result == null) synchronized(this) { connecting = null }
    return result
  }

  suspend fun isAvailable(): Boolean {
    val printer = connect() ?: return false
    return runCatching { printer.updatePrinterState() != NO_PRINTER }.getOrDefault(false)
  }

  /**
   * Sends raw ESC/POS bytes. Fails on a reported printer problem (no paper, cover
   * open…) or an error callback. Some firmware never calls back for raw data, so
   * silence for 1.5 s counts as printed: retrying instead would print twice.
   */
  suspend fun print(data: ByteArray, timeoutMs: Long) {
    val printer = connect() ?: throw PrinterUnavailableException("This device has no Sunmi printer")
    val state = runCatching { printer.updatePrinterState() }.getOrDefault(NORMAL)
    problem(state)?.let { throw PrinterOfflineException(it) }

    val result = CompletableDeferred<String?>()
    printer.sendRAWData(
      data,
      object : InnerResultCallback() {
        override fun onRunResult(isSuccess: Boolean) {
          result.complete(if (isSuccess) null else "The Sunmi printer did not print")
        }

        override fun onReturnString(value: String?) {}

        override fun onRaiseException(code: Int, message: String?) {
          result.complete("Sunmi printer error $code: ${message ?: "unknown"}")
        }

        override fun onPrintResult(code: Int, message: String?) {}
      },
    )
    val error = withTimeoutOrNull(minOf(timeoutMs, 1500L)) { result.await() }
    if (error != null) throw PrinterOfflineException(error)
  }

  fun close() {
    if (service != null || connecting != null) {
      runCatching { InnerPrinterManager.getInstance().unBindService(context, callback) }
    }
    service = null
    connecting = null
  }

  private fun problem(state: Int): String? =
    when (state) {
      NORMAL, PREPARING -> null
      3 -> "The Sunmi printer has a communication error"
      4 -> "The Sunmi printer is out of paper"
      5 -> "The Sunmi printer is overheated"
      6 -> "The Sunmi printer cover is open"
      7 -> "The Sunmi printer's cutter is stuck"
      NO_PRINTER -> "This Sunmi device has no printer"
      else -> null
    }

  private companion object {
    const val NORMAL = 1
    const val PREPARING = 2
    const val NO_PRINTER = 505
  }
}
