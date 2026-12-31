// Three float texels per Gaussian: mean + packed RGB, six covariance terms,
// then opacity. Only the sorted index texture changes when the camera turns.
const splatVertex = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D scene;
uniform vec3 eye, rightAxis, upAxis, forwardAxis;
uniform vec2 size;
uniform float focal, nearPlane;
layout(location=0) in vec2 corner;
uniform highp usampler2D sorted;
uniform int count;
out vec2 at;
out vec4 tint;

void main() {
    gl_Position = vec4(2., 2., 0., 1.);
    int rank = gl_InstanceID * 1024 + (gl_VertexID >> 2);
    if (rank >= count) return;
    int stride = textureSize(scene, 0).x / 3;
    int index = int(texelFetch(sorted, ivec2(rank % stride, rank / stride), 0).r);
    ivec2 start = ivec2((index % stride) * 3, index / stride);
    vec4 mean = texelFetch(scene, start, 0);
    vec3 p = mean.xyz - eye;
    float z = dot(forwardAxis, p);
    if (z < nearPlane) return;

    vec4 a = texelFetch(scene, start + ivec2(1, 0), 0);
    vec4 b = texelFetch(scene, start + ivec2(2, 0), 0);
    mat3 cov = mat3(a.xyz, a.y, a.w, b.x, a.z, b.x, b.y);
    vec2 xy = vec2(dot(p, rightAxis), dot(p, upAxis)) / z;

    // Project the 3-D covariance through the perspective Jacobian.
    vec3 u = (rightAxis - xy.x * forwardAxis) * (focal / z);
    vec3 v = (upAxis - xy.y * forwardAxis) * (focal / z);
    float xx = dot(u, cov * u) + .3;
    float yy = dot(v, cov * v) + .3;
    float off = dot(v, cov * u);
    float mid = .5 * (xx + yy);
    float delta = length(vec2(.5 * (xx - yy), off));
    float theta = delta < 1.e-6 ? 0. : .5 * atan(2. * off, xx - yy);
    vec2 radii = sqrt(max(vec2(.3), mid + vec2(delta, -delta)));
    radii = min(radii, vec2(max(size.x, size.y) * .6));
    vec2 origin = focal * xy;
    if (any(greaterThan(abs(origin), .5 * size + 3. * radii.x))) return;

    vec2 major = vec2(cos(theta), sin(theta));
    at = corner * 3.;
    vec2 offset = mat2(major, vec2(-major.y, major.x)) * (radii * at);
    gl_Position = vec4(2. * (origin + offset) / size, 0., 1.);
    uint rgb = uint(mean.w);
    tint = vec4(vec3(rgb & 255u, (rgb >> 8) & 255u, rgb >> 16) / 255., b.z);
}`

const splatFragment = `#version 300 es
precision highp float;
in vec2 at;
in vec4 tint;
out vec4 color;
void main() {
    float r2 = dot(at, at);
    if (r2 > 9.) discard;
    float alpha = tint.a * exp(-.5 * r2);
    color = vec4(tint.rgb * alpha, alpha);
}`

export function plyLayout(header) {
    const sizes = { char:1, uchar:1, int8:1, uint8:1, short:2, ushort:2, int16:2,
        uint16:2, int:4, uint:4, int32:4, uint32:4, float:4, float32:4, double:8, float64:8 }
    if (!/^ply\r?\nformat binary_little_endian 1\.0\s/.test(header))
        throw Error('Choose a binary little-endian Gaussian PLY.')
    let count = 0, stride = 0
    const offsets = new Map()
    for (const line of header.split('\n')) {
        const [kind, type, name] = line.trim().split(/\s+/)
        if (kind === 'element') {
            if (count) break
            if (type !== 'vertex') throw Error('Export a standard, uncompressed Gaussian PLY.')
            count = Number(name)
        }
        if (count && kind === 'property') {
            if (!Object.hasOwn(sizes, type)) throw Error('Unsupported vertex property.')
            if (type === 'float' || type === 'float32') offsets.set(name, stride)
            stride += sizes[type]
        }
    }
    const fields = ['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2',
        'rot_0','rot_1','rot_2','rot_3']
    if (!fields.every(k => offsets.has(k))) throw Error('This PLY does not contain standard 3D Gaussian splats.')
    return { count, stride, offset: fields.map(k => offsets.get(k)) }
}

function putPoint(data, i, view, start, offsets, widen) {
    const f = k => view.getFloat32(start + (offsets ? offsets[k] : k * 4), true)
    const byte = k => view.getUint8(start + k)
    const alpha = offsets ? 1 / (1 + Math.exp(-f(6))) : byte(27) / 255
    if (!(alpha > .003)) return false
    const dc = k => Math.round(255 * Math.max(0, Math.min(1, .5 + .2820947918 * f(k))))
    const rgb = offsets ? dc(3) + 256 * dc(4) + 65536 * dc(5) : byte(24) + 256 * byte(25) + 65536 * byte(26)
    const px = f(0), py = f(1), pz = f(2)
    const A = offsets ? Math.exp(2*f(7)) : f(3)**2
    const B = offsets ? Math.exp(2*f(8)) : f(4)**2
    const C = offsets ? Math.exp(2*f(9)) : f(5)**2
    let w = offsets ? f(10) : byte(28) - 128, x = offsets ? f(11) : byte(29) - 128
    let y = offsets ? f(12) : byte(30) - 128, z = offsets ? f(13) : byte(31) - 128
    const len = Math.sqrt(w*w + x*x + y*y + z*z)
    if (!(len > 0 && Math.abs(px)+Math.abs(py)+Math.abs(pz)+rgb+len+A+B+C < 1e18)) return false
    w /= len; x /= len; y /= len; z /= len

    // R diag(scale²) Rᵀ. The native .splat format stores linear scales
    // and byte quaternions, while Gaussian PLY uses log scales and floats.
    const a = 1-2*(y*y+z*z), b = 2*(x*y-w*z), c = 2*(x*z+w*y)
    const d = 2*(x*y+w*z), e = 1-2*(x*x+z*z), g = 2*(y*z-w*x)
    const h = 2*(x*z-w*y), j = 2*(y*z+w*x), k = 1-2*(x*x+y*y)
    data[i] = px; data[i+1] = py; data[i+2] = pz; data[i+3] = rgb
    data[i+4] = widen * (a*a*A + b*b*B + c*c*C)
    data[i+5] = widen * (a*d*A + b*e*B + c*g*C)
    data[i+6] = widen * (a*h*A + b*j*B + c*k*C)
    data[i+7] = widen * (d*d*A + e*e*B + g*g*C)
    data[i+8] = widen * (d*h*A + e*j*B + g*k*C)
    data[i+9] = widen * (h*h*A + j*j*B + k*k*C)
    data[i+10] = alpha
    return true
}

// Decode a stream one block at a time. Stratified sampling caps CPU and GPU
// memory without retaining the source file or dropping the end of a scan.
export async function readScene(response, raw, limit, columns, progress = () => {}) {
    const reader = response.body.getReader()
    let layout, data, row = 0, used = 0, sampled = 0, next = 0, ratio = 1, budget
    let tail = new Uint8Array(), tick = performance.now()
    try {
        if (raw) {
            const bytes = Number(response.headers.get('content-length'))
            if (!bytes || response.headers.get('content-encoding'))
                throw Error('Serve .splat files uncompressed with Content-Length.')
            layout = { count: bytes / 32, stride: 32 }
        }
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            const block = tail.length ? new Uint8Array(tail.length + value.length) : value
            if (tail.length) { block.set(tail); block.set(value, tail.length) }
            let pos = 0
            if (!layout) {
                const header = new TextDecoder('latin1').decode(block.subarray(0, 65536))
                const end = /^end_header\r?\n/m.exec(header)
                if (!end) {
                    if (block.length >= 65536) throw Error('Invalid Gaussian PLY header.')
                    tail = block
                    continue
                }
                layout = plyLayout(header)
                pos = end.index + end[0].length
            }
            const { count, stride, offset } = layout
            if (!data) {
                if (!Number.isSafeInteger(count) || count <= 0 || count*stride > 2**31)
                    throw Error('Choose a valid scene under 2 GB.')
                budget = Math.min(count, limit)
                ratio = count / budget
                data = new Float32Array(Math.ceil(budget/columns)*columns*12)
            }
            const view = new DataView(block.buffer, block.byteOffset, block.byteLength)
            const stop = row + Math.min(count - row, Math.floor((block.length - pos)/stride))
            while (sampled < budget && next < stop) {
                if (putPoint(data, used*12, view, pos + (next-row)*stride, offset, Math.min(2.25, ratio))) used++
                next = Math.floor(++sampled * ratio + 1e-8)
            }
            pos += (stop-row) * stride
            row = stop
            if (row === count) break
            tail = block.slice(pos)
            if (performance.now() - tick > 80) {
                progress(Math.floor(100 * row/count))
                await new Promise(resolve => setTimeout(resolve, 0))
                tick = performance.now()
            }
        }
        if (!layout || row !== layout.count) throw Error('Incomplete scene download. Try opening the tour again.')
        if (!used) throw Error('The scan has no visible splats.')
        return { data, used, reduced: layout.count > limit }
    } finally {
        await reader.cancel().catch(() => {})
    }
}

function framing(data, used) {
    const center = []
    let sum = 0
    for (let axis = 0; axis < 3; axis++) {
        const sample = []
        for (let i = 0; i < used; i += Math.max(1, Math.floor(used/4096))) sample.push(data[12*i+axis])
        sample.sort((a,b) => a-b)
        const trim = Math.floor(.025 * sample.length)
        const low = sample[trim], high = sample[sample.length-1-trim]
        center.push((low + high) / 2)
        sum += .25*(high-low)**2
    }
    return { center, radius: Math.sqrt(sum) || Math.sqrt(data[4] + data[7] + data[9]) * 3 || 1 }
}

// Stable, linear-time back-to-front counting sort with reusable buffers.
export function depthSorter({ data, used }, { center, radius }, capacity = used) {
    const bins = new Uint32Array(65536), depth = new Uint16Array(used), order = new Uint32Array(capacity)
    return forward => {
        bins.fill(0)
        const [x,y,z] = forward.map(v => -v*8192/radius)
        const origin = 32768 - x*center[0] - y*center[1] - z*center[2]
        for (let i=0, j=0; i<used; i++, j+=12) {
            const key = origin + data[j]*x + data[j+1]*y + data[j+2]*z
            depth[i] = Math.max(0, Math.min(65535, key))
            bins[depth[i]]++
        }
        let pos = 0
        for (let i=0; i<bins.length; i++) {
            const size = bins[i]
            bins[i] = pos
            pos += size
        }
        for (let i=0; i<used; i++) order[bins[depth[i]]++] = i
        return order
    }
}

function splatRenderer(gl, { data, used }, columns, { center, radius }) {
    const program = gl.createProgram()
    for (const [type, source] of [[gl.VERTEX_SHADER, splatVertex], [gl.FRAGMENT_SHADER, splatFragment]]) {
        const shader = gl.createShader(type)
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
        gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('This device cannot compile the 3D shaders.')
    gl.useProgram(program)
    const loc = key => gl.getUniformLocation(program, key)
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 3*columns, data.length/(12*columns), 0, gl.RGBA, gl.FLOAT, data)
    const rows = Math.ceil(used/columns)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32UI, columns, rows)
    gl.uniform1i(loc('sorted'), 1)
    gl.uniform1i(loc('count'), used)

    // Batch 1,024 quads per instance to avoid a driver call per splat on
    // software renderers. The sorted texture maps the quads to their data.
    const corners = new Int8Array(1024*8)
    const indices = new Uint16Array(1024*6)
    for (let i=0; i<1024; i++) {
        const j = i*4
        corners.set([-1,-1,1,-1,-1,1,1,1], i*8)
        indices.set([j,j+1,j+2,j+2,j+1,j+3], i*6)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.BYTE, false, 0, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(.07, .07, .075, 1)
    if (gl.getError()) throw Error('This device cannot load the scene. Try a smaller scan.')

    const sort = depthSorter({ data, used }, { center, radius }, rows*columns)
    let previous
    return (eye, right, up, forward, focal) => {
        // Back-to-front counting sort. Translating the eye alone cannot change depth order.
        if (!previous || forward.some((v,i) => v !== previous[i])) {
            previous = forward
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, columns, rows, gl.RED_INTEGER, gl.UNSIGNED_INT, sort(forward))
        }
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
        gl.viewport(0,0,w,h)
        gl.uniform2f(loc('size'), w,h)
        gl.uniform1f(loc('focal'), focal)
        gl.uniform1f(loc('nearPlane'), radius * .002)
        gl.uniform3fv(loc('eye'), eye)
        gl.uniform3fv(loc('forwardAxis'), forward)
        gl.uniform3fv(loc('upAxis'), up)
        gl.uniform3fv(loc('rightAxis'), right)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.drawElementsInstanced(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0, Math.ceil(used/1024))
    }
}

/** Opens an interactive scan and returns a synchronous close function. */
export function mountScene(container, url) {
    const controller = new AbortController()
    const { signal } = controller
    let frame = 0, observer, gl
    function node(tag, parent, style, text = '') {
        const el = document.createElement(tag)
        el.style.cssText = style
        el.textContent = text
        parent.append(el)
        return el
    }
    const root = node('div', container, 'position:relative;width:100%;height:100%;overflow:hidden;background:#121213;color:white;font:14px/1.45 system-ui,sans-serif;text-align:center')
    const status = node('div', root, 'position:absolute;inset:0;display:grid;place-items:center;padding:2rem', 'Opening 3D tour…')
    status.setAttribute('role', 'status')
    const canvas = node('canvas', root, 'display:block;width:100%;height:100%;cursor:grab;touch-action:none')
    canvas.tabIndex = 0
    canvas.setAttribute('aria-label', 'Interactive 3D tour. Arrow keys to turn, Shift and arrows to pan, plus and minus to zoom. Home to reset.')

    function fail(error) {
        if (signal.aborted) return
        controller.abort()
        observer?.disconnect()
        cancelAnimationFrame(frame)
        status.textContent = error.message || 'Could not load the 3D tour.'
        root.replaceChildren(status)
        gl?.getExtension('WEBGL_lose_context')?.loseContext()
    }

    async function start() {
        gl = canvas.getContext('webgl2', { antialias:false, alpha:false, depth:false })
        if (!gl) throw Error('The 3D tour needs WebGL 2. Try a browser with hardware acceleration enabled.')
        canvas.addEventListener('webglcontextlost', () => fail(Error('Graphics interrupted. Reopen the tour to try again.')), { signal })
        const response = await fetch(url, { signal })
        if (!response.ok || !response.body) throw Error('Could not download the scan. Check the scene URL.')
        const small = matchMedia('(pointer: coarse)').matches || navigator.deviceMemory <= 4
        const size = gl.getParameter(gl.MAX_TEXTURE_SIZE)
        const columns = Math.min(1024, Math.floor(size/3))
        const budget = Math.min(columns * size, small ? 450000 : 1200000)
        const scene = await readScene(response, /\.splat(?:$|[?#])/i.test(url), budget, columns, n => {
            status.textContent = 'Opening 3D tour · ' + n + '%'
        })
        if (signal.aborted) return
        const bounds = framing(scene.data, scene.used)
        const render = splatRenderer(gl, scene, columns, bounds)
        status.remove()
        const { center, radius } = bounds
        let yaw = 0, pitch = 0, roll = 0, zoom = 1, focus = center.slice(), inside = false
        let right, up, units
        function draw() {
            frame = 0
            const w = canvas.clientWidth, h = canvas.clientHeight
            if (!w || !h) return
            const scale = Math.min(2, window.devicePixelRatio || 1, Math.sqrt((small ? 1200000 : 2400000)/(w*h)))
            const width = Math.round(w*scale), height = Math.round(h*scale)
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width
                canvas.height = height
            }
            const a = Math.cos(yaw), b = Math.sin(yaw), c = Math.cos(pitch), d = Math.sin(pitch)
            const rotate = ([x,y,z]) => [x*Math.cos(roll)-y*Math.sin(roll), x*Math.sin(roll)+y*Math.cos(roll), z]
            right = rotate([a, 0, b])
            up = rotate([-b*d, c, a*d])
            const forward = rotate([b*c, d, -a*c])
            const focal = height * (inside ? .68*zoom : 1.08)
            const distance = inside ? 0 : radius * Math.hypot(1, 2*focal/Math.min(width,height)) / zoom
            units = (inside ? radius : distance) * scale/focal
            const eye = focus.map((v,i) => v - forward[i]*distance)
            render(eye, right, up, forward, focal)
        }
        const refresh = () => { if (!frame) frame = requestAnimationFrame(draw) }
        const turn = (dx,dy) => {
            yaw += (inside ? -1 : 1) * dx * .006
            pitch = Math.max(-1.56, Math.min(1.56, pitch + (inside ? 1 : -1) * dy * .006))
            refresh()
        }
        const pan = (dx,dy) => {
            if (!right) return
            focus = focus.map((v,i) => v + (-dx*right[i] + dy*up[i])*units)
            refresh()
        }
        const magnify = factor => {
            zoom = Math.max(inside ? .55 : .25, Math.min(inside ? 4 : 100, zoom*factor))
            refresh()
        }
        const bar = node('div', root, 'position:absolute;inset:auto 0 0;padding:35px 6px max(12px,env(safe-area-inset-bottom));background:linear-gradient(transparent,#080808df);pointer-events:none')
        const row = node('div', bar, 'display:flex;flex-wrap:wrap;gap:4px;justify-content:center')
        function button(label, title, action) {
            const el = node('button', row, 'all:revert;pointer-events:auto;cursor:pointer;font:500 13px system-ui;color:white;background:#242424ed;border:1px solid #ffffff38;min-width:40px;min-height:40px;border-radius:9px;padding:0 11px', label)
            el.type = 'button'
            el.title = title
            el.setAttribute('aria-label', title)
            el.addEventListener('click', action, { signal })
            return el
        }
        const changeMode = value => {
            inside = value
            mode.textContent = inside ? 'Orbit' : 'Look inside'
            mode.setAttribute('aria-label', inside ? 'Orbit' : 'Look inside')
            focus = center.slice()
            zoom = 1
            refresh()
        }
        const reset = () => {
            yaw = pitch = roll = 0
            changeMode(false)
        }
        const mode = button('Look inside', 'Switch between room and orbit views', () => changeMode(!inside))
        button('−', 'Zoom out', () => magnify(.8)).style.fontSize = '19px'
        button('+', 'Zoom in', () => magnify(1.25)).style.fontSize = '19px'
        button('↻', 'Rotate scene by 90 degrees', () => { roll += Math.PI/2; refresh() }).style.fontSize = '18px'
        button('Reset', 'Reset view', reset)
        const hint = small ? 'Drag to turn · Two fingers to zoom and pan' : 'Drag to turn · Shift + drag to pan · Scroll to zoom'
        node('div', bar, 'font-size:12px;color:#fff;margin-top:8px;text-shadow:0 1px 3px #000', hint + (scene.reduced ? ' · Reduced detail' : ''))

        const pointers = new Map()
        const on = (type, fn) => canvas.addEventListener(type, fn, { signal, passive:false })
        on('contextmenu', e => e.preventDefault())
        on('wheel', e => {
            e.preventDefault()
            magnify(Math.exp(-Math.sign(e.deltaY)*Math.min(.4, Math.abs(e.deltaY)*(e.deltaMode ? .06 : .0016))))
        })
        on('pointerdown', e => {
            canvas.focus({ preventScroll:true })
            canvas.setPointerCapture(e.pointerId)
            pointers.set(e.pointerId, e)
            canvas.style.cursor = 'grabbing'
        })
        on('pointermove', e => {
            const old = pointers.get(e.pointerId)
            if (!old) return
            const dx = e.clientX-old.clientX, dy = e.clientY-old.clientY
            pointers.set(e.pointerId, e)
            if (pointers.size === 2) {
                const other = [...pointers.values()].find(p => p !== e)
                const distance = p => Math.max(1, Math.hypot(p.clientX-other.clientX, p.clientY-other.clientY))
                magnify(distance(e)/distance(old))
                pan(dx/2, dy/2)
            } else if (e.shiftKey || e.buttons & 6) pan(dx,dy)
            else turn(dx,dy)
        })
        on('lostpointercapture', e => {
            pointers.delete(e.pointerId)
            if (!pointers.size) canvas.style.cursor = 'grab'
        })
        on('keydown', e => {
            if (e.ctrlKey || e.altKey || e.metaKey) return
            if (e.key === 'Home') reset()
            else if (['+','='].includes(e.key)) magnify(1.25)
            else if (e.key === '-') magnify(.8)
            else if (e.key.startsWith('Arrow')) {
                const move = e.shiftKey ? pan : turn
                move(e.key === 'ArrowLeft' ? -20 : e.key === 'ArrowRight' ? 20 : 0,
                    e.key === 'ArrowUp' ? -20 : e.key === 'ArrowDown' ? 20 : 0)
            } else return
            e.preventDefault()
        })
        observer = new ResizeObserver(refresh)
        observer.observe(root)
        draw()
    }
    start().catch(fail)
    return () => {
        controller.abort()
        observer?.disconnect()
        cancelAnimationFrame(frame)
        gl?.getExtension('WEBGL_lose_context')?.loseContext()
        root.remove()
    }
}
