import ExpoModulesCore
import Foundation
import Network

/// Native printer drivers for iOS. Sunmi printers only exist on Android, so
/// `sunmiAvailable` is always false here.
public class OpenKedaiPrinterModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OpenKedaiPrinter")

    AsyncFunction("sendTcp") { (host: String, port: Int, base64: String, timeoutMs: Int, promise: Promise) in
      guard let data = Data(base64Encoded: base64) else {
        promise.reject("ERR_PRINT_DATA", "The print job is not valid base64")
        return
      }
      guard let nwPort = NWEndpoint.Port(rawValue: UInt16(clamping: port)) else {
        promise.reject("ERR_PRINTER_ADDRESS", "Invalid port \(port)")
        return
      }
      TcpPrintJob(host: host, port: nwPort, data: data, timeoutMs: timeoutMs, promise: promise).start()
    }

    AsyncFunction("sunmiAvailable") { () -> Bool in
      false
    }

    AsyncFunction("sendSunmi") { (_: String, _: Int, promise: Promise) in
      promise.reject("ERR_PRINTER_UNAVAILABLE", "Sunmi printers are only available on Android")
    }
  }
}

/// One connection per job: connect, send everything, close cleanly, and give
/// up after the timeout. Uses Network.framework, which also triggers iOS's
/// local network permission prompt on first use.
private final class TcpPrintJob {
  private let connection: NWConnection
  private let data: Data
  private let timeoutMs: Int
  private let promise: Promise
  private let queue = DispatchQueue(label: "org.openkedai.printer.tcp")
  private var finished = false
  private var sending = false
  private static let chunkBytes = 4096

  init(host: String, port: NWEndpoint.Port, data: Data, timeoutMs: Int, promise: Promise) {
    let tcp = NWProtocolTCP.Options()
    tcp.connectionTimeout = max(1, min(timeoutMs, 3000) / 1000)
    tcp.noDelay = true
    self.connection = NWConnection(host: NWEndpoint.Host(host), port: port, using: NWParameters(tls: nil, tcp: tcp))
    self.data = data
    self.timeoutMs = timeoutMs
    self.promise = promise
  }

  func start() {
    connection.stateUpdateHandler = { [self] state in
      switch state {
      case .ready:
        // `.ready` can repeat (e.g. after a network path change); send only once.
        guard !sending else { return }
        sending = true
        send()
      case .failed(let error):
        finish(error: "Can't reach the printer: \(error.localizedDescription)")
      case .waiting(let error):
        // No route or refused: on a LAN this won't fix itself in time.
        finish(error: "Can't reach the printer: \(error.localizedDescription)")
      default:
        break
      }
    }
    connection.start(queue: queue)
    queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs)) { [self] in
      finish(error: "The printer didn't respond in time")
    }
  }

  /// Sends in small chunks with a short pause, so budget printers' tiny buffers keep up.
  private func send(from offset: Int = 0) {
    let end = min(offset + Self.chunkBytes, data.count)
    let last = end == data.count
    connection.send(content: data.subdata(in: offset..<end), isComplete: last, completion: .contentProcessed { [self] error in
      if let error {
        finish(error: "Printing failed: \(error.localizedDescription)")
      } else if last {
        finish(error: nil)
      } else {
        queue.asyncAfter(deadline: .now() + .milliseconds(10)) { [self] in send(from: end) }
      }
    })
  }

  /// Runs on `queue` only, so `finished` needs no lock.
  private func finish(error: String?) {
    guard !finished else { return }
    finished = true
    connection.cancel()
    if let error {
      promise.reject("ERR_PRINTER_OFFLINE", error)
    } else {
      promise.resolve(nil)
    }
  }
}
