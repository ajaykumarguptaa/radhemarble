// Renders the illustrative material swatches used by the demo catalogue.
// Usage: node tools/render-swatches.mjs   (needs Google Chrome)
import { writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
const FRAG = `precision highp float; uniform vec2 R; uniform float S; uniform int K; uniform vec3 A,B,C; uniform vec2 G; uniform float V;
float h(vec2 p){p=fract(p*vec2(123.34,456.21)+S*.137);p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 h2(vec2 p){return vec2(h(p),h(p+17.7));}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<7;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
float vein(vec2 p,float w){vec2 q=vec2(fbm(p+S),fbm(p+vec2(5.2,1.3)+S));float r=abs(fbm(p*.9+2.2*q)-.5)*2.;return pow(1.-smoothstep(0.,w,r),2.2);}
vec3 stone(vec2 u){vec3 c=A;
 if(K==0){float cl=fbm(u*1.3+fbm(u*2.)*1.4);c=mix(A,B,cl*.42);vec2 d=mat2(.8,.6,-.6,.8)*u*vec2(1.,.42);float v=vein(d*1.5,.085)*.85+vein(d*3.1+7.,.05)*.35;v*=smoothstep(.25,.65,fbm(u*1.1+9.));c=mix(c,C,clamp(v*V,0.,.92));}
 else if(K==1){c=mix(A,B,fbm(u*3.)*.6);for(int i=0;i<3;i++){float s=26.*pow(1.9,float(i));vec2 g=floor(u*s),f=fract(u*s);float m=1.;vec2 id;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(x,y);float e=length(o+h2(g+o)-f);if(e<m){m=e;id=g+o;}}float t=h(id+float(i)*9.);vec3 k=t<.4?C:(t<.7?B:A);c=mix(c,k,(1.-smoothstep(.25,.55,m))*(.8-.18*float(i)));}}
 else if(K==2){float b=fbm(vec2(u.x*.55,u.y*5.)+fbm(u*1.6)*.7);c=mix(A,B,smoothstep(.25,.75,b));c=mix(c,C,.35*pow(1.-abs(fbm(vec2(u.x*.8,u.y*11.))-.5)*2.,7.));float p=n(vec2(u.x*16.,u.y*70.));c=mix(c,C*.72,smoothstep(.83,.9,p)*.5);}
 else if(K==3){c=mix(A,A*.97,n(u*60.));for(int i=0;i<2;i++){float s=i==0?8.:17.;vec2 q=u*s+.25*vec2(n(u*s*2.),n(u*s*2.+8.));vec2 g=floor(q),f=fract(q);float m=2.,m2=2.;vec2 id;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(x,y);float e=length(o+.15+.7*h2(g+o)-f);if(e<m){m2=m;m=e;id=g+o;}else if(e<m2)m2=e;}float t=h(id+3.);if(t>.3)c=mix(c,t<.55?B:(t<.8?C:mix(B,C,.5)*1.12),smoothstep(.12,.17,m2-m)*(1.-smoothstep(.34,.38,m)));}}
 else if(K==4){float f=fbm(u*1.6+S);c=mix(A,B,smoothstep(.2,.8,f));c+=(n(u*240.)-.5)*.035;c=mix(c,C,.22*vein(u*1.1,.05));}
 else {vec2 w=vec2(u.x*.7,u.y*9.);float g=fbm(w+fbm(vec2(u.x*1.2,u.y*2.5))*1.9);c=mix(A,B,smoothstep(.25,.75,g));c=mix(c,C,.35*pow(n(vec2(u.x*5.,u.y*120.)),2.));}
 return c;}
void main(){vec2 u=gl_FragCoord.xy/R.y;vec3 c;
 if(G.x>0.){vec2 q=u*G;float row=floor(q.y);if(K>=5)q.x+=h(vec2(row,2.))*1.;else if(G.y>G.x*1.5)q.x+=.5*mod(row,2.);vec2 id=floor(q),f=fract(q);vec2 e=min(f,1.-f)/G;float d=min(e.x,e.y);
  c=stone(u*(K>=5?1.:.9)+h2(id)*9.);c*=.95+.1*h(id+4.);float gr=smoothstep(.0016,.0032,d);c=mix(mix(A,B,.7)*.72,c,gr);if(K==4)c+=.05*(1.-smoothstep(.003,.012,min(f.y/G.y,f.x/G.x)))*gr;}
 else c=stone(u);
 c+=(h(gl_FragCoord.xy)-.5)*.012;gl_FragColor=vec4(c,1.);}`
const hex = (s) => [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255)
// name: [kind, base, second, accent, seed, grid, vein strength, slab?]
const S = {
  statuario: [0, 'f3f1ed', 'd3d2cf', '77777a', 3, 0, 1], calacatta: [0, 'f5f1ea', 'dcd3c5', 'a98752', 11, 0, 1.1], marquina: [0, '1b1b1d', '2b2b2e', 'e4e0d8', 23, 0, .9], verde: [0, '24433a', '16302a', 'b9cdbf', 31, 0, .75], botticino: [0, 'dfcfb8', 'cbb696', '9c7a55', 44, 0, .6],
  travertine: [2, 'dccbb0', 'c4ab87', 'a4855f', 6], blackgalaxy: [1, '1a1a1c', '2a2a2d', '8a7455', 7], whitegranite: [1, 'dad8d3', 'b3b0aa', '4a4846', 13], tanbrown: [1, '3a2b26', '6a4537', '1d1716', 17], sandstone: [2, 'c79f78', 'a97b55', 'e0c39e', 29],
  'tile-statuario': [0, 'f2f0ec', 'd8d6d2', '86868a', 8, [1.5, 1.5], .9], 'tile-concrete': [4, 'b9b5ae', '9b9790', 'd2cec6', 5, [2, 2]], 'tile-terrazzo': [3, 'ebe6dc', 'a66b50', '55605c', 9, [1.5, 1.5]], 'tile-oak': [5, 'c49e74', '96704a', '6d4d31', 12, [1.1, 6]], 'tile-walnut': [5, '7d5a40', '523825', '382619', 19, [1.1, 6]],
  'tile-zellige': [4, 'dfe3dc', 'aebdb2', 'f6f7f3', 21, [6, 6]], 'tile-terracotta': [4, 'b9714f', '96543a', 'd39573', 26, [4, 4]], 'tile-subway': [4, 'f2efe8', 'e2ddd2', 'ffffff', 33, [4, 9]], 'tile-forest': [4, '3e5a4c', '284237', '6d8d7b', 37, [4, 9]], 'tile-slate': [4, '55585a', '3a3d40', '7e8386', 41, [2, 2]],
}
for (const [k, n] of [['statuario', 4], ['calacatta', 3], ['marquina', 3], ['verde', 2], ['blackgalaxy', 2], ['whitegranite', 3]]) for (let i = 1; i <= n; i++) S[`slab-${k}-${i}`] = [...S[k].slice(0, 4), S[k][4] + i * 7.3, 0, S[k][6] ?? 1, true]
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const p = await b.newPage()
for (const [name, [K, A, B, C, seed, G, V = 1, slab]] of Object.entries(S)) {
  const url = await p.evaluate(({ FRAG, K, A, B, C, seed, G, V, w, h }) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('webgl', { preserveDrawingBuffer: true })
    const P = g.createProgram(); for (const [t, s] of [[g.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0,1);}'], [g.FRAGMENT_SHADER, FRAG]]) { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(x)); g.attachShader(P, x) }
    g.linkProgram(P); g.useProgram(P); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.bindAttribLocation(P, 0, 'p'); g.vertexAttribPointer(g.getAttribLocation(P, 'p'), 2, g.FLOAT, false, 0, 0)
    const u = (n) => g.getUniformLocation(P, n); g.uniform2f(u('R'), w, h); g.uniform1f(u('S'), seed); g.uniform1i(u('K'), K); g.uniform3fv(u('A'), A); g.uniform3fv(u('B'), B); g.uniform3fv(u('C'), C); g.uniform2fv(u('G'), G || [0, 0]); g.uniform1f(u('V'), V)
    g.viewport(0, 0, w, h); g.drawArrays(g.TRIANGLES, 0, 3); return c.toDataURL('image/webp', 0.8)
  }, { FRAG, K, A: hex(A), B: hex(B), C: hex(C), seed, G, V, w: slab ? 1200 : 1000, h: slab ? 750 : 1000 })
  writeFileSync(new URL(`../apps/web/public/demo/${name}.webp`, import.meta.url), Buffer.from(url.split(',')[1], 'base64'))
}
await b.close()
