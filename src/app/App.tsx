// Top-level screen. Everything else hangs off the map screen.

import { Component } from 'solid-js';
import { MapScreen } from '../map/MapScreen';

export const App: Component = () => {
  return <MapScreen />;
};
