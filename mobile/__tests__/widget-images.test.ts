import type { NewsStory } from '../lib/news-widget';
import { locatorsAvailable, newsWidgetImages } from '../lib/news-widget-images';
import { File } from 'expo-file-system';
import type { Edition } from '../lib/daily-widget';
import {
  publishWidgetImage,
  removeWidgetImages,
  validWidgetImage,
  widgetImages,
} from '../lib/widget-images';

const mockList = jest.fn(() => []);
const mockInfo = jest.fn();
const mockRead = jest.fn(async () => new Uint8Array([1]));
const mockRaster = jest.fn(async () => ({ dispose: jest.fn() }));
const mockWrite = jest.fn();
const mockMetadata: { exists: boolean; size: number; modificationTime?: number } = {
  exists: true,
  size: 10,
  modificationTime: 123,
};

jest.mock('expo-file-system', () => ({
  Directory: class {
    create() {}
    list() {
      return mockList();
    }
  },
  File: class {
    uri: string;
    constructor(directory: string, name?: string) {
      this.uri = name ? `file:///cache/${name}` : directory;
    }
    get exists() {
      return mockMetadata.exists;
    }
    get size() {
      return mockMetadata.size;
    }
    info() {
      mockInfo();
      return mockMetadata;
    }
    bytes() {
      return mockRead();
    }
    writeSync() {
      mockWrite();
    }
    moveSync() {}
  },
}));
jest.mock('d3-geo', () => ({ geoGraticule10: () => ({}) }));
jest.mock('../components/globe/shared', () => ({ countries: {} }));
jest.mock('expo-widgets', () => ({ widgetsDirectory: 'file:///cache' }));
jest.mock('../components/globe/sprite-bake', () => ({}));
jest.mock('react-native-skia', () => ({
  Skia: {
    Data: { fromBytes: (bytes: Uint8Array) => bytes },
    Image: { MakeFromEncoded: () => ({ makeRasterImage: mockRaster, dispose: jest.fn() }) },
  },
}));

const edition: Edition = {
  edition: '2026-11-23',
  revision: 'edition',
  pending: false,
  close: {
    id: 'mkt:tadawul',
    label: 'Saudi stock index',
    completed: true,
    sessionDate: '2026-11-23',
    value: 100,
    unit: 'index points',
    sourceRevision: 'rev',
    observations: [
      { date: '2026-11-16', value: 95 },
      { date: '2026-11-23', value: 100 },
    ],
  },
};

beforeEach(() => {
  removeWidgetImages();
  Object.assign(mockMetadata, { exists: true, size: 10, modificationTime: 123 });
  jest.clearAllMocks();
});

it('checks the three charts once across ten unchanged refreshes', async () => {
  const assets = await widgetImages(edition);
  expect(Object.keys(assets)).toHaveLength(3);
  expect(mockRead).toHaveBeenCalledTimes(3);
  for (let i = 1; i < 10; i++) expect(await widgetImages(edition)).toEqual(assets);
  expect(mockRead).toHaveBeenCalledTimes(3);
  expect(mockRaster).toHaveBeenCalledTimes(3);
  expect(mockList).toHaveBeenCalledTimes(1);
});

it('rechecks changed, missing, republished and erased images even at the same path', async () => {
  const file = new File('file:///cache', 'chart.png');
  expect(await validWidgetImage(file)).toBe(true);
  mockMetadata.size = 12;
  expect(await validWidgetImage(file)).toBe(true);
  mockMetadata.modificationTime = 124;
  mockRaster.mockRejectedValueOnce(new Error('damaged'));
  expect(await validWidgetImage(file)).toBe(false);
  expect(await validWidgetImage(file)).toBe(true);
  mockMetadata.exists = false;
  expect(await validWidgetImage(file)).toBe(false);
  mockMetadata.exists = true;
  expect(await validWidgetImage(file)).toBe(true);
  publishWidgetImage(file, new Uint8Array([9]));
  expect(await validWidgetImage(file)).toBe(true);
  removeWidgetImages();
  expect(await validWidgetImage(file)).toBe(true);
  expect(mockRead).toHaveBeenCalledTimes(7);
});

it('does not trust an unknown modification time, or read empty and oversized files', async () => {
  const file = new File('file:///cache', 'cover.jpg');
  delete mockMetadata.modificationTime;
  expect(await validWidgetImage(file)).toBe(true);
  expect(await validWidgetImage(file)).toBe(true);
  mockMetadata.size = 0;
  expect(await validWidgetImage(file)).toBe(false);
  mockMetadata.size = 1_048_577;
  expect(await validWidgetImage(file)).toBe(false);
  expect(mockRead).toHaveBeenCalledTimes(2);
});

it('keeps charts when maintenance fails and retries cleanup before the next daily sweep', async () => {
  mockList.mockImplementationOnce(() => {
    throw new Error('directory inaccessible');
  });
  const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    expect(Object.keys(await widgetImages(edition))).toHaveLength(3);
    await widgetImages(edition);
    await widgetImages(edition);
    expect(mockList).toHaveBeenCalledTimes(2);
    now.mockReturnValue(1000 + 86_400_000);
    await widgetImages(edition);
    expect(mockList).toHaveBeenCalledTimes(3);
  } finally {
    now.mockRestore();
  }
});

it('checks one locator per rounded city and detects eviction after publication', async () => {
  const lead: NewsStory = {
    title: 'Lead',
    published: 1,
    category: 'science',
    url: 'app://lead',
    place: [32, 45],
  };
  const duplicate: NewsStory = { ...lead, place: [32.1, 44.9] };
  await newsWidgetImages({ stories: { latest: [lead], science: [duplicate] } });
  expect(lead.art).toBe('file:///cache/news-seal-v1-32-45.png');
  expect(duplicate.art).toBe(lead.art);
  expect(mockInfo).toHaveBeenCalledTimes(1);
  expect(await locatorsAvailable([lead.art, duplicate.art])).toBe(true);
  expect(mockInfo).toHaveBeenCalledTimes(2);
  expect(mockRead).toHaveBeenCalledTimes(1);
  mockMetadata.exists = false;
  expect(await locatorsAvailable([lead.art])).toBe(false);
});
