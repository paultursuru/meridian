import type { initAutocomplete } from '../lib/autocomplete.js';

export const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const input = (id: string) => el<HTMLInputElement>(id);
export const button = (id: string) => el<HTMLButtonElement>(id);

// via: the stop on the way, optional where the two ends are not.
export type Role = 'start' | 'end' | 'via';
export type Autocomplete = ReturnType<typeof initAutocomplete>;
export type Place = Parameters<Autocomplete['setPlace']>[0];
