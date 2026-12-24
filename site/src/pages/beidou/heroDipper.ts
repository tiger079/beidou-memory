export interface DipperPoint {
  x: number;
  y: number;
}

export const DIPPER_POINTS: DipperPoint[] = [
  { x: 0.62, y: 1.32 },
  { x: 1.02, y: 1.08 },
  { x: 1.38, y: 1.0 },
  { x: 1.82, y: 1.14 },
  { x: 1.98, y: 0.72 },
  { x: 1.62, y: 0.48 },
  { x: 1.42, y: 0.86 },
];

export const DIPPER_LINKS: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 6],
  [6, 3],
];

export const DIPPER_Z = 1.1;

export const MAIN_STAR = { x: 1.16, y: 1.62, z: 1.32 } as const;

export interface ProjectedPoint {
  x: number;
  y: number;
}

export interface ProjectedDipper {
  stars: ProjectedPoint[];
  main: ProjectedPoint;
}

const CAMERA_Z = 6;
const CAMERA_FOV = 50;

export function projectHeroDipper(
  width: number,
  height: number,
): ProjectedDipper {
  const aspect = width / height;
  const halfFov = Math.tan((CAMERA_FOV * Math.PI) / 360);
  const project = (x: number, y: number, z: number): ProjectedPoint => {
    const depth = Math.max(0.1, CAMERA_Z - z);
    const halfHeight = halfFov * depth;
    const halfWidth = halfHeight * aspect;
    return {
      x: width / 2 + (x / halfWidth) * (width / 2),
      y: height / 2 - (y / halfHeight) * (height / 2),
    };
  };
  return {
    stars: DIPPER_POINTS.map((point: DipperPoint) =>
      project(point.x, point.y, DIPPER_Z),
    ),
    main: project(MAIN_STAR.x, MAIN_STAR.y, MAIN_STAR.z),
  };
}
