import { refreshPublishedNews } from '../lib/news-widget-task';

const mockReload = jest.fn();
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('expo-notifications', () => ({
  registerTaskAsync: async () => {},
  BackgroundNotificationTaskResult: { NewData: 0, NoData: 1, Failed: 2 },
}));
jest.mock('../widgets/LatestNews', () => ({ default: { reload: mockReload } }), { virtual: true });

it('requests native reloads for current publication signals only', () => {
  const signal = { kind: 'widget-news', generated: Date.now() };
  for (const data of [
    { dataString: '{' },
    { kind: 'breaking' },
    { ...signal, generated: Date.now() - 86400000 },
    { ...signal, generated: Date.now() + 86400000 },
  ]) {
    expect(refreshPublishedNews({ notification: null, data })).toBe(1);
  }
  expect(mockReload).not.toHaveBeenCalled();
  expect(refreshPublishedNews({ notification: null, data: signal })).toBe(0);
  expect(
    refreshPublishedNews({ notification: null, data: { dataString: JSON.stringify(signal) } }),
  ).toBe(0);
  expect(mockReload).toHaveBeenCalledTimes(2);
});
