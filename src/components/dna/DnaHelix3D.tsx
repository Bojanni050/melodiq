"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { categoryGapIndices, type HelixTraitInput } from "@/lib/dna/helix";
import {
  HELIX3D_BEAD_RADIUS,
  HELIX3D_CAMERA_PADDING,
  HELIX3D_FOV,
  HELIX3D_RADIUS,
  HELIX3D_RUNG_RADIUS,
  HELIX3D_STRAND_RADIUS,
  beadAngle,
  beadPosition,
  buildHelix3dLayout,
  fitCameraDistance,
  helix3dStageHeight,
} from "@/lib/dna/helix3d";
import { dnaCategoryColor } from "@/lib/dna/palette";
import { useT } from "@/hooks/useT";
import DnaHelix from "./DnaHelix";

type Props = {
  traits: HelixTraitInput[];
  categoryLabels: Record<string, string>;
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
};

/** Radians per ms: one full turn in about 21 seconds. */
const SPIN_SPEED = 0.0003;
/** How long the helix takes to fold out into the ladder, in ms. */
const UNWIND_MS = 1150;
const ZOOM_MIN = 0.72;
const ZOOM_MAX = 2.6;
/** Gap between the right-hand bead and its pill, in CSS pixels. */
const LABEL_GAP = 14;
const PILL_HEIGHT = 26;
// The floating toolbar sits over the bottom of the canvas, so the label column
// has to stop above it instead of running into the controls.
const TOOLBAR_RESERVE = 74;

// Illustration palette for the 3D stage: a dark teal scene with glassy mint
// beads, following the reference artwork. Not UI chrome, so it stays the same
// in both themes, like the SVG helix.
// ds-allow-hardcode:start
const SCENE = {
  background: 0x060c0b,
  strand: 0x2f8f7c,
  strandEmissive: 0x0d4b40,
  rung: 0xb8d2c7,
  rungEmissive: 0x1f4d44,
  beadShadow: 0x0b2a25,
  keyLight: 0xffffff,
  tealRim: 0x5eead4,
  violetRim: 0xa78bfa,
  glow: "rgba(94,201,164,0.16)",
} as const;
// ds-allow-hardcode:end

type Runtime = {
  setSpin: (on: boolean) => void;
  setUnwind: (on: boolean) => void;
  zoom: (direction: 1 | -1) => void;
  reset: () => void;
};

type ScreenPoint = { x: number; y: number; near: number };

/** A radial halo texture used for the bead glow and the hover highlight. */
function createGlowTexture(THREE: typeof import("three")): import("three").Texture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(255,255,255,0.9)");
    gradient.addColorStop(0.35, "rgba(255,255,255,0.32)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * The DNA helix as a real 3D scene: glossy beads on two glass tubes, lit by an
 * environment map and finished with bloom plus a shallow depth of field.
 *
 * three.js is imported inside the effect, so the library never lands in the
 * main bundle and the page can fall back to the SVG helix while it loads (or
 * entirely, on a phone). The spin is a rotation of the whole group, which keeps
 * the geometry static; only the fold-out animation rebuilds the two strand
 * tubes, and only for the ~1.2 s it runs.
 */
export default function DnaHelix3D({
  traits,
  categoryLabels,
  onSelect,
  selectedKey = null,
}: Props) {
  const t = useT();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const pillRefs = useRef(new Map<string, HTMLDivElement>());
  const screenRef = useRef(new Map<string, ScreenPoint>());
  const runtimeRef = useRef<Runtime | null>(null);

  const [spinning, setSpinning] = useState(true);
  const [unwound, setUnwound] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // The render loop reads these instead of the React state, so hovering or
  // clicking never restarts the effect (and never loses the camera position).
  const hoveredRef = useRef<string | null>(null);
  const selectedRef = useRef<string | null>(selectedKey);
  selectedRef.current = selectedKey;
  const spinningRef = useRef(spinning);
  spinningRef.current = spinning;
  const unwoundRef = useRef(unwound);
  unwoundRef.current = unwound;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const gaps = useMemo(() => categoryGapIndices(traits), [traits]);
  const layout = useMemo(() => buildHelix3dLayout(traits, gaps), [traits, gaps]);
  const nodeByKey = useMemo(
    () => new Map(layout.nodes.map((node) => [node.key, node])),
    [layout]
  );
  const stageHeight = useMemo(
    () => helix3dStageHeight(layout.nodes.length, gaps.length),
    [layout.nodes.length, gaps.length]
  );

  const hoveredNode = hoveredKey ? nodeByKey.get(hoveredKey) ?? null : null;

  const setHover = useCallback((key: string | null) => {
    if (hoveredRef.current === key) return;
    hoveredRef.current = key;
    setHoveredKey(key);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    const canvasHost = canvasHostRef.current;
    if (!host || !canvasHost) return;

    let cancelled = false;
    let cleanup: (() => void) | null = null;

    void (async () => {
      try {
        const [THREE, { EffectComposer }, { RenderPass }, { UnrealBloomPass }, { BokehPass }, { OutputPass }, { RoomEnvironment }] =
          await Promise.all([
            import("three"),
            import("three/examples/jsm/postprocessing/EffectComposer.js"),
            import("three/examples/jsm/postprocessing/RenderPass.js"),
            import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
            import("three/examples/jsm/postprocessing/BokehPass.js"),
            import("three/examples/jsm/postprocessing/OutputPass.js"),
            import("three/examples/jsm/environments/RoomEnvironment.js"),
          ]);
        if (cancelled) return;

        const renderer = new THREE.WebGLRenderer({
          antialias: true,
          powerPreference: "high-performance",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(SCENE.background, 1);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.95;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        canvasHost.appendChild(renderer.domElement);
        renderer.domElement.style.display = "block";
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        renderer.domElement.style.touchAction = "pan-y";

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(SCENE.background);

        const pmrem = new THREE.PMREMGenerator(renderer);
        const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environment = environment;

        const camera = new THREE.PerspectiveCamera(HELIX3D_FOV, 1, 0.1, 200);

        // Lights: the environment does the shaping, one white key adds the
        // specular pop, and two rims separate the front strand from the back.
        const keyLight = new THREE.DirectionalLight(SCENE.keyLight, 1.35);
        keyLight.position.set(3, 6, 8);
        scene.add(keyLight);
        const tealRim = new THREE.PointLight(SCENE.tealRim, 16, 30, 2);
        tealRim.position.set(-4, -2, 5);
        scene.add(tealRim);
        const violetRim = new THREE.PointLight(SCENE.violetRim, 10, 34, 2);
        violetRim.position.set(4, 3, -6);
        scene.add(violetRim);

        // A soft teal pool behind the helix, tone-mapping exempt so it stays a
        // glow instead of a grey wash.
        const glowTexture = createGlowTexture(THREE);
        const backdrop = new THREE.Mesh(
          new THREE.PlaneGeometry(1, 1),
          new THREE.MeshBasicMaterial({
            map: glowTexture,
            color: 0x46a894,
            transparent: true,
            opacity: 0.32,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          })
        );
        backdrop.scale.setScalar(Math.max(10, layout.height * 1.15));
        backdrop.position.set(0, 0, -3.2);
        backdrop.renderOrder = -1;
        scene.add(backdrop);

        const helix = new THREE.Group();
        scene.add(helix);

        const sphere = new THREE.SphereGeometry(HELIX3D_BEAD_RADIUS, 32, 24);
        const beadMaterials = new Map<string, import("three").MeshPhysicalMaterial>();
        const beadMaterial = (category: string) => {
          const cached = beadMaterials.get(category);
          if (cached) return cached;
          const color = new THREE.Color(dnaCategoryColor(category));
          const material = new THREE.MeshPhysicalMaterial({
            color,
            roughness: 0.22,
            metalness: 0.05,
            clearcoat: 1,
            clearcoatRoughness: 0.1,
            emissive: color,
            emissiveIntensity: 0.12,
            envMapIntensity: 1.0,
          });
          beadMaterials.set(category, material);
          return material;
        };
        const haloMaterial = () => {
          const material = new THREE.SpriteMaterial({
            map: glowTexture,
            color: 0x9df3d9,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          });
          return material;
        };

        const strandMaterial = new THREE.MeshPhysicalMaterial({
          color: SCENE.strand,
          emissive: SCENE.strandEmissive,
          emissiveIntensity: 0.2,
          roughness: 0.28,
          metalness: 0.08,
          clearcoat: 1,
          clearcoatRoughness: 0.18,
          envMapIntensity: 0.9,
        });
        const rungMaterial = new THREE.MeshPhysicalMaterial({
          color: 0x86b8a8,
          emissive: SCENE.rungEmissive,
          emissiveIntensity: 0.08,
          roughness: 0.4,
          metalness: 0.04,
          clearcoat: 0.85,
          clearcoatRoughness: 0.3,
          envMapIntensity: 0.4,
        });

        const rungGeometry = new THREE.CylinderGeometry(HELIX3D_RUNG_RADIUS, HELIX3D_RUNG_RADIUS, 1, 14, 1);
        const up = new THREE.Vector3(0, 1, 0);
        const direction = new THREE.Vector3();
        const pointA = new THREE.Vector3();
        const pointB = new THREE.Vector3();

        type Rung = {
          key: string;
          y: number;
          angle: number;
          beadA: import("three").Mesh;
          beadB: import("three").Mesh;
          haloA: import("three").Sprite;
          haloB: import("three").Sprite;
          rung: import("three").Mesh;
        };

        const rungs: Rung[] = layout.nodes.map((node) => {
          const material = beadMaterial(node.category);
          const beadA = new THREE.Mesh(sphere, material);
          const beadB = new THREE.Mesh(sphere, material);
          const haloA = new THREE.Sprite(haloMaterial());
          const haloB = new THREE.Sprite(haloMaterial());
          haloA.scale.setScalar(HELIX3D_BEAD_RADIUS * 5.5);
          haloB.scale.setScalar(HELIX3D_BEAD_RADIUS * 5.5);
          const rung = new THREE.Mesh(rungGeometry, rungMaterial);
          helix.add(beadA, beadB, haloA, haloB, rung);
          return {
            key: node.key,
            y: node.y,
            angle: node.angle,
            beadA,
            beadB,
            haloA,
            haloB,
            rung,
          };
        });

        const strandGeometry = (points: import("three").Vector3[]) => {
          if (points.length < 2) return new THREE.BufferGeometry();
          const curve = new THREE.CatmullRomCurve3(points, false, "catmullrom", 0.4);
          return new THREE.TubeGeometry(
            curve,
            Math.max(24, points.length * 7),
            HELIX3D_STRAND_RADIUS,
            10,
            false
          );
        };

        const strandA = new THREE.Mesh(new THREE.BufferGeometry(), strandMaterial);
        const strandB = new THREE.Mesh(new THREE.BufferGeometry(), strandMaterial);
        helix.add(strandA, strandB);

        const pathA: import("three").Vector3[] = [];
        const pathB: import("three").Vector3[] = [];
        let poseUnwind = 0;
        let poseSpin = 0;

        /** Lays every rung and both strands out for one unwind pose. */
        const applyPose = (unwind: number, spin: number) => {
          poseUnwind = unwind;
          poseSpin = spin;
          pathA.length = 0;
          pathB.length = 0;
          for (const rung of rungs) {
            const angle = beadAngle(rung, spin, unwind);
            const a = beadPosition(angle, HELIX3D_RADIUS, rung.y);
            const b = beadPosition(angle + Math.PI, HELIX3D_RADIUS, rung.y);
            rung.beadA.position.set(a.x, a.y, a.z);
            rung.beadB.position.set(b.x, b.y, b.z);
            rung.haloA.position.set(a.x, a.y, a.z);
            rung.haloB.position.set(b.x, b.y, b.z);
            rung.rung.position.set((a.x + b.x) / 2, rung.y, (a.z + b.z) / 2);
            direction.set(b.x - a.x, 0, b.z - a.z);
            const length = direction.length() || 0.0001;
            rung.rung.quaternion.setFromUnitVectors(up, direction.normalize());
            rung.rung.scale.set(1, length, 1);
            pathA.push(pointA.set(a.x, a.y, a.z).clone());
            pathB.push(pointB.set(b.x, b.y, b.z).clone());
          }
          strandA.geometry.dispose();
          strandB.geometry.dispose();
          strandA.geometry = strandGeometry(pathA);
          strandB.geometry = strandGeometry(pathB);
        };

        applyPose(0, 0);
        if (unwoundRef.current) applyPose(1, 0);

        // ---- camera fitting -------------------------------------------------
        let baseDistance = fitCameraDistance(layout.height, HELIX3D_FOV, HELIX3D_CAMERA_PADDING);
        let zoom = 1;
        const applyCamera = () => {
          camera.position.set(0, 0, baseDistance / zoom);
          camera.lookAt(0, 0, 0);
          camera.updateProjectionMatrix();
        };
        applyCamera();

        const resize = () => {
          const width = Math.max(1, canvasHost.clientWidth);
          const height = Math.max(1, canvasHost.clientHeight);
          renderer.setSize(width, height, false);
          composer.setSize(width, height);
          camera.aspect = width / height;
          const vertical = fitCameraDistance(layout.height, HELIX3D_FOV, HELIX3D_CAMERA_PADDING);
          const halfWidth = HELIX3D_RADIUS * 1.45;
          const halfFov = (HELIX3D_FOV * Math.PI) / 360;
          const horizontal = halfWidth / (Math.tan(halfFov) * camera.aspect);
          baseDistance = Math.max(vertical, horizontal);
          applyCamera();
        };

        // ---- post processing ------------------------------------------------
        const composer = new EffectComposer(renderer);
        composer.addPass(new RenderPass(scene, camera));
        const bokeh = new BokehPass(scene, camera, {
          focus: baseDistance,
          aperture: 0.00006,
          maxblur: 0.006,
        });
        // @types/three types the pass uniforms as `object`.
        const bokehFocus = bokeh as unknown as { uniforms: { focus: { value: number } } };
        composer.addPass(bokeh);
        const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.45, 0.9);
        composer.addPass(bloom);
        composer.addPass(new OutputPass());

        const observer = new ResizeObserver(resize);
        observer.observe(canvasHost);
        resize();

        // ---- interaction ----------------------------------------------------
        let spin = 0;
        let spinEnabled = spinningRef.current;
        let unwindTarget = unwoundRef.current ? 1 : 0;
        let unwindValue = unwindTarget;
        let spinAtUnwind = 0;
        let dragging = false;
        let pointer: { x: number; y: number } | null = null;
        let pointerDirty = false;
        let moved = 0;
        let dragOrigin = { x: 0, y: 0 };
        let visible = true;

        const raycasterWorld = new THREE.Vector3();
        const projectVec = new THREE.Vector3();
        const camRight = new THREE.Vector3();

        /** Nearest bead under the pointer, or null. Cheaper than raycasting 90 spheres. */
        const pickBead = (px: number, py: number) => {
          const width = canvasHost.clientWidth;
          const height = canvasHost.clientHeight;
          const halfFov = (HELIX3D_FOV * Math.PI) / 360;
          camera.getWorldDirection(camRight);
          camRight.cross(camera.up).normalize();
          let best: { key: string; depth: number } | null = null;
          for (const rung of rungs) {
            for (const bead of [rung.beadA, rung.beadB]) {
              bead.getWorldPosition(raycasterWorld);
              const distance = camera.position.distanceTo(raycasterWorld);
              const radiusPx =
                (HELIX3D_BEAD_RADIUS / Math.max(0.1, distance)) *
                (height / (2 * Math.tan(halfFov))) *
                1.25;
              projectVec.copy(raycasterWorld).project(camera);
              const sx = (projectVec.x * 0.5 + 0.5) * width;
              const sy = (-projectVec.y * 0.5 + 0.5) * height;
              if (projectVec.z > 1) continue;
              if (Math.hypot(sx - px, sy - py) > Math.max(11, radiusPx)) continue;
              if (!best || distance < best.depth) best = { key: rung.key, depth: distance };
            }
          }
          return best?.key ?? null;
        };

        const handlePointerMove = (event: PointerEvent) => {
          const rect = canvasHost.getBoundingClientRect();
          pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
          pointerDirty = true;
          if (dragging && unwindValue === 0) {
            const dx = event.clientX - dragOrigin.x;
            moved += Math.abs(dx);
            dragOrigin = { x: event.clientX, y: event.clientY };
            spin += dx * 0.006;
            helix.rotation.y = spin;
          }
        };

        const handlePointerLeave = () => {
          pointer = null;
          pointerDirty = true;
          setHover(null);
        };

        const handlePointerDown = (event: PointerEvent) => {
          if (unwindValue > 0) return;
          dragging = true;
          moved = 0;
          dragOrigin = { x: event.clientX, y: event.clientY };
          spinEnabled = false;
          setSpinning(false);
          renderer.domElement.setPointerCapture?.(event.pointerId);
          renderer.domElement.style.cursor = "grabbing";
        };

        const handlePointerUp = (event: PointerEvent) => {
          if (!dragging) return;
          dragging = false;
          renderer.domElement.style.cursor = pointer ? "pointer" : "grab";
          const rect = canvasHost.getBoundingClientRect();
          const px = event.clientX - rect.left;
          const py = event.clientY - rect.top;
          if (moved < 6) {
            const key = pickBead(px, py);
            if (key) onSelectRef.current?.(key);
          }
        };

        canvasHost.addEventListener("pointermove", handlePointerMove);
        canvasHost.addEventListener("pointerleave", handlePointerLeave);
        canvasHost.addEventListener("pointerdown", handlePointerDown);
        window.addEventListener("pointerup", handlePointerUp);

        const intersection = new IntersectionObserver(
          ([entry]) => {
            visible = entry.isIntersecting;
          },
          { rootMargin: "120px" }
        );
        intersection.observe(host);

        // ---- labels ---------------------------------------------------------
        const labelVec = new THREE.Vector3();
        const worldA = new THREE.Vector3();
        const worldB = new THREE.Vector3();

        const updateLabels = () => {
          const width = canvasHost.clientWidth;
          const height = canvasHost.clientHeight;
          type Placed = { el: HTMLDivElement; key: string; x: number; y: number; near: number };
          const placed: Placed[] = [];
          let columnX = 0;

          for (const rung of rungs) {
            const el = pillRefs.current.get(rung.key);
            if (!el) continue;
            rung.beadA.getWorldPosition(worldA);
            rung.beadB.getWorldPosition(worldB);
            const right = worldA.x >= worldB.x ? worldA : worldB;
            const near = Math.max(0, Math.min(1, (right.z / HELIX3D_RADIUS + 1) / 2));
            labelVec.copy(right).project(camera);
            if (labelVec.z > 1) {
              el.style.opacity = "0";
              continue;
            }
            const x = (labelVec.x * 0.5 + 0.5) * width;
            const y = (-labelVec.y * 0.5 + 0.5) * height;
            screenRef.current.set(rung.key, { x, y, near });
            placed.push({ el, key: rung.key, x, y, near });
            columnX = Math.max(columnX, x);
          }

          // One right-hand column, like the reference: a pill keeps its row's
          // height but never drifts sideways while the helix turns. Rows that
          // would collide are nudged apart so every label stays readable.
          columnX = Math.min(width - 8, columnX + LABEL_GAP);
          placed.sort((a, b) => a.y - b.y);
          let cursor = -Infinity;
          for (const item of placed) {
            item.y = Math.max(item.y, cursor + PILL_HEIGHT + 2);
            cursor = item.y;
          }
          const overflow = placed.length
            ? placed[placed.length - 1].y + PILL_HEIGHT / 2 - (height - TOOLBAR_RESERVE)
            : 0;
          for (const item of placed) {
            if (overflow > 0) item.y = Math.max(PILL_HEIGHT / 2 + 6, item.y - overflow);
            item.el.style.visibility = "visible";
            item.el.style.maxWidth = `${Math.max(120, width - columnX - 12)}px`;
            item.el.style.transform = `translate3d(${columnX}px, ${item.y - PILL_HEIGHT / 2}px, 0)`;
            item.el.style.zIndex = String(400 + Math.round(item.near * 300));
            item.el.style.opacity = String(0.55 + 0.45 * item.near);
          }
        };

        const positionTooltip = () => {
          const el = tooltipRef.current;
          const key = hoveredRef.current;
          if (!el || !key) return;
          const point = screenRef.current.get(key);
          if (!point) return;
          const width = canvasHost.clientWidth;
          const height = canvasHost.clientHeight;
          const boxWidth = 232;
          const boxHeight = 92;
          // The pills own the right-hand column, so the card opens to the left
          // of the bead and only flips right when the bead is near that edge.
          const leftOfBead = point.x - boxWidth - 20;
          const left =
            leftOfBead >= 8
              ? leftOfBead
              : Math.min(Math.max(8, point.x + 20), Math.max(8, width - boxWidth - 8));
          const top = Math.min(
            Math.max(8, point.y - boxHeight / 2),
            Math.max(8, height - boxHeight - 8)
          );
          el.style.transform = `translate3d(${left}px, ${top}px, 0)`;
        };

        // ---- render loop ----------------------------------------------------
        let frameId = 0;
        let last = performance.now();
        const tick = (now: number) => {
          frameId = requestAnimationFrame(tick);
          const delta = Math.min(64, now - last);
          last = now;
          if (!visible) return;

          if (unwindValue !== unwindTarget) {
            const step = delta / UNWIND_MS;
            unwindValue =
              unwindValue < unwindTarget
                ? Math.min(unwindTarget, unwindValue + step)
                : Math.max(unwindTarget, unwindValue - step);
            helix.rotation.y = 0;
            applyPose(unwindValue, spinAtUnwind);
            if (unwindValue === 0) {
              spin = spinAtUnwind;
              helix.rotation.y = spin;
              applyPose(0, 0);
            }
          } else if (unwindValue === 0 && spinEnabled && !dragging) {
            spin += SPIN_SPEED * delta;
            helix.rotation.y = spin;
          }

          if (pointerDirty) {
            pointerDirty = false;
            if (pointer) {
              const key = pickBead(pointer.x, pointer.y);
              setHover(key);
              renderer.domElement.style.cursor = key ? "pointer" : dragging ? "grabbing" : "grab";
            }
          }

          for (const rung of rungs) {
            const active = rung.key === hoveredRef.current || rung.key === selectedRef.current;
            const scale = active ? 1.5 : 1;
            rung.beadA.scale.setScalar(scale);
            rung.beadB.scale.setScalar(scale);
            const halo = active ? 0.85 : 0;
            rung.haloA.material.opacity = halo;
            rung.haloB.material.opacity = halo;
          }

          bokehFocus.uniforms.focus.value = camera.position.z;
          camera.getWorldDirection(camRight);
          updateLabels();
          positionTooltip();
          composer.render();
        };
        frameId = requestAnimationFrame(tick);
        renderer.domElement.style.cursor = "grab";
        setReady(true);

        runtimeRef.current = {
          setSpin: (on) => {
            spinEnabled = on;
          },
          setUnwind: (on) => {
            if (on) {
              spinAtUnwind = spin;
            }
            unwindTarget = on ? 1 : 0;
          },
          zoom: (dir) => {
            zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * (dir > 0 ? 1.16 : 0.86)));
            applyCamera();
            bokehFocus.uniforms.focus.value = camera.position.z;
          },
          reset: () => {
            unwindTarget = 0;
            unwindValue = 0;
            spinAtUnwind = 0;
            spin = 0;
            helix.rotation.y = 0;
            applyPose(0, 0);
            zoom = 1;
            applyCamera();
          },
        };

        cleanup = () => {
          cancelAnimationFrame(frameId);
          observer.disconnect();
          intersection.disconnect();
          canvasHost.removeEventListener("pointermove", handlePointerMove);
          canvasHost.removeEventListener("pointerleave", handlePointerLeave);
          canvasHost.removeEventListener("pointerdown", handlePointerDown);
          window.removeEventListener("pointerup", handlePointerUp);
          runtimeRef.current = null;
          strandA.geometry.dispose();
          strandB.geometry.dispose();
          sphere.dispose();
          rungGeometry.dispose();
          strandMaterial.dispose();
          rungMaterial.dispose();
          for (const material of beadMaterials.values()) material.dispose();
          for (const rung of rungs) {
            rung.haloA.material.dispose();
            rung.haloB.material.dispose();
          }
          glowTexture.dispose();
          environment.dispose();
          pmrem.dispose();
          composer.dispose();
          renderer.dispose();
          if (renderer.domElement.parentElement === canvasHost) {
            canvasHost.removeChild(renderer.domElement);
          }
        };
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
    // The scene is rebuilt only when the profile changes; selection and hover
    // are read through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, setHover]);

  useEffect(() => {
    runtimeRef.current?.setSpin(spinning);
  }, [spinning]);

  useEffect(() => {
    runtimeRef.current?.setUnwind(unwound);
  }, [unwound]);

  if (failed) {
    return (
      <DnaHelix
        traits={traits}
        categoryLabels={categoryLabels}
        onSelect={onSelect}
        selectedKey={selectedKey}
      />
    );
  }

  const pill = (key: string) => {
    const node = nodeByKey.get(key);
    if (!node) return null;
    const color = dnaCategoryColor(node.category);
    const isSelected = node.key === selectedKey;
    return (
      <div
        key={node.key}
        ref={(el) => {
          if (el) pillRefs.current.set(node.key, el);
          else pillRefs.current.delete(node.key);
        }}
        className="absolute left-0 top-0 will-change-transform"
        style={{ visibility: "hidden" }}
      >
        <button
          type="button"
          aria-label={`${node.label}: ${node.display}`}
          aria-pressed={isSelected}
          onClick={() => onSelect?.(node.key)}
          onPointerEnter={() => setHover(node.key)}
          onPointerLeave={() => setHover(null)}
          className={`pointer-events-auto flex h-[26px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] backdrop-blur-[2px] transition-[border-color,box-shadow] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/60 ${
            isSelected
              ? "border-white/40 bg-[#08120f]/95 text-white shadow-[0_0_16px_rgba(120,220,200,0.25)]"
              : "border-white/10 bg-[#08120f]/75 text-white/80 hover:border-white/25 hover:bg-[#08120f]/95"
          }`}
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <span className="font-semibold">{node.label}</span>
          {node.display ? (
            <span className="max-w-[170px] truncate text-white/45">{node.display}</span>
          ) : null}
        </button>
      </div>
    );
  };

  return (
    <div className="relative">
      <div
        ref={hostRef}
        className="relative w-full overflow-hidden rounded-sm border border-white/5"
        style={{ height: stageHeight, backgroundColor: "#060c0b" }}
      >
        <div ref={canvasHostRef} className="absolute inset-0" />

        {!ready ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="animate-pulse text-[11px] uppercase tracking-[0.18em] text-white/35">
              {t("dna.helixLoading")}
            </span>
          </div>
        ) : null}

        <div className="pointer-events-none absolute inset-0">
          {layout.nodes.map((node) => pill(node.key))}
        </div>

        {hoveredNode ? (
          <div
            ref={tooltipRef}
            className="pointer-events-none absolute left-0 top-0 z-[900] w-[232px] rounded-md border border-white/10 bg-[#08120f]/95 px-3 py-2 shadow-xl backdrop-blur-sm"
          >
            <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-white/85">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: dnaCategoryColor(hoveredNode.category) }}
              />
              {hoveredNode.label}
            </p>
            {hoveredNode.display ? (
              <p className="mt-0.5 truncate text-xs text-white/70">{hoveredNode.display}</p>
            ) : null}
            <p className="mt-1.5 text-[10px] uppercase tracking-[0.12em] text-white/40">
              {categoryLabels[hoveredNode.category] ?? hoveredNode.category}
            </p>
            <p className="mt-0.5 text-[10px] text-white/45">
              {t("dna.confidenceShort", { value: Math.round(hoveredNode.confidence * 100) })}
              {hoveredNode.sourceCount
                ? ` · ${
                    hoveredNode.sourceCount === 1
                      ? t("dna.sourceOne")
                      : t("dna.sourceMany", { count: hoveredNode.sourceCount })
                  }`
                : ""}
            </p>
          </div>
        ) : null}

        <div className="absolute inset-x-0 bottom-3 flex justify-center">
          <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-white/10 bg-black/45 px-1.5 py-1 backdrop-blur">
            <button
              type="button"
              onClick={() => setUnwound((value) => !value)}
              className="inline-flex h-7 items-center rounded-full px-2.5 text-[11px] text-white/75 transition-colors hover:bg-white/10"
            >
              {unwound ? t("dna.helixRewind") : t("dna.helixUnwind")}
            </button>
            <span className="h-4 w-px bg-white/10" />
            {!unwound ? (
              <button
                type="button"
                onClick={() => setSpinning((value) => !value)}
                aria-pressed={spinning}
                className={`inline-flex h-7 items-center rounded-full px-2.5 text-[11px] transition-colors ${
                  spinning ? "text-teal-200 hover:bg-white/10" : "text-white/55 hover:bg-white/10"
                }`}
              >
                {spinning ? t("dna.helixStop") : t("dna.helixSpin")}
              </button>
            ) : null}
            <span className="h-4 w-px bg-white/10" />
            <button
              type="button"
              aria-label={t("dna.helixZoomOut")}
              onClick={() => runtimeRef.current?.zoom(-1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-sm text-white/70 transition-colors hover:bg-white/10"
            >
              −
            </button>
            <button
              type="button"
              aria-label={t("dna.helixZoomIn")}
              onClick={() => runtimeRef.current?.zoom(1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-sm text-white/70 transition-colors hover:bg-white/10"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => {
                runtimeRef.current?.reset();
                setUnwound(false);
                setSpinning(true);
              }}
              className="inline-flex h-7 items-center rounded-full px-2.5 text-[11px] text-white/70 transition-colors hover:bg-white/10"
            >
              {t("dna.helixReset")}
            </button>
          </div>
        </div>
      </div>

      <div className="relative mt-2 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] text-ink-dim">{t("dna.helixHint")}</p>
      </div>

      {selectedKey && nodeByKey.has(selectedKey) ? (
        <div className="relative mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border border-line bg-canvas/60 px-3 py-2">
          {(() => {
            const node = nodeByKey.get(selectedKey);
            if (!node) return null;
            return (
              <>
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: dnaCategoryColor(node.category) }}
                />
                <p className="text-xs text-ink-muted">
                  {categoryLabels[node.category] ?? node.category}
                </p>
                <p className="text-sm font-medium">{node.label}</p>
                <p className="text-sm text-ink-muted">{node.display}</p>
                <p className="ml-auto text-[11px] tabular-nums text-ink-dim">
                  {t("dna.confidenceShort", { value: Math.round(node.confidence * 100) })}
                </p>
              </>
            );
          })()}
        </div>
      ) : null}
    </div>
  );
}
