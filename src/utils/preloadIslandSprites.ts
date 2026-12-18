const ISLAND_SPRITE_URLS = [
  './assets/wind_island/sprites/keeper_left.png',
  './assets/wind_island/sprites/keeper_right.png',
  './assets/wind_island/sprites/cypress.png',
  './assets/wind_island/sprites/windmill.png',
  './assets/wind_island/sprites/bell_tower.png',
  './assets/wind_island/sprites/clothesline.png',
  './assets/wind_island/sprites/boat_ref2.png',
  './assets/wind_island/sprites/sub_ref2.png',
];

const preloaded = new Set<string>();

/**
 * Idempotently preloads the Ref 4 island 2.5D PNG sprites in the background
 * so entering IslandScene exhibits zero pop-in.
 */
export function preloadIslandSprites(): void {
  if (typeof window === 'undefined') return;
  for (const url of ISLAND_SPRITE_URLS) {
    if (preloaded.has(url)) continue;
    preloaded.add(url);
    const img = new Image();
    img.src = url;
  }
}
