import type { CustomLayerInterface, Map as GLMap } from 'maplibre-gl'

// Fade the basemap only, before routes, pins and text. A CSS mask on the
// finished canvas would cut off Fiji photos and rerasterize during camera moves.
export function edgeFade(map:GLMap):CustomLayerInterface {
  let program:WebGLProgram | null = null
  let bounds:WebGLUniformLocation|null
  function prepare(gl:WebGL2RenderingContext) {
    program = gl.createProgram()!
    function attach(type:number,src:string) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader,'#version 300 es\n'+src)
      gl.compileShader(shader)
      gl.attachShader(program!,shader)
      gl.deleteShader(shader)
    }
    attach(gl.VERTEX_SHADER,`
      void main() {
        vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
      }`)
    attach(gl.FRAGMENT_SHADER,`
      precision highp float;
      uniform vec3 bounds;
      out vec4 color;
      void main() {
        float d = min(gl_FragCoord.x - bounds.x, bounds.y - gl_FragCoord.x);
        color = vec4(0.0,0.0,0.0,1.0 - smoothstep(0.0,bounds.z,d));
      }`)
    gl.linkProgram(program)
    bounds = gl.getUniformLocation(program,'bounds')
  }
  return {
    id:'edge-fade',type:'custom',
    onAdd(_,gl) { prepare(gl) },
    render(gl) {
      if (map.getZoom()>=3.8 || map.getGlobalState().sphere || map.getRenderWorldCopies() ||
          map.getPitch() || Math.abs(map.getBearing())>0.01) return
      const left = map.project([-180,0]).x, right = map.project([180,0]).x
      const width = map.getContainer().clientWidth
      if (!width || (left<=0 && right>=width)) return
      if (!gl.isProgram(program)) prepare(gl)
      gl.useProgram(program)
      const scale = gl.drawingBufferWidth/width
      gl.uniform3f(bounds,left*scale,right*scale,28*scale)
      gl.bindVertexArray(null)
      gl.disable(gl.DEPTH_TEST)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ZERO,gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArrays(gl.TRIANGLES,0,3)
    },
    onRemove(_,gl) { gl.deleteProgram(program) }
  }
}
