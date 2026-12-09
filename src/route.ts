import { CatmullRomCurve3, Vector3 } from 'three'

type XYZ = [number, number, number]
export const clamp = (n: number) => Math.min(1, Math.max(0, n))
export function ease(n: number) {
  n = clamp(n)
  return n * n * (3 - 2 * n)
}
export function range(n: number, a: number, b: number) {
  return clamp((n - a) / (b - a))
}

export const stations = [
  {
    start: 0.282,
    end: 0.477,
    x: 2.4,
    z: -8,
    base: [0.75, 0.95, 0.65] as XYZ,
    camera: [-0.65, 1.5, -9.4] as XYZ,
    aim: [2.4, 1.11, -8] as XYZ,
  },
  {
    start: 0.56,
    end: 0.748,
    x: -2.2,
    z: -30.5,
    base: [1.1, 0.85, 0.55] as XYZ,
    camera: [0, 1.55, -26.5] as XYZ,
    aim: [-2.2, 1.14, -30.5] as XYZ,
  },
  {
    start: 0.82,
    end: 0.997,
    x: -6,
    z: -50,
    base: [1.55, 0.35, 0.85] as XYZ,
    camera: [-4.7, 1.62, -45.6] as XYZ,
    aim: [-6, 1, -50] as XYZ,
  },
]
const curve = (points: XYZ[]) =>
  new CatmullRomCurve3(
    points.map((p) => new Vector3(...p)),
    false,
    'centripetal',
  )
const entrance: XYZ = [-1.8, 1.9, 14]
const doorway: XYZ = [-3.85, 1.75, -0.5]
const legs = [
  {
    from: 0,
    to: 0.075,
    path: curve([[-14, 3.6, 32.5], [-9, 2.9, 24], [-3.8, 2.15, 17], entrance]),
    look: curve([[-4.6, 4.55, -0.5], [-4.1, 2.9, -0.7], doorway]),
  },
  {
    from: 0.18,
    to: stations[0].start,
    path: curve([entrance, [0.5, 1.68, 5], [0, 1.64, 0.3], [-0.8, 1.58, -4.2], stations[0].camera]),
    look: curve([doorway, [0, 1.65, -3], [1.4, 1.5, -7], stations[0].aim]),
  },
  {
    from: stations[0].end,
    to: stations[1].start,
    path: curve([
      stations[0].camera,
      [-0.75, 1.58, -12],
      [0.05, 1.64, -18],
      [0.3, 1.61, -23],
      stations[1].camera,
    ]),
    look: curve([stations[0].aim, [2.6, 1.4, -13], [0, 1.58, -24], stations[1].aim]),
  },
  {
    from: stations[1].end,
    to: stations[2].start,
    path: curve([
      stations[1].camera,
      [-0.1, 1.59, -30.7],
      [-3.2, 1.62, -32.6],
      [-4.9, 1.62, -36.8],
      stations[2].camera,
    ]),
    look: curve([stations[1].aim, [-3.8, 1.5, -32.4], [-5, 1.57, -37], stations[2].aim]),
  },
]

export function cameraAt(p: number, eye: Vector3, target: Vector3) {
  let leg = legs[0]
  for (const next of legs) if (p >= next.from) leg = next
  const t = ease(range(p, leg.from, leg.to))
  leg.path.getPointAt(t, eye)
  leg.look.getPointAt(t, target)
}
