import React from 'react';
import { ComponentPaletteRail } from './ComponentPaletteRail';

/**
 * Legacy export wrapper delegating to the slim Layer 1 ComponentPaletteRail.
 * Keeps existing SSR component unit tests compatible while removing the heavy bottom tray.
 */
export function WeaponTray(props) {
  return <ComponentPaletteRail {...props} defaultExpandedAll />;
}
