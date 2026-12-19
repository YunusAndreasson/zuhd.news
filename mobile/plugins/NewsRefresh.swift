
// Appended to the generated LatestNews provider by with-news-widgets.js.
// Decode only public fields. Local map paths belong exclusively to the app.
private struct PublishedNews: Codable, Sendable {
  struct Story: Codable, Sendable {
    let title: String
    let summary: String?
    let url: String
    let category: String
    let published: Int64
    let location: String?
    let day: Int?
    let place: [Double]?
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

  // What a layout draws. Optional fields never fail an edition: an unexpected
  // value is dropped. The app bakes a locator globe per place, so a story this
  // extension fetched shows one only when that place has been drawn before.
  var props: [String: Any]? {
    guard let data = try? JSONEncoder().encode(self),
          var props = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let sections = props["stories"] as? [String: [[String: Any]]] else { return nil }
    let directory = WidgetsStorage.appGroupIdentifier
      .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }?
      .appendingPathComponent("ExpoWidgets", isDirectory: true)
    props["stories"] = sections.mapValues { rows in
      rows.map { story -> [String: Any] in
        var row = story
        if let location = row["location"] as? String,
           location.range(of: #"^\p{L}[\p{L} .'’-]{0,31}\z"#, options: .regularExpression) == nil {
          row["location"] = nil
        }
        if let day = row["day"] as? Int, !(2...999).contains(day) { row["day"] = nil }
        if let place = row["place"] as? [Double], place.count == 2,
           abs(place[0]) <= 180, abs(place[1]) <= 90, let directory {
          let longitude = Int((place[0] + 0.5).rounded(.down))
          let latitude = Int((place[1] + 0.5).rounded(.down))
          let file = directory.appendingPathComponent("news-seal-v1-\(longitude)-\(latitude).png")
          if FileManager.default.fileExists(atPath: file.path) { row["art"] = file.absoluteString }
        } else {
          row["place"] = nil
        }
        return row
      }
    }
    return props
  }

  // The gallery shows what the widget is for before the app has an edition.
  // The lines describe the widget: no invented news reaches a preview.
  static func sample(_ now: Date) -> [String: Any] {
    let time = Int64(now.timeIntervalSince1970 * 1000)
    let app = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
    let rows: [[String: Any]] = [
      ["title": "The day’s news at a glance", "category": "science", "published": time - 12 * 60000,
       "summary": "Headlines from every section, refreshed through the day.",
       "url": "zuhd-news:///", "art": app.appendingPathComponent("sample-seal.png").absoluteString],
      ["title": "Follow one section, or all of them", "category": "politics", "published": time - 48 * 60000, "url": "zuhd-news:///"],
      ["title": "Tap a headline to read the story", "category": "economy", "published": time - 2 * 3600000, "url": "zuhd-news:///"],
      ["title": "A globe marks where it happened", "category": "tech", "published": time - 3 * 3600000, "url": "zuhd-news:///"],
      ["title": "In light or dark, at any size", "category": "science", "published": time - 5 * 3600000, "url": "zuhd-news:///"]
    ]
    var stories: [String: Any] = ["latest": rows]
    for section in ["politics", "economy", "science", "tech"] {
      stories[section] = rows.map { row -> [String: Any] in
        var row = row
        row["category"] = section
        return row
      }
    }
    return ["generated": time, "stories": stories]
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
                 download: PublishedNews? = nil, sample: Bool = false) -> [String: Any] {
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
    if let saved, saved.generated > stamp, let fresh = saved.props {
      props = fresh
    }
    if let download, download.generated >= stamp {
      props["offline"] = false
      props["error"] = false
    }
    if sample && props["stories"] == nil { return PublishedNews.sample(Date()) }
    return props
  }

  func newsTimeline(_ configuration: LatestNewsConfigurationAppIntent) async -> Timeline<LatestNewsTimelineEntry> {
    let defaults = UserDefaults(suiteName: WidgetsStorage.appGroupIdentifier)
    let epoch = defaults?.string(forKey: "zuhd.latest-news.epoch")
    let download = await NewsDownload.shared.fetch()
    // Re-read the app timeline after the await in case a foreground write won.
    let current = epoch == defaults?.string(forKey: "zuhd.latest-news.epoch")
    var props = newsProps(configuration, download: current ? download : nil)
    // A failed fetch over a saved edition is not worth a reader's attention.
    if download == nil && current && props["generated"] == nil { props["error"] = true }
    let now = Date()
    // Keep advancing the displayed age even if WidgetKit defers the next fetch.
    var dates = [0, 15, 30, 45, 60, 120, 180, 240, 300, 360, 420, 480, 720, 1440, 2880]
      .map { now.addingTimeInterval(Double($0 * 60)) }
    // A cached edition can cross the eight-hour boundary between age ticks.
    if let stamp = props["generated"] as? NSNumber {
      let stale = Date(timeIntervalSince1970: stamp.doubleValue / 1000 + 8 * 3600)
      if stale > now && !dates.contains(stale) { dates.append(stale) }
    }
    let entries = dates.sorted().map { date in
      LatestNewsTimelineEntry(date: date, name: "LatestNews",
                              props: props, entryIndex: nil, configuration: configuration)
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60)))
  }
}
