import { WebGLRenderer } from 'three'

const canvas = document.querySelector('canvas')!
const renderer = new WebGLRenderer({ canvas, antialias: true })
renderer.setClearColor(0xeceae4)

function resize() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
  renderer.clear()
}

window.addEventListener('resize', resize)
resize()
