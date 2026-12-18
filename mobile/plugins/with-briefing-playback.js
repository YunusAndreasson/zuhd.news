const fs = require('node:fs');
const path = require('node:path');
const { withAppDelegate, withFinalizedMod } = require('expo/config-plugins');

const intent = fs.readFileSync(path.join(__dirname, 'BriefingPlayback.swift'), 'utf8');
const entry = 'WidgetsEntryView(entry: entry)';
const interactive = `${entry}
        .overlay(alignment: .bottomTrailing) {
          if #available(iOS 17.0, *),
             entry.props?["playable"] as? Bool == true,
             let address = entry.props?["url"] as? String,
             address.hasPrefix("zuhd-news:///widget/briefing/") {
            BriefingPlayButton(address: address)
          }
        }`;
const button = `
@available(iOS 17.0, *)
private struct BriefingPlayButton: View {
  @Environment(\\.widgetFamily) var family
  let address: String

  var body: some View {
    // The layout leaves this row free: its height and its trailing inset
    // match the footer in widgets/DailyBriefing.ios.tsx.
    if family == .systemSmall || family == .systemMedium || family == .systemLarge {
      Button(intent: PlayZuhdBriefing(address: address)) {
        Image(systemName: "play.circle.fill")
          .font(.system(size: 30))
          .widgetAccentable()
          .frame(maxWidth: .infinity, minHeight: 48, maxHeight: 48, alignment: .trailing)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .padding(.trailing, family == .systemSmall ? 14 : 16)
      .accessibilityLabel("Play daily briefing")
    }
  }
}
`;
module.exports = function withBriefingPlayback(config) {
  config = withAppDelegate(config, mod => {
    if (!mod.modResults.contents.includes('struct PlayZuhdBriefing:')) {
      mod.modResults.contents += intent;
    }
    return mod;
  });
  return withFinalizedMod(config, ['ios', mod => {
    const file = path.join(mod.modRequest.platformProjectRoot, 'ExpoWidgetsTarget', 'DailyBriefing.swift');
    const source = fs.readFileSync(file, 'utf8');
    if (!source.includes(entry)) throw new Error('Review the Expo widget entry before adding playback');
    if (!source.includes('struct PlayZuhdBriefing:')) {
      fs.writeFileSync(file, source.replace(entry, interactive) + button + intent.replace('internal import ExpoWidgets', ''));
    }
    return mod;
  }]);
};
