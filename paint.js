import { renderer } from './core.js'

let draw
self.onmessage = ({ data }) => {
  if (data.surface) draw = renderer(data.surface)
  else {
    draw(data)
    self.postMessage('painted')
  }
}
