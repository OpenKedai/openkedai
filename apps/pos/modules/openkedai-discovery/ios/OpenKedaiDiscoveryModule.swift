import ExpoModulesCore
import Foundation
import Network

/// mDNS browsing for iOS (M8.5), with Network.framework: finds the hub's
/// `_openkedai._tcp` service so the app can follow it to a new address. Needs
/// `NSBonjourServices` and `NSLocalNetworkUsageDescription` in Info.plist.
public class OpenKedaiDiscoveryModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OpenKedaiDiscovery")

    AsyncFunction("browse") { (type: String, timeoutMs: Int, promise: Promise) in
      HubBrowse(type: type, timeoutMs: timeoutMs, promise: promise).start()
    }
  }
}

/// One look around the network: browses for `timeoutMs`, and resolves each
/// service found by connecting to it over IPv4 (which also checks it answers),
/// then reports what it found. Everything runs on `queue`, so no locks.
private final class HubBrowse {
  private let browser: NWBrowser
  private let timeoutMs: Int
  private let promise: Promise
  private let queue = DispatchQueue(label: "org.openkedai.discovery")
  private var resolving: [NWEndpoint: NWConnection] = [:]
  private var found: [NWEndpoint: [String: Any]] = [:]
  private var finished = false
  /// Keeps this object alive until it has answered.
  private var keepAlive: HubBrowse?

  init(type: String, timeoutMs: Int, promise: Promise) {
    self.browser = NWBrowser(for: .bonjourWithTXTRecord(type: type, domain: nil), using: .tcp)
    self.timeoutMs = timeoutMs
    self.promise = promise
  }

  func start() {
    keepAlive = self
    browser.browseResultsChangedHandler = { [self] results, _ in
      for result in results {
        resolve(result)
      }
    }
    browser.stateUpdateHandler = { [self] state in
      // Local network permission refused, or no network: answer with what there is.
      if case .failed = state {
        finish()
      }
    }
    browser.start(queue: queue)
    queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs)) { [self] in
      finish()
    }
  }

  private func resolve(_ result: NWBrowser.Result) {
    guard case let .service(name, _, _, _) = result.endpoint else { return }
    let endpoint = result.endpoint
    guard !finished, resolving[endpoint] == nil, found[endpoint] == nil else { return }
    var txt: [String: String] = [:]
    if case let .bonjour(record) = result.metadata {
      txt = record.dictionary
    }
    let parameters = NWParameters.tcp
    if let ip = parameters.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options {
      // The app uses IPv4 addresses, like the ones the hub hands out itself.
      ip.version = .v4
    }
    let connection = NWConnection(to: endpoint, using: parameters)
    resolving[endpoint] = connection
    connection.stateUpdateHandler = { [self] state in
      switch state {
      case .ready:
        if case let .hostPort(host, port) = connection.currentPath?.remoteEndpoint,
           case let .ipv4(address) = host {
          let ip = [UInt8](address.rawValue).map { String($0) }.joined(separator: ".")
          found[endpoint] = ["name": name, "addresses": [ip], "port": Int(port.rawValue), "txt": txt]
        }
        connection.cancel()
        resolving[endpoint] = nil
      case .failed, .waiting:
        connection.cancel()
        resolving[endpoint] = nil
      default:
        break
      }
    }
    connection.start(queue: queue)
  }

  private func finish() {
    guard !finished else { return }
    finished = true
    browser.cancel()
    for connection in resolving.values {
      connection.cancel()
    }
    resolving.removeAll()
    promise.resolve(Array(found.values))
    keepAlive = nil
  }
}
