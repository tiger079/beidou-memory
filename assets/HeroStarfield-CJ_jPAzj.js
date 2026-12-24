import{r as j,j as se,_ as le,l as ue,M as Y,D as V,a as K,b as te}from"./index-qxLRg_N7.js";const U=6,ae=50,ce=28e5,u={end:2.6,fadeEnd:.45,convergeStart:.25,convergeEnd:1.45,linkStart:1.15,linkEnd:2.05,igniteStart:1.85,igniteEnd:2.3,flashAt:2.15,flashSpan:.4,camStart:8.4,camMoveStart:.3,camMoveEnd:2.25,yawMax:.52,yawStart:.9,yawEnd:2.45},oe=[{count:78,depthMin:3.2,depthMax:5.2,sizeMin:1.05,sizeMax:1.95,brightness:1},{count:150,depthMin:5.2,depthMax:9.5,sizeMin:.5,sizeMax:1.08,brightness:.76},{count:240,depthMin:9.5,depthMax:16,sizeMin:.24,sizeMax:.58,brightness:.5}];function L(e,o,t){if(o<=e)return t>=o?1:0;const r=Math.min(1,Math.max(0,(t-e)/(o-e)));return r*r*(3-2*r)}function fe(e){let o=e>>>0;return()=>{o=o+1831565813>>>0;let t=o;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296}}function de(e,o){const t=fe(45520),r=oe.reduce((h,P)=>h+P.count,0),a=new Float32Array(r*3),l=new Float32Array(r*3),n=new Float32Array(r*3),s=new Float32Array(r),f=new Float32Array(r),w=new Float32Array(r),d=new Float32Array(r),F=new e.Color(o.fg),B=new e.Color(o.accentSoft),M=new e.Color(o.accent),D=Math.tan(ae*Math.PI/360);let c=0;oe.forEach(h=>{for(let P=0;P<h.count;P+=1){const A=h.depthMin+(h.depthMax-h.depthMin)*t(),I=D*A*1.16,S=I*1.72,y=(t()*2-1)*S,v=(t()*2-1)*I,O=U-A;a[c*3]=y,a[c*3+1]=v,a[c*3+2]=O;const g=1.75+1.35*t(),x=t()*Math.PI*2,C=.35+.85*t();l[c*3]=y*g+Math.cos(x)*.9,l[c*3+1]=v*g+Math.sin(x)*.9,l[c*3+2]=O+C*1.8;const z=t(),_=z<.05?M:z<.17?B:F;n[c*3]=_.r,n[c*3+1]=_.g,n[c*3+2]=_.b,s[c]=h.sizeMin+(h.sizeMax-h.sizeMin)*t(),f[c]=t()*Math.PI*2,w[c]=t()*.36,d[c]=h.brightness*(.76+.24*t()),c+=1}});const m=new e.BufferGeometry;return m.setAttribute("position",new e.BufferAttribute(a,3)),m.setAttribute("aStart",new e.BufferAttribute(l,3)),m.setAttribute("aColor",new e.BufferAttribute(n,3)),m.setAttribute("aSize",new e.BufferAttribute(s,1)),m.setAttribute("aPhase",new e.BufferAttribute(f,1)),m.setAttribute("aDelay",new e.BufferAttribute(w,1)),m.setAttribute("aBrightness",new e.BufferAttribute(d,1)),m}function me(e){return new e.ShaderMaterial({transparent:!0,depthWrite:!1,depthTest:!1,blending:e.AdditiveBlending,uniforms:{uTime:{value:0},uPixelRatio:{value:1},uTwinkle:{value:1},uIntro:{value:0},uConverge:{value:0},uOpacity:{value:1}},vertexShader:`
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uTwinkle;
      uniform float uIntro;
      uniform float uConverge;

      attribute vec3 aColor;
      attribute vec3 aStart;
      attribute float aSize;
      attribute float aPhase;
      attribute float aDelay;
      attribute float aBrightness;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        float local = clamp(
          (uConverge - aDelay) / max(0.0001, 1.0 - aDelay),
          0.0,
          1.0
        );
        float eased = local * local * (3.0 - 2.0 * local);
        vec3 merged = mix(aStart, position, eased);
        vec4 mvPosition = modelViewMatrix * vec4(merged, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float depth = max(0.8, -mvPosition.z);
        gl_PointSize = max(
          1.0,
          aSize * uPixelRatio * (20.0 / depth) * (0.72 + 0.28 * eased)
        );
        float depthShade = 0.34 + 0.66 * smoothstep(17.0, 3.2, depth);
        float twinkleSpeed = 0.55 + aPhase * 0.14;
        float twinkleWave =
          0.62 + 0.38 * sin(uTime * twinkleSpeed + aPhase * 2.3);
        float twinkle = mix(1.0, twinkleWave, uTwinkle);
        vColor = aColor;
        vAlpha = aBrightness * depthShade * twinkle * uIntro * mix(0.22, 1.0, eased);
      }
    `,fragmentShader:`
      uniform float uOpacity;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float distanceToCenter = length(centered);
        if (distanceToCenter > 0.5) discard;
        float core = smoothstep(0.5, 0.0, distanceToCenter);
        float halo = smoothstep(0.5, 0.14, distanceToCenter) * 0.42;
        float alpha = (core * 0.9 + halo) * vAlpha * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `})}function he(e){const o=V.length,t=new Float32Array(o*3),r=new Float32Array(o),a=new Float32Array(o);V.forEach((n,s)=>{t[s*3]=n.x,t[s*3+1]=n.y,t[s*3+2]=K,r[s]=s/(o-1),a[s]=s===3||s===4?4.2:3.4});const l=new e.BufferGeometry;return l.setAttribute("position",new e.BufferAttribute(t,3)),l.setAttribute("aOrder",new e.BufferAttribute(r,1)),l.setAttribute("aSize",new e.BufferAttribute(a,1)),l}function pe(e,o){return new e.ShaderMaterial({transparent:!0,depthWrite:!1,depthTest:!1,blending:e.AdditiveBlending,uniforms:{uPixelRatio:{value:1},uLink:{value:0},uIntro:{value:0},uTime:{value:0},uColor:{value:new e.Color(o)}},vertexShader:`
      uniform float uPixelRatio;
      uniform float uLink;
      uniform float uIntro;
      uniform float uTime;

      attribute float aOrder;
      attribute float aSize;

      varying float vAlpha;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float depth = max(0.8, -mvPosition.z);
        float lit = smoothstep(aOrder - 0.05, aOrder + 0.05, uLink);
        float flutter = 0.9 + 0.1 * sin(uTime * 1.6 + aOrder * 11.0);
        gl_PointSize = max(
          1.0,
          aSize * uPixelRatio * (20.0 / depth) * (0.55 + 0.45 * lit)
        );
        vAlpha = lit * flutter * uIntro;
      }
    `,fragmentShader:`
      uniform vec3 uColor;

      varying float vAlpha;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float d = length(centered);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.03, d);
        float halo = smoothstep(0.5, 0.0, d) * 0.45;
        float alpha = (core * 0.95 + halo) * vAlpha;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `})}function ve(e){const o=te.length,t=new Float32Array(o*6),r=new Float32Array(o*2);te.forEach((l,n)=>{const s=V[l[0]],f=V[l[1]];t[n*6]=s.x,t[n*6+1]=s.y,t[n*6+2]=K,t[n*6+3]=f.x,t[n*6+4]=f.y,t[n*6+5]=K,r[n*2]=n/o,r[n*2+1]=(n+1)/o});const a=new e.BufferGeometry;return a.setAttribute("position",new e.BufferAttribute(t,3)),a.setAttribute("aProgress",new e.BufferAttribute(r,1)),a}function ge(e,o){return new e.ShaderMaterial({transparent:!0,depthWrite:!1,depthTest:!1,blending:e.AdditiveBlending,uniforms:{uLink:{value:0},uIntro:{value:0},uColor:{value:new e.Color(o)}},vertexShader:`
      attribute float aProgress;

      varying float vProgress;

      void main() {
        vProgress = aProgress;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,fragmentShader:`
      uniform float uLink;
      uniform float uIntro;
      uniform vec3 uColor;

      varying float vProgress;

      void main() {
        if (vProgress > uLink) discard;
        float head = smoothstep(uLink - 0.16, uLink, vProgress);
        float alpha = (0.36 + 0.64 * head) * uIntro;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `})}function we(e,o){return new e.ShaderMaterial({transparent:!0,depthWrite:!1,depthTest:!1,blending:e.AdditiveBlending,uniforms:{uPixelRatio:{value:1},uIgnite:{value:0},uFlash:{value:0},uColor:{value:new e.Color(o)}},vertexShader:`
      uniform float uPixelRatio;
      uniform float uIgnite;
      uniform float uFlash;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float depth = max(0.8, -mvPosition.z);
        float scale = 0.45 + 0.55 * uIgnite + 0.9 * uFlash;
        gl_PointSize = max(1.0, 26.0 * uPixelRatio * (20.0 / depth) * scale);
      }
    `,fragmentShader:`
      uniform vec3 uColor;
      uniform float uIgnite;

      void main() {
        vec2 offset = gl_PointCoord - vec2(0.5);
        float d = length(offset);
        if (d > 0.5) discard;
        float halo = smoothstep(0.5, 0.0, d);
        float core = smoothstep(0.18, 0.0, d);
        float rays =
          (max(0.0, 1.0 - abs(offset.y) * 32.0) +
            max(0.0, 1.0 - abs(offset.x) * 32.0)) *
          smoothstep(0.5, 0.06, d);
        float alpha = (core + halo * 0.22 + rays * 0.3) * uIgnite;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `})}function Me(e,o){const t=Math.min(window.devicePixelRatio||1,1.5),r=Math.sqrt(ce/Math.max(e*o,1));return Math.max(.75,Math.min(t,r))}function ye(){const e=getComputedStyle(document.documentElement),o=l=>e.getPropertyValue(l).trim(),t=o("--bd-fg"),r=o("--bd-accent"),a=o("--bd-accent-soft");return!t||!r||!a?null:{fg:t,accent:r,accentSoft:a}}function xe(e,o,t,r){const a=new e.WebGLRenderer({alpha:!0,antialias:!1,powerPreference:"high-performance"}),l=a.domElement;l.className="absolute inset-0 h-full w-full",o.appendChild(l);const n=o.closest('[data-three-active="hero"]')??o;n.dataset.quality="full",n.dataset.fps="0",n.dataset.drawCalls="0";const s=new e.Scene,f=new e.PerspectiveCamera(ae,1,.1,100);f.position.set(0,0,U);const w=de(e,t),d=me(e),F=new e.Points(w,d);F.frustumCulled=!1,s.add(F);const B=he(e),M=pe(e,t.accentSoft),D=new e.Points(B,M);D.frustumCulled=!1,s.add(D);const c=ve(e),m=ge(e,t.accentSoft),h=new e.LineSegments(c,m);h.frustumCulled=!1,s.add(h);const P=new e.BufferGeometry;P.setAttribute("position",new e.BufferAttribute(new Float32Array([Y.x,Y.y,Y.z]),3));const A=we(e,t.accent),I=new e.Points(P,A);I.frustumCulled=!1,s.add(I);const S=new e.Timer;S.connect(document);const y={x:0,y:0},v={x:0,y:0},O=window.matchMedia("(prefers-reduced-motion: reduce)").matches;let g=0,x=!1,C=!1,z=!0,_=!1,J=!1,N=0;const k=[];let R=null,q=null;const Q=()=>{const i=Math.max(1,o.clientWidth||window.innerWidth),p=Math.max(1,o.clientHeight||window.innerHeight);f.aspect=i/p,f.updateProjectionMatrix(),a.setPixelRatio(Me(i,p)),a.setSize(i,p,!1);const b=a.getPixelRatio();d.uniforms.uPixelRatio.value=b,M.uniforms.uPixelRatio.value=b,A.uniforms.uPixelRatio.value=b},$=i=>{i.pointerType!=="touch"&&(y.x=Math.max(-1,Math.min(1,i.clientX/window.innerWidth*2-1)),y.y=Math.max(-1,Math.min(1,i.clientY/window.innerHeight*2-1)))},X=()=>{y.x=0,y.y=0},T=i=>{const p=L(0,u.fadeEnd,i),b=L(u.convergeStart,u.convergeEnd,i),W=L(u.linkStart,u.linkEnd,i),re=L(u.igniteStart,u.igniteEnd,i),ie=Math.max(0,1-Math.abs(i-u.flashAt)/u.flashSpan);d.uniforms.uIntro.value=p,d.uniforms.uConverge.value=b,M.uniforms.uLink.value=W,M.uniforms.uIntro.value=p,m.uniforms.uLink.value=W,m.uniforms.uIntro.value=p,A.uniforms.uIgnite.value=re,A.uniforms.uFlash.value=ie;const ee=u.camStart-(u.camStart-U)*L(u.camMoveStart,u.camMoveEnd,i),Z=u.yawMax*(1-L(u.yawStart,u.yawEnd,i));f.position.set(Math.sin(Z)*ee+v.x*.42,-v.y*.28+Math.sin(Z*.4)*.55,Math.cos(Z)*ee),f.lookAt(0,0,0),f.rotation.z=v.x*.015},ne=()=>{if(C)return;S.update();const i=S.getDelta(),p=Math.min(Math.max(i,0),1/30);g+=Math.min(Math.max(i,0),.5),d.uniforms.uTime.value=g,M.uniforms.uTime.value=g;const b=1-Math.exp(-3.4*p);v.x+=(y.x-v.x)*b,v.y+=(y.y-v.y)*b;const W=Math.min(g,u.end);for(T(W),!J&&g>=u.end&&(J=!0,o.dataset.heroRitual="settled"),a.render(s,f),k.push(g);k.length>0&&g-k[0]>1.2;)k.shift();N+=p,N>=.5&&(N=0,n.dataset.fps=String(Math.round(k.length/1.2)),n.dataset.drawCalls=String(a.info.render.calls)),_||(_=!0,r.current.onReady?.())},G=()=>{if(C)return;const i=z&&!document.hidden;i&&!x?(x=!0,S.reset(),a.setAnimationLoop(ne)):!i&&x&&(x=!1,a.setAnimationLoop(null),X())},H=i=>{i.preventDefault(),!C&&(C=!0,x=!1,a.setAnimationLoop(null),r.current.onFailure?.())},E=()=>{C=!0,x=!1,R?.disconnect(),q?.disconnect(),document.removeEventListener("visibilitychange",G),window.removeEventListener("pointermove",$),document.removeEventListener("mouseleave",X),l.removeEventListener("webglcontextlost",H),a.setAnimationLoop(null),S.dispose(),w.dispose(),d.dispose(),B.dispose(),M.dispose(),c.dispose(),m.dispose(),P.dispose(),A.dispose(),a.dispose(),a.forceContextLoss(),l.remove(),delete o.dataset.heroRitual};return Q(),O?(o.dataset.heroRitual="static",n.dataset.quality="reduced",d.uniforms.uTime.value=0,M.uniforms.uTime.value=0,T(u.end),a.render(s,f),n.dataset.fps="0",n.dataset.drawCalls=String(a.info.render.calls),_=!0,r.current.onReady?.(),E):(o.dataset.heroRitual="running",q=new ResizeObserver(()=>Q()),q.observe(o),R=new IntersectionObserver(i=>{const[p]=i;p&&(z=p.isIntersecting,G())},{threshold:.01}),R.observe(o),document.addEventListener("visibilitychange",G),window.addEventListener("pointermove",$,{passive:!0}),document.addEventListener("mouseleave",X),l.addEventListener("webglcontextlost",H),G(),E)}function Ae({className:e,onReady:o,onFailure:t}){const r=j.useRef(null),a=j.useRef({onReady:o,onFailure:t});return j.useEffect(()=>{a.current={onReady:o,onFailure:t}},[o,t]),j.useEffect(()=>{const l=r.current;if(!l)return;let n=!1,s=null;return(async()=>{try{const w=await le(()=>import("./three.module-Dljb2UHm.js"),[]);if(n)return;const d=ye();if(!d){a.current.onFailure?.();return}s=xe(w,l,d,a)}catch(w){ue.error("Hero starfield 3D failed",w),n||a.current.onFailure?.()}})(),()=>{n=!0,s?.()}},[]),se.jsx("div",{ref:r,"aria-hidden":"true",className:e??"pointer-events-none absolute inset-0 h-full w-full"})}export{Ae as default};
