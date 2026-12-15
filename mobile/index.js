// Crash reporting starts before Router evaluates the screens (`lib/sentry.ts`).
import './lib/sentry';
import './lib/news-widget-task';
import 'expo-router/entry';
