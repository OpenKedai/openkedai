package org.openkedai.discovery

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.Inet4Address
import java.net.InetAddress
import kotlin.coroutines.resume
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/** How long resolving one service may take. */
private const val RESOLVE_TIMEOUT_MS = 2000L

/**
 * mDNS browsing for Android (M8.5), with NsdManager: finds the hub's
 * `_openkedai._tcp` service so the app can follow it to a new address.
 */
class OpenKedaiDiscoveryModule : Module() {
  private val nsd by lazy {
    requireNotNull(appContext.reactContext).applicationContext
      .getSystemService(Context.NSD_SERVICE) as NsdManager
  }

  override fun definition() = ModuleDefinition {
    Name("OpenKedaiDiscovery")

    AsyncFunction("browse") Coroutine { type: String, timeoutMs: Int ->
      browse(type, timeoutMs.toLong())
    }
  }

  /** Browses for `timeoutMs` and resolves each service found, one at a time. */
  private suspend fun browse(type: String, timeoutMs: Long): List<Map<String, Any>> {
    val toResolve = Channel<NsdServiceInfo>(Channel.UNLIMITED)
    val found = LinkedHashMap<String, Map<String, Any>>()
    val listener = object : NsdManager.DiscoveryListener {
      override fun onServiceFound(info: NsdServiceInfo) {
        toResolve.trySend(info)
      }

      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
        toResolve.close()
      }

      override fun onServiceLost(info: NsdServiceInfo) {}

      override fun onDiscoveryStarted(serviceType: String) {}

      override fun onDiscoveryStopped(serviceType: String) {}

      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
    }
    nsd.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, listener)
    try {
      withTimeoutOrNull(timeoutMs) {
        // Before Android 14 only one resolve may run at a time.
        for (info in toResolve) {
          val resolved = resolve(info) ?: continue
          found[resolved.serviceName] = describe(resolved)
        }
      }
    } finally {
      runCatching { nsd.stopServiceDiscovery(listener) }
      toResolve.close()
    }
    return found.values.toList()
  }

  private suspend fun resolve(info: NsdServiceInfo): NsdServiceInfo? =
    withTimeoutOrNull(RESOLVE_TIMEOUT_MS) {
      suspendCancellableCoroutine { continuation ->
        @Suppress("DEPRECATION")
        nsd.resolveService(
          info,
          object : NsdManager.ResolveListener {
            override fun onServiceResolved(resolved: NsdServiceInfo) {
              if (continuation.isActive) continuation.resume(resolved)
            }

            override fun onResolveFailed(failed: NsdServiceInfo, errorCode: Int) {
              if (continuation.isActive) continuation.resume(null)
            }
          },
        )
      }
    }

  private fun describe(info: NsdServiceInfo): Map<String, Any> =
    mapOf(
      // Some Android versions keep DNS escapes in names ("Kedai\032hub").
      "name" to info.serviceName.replace("\\032", " "),
      "addresses" to addressesOf(info).filterIsInstance<Inet4Address>().mapNotNull { it.hostAddress },
      "port" to info.port,
      "txt" to info.attributes.mapValues { (_, value) -> value?.toString(Charsets.UTF_8) ?: "" },
    )

  private fun addressesOf(info: NsdServiceInfo): List<InetAddress> =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      info.hostAddresses
    } else {
      @Suppress("DEPRECATION")
      listOfNotNull(info.host)
    }
}
