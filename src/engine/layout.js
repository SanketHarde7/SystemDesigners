import { ARCHITECTURE_STAGES, getComponentMeta } from '../constants/architectureSymbols';

export const CARD_WIDTH = 192;
export const CARD_HEIGHT = 116;
export const INGRESS_WIDTH = 136;
export const INGRESS_HEIGHT = 112;
export const MIN_GAP_X = 96;
export const MIN_GAP_Y = 56;

export function getNodeBoundingBox(node) {
  return {
    x1: node.x,
    y1: node.y,
    x2: node.x + CARD_WIDTH,
    y2: node.y + CARD_HEIGHT
  };
}

export function getIngressBoundingBox(ingressPos = { x: 16, y: 185 }) {
  return {
    x1: ingressPos.x,
    y1: ingressPos.y,
    x2: ingressPos.x + INGRESS_WIDTH,
    y2: ingressPos.y + INGRESS_HEIGHT
  };
}

export function boxesOverlap(boxA, boxB, gapX = MIN_GAP_X, gapY = MIN_GAP_Y) {
  return !(
    boxA.x2 + gapX <= boxB.x1 ||
    boxB.x2 + gapX <= boxA.x1 ||
    boxA.y2 + gapY <= boxB.y1 ||
    boxB.y2 + gapY <= boxA.y1
  );
}

/**
 * Finds a collision-free canvas position near the node's architectural stage column (or target center)
 * so deploying new components never stacks or overlaps existing cards or the Users origin card.
 */
export function findNonOverlappingPosition({
  weaponType,
  existingNodes = [],
  ingressPos = { x: 16, y: 185 },
  preferredCenter = null
}) {
  const occupied = [
    getIngressBoundingBox(ingressPos),
    ...existingNodes.map(getNodeBoundingBox)
  ];

  const meta = getComponentMeta(weaponType);
  const stageIdx = ARCHITECTURE_STAGES.findIndex((s) => s.id === meta?.stage);
  const stageX = stageIdx >= 0 ? 245 + stageIdx * 320 : 565;

  // Prefer aligning to an existing sibling or matching stage column near the center Y
  const sameStageNodes = existingNodes.filter(
    (n) => getComponentMeta(n.type)?.stage === meta?.stage
  );
  const baseX =
    sameStageNodes.length > 0
      ? sameStageNodes[0].x
      : preferredCenter
        ? Math.max(245, Math.round(preferredCenter.x - CARD_WIDTH / 2))
        : stageX;
  const baseY =
    sameStageNodes.length > 0
      ? sameStageNodes[0].y + (CARD_HEIGHT + MIN_GAP_Y)
      : preferredCenter
        ? Math.max(115, Math.round(preferredCenter.y - CARD_HEIGHT / 2))
        : 185;

  const colStep = CARD_WIDTH + 96;
  const rowStep = CARD_HEIGHT + 56;

  const isFree = (x, y) => {
    const candidate = { x1: x, y1: y, x2: x + CARD_WIDTH, y2: y + CARD_HEIGHT };
    return !occupied.some((box) => boxesOverlap(candidate, box, MIN_GAP_X - 8, MIN_GAP_Y - 6));
  };

  if (isFree(baseX, baseY)) {
    return { x: Math.round(baseX), y: Math.round(baseY) };
  }

  // Scalable multi-column spiral supporting 30+ cards with zero overlap
  const maxRows = Math.max(8, Math.ceil(existingNodes.length / 4) + 4);
  const maxCols = Math.max(8, Math.ceil(existingNodes.length / 5) + 4);
  for (let radius = 1; radius <= Math.max(maxRows, maxCols); radius++) {
    for (let dc = 0; dc <= radius; dc++) {
      for (const cSign of dc === 0 ? [1] : [1, -1]) {
        const cOff = dc * cSign;
        for (let dr = 0; dr <= radius; dr++) {
          for (const rSign of dr === 0 ? [1] : [1, -1]) {
            const rOff = dr * rSign;
            if (Math.max(dc, dr) !== radius) continue;
            const candX = Math.round(baseX + cOff * colStep);
            const candY = Math.round(baseY + rOff * rowStep);
            if (candX < ingressPos.x + INGRESS_WIDTH + MIN_GAP_X) continue;
            if (candY < 90) continue;
            if (radius <= 2 && candY > 480) continue;
            if (isFree(candX, candY)) {
              return { x: candX, y: candY };
            }
          }
        }
      }
    }
  }

  const maxRight = Math.max(...occupied.map((b) => b.x2), 220);
  return { x: Math.round(maxRight + 64), y: Math.max(95, Math.round(baseY)) };
}

/**
 * Computes clean Left-to-Right stage layout wrapping large clusters into sub-columns
 * so 30+ cards tidy cleanly with zero overlap and compact bounding-box aspect ratio.
 */
export function computeTidyPositions(nodes = [], ingressPos = { x: 16, y: 185 }) {
  const activeStages = ARCHITECTURE_STAGES.filter((st) =>
    nodes.some((n) => getComponentMeta(n.type).stage === st.id)
  );
  const positions = {};
  const CENTER_Y = Math.max(185, ingressPos.y);
  const X_START = ingressPos.x + INGRESS_WIDTH + 96;
  const SUB_COL_STEP = CARD_WIDTH + 64;
  const STAGE_GAP_X = 96;
  const Y_GAP = CARD_HEIGHT + 56;
  const MAX_ROWS_PER_COL = 5;

  let cursorX = X_START;

  activeStages.forEach((st) => {
    const stageNodes = nodes
      .filter((n) => getComponentMeta(n.type).stage === st.id)
      .sort(
        (a, b) =>
          (a.groupId || a.id).localeCompare(b.groupId || b.id, undefined, { numeric: true }) ||
          (a.id || '').localeCompare(b.id || '', undefined, { numeric: true })
      );

    const rowsPerCol = Math.max(1, MAX_ROWS_PER_COL);
    const subCols = Math.max(1, Math.ceil(stageNodes.length / rowsPerCol));
    const visibleRows = Math.min(stageNodes.length, rowsPerCol);
    const totalHeight = (visibleRows - 1) * Y_GAP;
    const startY = Math.max(95, CENTER_Y - totalHeight / 2);

    stageNodes.forEach((n, idx) => {
      const subColIdx = Math.floor(idx / rowsPerCol);
      const rowIdx = idx % rowsPerCol;
      positions[n.id] = {
        x: Math.round(cursorX + subColIdx * SUB_COL_STEP),
        y: Math.round(startY + rowIdx * Y_GAP)
      };
    });

    cursorX += (subCols - 1) * SUB_COL_STEP + CARD_WIDTH + STAGE_GAP_X;
  });

  return positions;
}
