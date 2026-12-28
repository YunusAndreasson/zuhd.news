// Crash reporting starts before Router evaluates the screens (`lib/sentry.ts`).
import './lib/sentry';
import './lib/news-widget-task';
// A task has to be defined while the bundle loads. The screens come later, and
// when the system wakes a closed app they never come at all.
import './lib/background-fetch';
import 'expo-router/entry';
