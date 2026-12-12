import { CatmullRomCurve3, Vector3 } from 'three'

import { halls, type Hall, type XYZ } from './copy'
export const clamp = (n: number) => Math.min(1, Math.max(0, n))
export const stackedView = (w: number, h: number) => w / h < 0.95 || w < 700 && w < h * 1.2
export function ease(n: number) {
  n = clamp(n)
  return n * n * (3 - 2 * n)
}
export function range(n: number, a: number, b: number) {
  return clamp((n - a) / (b - a))
}

// A single scroll range for both tours. The entrance and junction use the
// same camera until the visitor leaves the central passage.
const entry = 8.2, hold = .68, transit = 5.7, pause = 5.25, travel = 1.8
const first = entry + hold + transit
const count = Math.max(...halls.map(hall => hall.works.length))
const total = first + count * pause + (count - 1) * travel + .35
export const routeScreens = Math.ceil(total) + 1
export const entryButtonStop = entry / total
export const branchStart = (entry + hold) / total
export const hallArrival = first / total
export const choiceEnd = branchStart + (hallArrival-branchStart)*.13
export const entranceTime = (p: number) => p * .282 / entryButtonStop
const entryProgress = (time: number) => time * entryButtonStop / .282
export const entranceMenuStop = entryProgress(.12)
export const hallStart = entryProgress(.18)
export const choiceStart = entryProgress(.253)

export const stations = halls.flatMap(({ id, works }) => works.map((exhibit, i) => {
  const time = first + i * (pause + travel)
  const [x, z] = exhibit.place
  const aim: XYZ = [x, exhibit.base[1] + exhibit.span * .46, z]
  const yaw = Math.atan2(exhibit.eye[0] - x, exhibit.eye[2] - z)
  return { ...exhibit, hall: id, number: i+1, x, z, start: time / total,
    end: (time + pause) / total, camera: exhibit.eye, aim, yaw }
}))

export function stationAt(progress: number, hall: Hall) {
  return stations.findIndex((s,i) => s.hall === hall && (progress <= s.end || stations[i+1]?.hall !== hall))
}

export function exhibitStop(station: typeof stations[number]) {
  // Keep the side handles visible on arrival.
  const local = station.stopAt ?? (station.kind === 'painting' ? .265 : .46)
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
const foyer: XYZ = [0, 1.64, -4.3]
const axis: XYZ = [0, 1.69, -22]
const approach = {
  path: curve([[-17, 2.82, 27.3], [-13, 1.76, 21], [-7.4, 1.54, 16], entrance]),
  look: curve([[-5.8, 4.78, -0.5], [-5.25, 2.72, -0.7], doorway]),
}
const lobby = {
  path: curve([entrance, [0.5, 1.68, 5], [0, 1.64, 0.3], foyer]),
  look: curve([doorway, [0, 1.65, -3], [0, 1.65, -10], axis]),
}

function tour(hall: Hall, waypoints: XYZ[]) {
  const stops = stations.filter(s => s.hall === hall)
  const path = curve([foyer, ...waypoints, stops[0].camera])
  const facing = new Vector3(...stops[0].aim)
  const legs = stops.slice(1).map((station, i) => ({
    from: stops[i].end, to: station.start,
    path: curve([stops[i].camera, station.camera]),
    look: curve([stops[i].aim, station.aim]),
    // Step into the aisle to frame each pair. At the corner the aisle turns
    // south along the bell and the stone fragment.
    sweep: station.sweep ?? (hall === 4 ? [.48,1.64,0] : [-1.2,3.1,0]),
  }))
  return { path, facing, legs }
}

const tours = {
  1: tour(1, [[0,1.63,-16],[-.24,1.63,-21.15],[-2.25,1.61,-23.73],[-4.6,1.59,-24.05],[-8.2,1.54,-24]]),
  4: tour(4, [[0,1.63,-21],[.26,1.64,-26.6],[1.64,1.64,-29.6],[4.35,1.63,-32.5],
    [4.9,1.63,-35.3],[4.98,1.62,-40.26],[6.53,1.6,-43.02]]),
}

export function cameraAt(p: number, eye: Vector3, target: Vector3, hall: Hall) {
  if (p <= branchStart) {
    const outside = p < hallStart
    const leg = outside ? approach : lobby
    const t = ease(outside ? p / entryProgress(.075) : range(p,hallStart,entryButtonStop))
    leg.path.getPointAt(t, eye)
    leg.look.getPointAt(t, target)
    return
  }

  const { path, facing, legs } = tours[hall]
  if (p <= legs[0].from) {
    // Look around the turn slightly before crossing the reveal. Settle onto
    // the first piece instead of aiming at it through the corridor wall.
    const t = ease(range(p,branchStart,hallArrival))
    path.getPointAt(t, eye)
    path.getPointAt(Math.min(1,t+.135),target)
    target.lerp(facing,ease(range(t,.76,1)))
    return
  }
  let leg = legs[0]
  for (const next of legs) if (p >= next.from) leg = next
  const t = ease(range(p,leg.from,leg.to))
  leg.path.getPointAt(t, eye)
  const sweep = Math.sin(Math.PI*t)
  const [dx,dz,lead] = leg.sweep
  leg.look.getPointAt(t+lead*sweep, target)
  eye.x += dx*sweep*sweep
  eye.z += dz*sweep*sweep
  eye.y += .09*sweep
}
