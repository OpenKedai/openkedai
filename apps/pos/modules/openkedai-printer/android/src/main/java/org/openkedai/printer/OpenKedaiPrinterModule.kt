package org.openkedai.printer

import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.net.InetSocketAddress
import java.net.Socket

class PrinterOfflineException(message: String) : CodedException("ERR_PRINTER_OFFLINE", message, null)

class PrinterUnavailableException(message: String) : CodedException("ERR_PRINTER_UNAVAILABLE", message, null)

private const val CONNECT_TIMEOUT_MS = 3000
private const val CHUNK_BYTES = 4096
private const val CHUNK_PAUSE_MS = 10L

/** Native printer drivers for Android: raw ESC/POS over TCP, and Sunmi built-in printers. */
class OpenKedaiPrinterModule : Module() {
  private val sunmi by lazy { SunmiPrinter(requireNotNull(appContext.reactContext).applicationContext) }

  override fun definition() = ModuleDefinition {
    Name("OpenKedaiPrinter")

    AsyncFunction("sendTcp") Coroutine { host: String, port: Int, base64: String, timeoutMs: Int ->
      val data = Base64.decode(base64, Base64.DEFAULT)
      withContext(Dispatchers.IO) {
        try {
          Socket().use { socket ->
            socket.tcpNoDelay = true
            socket.soTimeout = timeoutMs
            socket.connect(InetSocketAddress(host, port), minOf(timeoutMs, CONNECT_TIMEOUT_MS))
            val out = socket.getOutputStream()
            // Small chunks with a short pause, so budget printers' tiny buffers keep up.
            for (start in data.indices step CHUNK_BYTES) {
              out.write(data, start, minOf(CHUNK_BYTES, data.size - start))
              out.flush()
              if (start + CHUNK_BYTES < data.size) delay(CHUNK_PAUSE_MS)
            }
            // Close our side and let the printer drain its buffer before the socket closes.
            socket.shutdownOutput()
          }
        } catch (error: Exception) {
          throw PrinterOfflineException("Can't reach the printer at $host:$port: ${error.message}")
        }
      }
    }

    AsyncFunction("sunmiAvailable") Coroutine { ->
      sunmi.isAvailable()
    }

    AsyncFunction("sendSunmi") Coroutine { base64: String, timeoutMs: Int ->
      sunmi.print(Base64.decode(base64, Base64.DEFAULT), timeoutMs.toLong())
    }

    OnDestroy {
      sunmi.close()
    }
  }
}
