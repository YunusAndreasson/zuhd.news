import { File } from 'expo-file-system';
import type { Edition } from '../lib/daily-widget';
import {
  publishWidgetImage,
  removeWidgetImages,
  validWidgetImage,
  widgetImages,
} from '../lib/widget-images';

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
      return [];
    }
  },
  File: class {
    uri: string;
    constructor(_directory: unknown, name: string) {
      this.uri = `file:///cache/${name}`;
    }
    get exists() {
      return mockMetadata.exists;
    }
    get size() {
      return mockMetadata.size;
    }
    info() {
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
jest.mock('expo-widgets', () => ({ widgetsDirectory: 'file:///cache' }));
jest.mock('expo-asset', () => ({}));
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

it('checks the cover and three charts once across ten unchanged refreshes', async () => {
  const assets = await widgetImages(edition);
  expect(Object.keys(assets)).toHaveLength(4);
  expect(mockRead).toHaveBeenCalledTimes(4);
  for (let i = 1; i < 10; i++) expect(await widgetImages(edition)).toEqual(assets);
  expect(mockRead).toHaveBeenCalledTimes(4);
  expect(mockRaster).toHaveBeenCalledTimes(4);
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
