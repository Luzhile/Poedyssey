import * as THREE from 'three';

export const PALETTE = {
  paper: '#FFFFFF',
  mist: '#8BC9F0',
  cobalt: '#1078D8',
  ultramarine: '#093C96',
  abyss: '#041B47',
  abyssLight: '#082F6E',
  vermilion: '#E32414',
  vermilionDark: '#B51C12',
} as const;

export type PaletteToken = keyof typeof PALETTE;

export function makeColor(token: PaletteToken): THREE.Color {
  return new THREE.Color(PALETTE[token]);
}
