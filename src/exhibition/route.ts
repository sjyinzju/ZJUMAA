import { CatmullRomCurve3, Vector3 } from 'three'

import { exhibits, type XYZ } from './copy'
export const clamp = (n: number) => Math.min(1, Math.max(0, n))
export const stackedView = (w: number, h: number) => w / h < 0.95 || w < 700 && w < h * 1.2
export function ease(n: number) {
  n = clamp(n)
  return n * n * (3 - 2 * n)
}
export function range(n: number, a: number, b: number) {
  return clamp((n - a) / (b - a))
}

// Reserve the same amount of native scroll for each kind of stop as the collection grows.
const travel = 0.92
const duration = (painting: boolean) => painting ? 5.35 : 4.55
const entry = 8.2
const doorHold = 0.65
const total = exhibits.reduce((sum, e, i) => sum + duration(e.kind === 'painting') + (i ? travel : 0), entry) + travel + doorHold
let elapsed = entry
export const stations = exhibits.map((exhibit, i) => {
  if (i) elapsed += travel
  const start = elapsed / total
  elapsed += duration(exhibit.kind === 'painting')
  const [x, z] = exhibit.place
  const aim: XYZ = [x, exhibit.base[1] + exhibit.span * 0.46, z]
  const yaw = Math.atan2(exhibit.eye[0] - x, exhibit.eye[2] - z)
  return { ...exhibit, x, z, start, end: elapsed / total, camera: exhibit.eye, aim, yaw }
})
export const entranceTime = (p: number) => p * 0.282 / stations[0].start
const entryProgress = (time: number) => time * stations[0].start / 0.282
export const entranceMenuStop = entryProgress(0.12)
export const hallStart = entryProgress(0.18)
export const entryButtonStop = entryProgress(.281)
export const routeScreens = Math.ceil(total) + 1
export const quizEntrance = 1 - doorHold / total

export function exhibitStop(station: typeof stations[number]) {
  // Land with the chased band and the open strap in view.
  const local = station.kind === 'painting' ? 0.265 : station.file === 'jue' ? 0.275 : 0.46
  return station.start + (station.end - station.start) * local
}

const curve = (points: XYZ[]) =>
  new CatmullRomCurve3(
    points.map((p) => new Vector3(...p)),
    false,
    'centripetal',
  )
const entrance: XYZ = [-1.8, 1.9, 14]
const doorway: XYZ = [-3.85, 1.75, -0.5]
const lastStation = stations[stations.length - 1]
const legs = [
  {
    from: 0,
    to: entryProgress(0.075),
    path: curve([[-17, 2.82, 27.3], [-13, 1.76, 21], [-7.4, 1.54, 16], entrance]),
    look: curve([[-5.8, 4.78, -0.5], [-5.25, 2.72, -0.7], doorway]),
  },
  {
    from: hallStart,
    to: stations[0].start,
    path: curve([entrance, [0.5, 1.68, 5], [0, 1.64, 0.3], [-0.8, 1.58, -4.2], stations[0].camera]),
    look: curve([doorway, [0, 1.65, -3], [1.4, 1.5, -7], stations[0].aim]),
  },
  ...stations.slice(1).map((station, i) => {
    const previous = stations[i]
    // Pass through the garden crossing before entering the west promenade.
    const via: XYZ[] = station.file === 'stele' ? [[-2.9, 1.59, -31.6]] : []
    return {
      from: previous.end, to: station.start,
      path: curve([previous.camera, ...via, station.camera]),
      look: curve([previous.aim, ...via.map(([x,y,z]): XYZ => [x-2,y,z-2]), station.aim]),
    }
  }),
  {
    from: lastStation.end,
    to: quizEntrance,
    path: curve([lastStation.camera, [-7.9, 1.62, -54.1]]),
    look: curve([lastStation.aim, [-7.91, 1.55, -57.54]]),
  },
]

export function cameraAt(p: number, eye: Vector3, target: Vector3) {
  let leg = legs[0]
  for (const next of legs) if (p >= next.from) leg = next
  const t = ease(range(p, leg.from, leg.to))
  leg.path.getPointAt(t, eye)
  leg.look.getPointAt(t, target)
}
