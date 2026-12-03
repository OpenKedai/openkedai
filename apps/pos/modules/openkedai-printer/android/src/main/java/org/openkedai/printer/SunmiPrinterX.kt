package org.openkedai.printer

import android.content.Context
import com.sunmi.printerx.PrinterSdk
import com.sunmi.printerx.SdkException
import com.sunmi.printerx.enums.Status
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/** Sunmi's newer PrinterX SDK (`com.sunmi:printerx`), for devices the classic service doesn't cover. */
internal class SunmiPrinterX(private val context: Context) {
  @Volatile private var printer: PrinterSdk.Printer? = null
  private var connecting: CompletableDeferred<PrinterSdk.Printer?>? = null

  @Synchronized
  private fun startConnecting(): CompletableDeferred<PrinterSdk.Printer?> {
    connecting?.let { return it }
    val deferred = CompletableDeferred<PrinterSdk.Printer?>()
    connecting = deferred
    try {
      PrinterSdk.getInstance()
        .getPrinter(
          context,
          object : PrinterSdk.PrinterListen {
            override fun onDefPrinter(found: PrinterSdk.Printer?) {
              printer = found
              deferred.complete(found)
            }

            override fun onPrinters(all: MutableList<PrinterSdk.Printer>?) {}
          },
        )
    } catch (_: SdkException) {
      deferred.complete(null)
    } catch (_: SecurityException) {
      deferred.complete(null)
    }
    return deferred
  }

  /** Finds the default printer once, waiting up to 3 s. Null on devices without one. */
  private suspend fun connect(): PrinterSdk.Printer? {
    printer?.let { return it }
    val result = withTimeoutOrNull(3000) { startConnecting().await() }
    if (result == null) synchronized(this) { connecting = null }
    return result
  }

  suspend fun isAvailable(): Boolean = connect() != null

  suspend fun print(data: ByteArray) {
    val found = connect() ?: throw PrinterUnavailableException("This device has no Sunmi printer")
    try {
      problem(found.queryApi().status)?.let { throw PrinterOfflineException(it) }
      found.commandApi().sendEscCommand(data)
    } catch (error: SdkException) {
      throw PrinterOfflineException("Sunmi printer error: ${error.message}")
    }
  }

  fun close() {
    if (printer != null || connecting != null) runCatching { PrinterSdk.getInstance().destroy() }
    printer = null
    connecting = null
  }

  private fun problem(status: Status?): String? =
    when (status) {
      Status.ERR_PAPER_OUT -> "The Sunmi printer is out of paper"
      Status.ERR_PAPER_JAM -> "The Sunmi printer has a paper jam"
      Status.ERR_COVER, Status.ERR_COVER_INCOMPLETE -> "The Sunmi printer cover is open"
      Status.ERR_PRINTER_HOT, Status.ERR_MOTOR_HOT -> "The Sunmi printer is overheated"
      Status.ERR_CUTTER -> "The Sunmi printer's cutter is stuck"
      Status.OFFLINE, Status.COMM -> "The Sunmi printer is not responding"
      else -> null
    }
}
