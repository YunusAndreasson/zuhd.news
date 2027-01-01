/** A story map's size in pixels. */
export const MAP = [1400, 800] as const
export const mapWidths = [420, 840, MAP[0]]
export const cardWidths = [140, 280, 420, 700, MAP[0]]
/** The equal-area world map. */
export const WORLD = [1300, 640] as const

// The newsroom supplies 240 and 720. Fill the gaps for thumbnails, phones and high-DPI screens.
export const photoWidths = [128, 400, 1200]
