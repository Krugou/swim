import * as THREE from 'three';
import type { Rect } from '@/components/pool-map/hall-geometry';

/**
 * Pool water for the map. Each pool is a flat plane whose shader looks "into"
 * the water: the view ray is bent at the surface and followed to a tiled
 * basin below, so pools have visible depth, walls, lane lines and caustics
 * without any extra geometry. After dark, a glow around each pool lights the
 * deck.
 */

/** Tint of deep water, by kind of pool. */
export const WATER_COLORS = {
  pool: '#0b86c4',
  whirlpool: '#22b8e6',
  coldPool: '#3fd0ee',
} as const;

const GLOW_COLOR = '#38c6ff';
/** How far the glow of a lit pool reaches over the deck, in metres. */
const GLOW_REACH = 5;

type Track = <T extends { dispose: () => void }>(item: T) => T;

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const waterFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform vec2 uCenter;
  uniform vec2 uHalf;
  uniform bool uRound;
  uniform float uDepth;
  uniform float uLanes;
  uniform float uNight;
  uniform vec3 uSunDirection;
  varying vec3 vWorld;

  const float TILE = 1.0;

  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }

  // Light focused by the waves: bright seams between slowly moving cells
  float caustics(vec2 p) {
    p += 0.25 * vec2(sin(p.y * 1.7 + uTime * 0.6), cos(p.x * 1.5 - uTime * 0.5));
    vec2 base = floor(p);
    vec2 local = fract(p);
    float nearest = 8.0;
    float second = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 offset = vec2(float(x), float(y));
        vec2 seed = hash2(base + offset);
        vec2 point = offset + 0.5 + 0.38 * sin(uTime * 0.7 + 6.2831 * seed) - local;
        float d = dot(point, point);
        if (d < nearest) {
          second = nearest;
          nearest = d;
        } else if (d < second) {
          second = d;
        }
      }
    }
    float seam = 1.0 - smoothstep(0.0, 0.42, sqrt(second) - sqrt(nearest));
    // Seams brighten and fade in patches, so they don't read as a mosaic
    float patches = 0.5 + 0.5 * sin(p.x * 0.9 + uTime * 0.4) * sin(p.y * 1.1 - uTime * 0.3);
    return seam * seam * seam * mix(0.25, 1.0, patches);
  }

  // Slope of the surface: a few small waves in different directions
  vec2 waveSlope(vec2 p) {
    vec2 slope = vec2(0.0);
    slope += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 1.9 + uTime * 1.3);
    slope += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 2.9 - uTime * 1.6);
    slope += vec2(0.96, -0.28) * cos(dot(p, vec2(0.96, -0.28)) * 4.7 + uTime * 2.1) * 0.6;
    slope += vec2(0.2, 0.98) * cos(dot(p, vec2(0.2, 0.98)) * 7.3 - uTime * 2.7) * 0.4;
    return slope * 0.035;
  }

  void main() {
    vec3 view = isOrthographic ? vec3(0.0, -1.0, 0.0) : normalize(vWorld - cameraPosition);
    vec2 p = vWorld.xz - uCenter;
    // Metres per screen pixel, for smooth lines at any zoom
    vec2 texel = fwidth(vWorld.xz);
    float pixel = max(texel.x, texel.y);

    vec2 slope = waveSlope(vWorld.xz);
    vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 ray = refract(view, normal, 0.75);
    vec2 dir = ray.xz;
    dir += vec2(equal(dir, vec2(0.0))) * 1e-4;

    // Follow the ray to the floor or to a wall, whichever comes first
    float toFloor = uDepth / max(-ray.y, 0.1);
    float toWall;
    if (uRound) {
      float a = dot(dir, dir);
      float b = dot(p, dir);
      float c = dot(p, p) - uHalf.x * uHalf.x;
      toWall = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
    } else {
      vec2 walls = (sign(dir) * uHalf - p) / dir;
      toWall = min(walls.x, walls.y);
    }
    toWall = max(toWall, 0.0);
    bool onWall = toWall < toFloor;
    float travel = min(toFloor, toWall);
    vec2 hit = p + dir * travel;
    float below = -ray.y * travel;

    // Pale tiles with grout that fades out when it gets thinner than a pixel
    vec3 basin = onWall ? vec3(0.55, 0.78, 0.86) : vec3(0.74, 0.9, 0.94);
    vec2 toGrout = 0.5 - abs(fract(hit / TILE) - 0.5);
    float grout = 1.0 - smoothstep(0.02, 0.03 + pixel, min(toGrout.x, toGrout.y));
    basin *= 1.0 - 0.16 * grout * (onWall ? 0.0 : 1.0);

    // Lane lines with a T at both ends
    if (uLanes > 0.5 && !onWall) {
      float laneWidth = uHalf.y * 2.0 / uLanes;
      float across = abs(fract((hit.y + uHalf.y) / laneWidth) - 0.5) * laneWidth;
      float toEnd = uHalf.x - 2.0 - abs(hit.x);
      float line = (1.0 - smoothstep(0.13, 0.13 + pixel, across)) * step(0.0, toEnd);
      float tee = (1.0 - smoothstep(0.13, 0.13 + pixel, abs(toEnd))) * step(across, 0.5);
      basin = mix(basin, vec3(0.02, 0.1, 0.22), max(line, tee) * 0.8);
    }

    float light = 0.74 + 0.6 * caustics(hit * 0.62);
    // At night the lamps in the long walls light the water from the sides
    float fromWall = uRound ? uHalf.x - length(p) : min(uHalf.x - abs(p.x), uHalf.y - abs(p.y));
    light *= mix(1.0, 0.62 + 0.55 * exp(-fromWall * 0.7), uNight);

    // Water swallows red first, so longer paths turn towards the pool's tint
    vec3 clear = exp(-vec3(0.85, 0.12, 0.06) * (below + travel) * 0.8);
    vec3 color = basin * light * clear;
    color = mix(uColor * light, color, 0.45);

    // Reflected sky, a glint of sun and a bright waterline
    float facing = clamp(dot(-view, normal), 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    color = mix(color, mix(vec3(0.8, 0.92, 1.0), vec3(0.06, 0.1, 0.24), uNight), fresnel);
    float glint = pow(max(dot(reflect(view, normal), uSunDirection), 0.0), 220.0);
    color += vec3(1.0, 0.97, 0.9) * glint * mix(0.9, 0.25, uNight);
    float waterline = 1.0 - smoothstep(0.0, 0.16, fromWall + slope.x * 1.5);
    color += vec3(0.5, 0.65, 0.7) * waterline * 0.35;

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const glowFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform vec2 uCenter;
  uniform vec2 uHalf;
  uniform bool uRound;
  uniform float uReach;
  uniform vec4 uDeck;
  varying vec3 vWorld;
  void main() {
    // Nothing to light beyond the edge of the deck
    if (any(lessThan(vWorld.xz, uDeck.xy)) || any(greaterThan(vWorld.xz, uDeck.zw))) {
      discard;
    }
    vec2 p = vWorld.xz - uCenter;
    float away = uRound ? length(p) - uHalf.x : length(max(abs(p) - uHalf, 0.0));
    float glow = pow(clamp(1.0 - away / uReach, 0.0, 1.0), 2.5);
    gl_FragColor = vec4(uColor, glow * 0.42);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface WaterArea {
  /** Centre on the ground plane. */
  x: number;
  z: number;
  /** Size in metres; round pools use `w` as the diameter. */
  w: number;
  d: number;
  round?: boolean;
  color?: string;
  /** Depth of the basin in metres. */
  depth?: number;
  /** Equal lanes across the pool that get a line on the floor (0 = none). */
  lanes?: number;
}

export interface WaterOptions {
  scene: THREE.Scene;
  /** The deck, which the glow of the pools stays on. */
  frame: Rect;
  track: Track;
  night: boolean;
  waterY: number;
  /** Direction from the scene towards the sun. */
  sunDirection: THREE.Vector3;
}

export const createWater = ({ scene, frame, track, night, waterY, sunDirection }: WaterOptions) => {
  const time = { value: 0 };

  const makeMaterial = (area: WaterArea) =>
    track(
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader: waterFragmentShader,
        uniforms: {
          uColor: { value: new THREE.Color(area.color ?? WATER_COLORS.pool) },
          uTime: time,
          uCenter: { value: new THREE.Vector2(area.x, area.z) },
          uHalf: { value: new THREE.Vector2(area.w / 2, area.d / 2) },
          uRound: { value: area.round ?? false },
          uDepth: { value: area.depth ?? 1.6 },
          uLanes: { value: area.lanes ?? 0 },
          uNight: { value: night ? 1 : 0 },
          uSunDirection: { value: sunDirection },
        },
      }),
    );

  const addGlow = (area: WaterArea) => {
    const glow = new THREE.Mesh(
      track(new THREE.PlaneGeometry(area.w + GLOW_REACH * 2, area.d + GLOW_REACH * 2)),
      track(
        new THREE.ShaderMaterial({
          vertexShader,
          fragmentShader: glowFragmentShader,
          uniforms: {
            uColor: { value: new THREE.Color(GLOW_COLOR) },
            uCenter: { value: new THREE.Vector2(area.x, area.z) },
            uHalf: { value: new THREE.Vector2(area.w / 2, area.d / 2) },
            uRound: { value: area.round ?? false },
            uReach: { value: GLOW_REACH },
            uDeck: {
              value: new THREE.Vector4(frame.x, frame.y, frame.x + frame.w, frame.y + frame.h),
            },
          },
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );
    glow.rotation.x = -Math.PI / 2;
    // Just above the deck and below the water surface
    glow.position.set(area.x, waterY / 2, area.z);
    scene.add(glow);
  };

  return {
    /** Adds the water surface of one pool (and its glow at night). */
    addPool: (area: WaterArea) => {
      const water = new THREE.Mesh(
        track(
          area.round
            ? new THREE.CircleGeometry(area.w / 2, 64)
            : new THREE.PlaneGeometry(area.w, area.d),
        ),
        makeMaterial(area),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.set(area.x, waterY, area.z);
      scene.add(water);
      if (night) {
        addGlow(area);
      }
    },
    /** Shallow running water without pool walls: slides and channels. */
    makeStream: (color?: string) =>
      makeMaterial({ x: 0, z: 0, w: 1000, d: 1000, depth: 0.3, ...(color ? { color } : {}) }),
    update: (elapsed: number) => {
      time.value = elapsed;
    },
  };
};
