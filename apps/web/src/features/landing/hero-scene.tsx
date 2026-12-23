'use client';

import type * as ThreeModule from 'three';
import { useEffect, useRef } from 'react';
import { readThemeChoice, subscribeToTheme } from '@/ui/theme';

type Three = typeof ThreeModule;

/**
 * The hero's 3D scene: a laptop that opens, types a solution, runs the hidden
 * tests and gets "Accepted", with cards floating around it. three.js loads
 * only on this page, after the text is on screen. Without WebGL, or for
 * automated browsers, the hero keeps its gradient and text.
 */
export function HeroScene({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || navigator.webdriver) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import('three').then((T) => {
      if (cancelled) return;
      try {
        stop = startScene(T, canvas);
      } catch {
        // No WebGL: the gradient behind the text stays.
      }
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}

const CODE = [
  'def two_sum(nums, target):',
  '    seen = {}',
  '    for i, n in enumerate(nums):',
  '        need = target - n',
  '        if need in seen:',
  '            return [seen[need], i]',
  '        seen[n] = i',
];
const KEYWORDS = new Set(['def', 'for', 'in', 'if', 'return']);
const FUNCTIONS = new Set(['two_sum', 'enumerate']);
const TOTAL = CODE.join('\n').length;
const LOOP = 14;
const SANS = '"Space Grotesk", system-ui, sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, monospace';

type Colours = { a1: string; a2: string; a3: string; light: boolean };

function readColours(): Colours {
  const css = getComputedStyle(document.documentElement);
  return {
    a1: css.getPropertyValue('--accent').trim(),
    a2: css.getPropertyValue('--accent-2').trim(),
    a3: css.getPropertyValue('--accent-3').trim(),
    light: readThemeChoice() === 'light',
  };
}

function roundRect(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function startScene(T: Three, canvas: HTMLCanvasElement): () => void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(32, 1, 0.1, 100);
  let C = readColours();

  // Lights
  const hemi = new T.HemisphereLight(0xffffff, 0x1a1a24, 1.6);
  scene.add(hemi);
  const key = new T.DirectionalLight(0xffffff, 2.6);
  key.position.set(3.5, 7, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
  key.shadow.radius = 8;
  key.shadow.bias = -0.0005;
  scene.add(key);
  const rimA = new T.PointLight(0xffffff, 40, 14, 2);
  rimA.position.set(-4, 2.5, -2.5);
  scene.add(rimA);
  const rimB = new T.PointLight(0xffffff, 32, 14, 2);
  rimB.position.set(4.5, 1.2, -3);
  scene.add(rimB);
  const screenGlow = new T.PointLight(0xffffff, 0, 4, 2);
  screenGlow.position.set(0, 1.1, 1);

  const shape = (w: number, h: number, r: number) => {
    const s = new T.Shape();
    const x = -w / 2;
    const y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  };

  // Laptop
  const laptop = new T.Group();
  scene.add(laptop);
  const metal = new T.MeshStandardMaterial({ color: 0xa4a8b2, metalness: 0.85, roughness: 0.3 });
  const deckMat = new T.MeshStandardMaterial({ color: 0x121217, metalness: 0.3, roughness: 0.55 });
  const baseGeo = new T.ExtrudeGeometry(shape(3.2, 2.2, 0.16), {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 10,
  });
  baseGeo.rotateX(-Math.PI / 2);
  const base = new T.Mesh(baseGeo, metal);
  base.castShadow = base.receiveShadow = true;
  laptop.add(base);
  const deck = new T.Mesh(new T.PlaneGeometry(2.78, 1.02), deckMat);
  deck.rotation.x = -Math.PI / 2;
  deck.position.set(0, 0.092, -0.3);
  laptop.add(deck);
  const keys = new T.InstancedMesh(
    new T.BoxGeometry(0.165, 0.022, 0.15),
    new T.MeshStandardMaterial({ color: 0x1d1d24, metalness: 0.2, roughness: 0.45 }),
    70,
  );
  const m4 = new T.Matrix4();
  for (let r = 0, k = 0; r < 5; r++)
    for (let c = 0; c < 14; c++)
      keys.setMatrixAt(k++, m4.makeTranslation(-1.24 + c * 0.19, 0.1, -0.7 + r * 0.18));
  keys.castShadow = true;
  laptop.add(keys);
  const pad = new T.Mesh(
    new T.PlaneGeometry(1.05, 0.6),
    new T.MeshStandardMaterial({ color: 0x8d919b, metalness: 0.7, roughness: 0.22 }),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, 0.093, 0.6);
  laptop.add(pad);
  const hinge = new T.Group();
  hinge.position.set(0, 0.09, -1.08);
  laptop.add(hinge);
  const lid = new T.Mesh(
    new T.ExtrudeGeometry(shape(3.2, 2.1, 0.16), {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 3,
      curveSegments: 10,
    }),
    metal,
  );
  lid.position.set(0, 1.06, -0.075);
  lid.castShadow = true;
  hinge.add(lid);
  const bezel = new T.Mesh(
    new T.ExtrudeGeometry(shape(3.1, 2.0, 0.12), { depth: 0.002, bevelEnabled: false }),
    new T.MeshStandardMaterial({ color: 0x050507, metalness: 0.2, roughness: 0.15 }),
  );
  bezel.position.set(0, 1.06, -0.012);
  hinge.add(bezel);
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 1280;
  screenCanvas.height = 780;
  const sg = screenCanvas.getContext('2d')!;
  const screenTexture = new T.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = T.SRGBColorSpace;
  screenTexture.anisotropy = 8;
  const screen = new T.Mesh(
    new T.PlaneGeometry(2.9, 1.77),
    new T.MeshBasicMaterial({ map: screenTexture, toneMapped: false }),
  );
  screen.position.set(0, 1.08, -0.008);
  hinge.add(screen);
  hinge.add(screenGlow);

  // The editor on the screen: types, runs and gets Accepted, then repeats.
  const drawScreen = (t: number) => {
    const g = sg;
    const W = 1280;
    const H = 780;
    const s = t % LOOP;
    g.fillStyle = '#0d0e13';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#15161d';
    g.fillRect(0, 0, W, 56);
    ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(30 + i * 26, 28, 8, 0, 7);
      g.fill();
    });
    g.font = `600 22px ${MONO}`;
    g.fillStyle = '#e8e8ee';
    g.fillText('two_sum.py', 120, 36);
    g.fillStyle = C.a1;
    g.fillRect(112, 52, 150, 4);
    g.fillStyle = '#8a8b96';
    g.fillText('Python 3 · CodePlatform', W - 330, 36);
    g.fillStyle = '#111219';
    g.fillRect(0, 56, 360, H - 56);
    g.fillStyle = '#e8e8ee';
    g.font = `700 30px ${SANS}`;
    g.fillText('Two Sum', 28, 110);
    roundRect(g, 28, 128, 70, 28, 14);
    g.fillStyle = 'rgba(52,211,153,.18)';
    g.fill();
    g.fillStyle = '#34d399';
    g.font = `600 16px ${MONO}`;
    g.fillText('Easy', 42, 148);
    [
      'Return the indices of the',
      'two numbers that add up',
      'to target.',
      '',
      'Example',
      'nums = [2, 7, 11, 15]',
      'target = 9  →  [0, 1]',
    ].forEach((line, i) => {
      g.fillStyle = i === 4 ? '#e8e8ee' : '#9a9ba6';
      g.font = i >= 5 ? `18px ${MONO}` : i === 4 ? `700 19px ${SANS}` : `19px ${SANS}`;
      g.fillText(line, 28, 200 + i * 32);
    });

    const typed = Math.floor(Math.min(1, s / 5.2) * TOTAL);
    let left = typed;
    g.font = `500 25px ${MONO}`;
    let cx = 440;
    let cy = 120;
    CODE.forEach((line, li) => {
      const y = 120 + li * 40;
      g.fillStyle = '#4b4c58';
      g.textAlign = 'right';
      g.fillText(String(li + 1), 410, y);
      g.textAlign = 'left';
      if (left < 0) return;
      const visible = line.slice(0, Math.max(0, left));
      left -= line.length + 1;
      let x = 440;
      for (const tok of visible.split(/(\s+|[()[\]{}:,=+-])/)) {
        if (!tok) continue;
        g.fillStyle = KEYWORDS.has(tok)
          ? C.a1
          : FUNCTIONS.has(tok)
            ? C.a2
            : /^[()[\]{}:,=+-]$/.test(tok)
              ? '#8a8b96'
              : '#e6e6ee';
        g.fillText(tok, x, y);
        x += g.measureText(tok).width;
      }
      cx = x;
      cy = y;
    });
    if (s < 5.4 && Math.floor(t * 2.5) % 2 === 0) {
      g.fillStyle = C.a1;
      g.fillRect(cx + 2, cy - 24, 3, 30);
    }

    const py = 440;
    g.fillStyle = '#111219';
    g.fillRect(360, py, W - 360, H - py);
    g.fillStyle = '#1d1e27';
    g.fillRect(360, py, W - 360, 2);
    g.font = `600 20px ${MONO}`;
    g.fillStyle = '#e8e8ee';
    g.fillText('Tests', 392, py + 40);
    if (s > 5.4) {
      if (s < 6.2) {
        g.fillStyle = '#9a9ba6';
        g.fillText(`Running hidden tests${'.'.repeat(1 + (Math.floor(t * 4) % 3))}`, 480, py + 40);
      }
      for (let i = 0; i < 6; i++) {
        const passed = s > 6.2 + i * 0.35;
        const x = 392 + i * 140;
        roundRect(g, x, py + 64, 124, 46, 12);
        g.fillStyle = passed ? 'rgba(52,211,153,.16)' : '#191a22';
        g.fill();
        g.fillStyle = passed ? '#34d399' : '#5a5b66';
        g.font = `600 18px ${MONO}`;
        g.fillText(`${passed ? '✓' : '○'} Test ${i + 1}`, x + 14, py + 94);
      }
    }
    if (s > 8.6 && s < LOOP - 0.4) {
      const k = Math.min(1, (s - 8.6) / 0.35);
      const e = 1 - Math.pow(1 - k, 3);
      g.save();
      g.globalAlpha = e;
      const bx = 392;
      const by = py + 136 + (1 - e) * 30;
      roundRect(g, bx, by, W - 392 - 40, 150, 20);
      const gradient = g.createLinearGradient(bx, 0, W, 0);
      gradient.addColorStop(0, C.a1);
      gradient.addColorStop(1, C.a3);
      g.fillStyle = gradient;
      g.fill();
      g.fillStyle = '#0b0b10';
      g.font = `800 54px ${SANS}`;
      g.fillText('✓ Accepted', bx + 34, by + 72);
      g.font = `600 21px ${MONO}`;
      g.fillText('6 / 6 hidden tests · 42 ms', bx + 36, by + 116);
      g.restore();
    }
    screenTexture.needsUpdate = true;
  };

  // Floating cards
  const panel = (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.clearRect(0, 0, w, h);
    roundRect(g, 6, 6, w - 12, h - 12, 34);
    g.fillStyle = 'rgba(18,19,26,.92)';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255,255,255,.12)';
    g.stroke();
    const gradient = g.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, C.a1);
    gradient.addColorStop(1, C.a3);
    g.fillStyle = gradient;
    roundRect(g, 6, 6, w - 12, 8, 4);
    g.fill();
  };
  const label = (g: CanvasRenderingContext2D, text: string) => {
    g.fillStyle = '#9a9ba6';
    g.font = `500 24px ${MONO}`;
    g.fillText(text, 36, 70);
  };
  type CardDef = {
    pos: [number, number, number];
    w: number;
    wideOnly?: boolean;
    draw: (g: CanvasRenderingContext2D) => void;
  };
  const cardDefs: CardDef[] = [
    {
      pos: [-0.75, 2.6, 1.05],
      w: 1.35,
      draw: (g) => {
        panel(g, 560, 220);
        g.fillStyle = '#34d399';
        g.font = `800 64px ${SANS}`;
        g.fillText('✓', 36, 128);
        g.fillStyle = '#f2f2f6';
        g.font = `700 46px ${SANS}`;
        g.fillText('Accepted', 100, 112);
        g.fillStyle = '#9a9ba6';
        g.font = `500 24px ${MONO}`;
        g.fillText('6/6 hidden tests', 102, 160);
      },
    },
    {
      pos: [1.85, 1.55, 0.6],
      w: 1.2,
      draw: (g) => {
        panel(g, 560, 220);
        label(g, 'Rating');
        g.fillStyle = C.a1;
        g.font = `800 64px ${MONO}`;
        g.fillText('+38', 34, 150);
        g.fillStyle = '#f2f2f6';
        g.font = `700 46px ${MONO}`;
        g.fillText('★ 1,642', 190, 148);
      },
    },
    {
      pos: [-0.55, 0.42, 1.65],
      w: 1.15,
      draw: (g) => {
        panel(g, 560, 220);
        label(g, 'Winter Cup');
        g.fillStyle = '#f2f2f6';
        g.font = `800 72px ${SANS}`;
        g.fillText('#1', 34, 158);
        g.fillStyle = C.a2;
        g.font = `600 26px ${MONO}`;
        g.fillText('▲ 4 places', 150, 150);
      },
    },
    {
      pos: [1.45, 2.85, -0.45],
      w: 1.0,
      wideOnly: true,
      draw: (g) => {
        panel(g, 560, 220);
        label(g, 'Mock test');
        g.fillStyle = '#f2f2f6';
        g.font = `800 70px ${MONO}`;
        const left = 3593 - (Math.floor(performance.now() / 1000) % 3593);
        g.fillText(
          `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`,
          34,
          156,
        );
      },
    },
  ];
  const cards = cardDefs.map((def, i) => {
    const c = document.createElement('canvas');
    c.width = 560;
    c.height = 220;
    const g = c.getContext('2d')!;
    const texture = new T.CanvasTexture(c);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 8;
    def.draw(g);
    const mesh = new T.Mesh(
      new T.PlaneGeometry(def.w, (def.w * 220) / 560),
      new T.MeshBasicMaterial({
        map: texture,
        transparent: true,
        toneMapped: false,
        depthWrite: false,
      }),
    );
    mesh.scale.setScalar(0.001);
    mesh.renderOrder = 2;
    scene.add(mesh);
    return { def, g, texture, mesh, home: new T.Vector3(...def.pos), phase: i * 1.7, second: -1 };
  });
  const redrawCards = () =>
    cards.forEach((card) => {
      card.def.draw(card.g);
      card.texture.needsUpdate = true;
    });

  // Floor shadow, glows and drifting dust
  const floor = new T.Mesh(new T.PlaneGeometry(30, 30), new T.ShadowMaterial({ opacity: 0.45 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  floor.receiveShadow = true;
  scene.add(floor);
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowCanvas.height = 256;
  const glowTexture = new T.CanvasTexture(glowCanvas);
  const glowMat = () =>
    new T.MeshBasicMaterial({
      map: glowTexture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
  const floorGlow = new T.Mesh(new T.PlaneGeometry(9, 6), glowMat());
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.y = -0.01;
  scene.add(floorGlow);
  const halo = new T.Mesh(new T.PlaneGeometry(9, 9), glowMat());
  halo.position.set(0, 1.4, -2.6);
  scene.add(halo);
  const drawGlow = () => {
    const g = glowCanvas.getContext('2d')!;
    g.clearRect(0, 0, 256, 256);
    const gradient = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, C.a1);
    gradient.addColorStop(0.45, `${C.a3}66`);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 256, 256);
    glowTexture.needsUpdate = true;
  };

  const DUST = 900;
  const dustPos = new Float32Array(DUST * 3);
  const dustCol = new Float32Array(DUST * 3);
  const dustSpeed = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    dustPos.set(
      [(Math.random() - 0.5) * 16, Math.random() * 7 - 0.5, (Math.random() - 0.5) * 10 - 2],
      i * 3,
    );
    dustSpeed[i] = 0.002 + Math.random() * 0.006;
  }
  const dustGeo = new T.BufferGeometry();
  dustGeo.setAttribute('position', new T.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('color', new T.BufferAttribute(dustCol, 3));
  const dustMat = new T.PointsMaterial({
    size: 0.035,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  scene.add(new T.Points(dustGeo, dustMat));

  const recolour = () => {
    C = readColours();
    const a1 = new T.Color(C.a1);
    const a2 = new T.Color(C.a2);
    const a3 = new T.Color(C.a3);
    rimA.color.copy(a1);
    rimB.color.copy(a3);
    screenGlow.color.copy(a1);
    drawGlow();
    const blending = C.light ? T.NormalBlending : T.AdditiveBlending;
    for (const m of [floorGlow.material, halo.material, dustMat]) {
      m.blending = blending;
      m.needsUpdate = true;
    }
    floorGlow.material.opacity = C.light ? 0.35 : 1;
    halo.material.opacity = C.light ? 0.25 : 0.55;
    floor.material.opacity = C.light ? 0.22 : 0.45;
    hemi.intensity = C.light ? 2.4 : 1.6;
    renderer.toneMappingExposure = C.light ? 1 : 1.15;
    const palette = [a1, a2, a3, new T.Color(C.light ? '#888888' : '#ffffff')];
    for (let i = 0; i < DUST; i++) {
      const c = palette[i % 4]!;
      dustCol.set([c.r, c.g, c.b], i * 3);
    }
    dustGeo.attributes.color!.needsUpdate = true;
    redrawCards();
  };
  recolour();
  const unsubscribe = subscribeToTheme(recolour);
  void document.fonts?.ready.then(redrawCards);

  // Layout: laptop on the right beside the text, or above it on narrow screens.
  let wide = true;
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    wide = w / h > 1.15;
    if (wide) {
      camera.position.set(0, 2.6, 9.6);
      laptop.position.x = 1.9;
      camera.lookAt(0, 1.05, 0);
    } else {
      camera.position.set(0, 4.4, 19);
      laptop.position.x = 0;
      camera.lookAt(0, -2.05, 0);
    }
    cards.forEach((card) =>
      card.home.set(
        card.def.pos[0] * (wide ? 1 : 1.15) + laptop.position.x,
        card.def.pos[1],
        card.def.pos[2],
      ),
    );
    floorGlow.position.x = halo.position.x = laptop.position.x;
    camera.updateProjectionMatrix();
  };
  resize();
  addEventListener('resize', resize);

  let mx = innerWidth / 2;
  let my = innerHeight / 2;
  const onPointer = (e: PointerEvent) => {
    mx = e.clientX;
    my = e.clientY;
  };
  addEventListener('pointermove', onPointer, { passive: true });

  const start = performance.now();
  let rx = 0;
  let ry = 0;
  let lastFrame = -1;
  let raf = 0;
  const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const p = Math.min(1.2, scrollY / innerHeight);
    if (p > 1.1 || document.hidden) return;
    const t = (now - start) / 1000;
    const open = reduced ? 1 : ease(Math.min(1, Math.max(0, (now - start - 300) / 1700)));
    hinge.rotation.x = 1.57 - (1.57 + 0.3) * open + p * 0.9;
    rx += (mx / innerWidth - 0.5 - rx) * 0.05;
    ry += (my / innerHeight - 0.5 - ry) * 0.05;
    laptop.rotation.y =
      (wide ? -0.42 : -0.18) + rx * 0.45 + p * 0.7 + (reduced ? 0 : Math.sin(t * 0.35) * 0.04);
    laptop.rotation.x = ry * 0.12;
    laptop.position.y = (reduced ? 0 : Math.sin(t * 0.8) * 0.04) + p * 1.1;
    screenGlow.intensity = open * 6;
    cards.forEach((card, i) => {
      const k = reduced ? 1 : Math.min(1, Math.max(0, (now - start - 1200 - i * 220) / 650));
      const pop = k <= 0 ? 0.001 : 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2);
      card.mesh.scale.setScalar(card.def.wideOnly && !wide ? 0.001 : Math.max(0.001, pop));
      const bob = reduced ? 0 : Math.sin(t * 1.1 + card.phase) * 0.09;
      card.mesh.position.set(
        card.home.x + rx * 0.5 * (i % 2 ? 1 : -1),
        card.home.y + bob + p * (1.4 + i * 0.3),
        card.home.z,
      );
      card.mesh.lookAt(
        camera.position.x,
        card.mesh.position.y * 0.6 + camera.position.y * 0.4,
        camera.position.z,
      );
      if (card.def.wideOnly && Math.floor(t) !== card.second) {
        card.second = Math.floor(t);
        card.def.draw(card.g);
        card.texture.needsUpdate = true;
      }
    });
    if (!reduced) {
      for (let i = 0; i < DUST; i++) {
        dustPos[i * 3 + 1]! += dustSpeed[i]!;
        if (dustPos[i * 3 + 1]! > 6.5) dustPos[i * 3 + 1] = -0.5;
      }
      dustGeo.attributes.position!.needsUpdate = true;
    }
    const screenTime = reduced ? 10 : Math.max(0, (now - start - 1200) / 1000);
    if (Math.floor(screenTime * 30) !== lastFrame) {
      lastFrame = Math.floor(screenTime * 30);
      drawScreen(screenTime);
    }
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    unsubscribe();
    removeEventListener('resize', resize);
    removeEventListener('pointermove', onPointer);
    scene.traverse((obj) => {
      const part = obj as Partial<{
        geometry: ThreeModule.BufferGeometry;
        material: ThreeModule.Material | ThreeModule.Material[];
      }>;
      part.geometry?.dispose();
      const mats = part.material ? [part.material].flat() : [];
      for (const m of mats) {
        if ('map' in m && m.map instanceof T.Texture) m.map.dispose();
        m.dispose();
      }
    });
    renderer.dispose();
  };
}
