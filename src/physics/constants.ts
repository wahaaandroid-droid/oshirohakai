/** Float layout per rigid body: px, py, pz, qx, qy, qz, qw */
export const FLOATS_PER_BODY = 7

export const STONE_HALF = 0.25
export const GAP = 0.02
export const STEP = STONE_HALF * 2 + GAP

export const STONE_GRID_X = 6
export const STONE_GRID_Z = 6
export const STONE_LAYERS = 10
export const STONE_COUNT = STONE_GRID_X * STONE_GRID_Z * STONE_LAYERS

export const PLANK_HALF_X = STEP * STONE_GRID_X * 0.45

export const WOOD_COUNT = 8
export const TNT_COUNT = 4

export const CROWN_INDEX = STONE_COUNT + WOOD_COUNT + TNT_COUNT
export const BALL_INDEX = CROWN_INDEX + 1

export const BODY_COUNT = BALL_INDEX + 1

export const TRANSFORM_BUFFER_LENGTH = BODY_COUNT * FLOATS_PER_BODY

export const CLEAR_HEIGHT_Y = 0.85

export const LAUNCH_POINT = { x: 0, y: 1.65, z: 9.25 } as const
