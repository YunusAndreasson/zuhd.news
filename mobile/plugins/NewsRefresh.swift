
// Appended to the generated LatestNews provider by with-news-widgets.js.
// Decode only public fields. Local map paths belong exclusively to the app.
private struct PublishedNews: Codable, Sendable {
  struct Story: Codable, Sendable {
    let title: String
    let summary: String?
    let url: String
    let category: String
    let published: Int64
  }

  let version: Int
  let generated: Int64
  let stories: [String: [Story]]

  static func decode(_ data: Data?) -> Self? {
    let sections = ["latest", "politics", "economy", "science", "tech"]
    guard let data, data.count <= 98304,
          let feed = try? JSONDecoder().decode(Self.self, from: data),
          feed.version == 1, feed.generated > 0,
          feed.generated <= Int64(Date().timeIntervalSince1970 * 1000) + 300000,
          feed.stories.count == sections.count,
          feed.stories["latest"]?.isEmpty == false else { return nil }
    for section in sections {
      guard let rows = feed.stories[section], rows.count <= 6 else { return nil }
      for row in rows {
        guard !row.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              sections.dropFirst().contains(row.category),
              section == "latest" || row.category == section,
              row.url.range(of: #"^zuhd-news:///a/[A-Za-z0-9][A-Za-z0-9-]*\z"#,
                            options: .regularExpression) != nil else { return nil }
      }
    }
    return feed
  }
}

private actor NewsDownload {
  static let shared = NewsDownload()
  private var pending: Task<PublishedNews?, Never>?

  func fetch() async -> PublishedNews? {
    if let pending { return await pending.value }
    let task = Task<PublishedNews?, Never> {
      let url = URL(string: "https://zuhd-news.pages.dev/api/widget-news.json")!
      let config = URLSessionConfiguration.ephemeral
      config.timeoutIntervalForResource = 7
      config.httpShouldSetCookies = false
      let session = URLSession(configuration: config)
      defer { session.finishTasksAndInvalidate() }
      guard let (data, response) = try? await session.data(from: url),
            response.url == url, (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
      return PublishedNews.decode(data)
    }
    pending = task
    defer { pending = nil }
    return await task.value
  }
}

private extension LatestNewsTimelineProvider {
  func newsProps(_ configuration: LatestNewsConfigurationAppIntent,
                 download: PublishedNews? = nil) -> [String: Any] {
    var props = parseTimeline(configuration: configuration).first?.props ?? [:]
    let stamp = (props["generated"] as? NSNumber)?.int64Value ?? 0
    let defaults = UserDefaults(suiteName: WidgetsStorage.appGroupIdentifier)
    let key = "zuhd.latest-news"
    var saved = PublishedNews.decode(defaults?.data(forKey: key))
    if let download, download.generated > (saved?.generated ?? 0),
       let data = try? JSONEncoder().encode(download) {
      defaults?.set(data, forKey: key)
      saved = download
    }
    if let saved, saved.generated > stamp,
       let data = try? JSONEncoder().encode(saved),
       let fresh = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
      props = fresh
    }
    if let download, download.generated >= stamp {
      props["offline"] = false
      props["error"] = false
    }
    return props
  }

  func newsTimeline(_ configuration: LatestNewsConfigurationAppIntent) async -> Timeline<LatestNewsTimelineEntry> {
    let defaults = UserDefaults(suiteName: WidgetsStorage.appGroupIdentifier)
    let epoch = defaults?.string(forKey: "zuhd.latest-news.epoch")
    let download = await NewsDownload.shared.fetch()
    // Re-read the app timeline after the await in case a foreground write won.
    let current = epoch == defaults?.string(forKey: "zuhd.latest-news.epoch")
    var props = newsProps(configuration, download: current ? download : nil)
    if download == nil && current { props["error"] = true }
    let now = Date()
    // Keep advancing the displayed age even if WidgetKit defers the next fetch.
    let entries = [0, 15, 30, 45, 60, 120, 180, 240, 300, 360, 420, 480, 720, 1440, 2880].map { minutes in
      LatestNewsTimelineEntry(date: now.addingTimeInterval(Double(minutes * 60)), name: "LatestNews",
                              props: props, entryIndex: nil, configuration: configuration)
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60)))
  }
}
