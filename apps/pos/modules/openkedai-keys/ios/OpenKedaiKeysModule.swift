import ExpoModulesCore
import UIKit

/// Hardware key presses for keyboard barcode scanners (M15 Part 3). While started, a hidden,
/// zero-size view in the key window is the first responder and reports each key press with its
/// time. A focused text field takes first responder away (its keys are its own); when it ends
/// editing, or the app comes back, the view takes it again. Telling a scan from typing is the
/// app's TypeScript.
public class OpenKedaiKeysModule: Module {
  private var sink: KeySinkView?
  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("OpenKedaiKeys")

    Events("onKey")

    Function("start") {
      DispatchQueue.main.async { [weak self] in self?.start() }
    }

    Function("stop") {
      DispatchQueue.main.async { [weak self] in self?.stop() }
    }

    OnDestroy {
      // The module is going away: clean up what it put in the window without needing it.
      let sink = self.sink
      let observers = self.observers
      DispatchQueue.main.async {
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        sink?.removeFromSuperview()
      }
    }
  }

  private func start() {
    if sink == nil {
      let view = KeySinkView(frame: .zero)
      view.onKey = { [weak self] key, at in
        self?.sendEvent("onKey", ["key": key, "at": at])
      }
      sink = view
      let center = NotificationCenter.default
      for name in [
        UITextField.textDidEndEditingNotification,
        UITextView.textDidEndEditingNotification,
        UIApplication.didBecomeActiveNotification,
      ] {
        observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
          // After the field has let go of first responder.
          DispatchQueue.main.async { self?.takeFocus() }
        })
      }
    }
    takeFocus()
  }

  private func stop() {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers.removeAll()
    sink?.resignFirstResponder()
    sink?.removeFromSuperview()
    sink = nil
  }

  /// Puts the view in the key window and makes it first responder, unless something else that
  /// takes text (a focused field) has it.
  private func takeFocus() {
    guard let sink = sink, let window = keyWindow() else { return }
    if sink.window !== window {
      sink.removeFromSuperview()
      window.addSubview(sink)
    }
    if sink.isFirstResponder { return }
    if let current = window.firstResponder(), current is UIKeyInput { return }
    sink.becomeFirstResponder()
  }

  private func keyWindow() -> UIWindow? {
    UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .first { $0.isKeyWindow }
  }
}

/// The hidden first responder. It isn't a text input, so it never brings up the on-screen
/// keyboard, and it is hidden from VoiceOver.
final class KeySinkView: UIView {
  var onKey: ((String, Double) -> Void)?

  override init(frame: CGRect) {
    super.init(frame: frame)
    isHidden = true
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    accessibilityElementsHidden = true
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  override var canBecomeFirstResponder: Bool { true }

  override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    var rest = Set<UIPress>()
    for press in presses {
      if let key = keyOf(press) {
        onKey?(key, press.timestamp * 1000)
      } else {
        rest.insert(press)
      }
    }
    if !rest.isEmpty { super.pressesBegan(rest, with: event) }
  }

  // The ends of presses reported above stay here too; the others go on up the chain.
  override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let rest = presses.filter { keyOf($0) == nil }
    if !rest.isEmpty { super.pressesEnded(rest, with: event) }
  }

  override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let rest = presses.filter { keyOf($0) == nil }
    if !rest.isEmpty { super.pressesCancelled(rest, with: event) }
  }

  /// "Enter", "Tab", or the printable character the keyboard gives (Shift included).
  private func keyOf(_ press: UIPress) -> String? {
    guard let key = press.key else { return nil }
    switch key.keyCode {
    case .keyboardReturnOrEnter, .keypadEnter: return "Enter"
    case .keyboardTab: return "Tab"
    default: break
    }
    if !key.modifierFlags.intersection([.command, .control, .alternate]).isEmpty { return nil }
    let characters = key.characters
    guard characters.count == 1, let scalar = characters.unicodeScalars.first,
          scalar.value >= 0x20, scalar.value != 0x7f else { return nil }
    return characters
  }
}

private extension UIView {
  /// The first responder among this view and its subviews, if any.
  func firstResponder() -> UIResponder? {
    if isFirstResponder { return self }
    for view in subviews {
      if let found = view.firstResponder() { return found }
    }
    return nil
  }
}
