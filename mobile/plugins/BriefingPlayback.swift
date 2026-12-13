
// Included in both targets. WidgetKit runs AudioPlaybackIntent in the app,
// where the same Expo player owns the media session and the resume point.
import AppIntents
import Foundation
internal import ExpoWidgets

@available(iOS 17.0, *)
struct PlayZuhdBriefing: AudioPlaybackIntent {
  static var title: LocalizedStringResource = "Play daily briefing"
  static var isDiscoverable: Bool = false
  @Parameter(title: "Edition") var address: String

  init() {}
  init(address: String) { self.address = address }

  @MainActor
  func perform() async throws -> some IntentResult {
    let request = BriefingRequests.shared
    let token = request.begin()
    defer { request.cancel(token) }
    // The app may still be mounting. Acknowledge one delivery only, and
    // never leave a request on disk to autoplay on an unrelated launch.
    for _ in 0..<32 {
      try Task.checkCancellation()
      guard request.pending(token) else { return .result() }
      WidgetsEvents.shared.sendNotification(type: .userEvent, data: [
        "source": "DailyBriefingPlay", "target": address, "timestamp": token
      ])
      try await Task.sleep(nanoseconds: 250_000_000)
    }
    if request.pending(token) { throw PlaybackError.unavailable }
    return .result()
  }

  enum PlaybackError: LocalizedError {
    case unavailable
    var errorDescription: String? { "Tap the briefing title to open zuhd.news." }
  }
}
