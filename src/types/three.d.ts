declare module "three" {
  export const DoubleSide: number;
  export const AdditiveBlending: number;
  export const SRGBColorSpace: string;

  export class Color {
    r: number;
    g: number;
    b: number;
    constructor(color?: string | number);
    set(value: string | number | Color): this;
    lerp(color: Color, alpha: number): this;
  }

  export class Vector2 {
    x: number;
    y: number;
    constructor(x?: number, y?: number);
    set(x: number, y: number): this;
  }

  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    copy(v: Vector3): this;
    lerp(v: Vector3, alpha: number): this;
  }

  export class Euler {
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number): this;
  }

  export class Object3D {
    position: Vector3;
    rotation: Euler;
    scale: Vector3;
    visible: boolean;
    add(...objects: Object3D[]): this;
    lookAt(x: number | Vector3, y?: number, z?: number): void;
  }

  export class Scene extends Object3D {
    background: Color | null;
  }

  export class Group extends Object3D {}

  export class Camera extends Object3D {}

  export class OrthographicCamera extends Camera {
    constructor(
      left?: number,
      right?: number,
      top?: number,
      bottom?: number,
      near?: number,
      far?: number,
    );
  }

  export class PerspectiveCamera extends Camera {
    aspect: number;
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    updateProjectionMatrix(): void;
  }

  export class BufferGeometry {
    dispose(): void;
  }

  export class PlaneGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, widthSegments?: number, heightSegments?: number);
  }

  export class BoxGeometry extends BufferGeometry {
    constructor(
      width?: number,
      height?: number,
      depth?: number,
      widthSegments?: number,
      heightSegments?: number,
      depthSegments?: number,
    );
  }

  export class TorusGeometry extends BufferGeometry {
    constructor(
      radius?: number,
      tube?: number,
      radialSegments?: number,
      tubularSegments?: number,
      arc?: number,
    );
  }

  export class EdgesGeometry extends BufferGeometry {
    constructor(geometry: BufferGeometry, thresholdAngle?: number);
  }

  export class Material {
    opacity: number;
    transparent: boolean;
    dispose(): void;
  }

  export class MeshStandardMaterial extends Material {
    color: Color;
    emissive: Color;
    emissiveIntensity: number;
    roughness: number;
    metalness: number;
    constructor(params?: {
      color?: number | string;
      emissive?: number | string;
      emissiveIntensity?: number;
      roughness?: number;
      metalness?: number;
      transparent?: boolean;
      opacity?: number;
      side?: number;
    });
  }

  export class LineBasicMaterial extends Material {
    color: Color;
    constructor(params?: { color?: number | string; transparent?: boolean; opacity?: number });
  }

  export interface IUniform<T = unknown> {
    value: T;
  }

  export class ShaderMaterial extends Material {
    uniforms: Record<string, IUniform>;
    constructor(params?: {
      uniforms?: Record<string, IUniform>;
      vertexShader?: string;
      fragmentShader?: string;
      transparent?: boolean;
      depthWrite?: boolean;
      side?: number;
      wireframe?: boolean;
    });
  }

  export class Mesh<
    TGeometry extends BufferGeometry = BufferGeometry,
    TMaterial extends Material = Material,
  > extends Object3D {
    geometry: TGeometry;
    material: TMaterial;
    constructor(geometry?: TGeometry, material?: TMaterial);
  }

  export class LineSegments<
    TGeometry extends BufferGeometry = BufferGeometry,
    TMaterial extends Material = Material,
  > extends Object3D {
    geometry: TGeometry;
    material: TMaterial;
    constructor(geometry?: TGeometry, material?: TMaterial);
  }

  export class AmbientLight extends Object3D {
    color: Color;
    intensity: number;
    constructor(color?: number | string, intensity?: number);
  }

  export class HemisphereLight extends Object3D {
    color: Color;
    groundColor: Color;
    intensity: number;
    constructor(skyColor?: number | string, groundColor?: number | string, intensity?: number);
  }

  export class DirectionalLight extends Object3D {
    color: Color;
    intensity: number;
    constructor(color?: number | string, intensity?: number);
  }

  export class PointLight extends Object3D {
    color: Color;
    intensity: number;
    constructor(color?: number | string, intensity?: number, distance?: number, decay?: number);
  }

  export class WebGLRenderer {
    domElement: HTMLCanvasElement;
    outputColorSpace: string;
    constructor(params?: {
      canvas?: HTMLCanvasElement;
      alpha?: boolean;
      antialias?: boolean;
      powerPreference?: "default" | "high-performance" | "low-power";
    });
    setPixelRatio(value: number): void;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    render(scene: Scene, camera: Camera): void;
    dispose(): void;
  }

  export namespace MathUtils {
    export function lerp(x: number, y: number, t: number): number;
  }
}
